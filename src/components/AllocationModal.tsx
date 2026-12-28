import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '../lib/api'
import { computeInventory, rowKey, sortByExpiryThenName } from '../lib/inventory'
import { fmtQty, isSavedToRecipes } from '../lib/utils'
import { type Meal } from '../lib/types'
import { useAppData } from '../hooks/useAppData'
import { ItemCombobox } from './ItemCombobox'
import { InfoTooltip } from './InfoTooltip'
import { TimePicker } from './TimePicker'
import { UnitSelect } from './UnitSelect'
import PhotoViewer from './PhotoViewer'
import { btnIconDanger, btnPrimary, btnSecondary, inputCls } from './ui'

// Deleting a photo only ever reclaims space, so a failed delete must not undo
// or contradict a database write that already succeeded. Anything left behind
// is picked up by Settings → "Clean up orphaned photos".
async function removePhotoQuietly(path: string): Promise<void> {
  try {
    await api.deleteMealPhoto(path)
  } catch {
    // best-effort; the sweep is the backstop
  }
}

export function AllocationModal({
  meal,
  onRename,
  onClose,
}: {
  meal: Meal
  onRename: (name: string) => Promise<boolean>
  onClose: () => void
}) {
  const { entries, allocations, meals, wishlist, untracked, allowedItems, units, recipes, run } = useAppData()
  const [selectedKey, setSelectedKey] = useState('')
  const [qty, setQty] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [wlSelectedId, setWlSelectedId] = useState('')
  const [wlQty, setWlQty] = useState('')
  const [wlError, setWlError] = useState<string | null>(null)
  const [unName, setUnName] = useState('')
  const [unUnit, setUnUnit] = useState<string>('')
  const [unQty, setUnQty] = useState('')
  const [unError, setUnError] = useState<string | null>(null)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const renameCancelledRef = useRef(false)
  const renameBusyRef = useRef(false)
  const [savingRecipe, setSavingRecipe] = useState(false)
  const savingRecipeRef = useRef(false)
  const [timeDraft, setTimeDraft] = useState(meal.meal_time ?? '')
  const [peopleDraft, setPeopleDraft] = useState(
    meal.people != null ? String(meal.people) : '',
  )
  const [urlDraft, setUrlDraft] = useState(meal.recipe_url ?? '')
  const [remarksDraft, setRemarksDraft] = useState(meal.remarks ?? '')
  const [uploading, setUploading] = useState(false)
  const cameraInputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [showWishlistForm, setShowWishlistForm] = useState(false)
  const [showAllocationForm, setShowAllocationForm] = useState(false)
  const [showUntrackedForm, setShowUntrackedForm] = useState(false)
  const [viewerOpen, setViewerOpen] = useState(false)

  useEffect(() => {
    if (!unUnit && units.length > 0) setUnUnit(units[0].name)
  }, [units, unUnit])

  const inventory = useMemo(
    () => sortByExpiryThenName(computeInventory(entries, allocations, meals)),
    [entries, allocations, meals],
  )

  const mealAllocations = allocations.filter((a) => a.meal_id === meal.id)
  const mealWishlist = wishlist.filter((w) => w.meal_id === meal.id)
  const mealUntracked = untracked.filter((u) => u.meal_id === meal.id)

  const options = inventory.filter(
    (r) =>
      r.leftover > 0 ||
      mealAllocations.some((a) => a.item_id === r.itemId && a.unit === r.unit),
  )

  const wlOptions = useMemo(
    () => [...allowedItems].sort((a, b) => a.name.localeCompare(b.name)),
    [allowedItems],
  )

  const add = async () => {
    const row = inventory.find((r) => rowKey(r) === selectedKey)
    const q = Number(qty)
    if (!row || !(q > 0)) {
      setError('Choose an item and enter a quantity above 0.')
      return
    }
    const existing = mealAllocations.find(
      (a) => a.item_id === row.itemId && a.unit === row.unit,
    )
    const available = row.leftover + (existing?.quantity ?? 0)
    if (q > available) {
      setError(`Only ${fmtQty(available)} ${row.unit} available for this meal.`)
      return
    }
    const ok = await run(() =>
      api.upsertAllocation(meal.id, row.itemId, row.unit, q),
    )
    if (ok) {
      setQty('')
      setError(null)
    }
  }

  const addWishlist = async () => {
    const item = allowedItems.find((i) => i.id === wlSelectedId)
    const q = Number(wlQty)
    if (!item || !(q > 0)) {
      setWlError('Choose an item and enter a quantity above 0.')
      return
    }
    const ok = await run(() =>
      api.upsertWishlistAllocation(meal.id, item.id, item.unit, q),
    )
    if (ok) {
      setWlQty('')
      setWlError(null)
    }
  }

  const addUntracked = async () => {
    const name = unName.trim()
    const q = Number(unQty)
    if (!name || !(q > 0)) {
      setUnError('Enter an ingredient name and a quantity above 0.')
      return
    }
    if (!unUnit) {
      setUnError('Pick a unit — add one in Settings.')
      return
    }
    const ok = await run(() =>
      api.upsertUntrackedIngredient(meal.id, name, unUnit, q),
    )
    if (ok) {
      setUnName('')
      setUnQty('')
      setUnUnit(units[0]?.name ?? '')
      setUnError(null)
    }
  }

  const startRename = () => {
    renameCancelledRef.current = false
    setNameDraft(meal.name)
    setEditingName(true)
  }

  const cancelRename = () => {
    // Flag it rather than only closing the field: removing a focused input
    // can still deliver a blur, and that blur must not commit the edit that
    // was just cancelled.
    renameCancelledRef.current = true
    setEditingName(false)
  }

  const submitRename = async () => {
    if (renameCancelledRef.current) {
      renameCancelledRef.current = false
      setEditingName(false)
      return
    }
    if (renameBusyRef.current) return
    const name = nameDraft.trim()
    if (!name || name === meal.name) {
      setEditingName(false)
      return
    }
    renameBusyRef.current = true
    try {
      const ok = await onRename(name)
      if (ok) setEditingName(false)
    } finally {
      renameBusyRef.current = false
    }
  }

  const alreadySaved = isSavedToRecipes(meal.name, recipes)

  const snapshotToRecipe = async () => {
    if (savingRecipeRef.current) return
    savingRecipeRef.current = true
    setSavingRecipe(true)
    await run(async () => {
      await api.saveMealToRecipe(meal)
    })
    savingRecipeRef.current = false
    setSavingRecipe(false)
  }

  const changeTime = (v: string | null) => {
    setTimeDraft(v ?? '')
    if (v === (meal.meal_time ?? null)) return
    void run(() => api.updateMeal(meal.id, { mealTime: v ?? null }))
  }

  const savePeople = async () => {
    const p = Number(peopleDraft)
    const next =
      peopleDraft.trim() !== '' && Number.isFinite(p) && p >= 1
        ? Math.floor(p)
        : null
    if (next === meal.people) return
    await run(() => api.updateMeal(meal.id, { people: next }))
  }

  const saveRecipeUrl = async () => {
    const next = urlDraft.trim() !== '' ? urlDraft.trim() : null
    if (next === (meal.recipe_url ?? null)) return
    await run(() => api.updateMeal(meal.id, { recipeUrl: next }))
  }

  const saveRemarks = async () => {
    const next = remarksDraft.trim() !== '' ? remarksDraft.trim() : null
    if (next === (meal.remarks ?? null)) return
    await run(() => api.updateMeal(meal.id, { remarks: next }))
  }

  const handlePhotoFile = async (file: File | undefined) => {
    if (!file || uploading) return
    setUploading(true)
    try {
      const path = await api.uploadPhoto(meal.id, file)
      const oldPath = meal.photo_path
      // Commit the path to the row first: while the meal points at the new
      // photo, losing the old one to a failed delete is only a storage
      // orphan, whereas losing the new one would break the meal.
      const saved = await run(() => api.updateMeal(meal.id, { photoPath: path }))
      if (!saved) {
        // Nothing references this upload, so it is unreachable already.
        await removePhotoQuietly(path)
        return
      }
      if (oldPath && oldPath !== path) await removePhotoQuietly(oldPath)
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Photo upload failed')
    } finally {
      setUploading(false)
    }
  }

  const removePhoto = async () => {
    const path = meal.photo_path
    if (!path) return
    await run(async () => {
      await api.updateMeal(meal.id, { photoPath: null })
      await api.deleteMealPhoto(path)
    })
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-page p-6 shadow-xl dark:border dark:border-line"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div className="min-w-0 flex-1">
            {editingName ? (
              <input
                autoFocus
                className={`${inputCls} w-full px-2 py-1 text-lg font-semibold`}
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={() => void submitRename()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitRename()
                  if (e.key === 'Escape') cancelRename()
                }}
              />
            ) : (
              <div className="flex items-center gap-1.5">
                <h3
                  className="-mx-1 min-w-0 cursor-text truncate rounded px-1 text-lg font-semibold text-slate-900 hover:bg-soft dark:text-slate-100"
                  onClick={startRename}
                  title="Click to rename"
                >
                  {meal.name}
                </h3>
                <InfoTooltip
                  text={
                    meal.cooked
                      ? 'Cooked — these groceries were consumed.'
                      : 'Allocate groceries from your inventory, add what you still need to buy, or note other untracked ingredients.'
                  }
                />
                <button
                  className={
                    alreadySaved
                      ? 'shrink-0 cursor-default rounded px-1 py-0.5 text-sm text-emerald-600 dark:text-emerald-400'
                      : 'shrink-0 rounded px-1 py-0.5 text-sm text-slate-400 hover:bg-soft hover:text-emerald-600 disabled:opacity-50 dark:hover:text-emerald-400'
                  }
                  disabled={savingRecipe || alreadySaved}
                  onClick={() => void snapshotToRecipe()}
                  title={
                    alreadySaved
                      ? 'Already saved in Recipes'
                      : 'Save to Recipes (reusable, without time and headcount)'
                  }
                  aria-label={alreadySaved ? 'Already saved in Recipes' : 'Save to Recipes'}
                >
                  <svg viewBox="0 0 24 24" fill={alreadySaved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                  </svg>
                </button>
                {alreadySaved && (
                  <span className="shrink-0 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                    Saved
                  </span>
                )}
              </div>
            )}
          </div>
          <button
            className="rounded-lg px-2 py-1 text-slate-400 hover:bg-soft hover:text-slate-600 dark:hover:text-slate-300"
            onClick={onClose}
          >
            &#x2715;
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span>Time</span>
            <TimePicker
              value={timeDraft || null}
              onChange={changeTime}
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <span>People</span>
            <input
              type="number"
              min={1}
              placeholder="&mdash;"
              aria-label="Number of people eating"
              className={`${inputCls} w-16 px-1.5 py-1 text-xs`}
              value={peopleDraft}
              onChange={(e) => setPeopleDraft(e.target.value)}
              onBlur={() => void savePeople()}
            />
          </label>
        </div>

        <section className="mt-5">
          <div className="flex items-center">
            <h4 className="text-xs font-bold uppercase tracking-wide text-sky-700 dark:text-sky-400">
              Recipe
            </h4>
            <InfoTooltip text="Optional extras for this meal: a link to the recipe, a photo of it (camera or upload), and free-form remarks." />
          </div>
          <div className="mt-2 space-y-3 rounded-xl bg-soft p-3">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span>Recipe link</span>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="url"
                  inputMode="url"
                  placeholder="https://…"
                  aria-label="Recipe URL"
                  className={`${inputCls} min-w-0 flex-1 px-2 py-1.5 text-sm`}
                  value={urlDraft}
                  onChange={(e) => setUrlDraft(e.target.value)}
                  onBlur={() => void saveRecipeUrl()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  }}
                />
                {meal.recipe_url && (
                  <a
                    href={meal.recipe_url}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 text-sm font-medium text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    Open &#x2197;
                  </a>
                )}
              </div>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span>Photo</span>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {meal.photo_path && (
                  <button
                    type="button"
                    title="View full size"
                    onClick={() => setViewerOpen(true)}
                    className="cursor-zoom-in"
                  >
                    <img
                      src={api.mealPhotoUrl(meal.photo_path)}
                      alt={`Recipe photo for ${meal.name}`}
                      className="h-16 w-16 rounded-lg border border-line object-cover"
                    />
                  </button>
                )}
                <button
                  type="button"
                  className={`${btnPrimary} px-3 py-1.5 text-xs`}
                  disabled={uploading}
                  onClick={() => cameraInputRef.current?.click()}
                >
                  Take photo
                </button>
                <button
                  type="button"
                  className={`${btnSecondary} px-3 py-1.5 text-xs`}
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Upload
                </button>
                {meal.photo_path && (
                  <button
                    type="button"
                    className={btnIconDanger}
                    disabled={uploading}
                    title="Remove photo"
                    aria-label="Remove photo"
                    onClick={() => void removePhoto()}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M19 6l-1.5 14.1A2 2 0 0 1 15.5 22h-7a2 2 0 0 1-2-1.9L5 6" />
                      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      <path d="M10 11v6" />
                      <path d="M14 11v6" />
                    </svg>
                  </button>
                )}
                {uploading && (
                  <span className="text-sm text-slate-400 dark:text-slate-500">Uploading…</span>
                )}
              </div>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handlePhotoFile(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handlePhotoFile(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <span>Remarks</span>
              <textarea
                rows={2}
                placeholder="Anything worth remembering about this meal…"
                aria-label="Remarks"
                className={`${inputCls} mt-1 w-full resize-y px-2 py-1.5 text-sm`}
                value={remarksDraft}
                onChange={(e) => setRemarksDraft(e.target.value)}
                onBlur={() => void saveRemarks()}
              />
            </div>
          </div>
        </section>

        <section className="mt-5">
          <div className="flex items-center">
          <h4 className="text-xs font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
            To-Buy List
          </h4>
          <InfoTooltip text="Groceries to buy for this meal — buy them in Groceries to stock your inventory. A meal can only be cooked once its to-buy list is fully bought." />
          {!meal.cooked && (
            <button
              type="button"
              aria-label="Add to to-buy list"
              title={showWishlistForm ? 'Hide form' : 'Add to to-buy list'}
              onClick={() => setShowWishlistForm((v) => !v)}
              className="ml-auto rounded-lg p-1 text-slate-400 hover:bg-soft hover:text-emerald-600 dark:hover:text-emerald-400"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                <path d="M12 5v14" />
                <path d="M5 12h14" />
              </svg>
            </button>
          )}
          </div>
          <ul className="mt-2 space-y-2">
            {mealWishlist.length === 0 && (
              <li className="rounded-lg border border-dashed border-line px-3 py-3 text-center text-sm text-slate-400 dark:text-slate-500">
                Nothing on the to-buy list yet.
              </li>
            )}
            {mealWishlist.map((w) => (
              <li
                key={w.id}
                className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-2 text-sm dark:border-amber-900 dark:bg-amber-950/30"
              >
                <span className="font-medium text-slate-800 dark:text-slate-100">
                  {w.allowed_items?.name ?? 'Unknown'}
                  <span className="font-normal text-slate-400 dark:text-slate-500">
                    {' '}
                    &middot; {fmtQty(w.quantity)} {w.unit}
                  </span>
                </span>
                {!meal.cooked && (
                  <button
                    type="button"
                    className={btnIconDanger}
                    title={`Remove ${w.allowed_items?.name ?? 'item'} from to-buy list`}
                    aria-label={`Remove ${w.allowed_items?.name ?? 'item'} from to-buy list`}
                    onClick={() => void run(() => api.deleteWishlistAllocation(w.id))}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M19 6l-1.5 14.1A2 2 0 0 1 15.5 22h-7a2 2 0 0 1-2-1.9L5 6" />
                      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      <path d="M10 11v6" />
                      <path d="M14 11v6" />
                    </svg>
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!meal.cooked && showWishlistForm && (
            <div className="mt-2 rounded-xl bg-soft p-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-[180px] flex-1">
                  <ItemCombobox
                    options={wlOptions}
                    value={wlSelectedId}
                    onChange={(id) => {
                      setWlSelectedId(id)
                      setWlError(null)
                    }}
                    placeholder="Choose a grocery…"
                  />
                </div>
                <input
                  className={`${inputCls} w-24`}
                  type="number"
                  min="0.01"
                  step="any"
                  placeholder="Qty"
                  value={wlQty}
                  onChange={(e) => {
                    setWlQty(e.target.value)
                    setWlError(null)
                  }}
                />
                <button className={btnPrimary} onClick={() => void addWishlist()}>
                  Add to To-Buy List
                </button>
              </div>
              {wlError && (
                <p className="mt-2 text-sm text-red-600 dark:text-red-400">{wlError}</p>
              )}
              {wlOptions.length === 0 && mealWishlist.length === 0 && (
                <p className="mt-2 text-sm text-slate-400 dark:text-slate-500">
                  No groceries configured yet. Add the items you want to buy in{' '}
                  <em>Settings</em>.
                </p>
              )}
            </div>
          )}
        </section>

        <section className="mt-5">
          <div className="flex items-center">
          <h4 className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
            From inventory
          </h4>
          <InfoTooltip text="Groceries already in stock, reserved for this meal." />
          {!meal.cooked && (
            <button
              type="button"
              aria-label="Allocate from inventory"
              title={showAllocationForm ? 'Hide form' : 'Allocate from inventory'}
              onClick={() => setShowAllocationForm((v) => !v)}
              className="ml-auto rounded-lg p-1 text-slate-400 hover:bg-soft hover:text-emerald-600 dark:hover:text-emerald-400"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                <path d="M12 5v14" />
                <path d="M5 12h14" />
              </svg>
            </button>
          )}
          </div>
          <ul className="mt-2 space-y-2">
            {mealAllocations.length === 0 && (
              <li className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-sm text-slate-400 dark:text-slate-500">
                No groceries allocated from inventory yet.
              </li>
            )}
            {mealAllocations.map((a) => (
              <li
                key={a.id}
                className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm"
              >
                <span className="font-medium text-slate-800 dark:text-slate-100">
                  {a.items?.name ?? 'Unknown'}
                  <span className="font-normal text-slate-400 dark:text-slate-500">
                    {' '}
                    &middot; {fmtQty(a.quantity)} {a.unit}
                  </span>
                </span>
                {!meal.cooked && (
                  <button
                    type="button"
                    className={btnIconDanger}
                    title={`Remove ${a.items?.name ?? 'item'} from inventory`}
                    aria-label={`Remove ${a.items?.name ?? 'item'} from inventory`}
                    onClick={() => void run(() => api.deleteAllocation(a.id))}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M19 6l-1.5 14.1A2 2 0 0 1 15.5 22h-7a2 2 0 0 1-2-1.9L5 6" />
                      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      <path d="M10 11v6" />
                      <path d="M14 11v6" />
                    </svg>
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!meal.cooked && showAllocationForm && (
            <div className="mt-2 rounded-xl bg-soft p-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className={`${inputCls} min-w-[180px] flex-1`}
                  value={selectedKey}
                  onChange={(e) => {
                    setSelectedKey(e.target.value)
                    setError(null)
                  }}
                >
                  <option value="">Choose a grocery…</option>
                  {options.map((r) => {
                    const existing = mealAllocations.find(
                      (a) => a.item_id === r.itemId && a.unit === r.unit,
                    )
                    const available = r.leftover + (existing?.quantity ?? 0)
                    return (
                      <option key={rowKey(r)} value={rowKey(r)}>
                        {r.name} — {fmtQty(available)} {r.unit} available
                      </option>
                    )
                  })}
                </select>
                <input
                  className={`${inputCls} w-24`}
                  type="number"
                  min="0.01"
                  step="any"
                  placeholder="Qty"
                  value={qty}
                  onChange={(e) => {
                    setQty(e.target.value)
                    setError(null)
                  }}
                />
                <button className={btnPrimary} onClick={() => void add()}>
                  Allocate
                </button>
              </div>
              {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
              {options.length === 0 && (
                <p className="mt-2 text-sm text-slate-400 dark:text-slate-500">
                  No leftovers available. Add stock in Groceries first.
                </p>
              )}
            </div>
          )}
        </section>

        <section className="mt-5">
          <div className="flex items-center">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Other ingredients
          </h4>
          <InfoTooltip text="Free-text ingredients that aren't tracked in inventory or the to-buy list. Cooking or deleting the meal never affects them." />
          {!meal.cooked && (
            <button
              type="button"
              aria-label="Add other ingredient"
              title={showUntrackedForm ? 'Hide form' : 'Add other ingredient'}
              onClick={() => setShowUntrackedForm((v) => !v)}
              className="ml-auto rounded-lg p-1 text-slate-400 hover:bg-soft hover:text-emerald-600 dark:hover:text-emerald-400"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                <path d="M12 5v14" />
                <path d="M5 12h14" />
              </svg>
            </button>
          )}
          </div>
          <ul className="mt-2 space-y-2">
            {mealUntracked.length === 0 && (
              <li className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-sm text-slate-400 dark:text-slate-500">
                No other ingredients added.
              </li>
            )}
            {mealUntracked.map((u) => (
              <li
                key={u.id}
                className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm"
              >
                <span className="font-medium text-slate-800 dark:text-slate-100">
                  {u.name}
                  <span className="font-normal text-slate-400 dark:text-slate-500">
                    {' '}
                    &middot; {fmtQty(u.quantity)} {u.unit}
                  </span>
                </span>
                {!meal.cooked && (
                  <button
                    type="button"
                    className={btnIconDanger}
                    title={`Remove ${u.name} from other ingredients`}
                    aria-label={`Remove ${u.name} from other ingredients`}
                    onClick={() => void run(() => api.deleteUntrackedIngredient(u.id))}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M19 6l-1.5 14.1A2 2 0 0 1 15.5 22h-7a2 2 0 0 1-2-1.9L5 6" />
                      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      <path d="M10 11v6" />
                      <path d="M14 11v6" />
                    </svg>
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!meal.cooked && showUntrackedForm && (
            <div className="mt-2 rounded-xl bg-soft p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className={`${inputCls} min-w-[180px] flex-1`}
                  type="text"
                  placeholder="Ingredient name…"
                  value={unName}
                  onChange={(e) => {
                    setUnName(e.target.value)
                    setUnError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void addUntracked()
                  }}
                />
                <UnitSelect
                  value={unUnit}
                  className="w-24"
                  onChange={(v) => {
                    setUnUnit(v)
                    setUnError(null)
                  }}
                  ariaLabel="Unit"
                />
                <input
                  className={`${inputCls} w-24`}
                  type="number"
                  min="0.01"
                  step="any"
                  placeholder="Qty"
                  value={unQty}
                  onChange={(e) => {
                    setUnQty(e.target.value)
                    setUnError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void addUntracked()
                  }}
                />
                <button className={btnPrimary} onClick={() => void addUntracked()}>
                  Add
                </button>
              </div>
              {unError && (
                <p className="mt-2 text-sm text-red-600 dark:text-red-400">{unError}</p>
              )}
            </div>
          )}
        </section>
      </div>
      {viewerOpen && meal.photo_path && (
        <PhotoViewer
          src={api.mealPhotoUrl(meal.photo_path)}
          alt={`Recipe photo for ${meal.name}`}
          onClose={() => setViewerOpen(false)}
        />
      )}
    </div>,
    document.body,
  )
}
