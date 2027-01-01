import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Library,
  Pencil,
  Plus,
  ShoppingCart,
  ShoppingCartPlus,
  SprayCan,
} from 'lucide-react'
import { btnPrimary, enterStagger } from './ui'
import { InfoTooltip } from './InfoTooltip'
import PhotoViewer from './PhotoViewer'
import { SupplyItemDialog } from './SupplyItemDialog'
import { useAppData } from '../hooks/useAppData'
import * as api from '../lib/api'
import type { Supply, SupplyCategory } from '../lib/types'

// The Supplies tab has two distinct sections: the Shopping list, and below
// it the Supplies catalogue, which contains all the configured categories.
// Each catalogue row carries one control: an icon-only "add to shopping
// list" button on the right. Tapping it marks the item as needed; while the
// item is on the list the button sits greyed out and disabled. Tapping the
// row itself does nothing. Items on the list collect into the shopping list:
// a list (not chips) where each row expands to show the item's details, with
// a "bought" button that takes the item off the list again. Categories
// themselves are configured in Settings (gear icon).
// Items can be reordered within their category: the category header's
// reorder toggle swaps the rows' controls for up/down chevrons until Done.
// Adding and editing supplies happens through one dialog (SupplyItemDialog):
// the Catalogue's "Add item" button opens it empty, and the pencil icon on
// each item's row opens it pre-filled for that item. Each item can carry
// optional reference details: a thumbnail the user uploads himself, the
// exact brand item, and a link to an online listing. Both tables start
// empty — the user creates every category and item himself.

function Thumb({
  item,
  sizeCls,
  iconSize,
  onView,
}: {
  item: Supply
  sizeCls: string
  iconSize: number
  onView?: () => void
}) {
  if (item.photo_path) {
    const img = (
      <img
        src={api.supplyPhotoUrl(item.photo_path)}
        alt=""
        className={`${sizeCls} shrink-0 rounded-lg border border-line object-cover`}
      />
    )
    if (!onView) return img
    return (
      <button
        type="button"
        className="shrink-0 rounded-lg"
        title={`View the photo for ${item.name}`}
        aria-label={`View the photo for ${item.name}`}
        onClick={onView}
      >
        {img}
      </button>
    )
  }
  return (
    <span
      className={`${sizeCls} grid shrink-0 place-items-center rounded-lg border border-dashed border-line bg-soft text-slate-300 dark:text-slate-600`}
      aria-hidden="true"
    >
      <SprayCan size={iconSize} />
    </span>
  )
}

function AddToListButton({ item }: { item: Supply }) {
  const { run } = useAppData()
  if (item.need) {
    return (
      <button
        type="button"
        disabled
        aria-label={`${item.name} is already on the shopping list`}
        title="Already on the shopping list"
        className="grid size-8 shrink-0 cursor-default place-items-center rounded-lg text-slate-300 dark:text-slate-600"
      >
        <ShoppingCartPlus size={18} aria-hidden="true" />
      </button>
    )
  }
  return (
    <button
      type="button"
      aria-label={`Add ${item.name} to the shopping list`}
      title="Add to the shopping list"
      onClick={() => void run(() => api.updateSupply(item.id, { need: true }))}
      className="grid size-8 shrink-0 place-items-center rounded-lg text-emerald-600 hover:bg-soft hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300"
    >
      <ShoppingCartPlus size={18} aria-hidden="true" />
    </button>
  )
}

