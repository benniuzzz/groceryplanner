import { useMemo, useState } from 'react'
import * as api from '../lib/api'
import { computeInventory, rowKey } from '../lib/inventory'
import { formatDate, formatDateTime } from '../lib/dates'
import { fmtCost, fmtQty } from '../lib/utils'
import type { Allocation, AllowedItem, Meal, Purchase, StockEntry } from '../lib/types'
import { useAppData } from '../hooks/useAppData'
import { usePurchaseHistory } from '../hooks/usePurchaseHistory'
import type { PurchaseHistory } from '../hooks/usePurchaseHistory'
import { ExpiryBadge } from './ExpiryBadge'
import { AddStockModal } from './AddStockModal'
import { AddToListModal } from './AddToListModal'
import { BuyWishlistModal } from './BuyWishlistModal'
import { ArrowUpDown, Check, ChevronDown, History, Package, Plus, ShoppingCart, Trash2 } from 'lucide-react'
import { IngredientImage } from './IngredientImage'
import { SectionHeading } from './nav'
import { btnIconDanger, enterStagger, inputCls } from './ui'

interface WishlistGroup {
  item: AllowedItem
  total: number
  mealIds: Set<string>
  rows: { id: string; mealId: string | null; quantity: number }[]
}

type SortKey = 'name' | 'leftover' | 'expiry'

export function GroceriesView({
  onOpenSettings,
}: {
  onOpenSettings: () => void
}) {
  const {
    allowedItems,
    entries,
    allocations,
    wishlist,
    meals,
    run,
  } = useAppData()
  const history = usePurchaseHistory()
  const [message, setMessage] = useState<string | null>(null)

  const itemById = useMemo(() => {
    const map = new Map<string, (typeof allowedItems)[number]>()
    for (const item of allowedItems) map.set(item.id, item)
    return map
  }, [allowedItems])

  const mealById = useMemo(
    () => new Map(meals.map((m) => [m.id, m.name])),
    [meals],
  )

  const wishlistGroups = useMemo(() => {
    const groups = new Map<string, WishlistGroup>()
    for (const w of wishlist) {
      const item = itemById.get(w.allowed_item_id)
      if (!item) continue
      let group = groups.get(item.id)
      if (!group) {
        group = { item, total: 0, mealIds: new Set(), rows: [] }
        groups.set(item.id, group)
      }
      group.total += w.quantity
      if (w.meal_id !== null) group.mealIds.add(w.meal_id)
      group.rows.push({ id: w.id, mealId: w.meal_id, quantity: w.quantity })
    }
    return [...groups.values()].sort((a, b) =>
      a.item.name.localeCompare(b.item.name),
    )
  }, [wishlist, itemById])

  const buyWishlist = async (
    group: WishlistGroup,
    fields: { bought: string; expiry: string; cost: string },
  ): Promise<string | null> => {
    const expiry = fields.expiry || null
    const cost = fields.cost.trim() === '' ? null : Number(fields.cost)
    const total = group.rows.reduce((sum, r) => sum + r.quantity, 0)
    const boughtTotal =
      fields.bought.trim() === '' ? total : Number(fields.bought)
    if (!Number.isFinite(boughtTotal) || boughtTotal <= 0) {
      return 'Enter how many you bought (greater than 0).'
    }
    // Distribute the purchased quantity across meals in a stable order,
    // filling each meal's list fully before moving on. Any leftover after
    // the last meal (over-purchase) is attached to the last purchased row so
    // it lands as free, unallocated stock.
    const ordered = [...group.rows].sort((a, b) => a.id.localeCompare(b.id))
    let remaining = boughtTotal
    const ids: string[] = []
    const qtys: number[] = []
    for (const r of ordered) {
      const share = Math.min(remaining, r.quantity)
      if (share > 0) {
        ids.push(r.id)
        qtys.push(share)
        remaining -= share
      }
    }
    if (remaining > 0 && ids.length > 0) {
      qtys[qtys.length - 1] += remaining
    }
    if (ids.length === 0) {
      return 'This item has nothing left to buy.'
    }
    const ok = await run(() => api.purchaseWishlist(ids, qtys, expiry, cost))
    if (!ok) {
      return 'Could not complete the purchase.'
    }
    setMessage('Bought from your to-buy list — added to inventory.')
    // Purchases are no longer part of the global data load, so refresh the
    // history panel's own copy (a no-op if it was never opened).
    history.reload()
    return null
  }

  const removeFromList = async (group: WishlistGroup) => {
    const ids = group.rows.filter((r) => r.mealId === null).map((r) => r.id)
    if (ids.length === 0) return
    await run(async () => {
      await Promise.all(ids.map((id) => api.deleteWishlistAllocation(id)))
    })
  }

  return (
    <div className="space-y-5 lg:space-y-6">
      <section>
        <SectionHeading title="Groceries" />
        {message && (
          <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            {message}
          </p>
        )}
      </section>

      <div className="grid items-start gap-5 min-[960px]:grid-cols-[minmax(0,0.86fr)_minmax(0,1.27fr)] lg:gap-6">
        <ToBuyListSection
          groups={wishlistGroups}
          mealById={mealById}
          onBuy={buyWishlist}
          onRemove={removeFromList}
          onOpenSettings={onOpenSettings}
        />

        <InventorySection
          entries={entries}
          allocations={allocations}
          meals={meals}
          run={run}
          onOpenSettings={onOpenSettings}
        />
      </div>

      <PurchaseHistorySection history={history} run={run} />
    </div>
  )
}

