import { useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import {
  Camera,
  Check,
  ChevronDown,
  ExternalLink,
  ImageOff,
  Library,
  Pencil,
  Plus,
  ShoppingCart,
  ShoppingCartPlus,
  SprayCan,
  Trash2,
} from 'lucide-react'
import { btnPrimary, enterStagger, inputCls } from './ui'
import { InfoTooltip } from './InfoTooltip'
import PhotoViewer from './PhotoViewer'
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
// Adding and editing supplies happens per category, through the small
// pencil icon in each category header. Each item can carry optional
// reference details: a thumbnail the user uploads himself, the exact brand
// item, and a link to an online listing. Both tables start empty — the user
// creates every category and item himself.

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
  const [editingId, setEditingId] = useState<string | null>(null)
  // Catalogue categories are collapsible and start collapsed (Yancong,
  // 2026-12-22): the catalogue reads as a compact index until a category
  // is opened. Editing a category always expands it first.
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set())

  const toggleExpanded = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const toggleEdit = (id: string) => {
    if (editingId === id) {
      setEditingId(null)
    } else {
      setEditingId(id)
      setExpandedIds((prev) => new Set(prev).add(id))
    }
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
            <InfoTooltip text="Categories are managed in Settings (the gear icon at the top). Add or edit supplies with the pencil icon in each category. Tap the cart button on an item when you run out of it — it joins the shopping list." />
          </h3>
        </div>
        {groups.length === 0 ? (
          <p className="px-4 pb-4 text-sm text-slate-400 dark:text-slate-500">
            No categories yet. Add your first category in Settings (the gear icon at the top),
            then add supplies here with the pencil icon in each category.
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
                editing={editingId === group.category.id}
                onToggleEdit={() => toggleEdit(group.category.id)}
              />
            ))}
          </div>
        )}
      </section>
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
  editing,
  onToggleEdit,
}: {
  category: SupplyCategory
  groupIndex: number
  first: boolean
  expanded: boolean
  onToggleExpand: () => void
  editing: boolean
  onToggleEdit: () => void
}) {
  const { supplies, run } = useAppData()
  const [newName, setNewName] = useState('')
  // Tapping a catalogue thumbnail (outside edit mode) opens the shared
  // full-screen photo viewer, same as meal and recipe photos.
  const [viewerPhoto, setViewerPhoto] = useState<{ src: string; alt: string } | null>(null)
  const list = supplies.filter((i) => i.category_id === category.id)

  const add = () => {
    const name = newName.trim()
    if (!name) return
    setNewName('')
    void run(() => api.addSupply(category.id, name, list.length))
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
        <button
          type="button"
          className={`grid size-7 place-items-center rounded-lg ${
            editing
              ? 'bg-soft text-slate-700 dark:text-slate-200'
              : 'text-slate-400 hover:bg-soft hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300'
          }`}
          title={editing ? `Done editing ${category.name}` : `Add or edit supplies in ${category.name}`}
          aria-pressed={editing}
          onClick={onToggleEdit}
        >
          {editing ? (
            <Check size={15} aria-hidden="true" />
          ) : (
            <Pencil size={13} aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded && (
        <>
      {editing && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <input
            className={`${inputCls} min-w-40 flex-1`}
            placeholder={`New supply in ${category.name}, e.g. Bleach`}
            value={newName}
            autoFocus
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add()
            }}
            aria-label={`New supply in ${category.name}`}
          />
          <button type="button" className={btnPrimary} onClick={add}>
            <Plus size={16} /> Add
          </button>
        </div>
      )}

      {list.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-400 dark:text-slate-500">
          {editing
            ? 'No items in this category yet — add the first one above.'
            : 'No items in this category yet.'}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((item, i) =>
            editing ? (
              <EditRow
                key={item.id}
                item={item}
                stagger={enterStagger(groupIndex * 4 + i, 25, 12)}
              />
            ) : (
              <li
                key={item.id}
                className="animate-fade-in flex items-center gap-3 px-4 py-3"
                style={enterStagger(groupIndex * 4 + i, 25, 12)}
              >
                <Thumb
                  item={item}
                  sizeCls="size-10"
                  iconSize={17}
                  onView={
                    item.photo_path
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
                <AddToListButton item={item} />
              </li>
            ),
          )}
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

// Text fields are drafts committed on blur (the prototype's per-keystroke
// writes would mean a database round trip per character here). The photo
// commits immediately: upload, point the row at the new object, then
// best-effort delete the replaced one — the same order the meal/recipe
// photo flows use, so a failure leaves at worst an orphaned object.
function EditRow({
  item,
  stagger,
}: {
  item: Supply
  stagger: { animationDelay: string }
}) {
  const { run } = useAppData()
  const fileRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(item.name)
  const [brand, setBrand] = useState(item.brand ?? '')
  const [link, setLink] = useState(item.link ?? '')

  const commitName = () => {
    const next = name.trim()
    if (next && next !== item.name) {
      void run(() => api.updateSupply(item.id, { name: next }))
    } else {
      setName(item.name)
    }
  }
  const commitBrand = () => {
    const next = brand.trim() || null
    if (next !== item.brand) {
      void run(() => api.updateSupply(item.id, { brand: next }))
    }
  }
  const commitLink = () => {
    const next = link.trim() || null
    if (next !== item.link) {
      void run(() => api.updateSupply(item.id, { link: next }))
    }
  }

  const onPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const replaced = item.photo_path
    void run(async () => {
      const path = await api.uploadSupplyPhoto(item.id, file)
      await api.updateSupply(item.id, { photoPath: path })
      if (replaced) {
        await api.deleteSupplyPhotos([replaced]).catch(() => {})
      }
    })
  }

  const removePhoto = () => {
    const removed = item.photo_path
    void run(async () => {
      await api.updateSupply(item.id, { photoPath: null })
      if (removed) {
        await api.deleteSupplyPhotos([removed]).catch(() => {})
      }
    })
  }

  return (
    <li className="animate-fade-in px-4 py-3" style={stagger}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="relative shrink-0"
          title={item.photo_path ? `Change the photo for ${item.name}` : `Add a photo for ${item.name}`}
          onClick={() => fileRef.current?.click()}
        >
          <Thumb item={item} sizeCls="size-11" iconSize={19} />
          <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-[#086a50] text-white shadow">
            <Camera size={11} aria-hidden="true" />
          </span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={onPhoto}
          aria-label={`Photo for ${item.name}`}
        />
        <input
          className={`${inputCls} min-w-0 flex-1`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
          aria-label="Supply name"
        />
        {item.photo_path && (
          <button
            type="button"
            className="shrink-0 text-slate-300 hover:text-red-500 dark:text-slate-600"
            title={`Remove the photo for ${item.name}`}
            onClick={removePhoto}
          >
            <ImageOff size={15} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="shrink-0 text-slate-300 hover:text-red-500 dark:text-slate-600"
          title={`Remove ${item.name}`}
          onClick={() => {
            if (!confirm(`Delete “${item.name}” from the catalogue? This cannot be undone.`)) return
            void run(() => api.deleteSupply(item.id, item.photo_path))
          }}
        >
          <Trash2 size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-2 space-y-2 pl-13">
        <input
          className={`${inputCls} w-full`}
          value={brand}
          placeholder="Exact brand item, e.g. Kleenex Ultra Soft 3-ply, 20 rolls"
          onChange={(e) => setBrand(e.target.value)}
          onBlur={commitBrand}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
          aria-label={`Brand for ${item.name}`}
        />
        <input
          className={`${inputCls} w-full`}
          value={link}
          placeholder="Link to an online listing (optional)"
          inputMode="url"
          onChange={(e) => setLink(e.target.value)}
          onBlur={commitLink}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
          aria-label={`Link for ${item.name}`}
        />
      </div>
    </li>
  )
}
