import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { Camera, SprayCan, Trash2 } from 'lucide-react'
import { btnDanger, btnPrimary, btnSecondary, inputCls } from './ui'
import { useAppData } from '../hooks/useAppData'
import * as api from '../lib/api'
import type { SupplyPatch } from '../lib/api'
import type { Supply } from '../lib/types'

// One dialog for adding and editing a catalogue supply (Yancong, 2026-12-26:
// replaces the per-category pencil edit mode). The dialog is transactional —
// every field, the category and the photo are staged locally and only reach
// the database on Save; closing it discards the whole edit. In edit mode it
// also carries the item's delete, with the same confirmation the old edit
// row used.
export function SupplyItemDialog({
  item,
  onClose,
  onSaved,
}: {
  // null opens the dialog in add mode.
  item: Supply | null
  onClose: () => void
  onSaved: (categoryId: string) => void
}) {
  const { supplies, supplyCategories, run } = useAppData()
  const [name, setName] = useState(item?.name ?? '')
  const [categoryId, setCategoryId] = useState(
    item?.category_id ?? supplyCategories[0]?.id ?? '',
  )
  const [brand, setBrand] = useState(item?.brand ?? '')
  const [link, setLink] = useState(item?.link ?? '')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [removePhoto, setRemovePhoto] = useState(false)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  // Add mode only: if the insert succeeded but a later step (photo upload)
  // failed, a retry must update the created row, not insert a duplicate.
  const createdIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (!photoFile) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(photoFile)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [photoFile])

  const existingPhotoUrl =
    item?.photo_path && !removePhoto ? api.supplyPhotoUrl(item.photo_path) : null
  const shownPhotoUrl = previewUrl ?? existingPhotoUrl

  const onPhotoPicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setPhotoFile(file)
    setRemovePhoto(false)
  }

  const save = async () => {
    const trimmed = name.trim()
    if (!trimmed || !categoryId || saving) return
    setSaving(true)
    try {
      const ok = await run(async () => {
        const brandVal = brand.trim() || null
        const linkVal = link.trim() || null
        if (item) {
          const patch: SupplyPatch = {}
          if (trimmed !== item.name) patch.name = trimmed
          if (brandVal !== item.brand) patch.brand = brandVal
          if (linkVal !== item.link) patch.link = linkVal
          if (categoryId !== item.category_id) {
            patch.categoryId = categoryId
            patch.sortOrder = supplies.filter(
              (s) => s.category_id === categoryId,
            ).length
          }
          if (photoFile) {
            patch.photoPath = await api.uploadSupplyPhoto(item.id, photoFile)
          } else if (removePhoto && item.photo_path) {
            patch.photoPath = null
          }
          if (Object.keys(patch).length > 0) {
            await api.updateSupply(item.id, patch)
          }
          // The row no longer points at the old object, so deleting it can
          // only orphan, never dangle (the usual photo contract).
          if (item.photo_path && (photoFile || removePhoto)) {
            await api.deleteSupplyPhotos([item.photo_path]).catch(() => {})
          }
        } else {
          let id = createdIdRef.current
          if (!id) {
            id = await api.addSupply(
              categoryId,
              trimmed,
              supplies.filter((s) => s.category_id === categoryId).length,
              { brand: brandVal, link: linkVal },
            )
            createdIdRef.current = id
          } else {
            await api.updateSupply(id, {
              name: trimmed,
              brand: brandVal,
              link: linkVal,
              categoryId,
            })
          }
          if (photoFile) {
            const path = await api.uploadSupplyPhoto(id, photoFile)
            await api.updateSupply(id, { photoPath: path })
          }
        }
      })
      if (ok) onSaved(categoryId)
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!item) return
    if (
      !confirm(`Delete “${item.name}” from the catalogue? This cannot be undone.`)
    )
      return
    const ok = await run(() => api.deleteSupply(item.id, item.photo_path))
    if (ok) onClose()
  }

  const labelCls =
    'text-xs font-medium text-slate-500 dark:text-slate-400'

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
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {item ? 'Edit supply' : 'Add supply'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div className="flex items-center gap-3">
            {shownPhotoUrl ? (
              <img
                src={shownPhotoUrl}
                alt=""
                className="size-16 shrink-0 rounded-lg border border-line object-cover"
              />
            ) : (
              <span
                className="grid size-16 shrink-0 place-items-center rounded-lg border border-dashed border-line bg-soft text-slate-300 dark:text-slate-600"
                aria-hidden="true"
              >
                <SprayCan size={24} />
              </span>
            )}
            <div className="space-y-1.5">
              <button
                type="button"
                className={`${btnSecondary} flex items-center gap-1.5 px-3 py-1.5 text-xs`}
                onClick={() => fileRef.current?.click()}
              >
                <Camera size={13} aria-hidden="true" />
                {item?.photo_path || photoFile ? 'Change photo' : 'Add photo'}
              </button>
              {previewUrl ? (
                <button
                  type="button"
                  className="block text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                  onClick={() => setPhotoFile(null)}
                >
                  Undo new photo
                </button>
              ) : item?.photo_path && !removePhoto ? (
                <button
                  type="button"
                  className="block text-xs font-medium text-red-600 hover:underline dark:text-red-400"
                  onClick={() => setRemovePhoto(true)}
                >
                  Remove photo
                </button>
              ) : item?.photo_path && removePhoto ? (
                <p className="text-xs text-muted">
                  Photo will be removed on Save.{' '}
                  <button
                    type="button"
                    className="font-medium text-emerald-700 hover:underline dark:text-emerald-300"
                    onClick={() => setRemovePhoto(false)}
                  >
                    Undo
                  </button>
                </p>
              ) : null}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onPhotoPicked}
              aria-label="Supply photo"
            />
          </div>

          <label className="flex flex-col gap-1">
            <span className={labelCls}>Name</span>
            <input
              className={inputCls}
              value={name}
              autoFocus
              placeholder="e.g. Bleach"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void save()
              }}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className={labelCls}>Category</span>
            <select
              className={inputCls}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              {supplyCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className={labelCls}>Exact brand item (optional)</span>
            <input
              className={inputCls}
              value={brand}
              placeholder="e.g. Kleenex Ultra Soft 3-ply, 20 rolls"
              onChange={(e) => setBrand(e.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className={labelCls}>Listing link (optional)</span>
            <input
              className={inputCls}
              value={link}
              placeholder="https://…"
              onChange={(e) => setLink(e.target.value)}
            />
          </label>
        </div>

        <div className="mt-6 flex items-center justify-between gap-2">
          {item ? (
            <button
              type="button"
              className={`${btnDanger} flex items-center gap-1.5`}
              onClick={() => void remove()}
            >
              <Trash2 size={13} aria-hidden="true" /> Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" className={btnSecondary} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={btnPrimary}
              disabled={!name.trim() || !categoryId || saving}
              onClick={() => void save()}
            >
              {saving ? 'Saving…' : item ? 'Save' : 'Add item'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