export function SuppliesView() {
  const { supplyCategories, supplies } = useAppData()
  // The supply dialog: null = closed, { item: null } = add mode,
  // { item } = editing that item.
  const [itemDialog, setItemDialog] = useState<{ item: Supply | null } | null>(
    null,
  )
  // Catalogue categories are collapsible and start collapsed (Yancong,
  // 2026-12-22): the catalogue reads as a compact index until a category
  // is opened.
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set())

  const toggleExpanded = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const handleItemSaved = (categoryId: string) => {
    setExpandedIds((prev) => new Set(prev).add(categoryId))
    setItemDialog(null)
  }

  const shoppingList = useMemo(() => supplies.filter((i) => i.need), [supplies])
  const groups = useMemo(
    () =>
      supplyCategories.map((cat) => ({
        category: cat,
        list: supplies.filter((i) => i.category_id === cat.id),
      })),
    [supplyCategories, supplies],
  )

  return (
    <div className="space-y-4">
      <section className="grocery-panel">
        <div className="panel-heading">
          <h3>
            <ShoppingCart /> Shopping list
            <InfoTooltip text="Tap an item to see its details. Tap the tick button once you've bought it — it leaves the list, and its cart button in the catalogue below becomes active again." />
          </h3>
          <span className="text-sm text-muted">
            {shoppingList.length} item{shoppingList.length === 1 ? '' : 's'} to buy
          </span>
        </div>
        <div className="p-4">
          {shoppingList.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line p-4 text-sm text-slate-400 dark:text-slate-500">
              Nothing to buy. Tap the cart button on an item below when you run out.
            </p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {shoppingList.map((i) => (
                <ShoppingRow key={i.id} item={i} />
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="grocery-panel">
        <div className="panel-heading">
          <h3>
            <Library /> Catalogue
            <InfoTooltip text="Categories are managed in Settings (the gear icon at the top). Add supplies with the Add item button; edit one with the pencil icon on its row. Tap the cart button on an item when you run out of it — it joins the shopping list." />
          </h3>
          {groups.length > 0 && (
            <button
              type="button"
              className={`${btnPrimary} flex items-center gap-1.5 px-3 py-1.5 text-xs`}
              onClick={() => setItemDialog({ item: null })}
            >
              <Plus size={14} aria-hidden="true" /> Add item
            </button>
          )}
        </div>
        {groups.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-slate-400 dark:text-slate-500">
            No categories yet. Add your first category in Settings (the gear icon at the top),
            then add supplies here with the Add item button.
          </p>
        ) : (
          <div>
            {groups.map((group, gi) => (
              <CategoryGroup
                key={group.category.id}
                category={group.category}
                groupIndex={gi}
                first={gi === 0}
                expanded={expandedIds.has(group.category.id)}
                onToggleExpand={() => toggleExpanded(group.category.id)}
                onEdit={(item) => setItemDialog({ item })}
              />
            ))}
          </div>
        )}
      </section>
      {itemDialog && (
        <SupplyItemDialog
          item={itemDialog.item}
          onClose={() => setItemDialog(null)}
          onSaved={handleItemSaved}
        />
      )}
    </div>
  )
}

function ShoppingRow({ item }: { item: Supply }) {
  const { supplyCategories, run } = useAppData()
  const [open, setOpen] = useState(false)
  const category = supplyCategories.find((c) => c.id === item.category_id)

  return (
    <li className="bg-page">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <Thumb item={item} sizeCls="size-10" iconSize={17} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{item.name}</span>
            {item.brand && <span className="block truncate text-xs text-muted">{item.brand}</span>}
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
        <button
          type="button"
          className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900/50 dark:text-emerald-300 dark:hover:bg-emerald-900"
          title={`Mark ${item.name} as bought`}
          aria-label={`Mark ${item.name} as bought`}
          onClick={() => void run(() => api.updateSupply(item.id, { need: false }))}
        >
          <Check size={17} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="flex gap-3 px-3 pb-3">
          <Thumb item={item} sizeCls="size-20" iconSize={30} />
          <div className="min-w-0 flex-1 space-y-1 text-sm">
            {item.brand ? (
              <p>
                <span className="text-muted">Exact item: </span>
                {item.brand}
              </p>
            ) : (
              <p className="text-muted">No exact brand item set.</p>
            )}
            {category && (
              <p>
                <span className="text-muted">Category: </span>
                {category.name}
              </p>
            )}
            {item.link && (
              <a
                href={item.link}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline dark:text-emerald-300"
              >
                <ExternalLink size={13} aria-hidden="true" /> Open listing
              </a>
            )}
          </div>
        </div>
      )}
    </li>
  )
}