function ToBuyListSection({
  groups,
  mealById,
  onBuy,
  onRemove,
  onOpenSettings,
}: {
  groups: WishlistGroup[]
  mealById: Map<string, string>
  onBuy: (
    group: WishlistGroup,
    fields: { bought: string; expiry: string; cost: string },
  ) => Promise<string | null>
  onRemove: (group: WishlistGroup) => Promise<boolean | void>
  onOpenSettings: () => void
}) {
  const [openItemId, setOpenItemId] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const openGroup = openItemId
    ? (groups.find((g) => g.item.id === openItemId) ?? null)
    : null

  return (
    <section className="grocery-panel">
      <div className="panel-heading">
        <h3>
          <ShoppingCart /> To-Buy List
          <span className="item-count">{groups.length}</span>
        </h3>
        <button className="panel-button bg-[#086a50] text-white hover:bg-emerald-800" onClick={() => setShowAdd(true)}>
          <Plus /> Add item
        </button>
      </div>

      {groups.length === 0 ? (
        <p className="border-t border-line px-5 py-7 text-center text-sm text-muted">
          Nothing to buy yet. Add items here or from the Meal Planner.
        </p>
      ) : (
        <div className="px-3 sm:px-4 xl:px-[22px]">
          {groups.map((group, i) => (
            <div
              key={group.item.id}
              className="animate-fade-in flex min-h-[72px] items-center gap-2 border-t border-line py-3 sm:gap-3 lg:min-h-[87px] xl:gap-4"
              style={enterStagger(i, 40, 8)}
            >
              <IngredientImage name={group.item.name} className="size-9 sm:size-11 xl:size-12" />
              <div className="min-w-0 flex-1 wrap-anywhere">
                <span className="text-sm font-semibold sm:text-[15px]">
                  {group.item.name}
                </span>
                <div className="mt-0.5 text-xs text-muted sm:text-[13px]">
                  {fmtQty(group.total)} {group.item.unit}
                  {group.mealIds.size > 0 && (
                    <>
                      {' '}
                      &middot;{' '}
                      {[...group.mealIds]
                        .map((id) => mealById.get(id) ?? 'Unknown')
                        .join(', ')}
                    </>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
                {group.rows.some((r) => r.mealId === null) && (
                  <button
                    type="button"
                    className={btnIconDanger}
                    title="Remove from list"
                    onClick={() => {
                      const generalQty = group.rows
                        .filter((r) => r.mealId === null)
                        .reduce((sum, r) => sum + r.quantity, 0)
                      if (
                        confirm(
                          `Remove ${group.item.name} (${fmtQty(generalQty)} ${group.item.unit}) from your to-buy list?`,
                        )
                      ) {
                        void onRemove(group)
                      }
                    }}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                      <path d="M18 6 6 18" />
                      <path d="m6 6 12 12" />
                    </svg>
                  </button>
                )}
                <button
                  className="panel-button border border-accent/25 text-accent hover:bg-tint max-sm:px-2 max-sm:text-xs"
                  onClick={() => setOpenItemId(group.item.id)}
                >
                  <Check className="max-sm:hidden" /> I bought this
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {openGroup && (
        <BuyWishlistModal
          item={openGroup.item}
          total={openGroup.total}
          unit={openGroup.item.unit}
          onClose={() => setOpenItemId(null)}
          onConfirm={(fields) => onBuy(openGroup, fields)}
        />
      )}

      {showAdd && (
        <AddToListModal
          onOpenSettings={onOpenSettings}
          onClose={() => setShowAdd(false)}
        />
      )}
    </section>
  )
}

function InventorySection({
  entries,
  allocations,
  meals,
  run,
  onOpenSettings,
}: {
  entries: StockEntry[]
  allocations: Allocation[]
  meals: Meal[]
  run: (fn: () => Promise<void>) => Promise<boolean>
  onOpenSettings: () => void
}) {
  const [sortKey, setSortKey] = useState<SortKey>('expiry')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [removeQty, setRemoveQty] = useState<Record<string, string>>({})
  const [removeErr, setRemoveErr] = useState<Record<string, string>>({})
  const [showAdd, setShowAdd] = useState(false)

  const rows = useMemo(
    () => computeInventory(entries, allocations, meals),
    [entries, allocations, meals],
  )

  const visible = useMemo(() => {
    return [...rows].sort((a, b) => {
      if (sortKey === 'name') return a.name.localeCompare(b.name)
      if (sortKey === 'leftover') return b.leftover - a.leftover
      if (!a.earliestExpiry && !b.earliestExpiry)
        return a.name.localeCompare(b.name)
      if (!a.earliestExpiry) return 1
      if (!b.earliestExpiry) return -1
      return a.earliestExpiry.localeCompare(b.earliestExpiry)
    })
  }, [rows, sortKey])

  const toggle = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <section className="grocery-panel">
      <div className="panel-heading">
        <h3>
          <Package /> Inventory
          <span className="item-count">{rows.length}</span>
        </h3>
        <div className="flex items-center gap-2">
          <label className="relative grid size-9 place-items-center rounded-lg border border-line text-muted hover:bg-soft focus-within:ring-2 focus-within:ring-accent" title={`Sort by ${sortKey}`}>
            <ArrowUpDown size={17} />
            <select
              aria-label="Sort inventory"
              className="absolute inset-0 w-full opacity-0"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
            >
              <option value="name">Sort by name</option>
              <option value="leftover">Sort by leftover</option>
              <option value="expiry">Sort by expiry</option>
            </select>
          </label>
          <button className="panel-button border border-line text-accent hover:bg-tint" onClick={() => setShowAdd(true)}>
            <Plus /> Add stock
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="inventory-table">
          <thead>
            <tr className="border-y border-line bg-soft text-left text-xs text-muted">
              <th>Item</th>
              <th>In Stock<span className="sm:hidden"> (alloc)</span></th>
              <th className="max-sm:hidden">Allocated</th>
              <th className="max-sm:hidden">Leftover</th>
              <th>Expiry</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400 dark:text-slate-500">
                  No groceries in your inventory yet. Choose Add stock to get started.
                </td>
              </tr>
            )}
            {visible.map((row, i) => {
              const key = rowKey(row)
              const isOpen = expanded.has(key)
              return [
                <tr
                  key={key}
                  className="animate-fade-in cursor-pointer border-b border-line last:border-0 hover:bg-soft"
                  style={enterStagger(i, 25, 12)}
                  onClick={() => toggle(key)}
                >
                  <td>
                    <button className="text-left font-semibold" aria-expanded={isOpen}>
                      {row.name}
                    </button>
                  </td>
                  <td>
                    {fmtQty(row.total)} {row.unit}
                    {row.allocated > 0 && (
                      <span className="text-muted sm:hidden"> ({fmtQty(row.allocated)} {row.unit})</span>
                    )}
                  </td>
                  <td className="max-sm:hidden">
                    {row.allocated > 0 ? `${fmtQty(row.allocated)} ${row.unit}` : '—'}
                  </td>
                  <td className="max-sm:hidden">{fmtQty(row.leftover)} {row.unit}</td>
                  <td>
                    <div className="flex items-center justify-between gap-1">
                      <ExpiryBadge date={row.earliestExpiry} compact />
                      <ChevronDown size={14} className={`shrink-0 text-muted ${isOpen ? 'rotate-180' : ''}`} />
                    </div>
                  </td>
                </tr>,
                isOpen ? (
                  <tr key={`${key}-detail`} className="border-b border-line bg-soft/60">
                    <td colSpan={5} className="px-4 py-3">
                      <p className="mb-3 text-xs sm:hidden">
                        Allocated: {fmtQty(row.allocated)} {row.unit} · Leftover: {fmtQty(row.leftover)} {row.unit}
                      </p>
                      <div className="text-xs font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
                        Purchase batches
                      </div>
                      <ul className="mt-2 space-y-1.5">
                        {row.entries.map((e) => (
                          <li
                            key={e.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-sm"
                          >
                            <span className="text-slate-600 dark:text-slate-300">
                              {fmtQty(e.quantity)} {row.unit}
                              <span className="text-slate-400 dark:text-slate-500">
                                {' '}
                                &middot; added{' '}
                                {new Date(e.added_at).toLocaleDateString(undefined, {
                                  day: 'numeric',
                                  month: 'short',
                                })}
                              </span>
                            </span>
                            <span className="flex flex-wrap items-center gap-2">
                              <ExpiryBadge date={e.expiry_date} compact />
                              <input
                                className={`${inputCls} w-20`}
                                type="number"
                                min="0.01"
                                step="any"
                                title="Quantity to remove"
                                value={removeQty[e.id] ?? String(e.quantity)}
                                onChange={(ev) => {
                                  setRemoveQty((prev) => ({
                                    ...prev,
                                    [e.id]: ev.target.value,
                                  }))
                                  setRemoveErr((prev) => ({
                                    ...prev,
                                    [e.id]: '',
                                  }))
                                }}
                              />
                              <button
                                type="button"
                                className={btnIconDanger}
                                title="Remove quantity"
                                aria-label="Remove quantity"
                                onClick={(ev) => {
                                  ev.stopPropagation()
                                  const q = Number(removeQty[e.id] ?? e.quantity)
                                  if (!(q > 0)) {
                                    setRemoveErr((prev) => ({
                                      ...prev,
                                      [e.id]: 'Enter a quantity above 0.',
                                    }))
                                    return
                                  }
                                  if (q > e.quantity) {
                                    setRemoveErr((prev) => ({
                                      ...prev,
                                      [e.id]: `Only ${fmtQty(e.quantity)} ${row.unit} available in this batch.`,
                                    }))
                                    return
                                  }
                                  const full = q >= e.quantity
                                  const ok = confirm(
                                    full
                                      ? `Remove this batch (${fmtQty(e.quantity)} ${row.unit}${e.expiry_date ? `, expires ${formatDate(e.expiry_date)}` : ''})? Do this if it was used up or went bad.`
                                      : `Remove ${fmtQty(q)} ${row.unit} from this batch${e.expiry_date ? ` (expires ${formatDate(e.expiry_date)})` : ''}?`,
                                  )
                                  if (ok) void run(() => api.removeStock(e.id, q))
                                }}
                              >
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                                  <path d="M3 6h18" />
                                  <path d="M19 6l-1.5 14.1A2 2 0 0 1 15.5 22h-7a2 2 0 0 1-2-1.9L5 6" />
                                  <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                  <path d="M10 11v6" />
                                  <path d="M14 11v6" />
                                </svg>
                              </button>
                            </span>
                            {removeErr[e.id] && (
                              <p className="w-full text-xs text-red-600 dark:text-red-400">
                                {removeErr[e.id]}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ) : null,
              ]
            })}
          </tbody>
        </table>
      </div>
      {rows.length > 0 && (
        <div className="flex justify-end border-t border-line px-3 py-1">
          <button
            className={`${btnIconDanger} flex items-center gap-1.5 text-xs`}
            onClick={() => {
              if (confirm('Clear all inventory? This permanently deletes your entire stock.')) {
                void run(() => api.clearInventory())
              }
            }}
          >
            <Trash2 size={14} /> Clear all inventory
          </button>
        </div>
      )}

      {showAdd && (
        <AddStockModal
          onOpenSettings={onOpenSettings}
          onClose={() => setShowAdd(false)}
        />
      )}
    </section>
  )
}

function PurchaseHistorySection({
  history,
  run,
}: {
  history: PurchaseHistory
  run: (fn: () => Promise<void>) => Promise<boolean>
}) {
  const { rows, phase, loadingMore, hasMore, error } = history
  const groups = useMemo(() => {
    const map = new Map<string, Purchase[]>()
    for (const p of rows) {
      const key = formatDateTime(p.purchased_at)
      const list = map.get(key)
      if (list) list.push(p)
      else map.set(key, [p])
    }
    return [...map.entries()]
  }, [rows])

  return (
    <details
      className="grocery-panel group/history"
      onToggle={(e) => {
        if (e.currentTarget.open) history.start()
      }}
    >
      <summary className="panel-heading list-none [&::-webkit-details-marker]:hidden">
        <h3><History /> Purchase History</h3>
        <ChevronDown size={18} className="text-muted group-open/history:rotate-180" />
      </summary>
      <div className="flex items-center justify-between gap-3 border-t border-line px-4 pt-2">
        <p className="text-sm text-muted">Purchases from your To-Buy List</p>
        <div className="flex items-center gap-2">
        <button
          type="button"
          className={btnIconDanger}
          title="Clear all purchase history"
          onClick={() => {
            if (
              confirm(
                'Clear all purchase history? This permanently deletes your purchase log.',
              )
            ) {
              void (async () => {
                const ok = await run(() => api.clearPurchases())
                if (ok) history.reload()
              })()
            }
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
            <path d="M3 6h18" />
            <path d="M19 6l-1.5 14.1A2 2 0 0 1 15.5 22h-7a2 2 0 0 1 2-1.9L5 6" />
            <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            <path d="M10 11v6" />
            <path d="M14 11v6" />
          </svg>
        </button>
        </div>
      </div>
      <div
        className="max-h-[26rem] space-y-4 overflow-y-auto p-4"
        onScroll={(e) => {
          const el = e.currentTarget
          if (
            hasMore &&
            !loadingMore &&
            el.scrollHeight - el.scrollTop - el.clientHeight < 240
          ) {
            history.loadMore()
          }
        }}
      >
        {phase === 'loading' && (
          <p className="p-2 text-sm text-slate-400 dark:text-slate-500">
            Loading purchase history…
          </p>
        )}
        {phase === 'error' && (
          <p className="rounded-xl border border-dashed border-line p-4 text-sm text-red-500">
            Couldn't load purchase history{error ? `: ${error}` : ''}. Close
            and reopen the panel to try again.
          </p>
        )}
        {phase === 'ready' && groups.length === 0 && (
          <p className="rounded-xl border border-dashed border-line p-4 text-sm text-slate-400 dark:text-slate-500">
            No purchases logged yet.
          </p>
        )}
        {groups.map(([day, list], i) => {
          const subtotal = list.reduce(
            (sum, p) => sum + (p.cost ?? 0),
            0,
          )
          return (
            <div
              key={day}
              className="animate-fade-up rounded-xl border border-line bg-page p-3"
              style={enterStagger(5 + i, 45, 8)}
            >
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{day}</span>
                <span className="text-xs text-slate-400 dark:text-slate-500">
                  {list.length} item{list.length === 1 ? '' : 's'}
                  {subtotal > 0 && (
                    <>
                      {' '}
                      &middot; <span className="text-slate-500 dark:text-slate-400">{fmtCost(subtotal)}</span>
                    </>
                  )}
                </span>
              </div>
              <ul className="mt-2 space-y-1.5">
                {list.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="text-slate-700 dark:text-slate-200">
                      {p.item_name}
                      <span className="text-slate-400 dark:text-slate-500">
                        {' '}
                        &middot; {fmtQty(p.quantity)} {p.unit}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      {p.cost != null && (
                        <span className="text-slate-600 dark:text-slate-300">{fmtCost(p.cost)}</span>
                      )}
                      <ExpiryBadge date={p.expiry_date} compact />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
        {phase === 'ready' && loadingMore && (
          <p className="p-1 text-center text-sm text-slate-400 dark:text-slate-500">
            Loading older purchases…
          </p>
        )}
        {phase === 'ready' && !loadingMore && error && (
          <p className="p-1 text-center text-sm text-red-500">
            Couldn't load older purchases: {error}
          </p>
        )}
        {phase === 'ready' && !hasMore && rows.length > 0 && (
          <p className="p-1 text-center text-xs text-slate-400 dark:text-slate-500">
            Start of purchase history
          </p>
        )}
      </div>
    </details>
  )
}