function CategoryGroup({
  category,
  groupIndex,
  first,
  expanded,
  onToggleExpand,
  onEdit,
}: {
  category: SupplyCategory
  groupIndex: number
  first: boolean
  expanded: boolean
  onToggleExpand: () => void
  onEdit: (item: Supply) => void
}) {
  const { supplies, run } = useAppData()
  // Tapping a catalogue thumbnail opens the shared full-screen photo
  // viewer, same as meal and recipe photos.
  const [viewerPhoto, setViewerPhoto] = useState<{ src: string; alt: string } | null>(null)
  const list = supplies.filter((i) => i.category_id === category.id)
  // Reorder mode (Yancong, 2027-01-01): a toggle in the category header
  // swaps each row's normal controls for up/down chevrons; Done (or
  // collapsing the category) leaves the mode. Each move rewrites the
  // category's sort_order wholesale via api.reorderSupplies.
  const [reordering, setReordering] = useState(false)
  useEffect(() => {
    if (!expanded) setReordering(false)
  }, [expanded])

  const moveItem = (index: number, dir: -1 | 1) => {
    const target = index + dir
    if (target < 0 || target >= list.length) return
    const ids = list.map((i) => i.id)
    const [moved] = ids.splice(index, 1)
    ids.splice(target, 0, moved)
    void run(() => api.reorderSupplies(ids))
  }

  return (
    <section className={first ? '' : 'border-t border-line'}>
      <div className="flex items-center justify-between gap-2 bg-soft/60 px-4 py-2.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-expanded={expanded}
          onClick={onToggleExpand}
        >
          <ChevronDown
            size={15}
            aria-hidden="true"
            className={`shrink-0 text-slate-400 transition-transform ${expanded ? '' : '-rotate-90'}`}
          />
          <SprayCan size={16} className="shrink-0 text-accent" aria-hidden="true" />
          <h4 className="truncate text-[15px] font-bold tracking-tight">{category.name}</h4>
        </button>
        {reordering ? (
          <button
            type="button"
            className="flex shrink-0 items-center gap-1 rounded-lg bg-soft px-2 py-1 text-xs font-semibold text-slate-600 hover:text-slate-800 dark:text-slate-300 dark:hover:text-slate-100"
            title="Finish reordering"
            aria-label={`Finish reordering ${category.name}`}
            onClick={() => setReordering(false)}
          >
            <Check size={13} aria-hidden="true" />
            Done
          </button>
        ) : (
          list.length >= 2 && (
            <button
              type="button"
              className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-soft hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
              title={`Reorder items in ${category.name}`}
              aria-label={`Reorder items in ${category.name}`}
              onClick={() => {
                if (!expanded) onToggleExpand()
                setReordering(true)
              }}
            >
              <ArrowUpDown size={15} aria-hidden="true" />
            </button>
          )
        )}
      </div>

      {expanded && (
        <>
      {list.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-400 dark:text-slate-500">
          No items in this category yet.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((item, i) => (
            <li
              key={item.id}
              className={
                reordering
                  ? 'flex items-center gap-3 px-4 py-3'
                  : 'animate-fade-in flex items-center gap-3 px-4 py-3'
              }
              style={reordering ? undefined : enterStagger(groupIndex * 4 + i, 25, 12)}
            >
              <Thumb
                item={item}
                sizeCls="size-10"
                iconSize={17}
                onView={
                  !reordering && item.photo_path
                    ? () =>
                        setViewerPhoto({
                          src: api.supplyPhotoUrl(item.photo_path!),
                          alt: item.name,
                        })
                    : undefined
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.name}</span>
                {item.brand && (
                  <span className="line-clamp-2 text-xs text-muted">{item.brand}</span>
                )}
              </span>
              {reordering ? (
                <span className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={i === 0}
                    className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-soft hover:text-slate-700 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent dark:text-slate-400 dark:hover:text-slate-200 dark:disabled:text-slate-600"
                    title={`Move ${item.name} up`}
                    aria-label={`Move ${item.name} up`}
                    onClick={() => moveItem(i, -1)}
                  >
                    <ChevronUp size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={i === list.length - 1}
                    className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-soft hover:text-slate-700 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent dark:text-slate-400 dark:hover:text-slate-200 dark:disabled:text-slate-600"
                    title={`Move ${item.name} down`}
                    aria-label={`Move ${item.name} down`}
                    onClick={() => moveItem(i, 1)}
                  >
                    <ChevronDown size={16} aria-hidden="true" />
                  </button>
                </span>
              ) : (
                <>
                  {item.link && (
                    <a
                      href={item.link}
                      target="_blank"
                      rel="noreferrer"
                      className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-soft hover:text-emerald-700 dark:text-slate-500 dark:hover:text-emerald-300"
                      title={`Open the online listing for ${item.name}`}
                      aria-label={`Open the online listing for ${item.name}`}
                    >
                      <ExternalLink size={15} aria-hidden="true" />
                    </a>
                  )}
                  <button
                    type="button"
                    className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-soft hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                    title={`Edit ${item.name}`}
                    aria-label={`Edit ${item.name}`}
                    onClick={() => onEdit(item)}
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                  <AddToListButton item={item} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
        </>
      )}
      {viewerPhoto && (
        <PhotoViewer
          src={viewerPhoto.src}
          alt={viewerPhoto.alt}
          onClose={() => setViewerPhoto(null)}
        />
      )}
    </section>
  )
}
