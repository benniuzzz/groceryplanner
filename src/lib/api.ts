import { compressImage } from './image'
import { supabase, supabaseKey, supabaseUrl } from './supabase'
import type {
  AllowedItem,
  Allocation,
  Meal,
  MealSlot,
  MealUntracked,
  MealWishlist,
  Purchase,
  PushSendLog,
  PushSettings,
  Recipe,
  StockEntry,
  Supply,
  SupplyCategory,
  Unit,
} from './types'

export async function fetchAllowedItems(): Promise<AllowedItem[]> {
  const { data, error } = await supabase
    .from('allowed_items')
    .select('*')
    .order('name')
  if (error) throw error
  return data as AllowedItem[]
}

export async function addAllowedItem(
  name: string,
  unit: string,
): Promise<void> {
  const { error } = await supabase.from('allowed_items').insert({ name, unit })
  if (error) throw error
}

export async function updateAllowedItem(
  id: string,
  newName: string,
  newUnit: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('allowed_items')
    .select('name')
    .eq('id', id)
    .single()
  if (error) throw error
  const oldName = (data as { name: string }).name
  const { error: updateError } = await supabase
    .from('allowed_items')
    .update({ name: newName, unit: newUnit })
    .eq('id', id)
  if (updateError) throw updateError
  if (oldName !== newName) {
    const { error: renameError } = await supabase
      .from('items')
      .update({ name: newName })
      .ilike('name', oldName)
    if (renameError) throw renameError
  }
}

export async function removeAllowedItem(id: string): Promise<void> {
  // Deleting an allowed_item cascades away any recipe ingredient rows that
  // reference it, which would silently thin out saved recipes — refuse while
  // they still use it (same philosophy as unit_in_use for units).
  const { data: used, error: usedError } = await supabase
    .from('recipe_ingredients')
    .select('recipes(name)')
    .eq('allowed_item_id', id)
  if (usedError) throw usedError
  const names = [
    ...new Set(
      (used as unknown as { recipes: { name: string } | null }[])
        .map((r) => r.recipes?.name)
        .filter((n): n is string => Boolean(n)),
    ),
  ]
  if (names.length > 0) {
    const { data: item, error: itemError } = await supabase
      .from('allowed_items')
      .select('name')
      .eq('id', id)
      .single()
    if (itemError) throw itemError
    throw new Error(
      `"${(item as { name: string }).name}" is an ingredient of ${
        names.length === 1 ? 'recipe' : 'recipes'
      } ${names
        .map((n) => `"${n}"`)
        .join(', ')}. Remove it from those recipes first.`,
    )
  }
  const { error } = await supabase.from('allowed_items').delete().eq('id', id)
  if (error) throw error
}

export async function fetchUnits(): Promise<Unit[]> {
  const { data, error } = await supabase
    .from('units')
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data as Unit[]
}

export async function addUnit(name: string): Promise<void> {
  const { error } = await supabase.from('units').insert({ name })
  if (error) throw error
}

export async function updateUnit(id: string, newName: string): Promise<void> {
  const { data, error } = await supabase
    .from('units')
    .select('name')
    .eq('id', id)
    .single()
  if (error) throw error
  const oldName = (data as { name: string }).name
  if (oldName !== newName) {
    const { data: inUse, error: checkError } = await supabase.rpc('unit_in_use', {
      p_unit: oldName,
    })
    if (checkError) throw checkError
    if (inUse === true) {
      throw new Error(
        `"${oldName}" is in use on inventory, meals or recipes and cannot be renamed.`,
      )
    }
  }
  const { error: updateError } = await supabase
    .from('units')
    .update({ name: newName })
    .eq('id', id)
  if (updateError) throw updateError
}

export async function removeUnit(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('units')
    .select('name')
    .eq('id', id)
    .single()
  if (error) throw error
  const name = (data as { name: string }).name
  const { data: inUse, error: checkError } = await supabase.rpc('unit_in_use', {
    p_unit: name,
  })
  if (checkError) throw checkError
  if (inUse === true) {
    throw new Error(
      `"${name}" is in use on inventory, meals or recipes and cannot be deleted.`,
    )
  }
  const { error: deleteError } = await supabase
    .from('units')
    .delete()
    .eq('id', id)
  if (deleteError) throw deleteError
}

export async function fetchStockEntries(): Promise<StockEntry[]> {
  const { data, error } = await supabase
    .from('stock_entries')
    .select('*, items(name)')
    .is('deleted_at', null)
    .is('consumed_at', null)
    .order('added_at', { ascending: false })
  if (error) throw error
  return data as StockEntry[]
}

export interface PurchaseCursor {
  purchasedAt: string
  id: string
}

// Purchase history is deliberately NOT part of the app's initial data load:
// it grows forever, so the history panel pages it in on demand (see
// usePurchaseHistory). Pages are keyset-paginated on (purchased_at, id) —
// one buy writes several rows with the same purchased_at, so a cursor on
// purchased_at alone would skip or repeat rows at a page boundary.
export async function fetchPurchasesPage(
  cursor: PurchaseCursor | null,
  limit: number,
): Promise<Purchase[]> {
  let query = supabase
    .from('purchases')
    .select('*')
    .order('purchased_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit)
  if (cursor) {
    query = query.or(
      `purchased_at.lt.${cursor.purchasedAt},and(purchased_at.eq.${cursor.purchasedAt},id.lt.${cursor.id})`,
    )
  }
  const { data, error } = await query
  if (error) throw error
  return data as Purchase[]
}

export async function fetchMeals(): Promise<Meal[]> {
  const { data, error } = await supabase
    .from('meals')
    .select('*')
    .order('day', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error
  return data as Meal[]
}

export async function fetchAllocations(): Promise<Allocation[]> {
  const { data, error } = await supabase
    .from('allocations')
    .select('*, items(id, name)')
  if (error) throw error
  return data as Allocation[]
}

export async function fetchMealWishlist(): Promise<MealWishlist[]> {
  const { data, error } = await supabase
    .from('meal_wishlist')
    .select('*, allowed_items(id, name, unit)')
  if (error) throw error
  return data as MealWishlist[]
}

export async function fetchMealUntracked(): Promise<MealUntracked[]> {
  const { data, error } = await supabase.from('meal_untracked').select('*')
  if (error) throw error
  return data as MealUntracked[]
}

export interface NewGrocery {
  name: string
  quantity: number
  unit: string
  expiry_date: string | null
  cost: number | null
}

export async function addGroceries(rows: NewGrocery[]): Promise<void> {
  const itemIds = new Map<string, string>()
  for (const row of rows) {
    const key = row.name.trim().toLowerCase()
    if (!itemIds.has(key)) {
      const { data, error } = await supabase.rpc('get_or_create_item', {
        p_name: row.name.trim(),
      })
      if (error) throw error
      itemIds.set(key, data as string)
    }
  }
  const inserts = rows.map((r) => ({
    item_id: itemIds.get(r.name.trim().toLowerCase())!,
    quantity: r.quantity,
    unit: r.unit,
    expiry_date: r.expiry_date,
    cost: r.cost,
  }))
  const { error } = await supabase.from('stock_entries').insert(inserts)
  if (error) throw error
}

export async function removeStock(id: string, qty: number): Promise<void> {
  const { error } = await supabase.rpc('remove_stock', {
    p_stock_entry_id: id,
    p_qty: qty,
  })
  if (error) throw error
}

export async function clearInventory(): Promise<void> {
  const { error } = await supabase.rpc('clear_inventory')
  if (error) throw error
}

export async function clearPurchases(): Promise<void> {
  const { error } = await supabase.rpc('clear_purchases')
  if (error) throw error
}

export async function createMeal(
  name: string,
  day: number,
  slot: MealSlot,
  mealTime?: string | null,
  people?: number | null,
): Promise<void> {
  const { error } = await supabase
    .from('meals')
    .insert({ name, day, slot, meal_time: mealTime ?? null, people: people ?? null })
  if (error) throw error
}

export interface MealPatch {
  name?: string
  mealTime?: string | null
  people?: number | null
  recipeUrl?: string | null
  photoPath?: string | null
  remarks?: string | null
  day?: number
  slot?: MealSlot
}

export async function updateMeal(id: string, patch: MealPatch): Promise<void> {
  const update: Record<string, string | number | null> = {}
  if (patch.name !== undefined) update.name = patch.name
  if (patch.mealTime !== undefined) update.meal_time = patch.mealTime
  if (patch.people !== undefined) update.people = patch.people
  if (patch.recipeUrl !== undefined) update.recipe_url = patch.recipeUrl
  if (patch.photoPath !== undefined) update.photo_path = patch.photoPath
  if (patch.remarks !== undefined) update.remarks = patch.remarks
  if (patch.day !== undefined) update.day = patch.day
  if (patch.slot !== undefined) update.slot = patch.slot
  const { error } = await supabase.from('meals').update(update).eq('id', id)
  if (error) throw error
}

const PHOTO_BUCKET = 'meal-photos'

// Compresses the picked/captured image client-side, uploads it to the public
// meal-photos bucket under the owner's id — a meal or a recipe; both are
// uuids, so their path folders never collide — and returns the object path
// to save on photo_path.
export async function uploadPhoto(
  ownerId: string,
  file: File,
): Promise<string> {
  const blob = await compressImage(file)
  const path = `${ownerId}/${Date.now()}.jpg`
  const { error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: true })
  if (error) throw error
  return path
}

// Copies an existing photo object to a new path. Meals and recipes must never
// share a photo_path: deleting one side would otherwise delete the other's
// object, so linking them always duplicates the file first.
export async function copyPhoto(fromPath: string, toPath: string): Promise<void> {
  const { error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .copy(fromPath, toPath)
  if (error) throw error
}

export async function deleteMealPhoto(path: string): Promise<void> {
  const { error } = await supabase.storage.from(PHOTO_BUCKET).remove([path])
  if (error) throw error
}

export async function deleteMealPhotos(
  paths: (string | null | undefined)[],
): Promise<void> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))]
  await removePhotoPaths(unique)
}

export function mealPhotoUrl(path: string): string {
  return supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl
}

async function listPhotoEntries(
  prefix: string,
): Promise<{ name: string; id: string | null }[]> {
  const entries: { name: string; id: string | null }[] = []
  const limit = 1000
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await supabase.storage
      .from(PHOTO_BUCKET)
      .list(prefix, { limit, offset })
    if (error) throw error
    const page = data ?? []
    entries.push(...page)
    if (page.length < limit) break
  }
  return entries
}

async function removePhotoPaths(paths: string[]): Promise<number> {
  if (paths.length === 0) return 0
  const { error } = await supabase.storage.from(PHOTO_BUCKET).remove(paths)
  if (error) throw error
  return paths.length
}

// Deletes every object in the bucket except the photo each meal or recipe
// currently points at. Two cases matter: folders belonging to deleted meals
// or recipes (nothing references them), and superseded uploads inside the
// folder of a LIVE meal or recipe — an interrupted or failed photo replace
// leaves the previous file behind, and because uploads are timestamped they
// never overwrite each other, so those orphans would otherwise pile up
// invisibly forever.
export async function cleanupOrphanedMealPhotos(): Promise<number> {
  const [mealRes, recipeRes] = await Promise.all([
    supabase.from('meals').select('id, photo_path'),
    supabase.from('recipes').select('id, photo_path'),
  ])
  if (mealRes.error) throw mealRes.error
  if (recipeRes.error) throw recipeRes.error
  const referenced = new Map<string, string | null>()
  for (const row of [
    ...(mealRes.data as { id: string; photo_path: string | null }[]),
    ...(recipeRes.data as { id: string; photo_path: string | null }[]),
  ]) {
    referenced.set(row.id, row.photo_path)
  }

  const root = await listPhotoEntries('')
  const strayFiles = root.filter((e) => e.id !== null).map((e) => e.name)
  const folders = root.filter((e) => e.id === null).map((e) => e.name)

  let removed = await removePhotoPaths(strayFiles)
  for (const folder of folders) {
    const keep = referenced.get(folder) ?? null
    const inside = await listPhotoEntries(folder)
    removed += await removePhotoPaths(
      inside
        .filter((e) => e.id !== null)
        .map((e) => `${folder}/${e.name}`)
        .filter((p) => p !== keep),
    )
  }
  return removed
}

export async function deleteMeal(
  id: string,
  photoPath?: string | null,
): Promise<void> {
  const { error } = await supabase.from('meals').delete().eq('id', id)
  if (error) throw error
  await deleteMealPhotos([photoPath])
}

// Plans a meal from a saved recipe: one transactional RPC creates the meal,
// copies the recipe's link/remarks, reserves whatever stock is still
// unallocated and wishlists the rest. The recipe's photo object is then
// duplicated into the meal's own storage folder so the two never share a
// photo_path; a failed copy just leaves the meal without a photo.
export async function applyRecipeToMeal(
  recipe: Recipe,
  day: number,
  slot: MealSlot,
): Promise<string> {
  const { data, error } = await supabase.rpc('create_meal_from_recipe', {
    p_recipe_id: recipe.id,
    p_day: day,
    p_slot: slot,
  })
  if (error) throw error
  const mealId = data as string
  if (recipe.photo_path) {
    try {
      const path = `${mealId}/${Date.now()}.jpg`
      await copyPhoto(recipe.photo_path, path)
      await updateMeal(mealId, { photoPath: path })
    } catch {
      // best-effort: the meal stays usable without the photo
    }
  }
  return mealId
}

// Saves a planner meal as a reusable recipe (snapshot): one transactional RPC
// copies name/link/remarks and maps the meal's ingredients, then the meal's
// photo object is duplicated into the recipe's own storage folder. A failed
// copy just leaves the recipe without a photo.
export async function saveMealToRecipe(meal: Meal): Promise<string> {
  const { data, error } = await supabase.rpc('save_meal_to_recipe', {
    p_meal_id: meal.id,
  })
  if (error) throw error
  const recipeId = data as string
  if (meal.photo_path) {
    try {
      const path = `${recipeId}/${Date.now()}.jpg`
      await copyPhoto(meal.photo_path, path)
      await updateRecipe(recipeId, { photoPath: path })
    } catch {
      // best-effort: the recipe stays usable without the photo
    }
  }
  return recipeId
}

export async function markCooked(id: string): Promise<void> {
  const { error } = await supabase.rpc('cook_meal', { p_meal_id: id })
  if (error) throw error
}

export async function markUncooked(id: string): Promise<void> {
  const { error } = await supabase.rpc('uncook_meal', { p_meal_id: id })
  if (error) throw error
}

export async function clearUncookedMeals(
  photoPaths: (string | null)[] = [],
): Promise<void> {
  const { error } = await supabase.from('meals').delete().eq('cooked', false)
  if (error) throw error
  await deleteMealPhotos(photoPaths)
}

export async function clearCookedMeals(
  photoPaths: (string | null)[] = [],
): Promise<void> {
  const { error } = await supabase.from('meals').delete().eq('cooked', true)
  if (error) throw error
  await deleteMealPhotos(photoPaths)
}

export async function upsertAllocation(
  mealId: string,
  itemId: string,
  unit: string,
  quantity: number,
): Promise<void> {
  const { error } = await supabase
    .from('allocations')
    .upsert(
      { meal_id: mealId, item_id: itemId, unit, quantity },
      { onConflict: 'meal_id,item_id,unit' },
    )
  if (error) throw error
}

export async function deleteAllocation(id: string): Promise<void> {
  const { error } = await supabase.from('allocations').delete().eq('id', id)
  if (error) throw error
}

export async function upsertWishlistAllocation(
  mealId: string,
  allowedItemId: string,
  unit: string,
  quantity: number,
): Promise<void> {
  const { error } = await supabase
    .from('meal_wishlist')
    .upsert(
      { meal_id: mealId, allowed_item_id: allowedItemId, unit, quantity },
      { onConflict: 'meal_id,allowed_item_id,unit' },
    )
  if (error) throw error
}

export async function deleteWishlistAllocation(id: string): Promise<void> {
  const { error } = await supabase.from('meal_wishlist').delete().eq('id', id)
  if (error) throw error
}

export async function addToToBuyList(
  allowedItemId: string,
  unit: string,
  quantity: number,
): Promise<void> {
  const { error } = await supabase
    .from('meal_wishlist')
    .upsert(
      { meal_id: null, allowed_item_id: allowedItemId, unit, quantity },
      { onConflict: 'meal_id,allowed_item_id,unit' },
    )
  if (error) throw error
}

export async function upsertUntrackedIngredient(
  mealId: string,
  name: string,
  unit: string,
  quantity: number,
): Promise<void> {
  const { error } = await supabase
    .from('meal_untracked')
    .upsert(
      { meal_id: mealId, name, unit, quantity },
      { onConflict: 'meal_id,name,unit' },
    )
  if (error) throw error
}

export async function deleteUntrackedIngredient(id: string): Promise<void> {
  const { error } = await supabase.from('meal_untracked').delete().eq('id', id)
  if (error) throw error
}

// Recipes are fetched with their ingredient rows nested in one round trip so
// RecipesView never needs follow-up queries.
export async function fetchRecipes(): Promise<Recipe[]> {
  const { data, error } = await supabase
    .from('recipes')
    .select(
      '*, recipe_ingredients(*, allowed_items(id, name, unit)), recipe_untracked(*)',
    )
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as Recipe[]
}

export async function createRecipe(
  name: string,
  recipeUrl?: string | null,
  remarks?: string | null,
): Promise<string> {
  const { data, error } = await supabase
    .from('recipes')
    .insert({ name, recipe_url: recipeUrl ?? null, remarks: remarks ?? null })
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

export interface RecipePatch {
  name?: string
  recipeUrl?: string | null
  photoPath?: string | null
  remarks?: string | null
}

export async function updateRecipe(id: string, patch: RecipePatch): Promise<void> {
  const update: Record<string, string | number | null> = {}
  if (patch.name !== undefined) update.name = patch.name
  if (patch.recipeUrl !== undefined) update.recipe_url = patch.recipeUrl
  if (patch.photoPath !== undefined) update.photo_path = patch.photoPath
  if (patch.remarks !== undefined) update.remarks = patch.remarks
  const { error } = await supabase.from('recipes').update(update).eq('id', id)
  if (error) throw error
}

// Rows are deleted before the storage object (see deleteMeal): a failed
// storage call only leaves an orphan the sweep reclaims, never a dangling
// photo_path.
export async function deleteRecipe(
  id: string,
  photoPath?: string | null,
): Promise<void> {
  const { error } = await supabase.from('recipes').delete().eq('id', id)
  if (error) throw error
  await deleteMealPhotos([photoPath])
}

export async function upsertRecipeIngredient(
  recipeId: string,
  allowedItemId: string,
  unit: string,
  quantity: number,
): Promise<void> {
  const { error } = await supabase
    .from('recipe_ingredients')
    .upsert(
      { recipe_id: recipeId, allowed_item_id: allowedItemId, unit, quantity },
      { onConflict: 'recipe_id,allowed_item_id,unit' },
    )
  if (error) throw error
}

export async function deleteRecipeIngredient(id: string): Promise<void> {
  const { error } = await supabase
    .from('recipe_ingredients')
    .delete()
    .eq('id', id)
  if (error) throw error
}

export async function upsertRecipeUntracked(
  recipeId: string,
  name: string,
  unit: string,
  quantity: number,
): Promise<void> {
  const { error } = await supabase
    .from('recipe_untracked')
    .upsert(
      { recipe_id: recipeId, name, unit, quantity },
      { onConflict: 'recipe_id,name,unit' },
    )
  if (error) throw error
}

export async function deleteRecipeUntracked(id: string): Promise<void> {
  const { error } = await supabase.from('recipe_untracked').delete().eq('id', id)
  if (error) throw error
}

export async function purchaseWishlist(
  ids: string[],
  qtys: number[],
  expiryDate: string | null,
  cost: number | null,
): Promise<void> {
  const { error } = await supabase.rpc('purchase_wishlist', {
    p_ids: ids,
    p_qtys: qtys,
    p_expiry: expiryDate,
    p_cost: cost,
  })
  if (error) throw error
}

// ── Supplies ────────────────────────────────────────────────────────────────
// The Supplies tab's have-it / need-it checklist. Categories and items are
// entirely user-created (the tables ship empty); ordering is by sort_order,
// which the client rewrites wholesale on reorder.

export async function fetchSupplyCategories(): Promise<SupplyCategory[]> {
  const { data, error } = await supabase
    .from('supply_categories')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error
  return data as SupplyCategory[]
}

export async function fetchSupplies(): Promise<Supply[]> {
  const { data, error } = await supabase
    .from('supplies')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error
  return data as Supply[]
}

export async function addSupplyCategory(
  name: string,
  sortOrder: number,
): Promise<void> {
  const { error } = await supabase
    .from('supply_categories')
    .insert({ name, sort_order: sortOrder })
  if (error) throw error
}

export async function renameSupplyCategory(
  id: string,
  name: string,
): Promise<void> {
  const { error } = await supabase
    .from('supply_categories')
    .update({ name })
    .eq('id', id)
  if (error) throw error
}

export async function reorderSupplyCategories(
  orderedIds: string[],
): Promise<void> {
  for (const [index, id] of orderedIds.entries()) {
    const { error } = await supabase
      .from('supply_categories')
      .update({ sort_order: index })
      .eq('id', id)
    if (error) throw error
  }
}

// Same wholesale rewrite as reorderSupplyCategories, for the items inside
// one category: the caller passes that category's item ids in their new
// order and each row's sort_order becomes its index.
export async function reorderSupplies(orderedIds: string[]): Promise<void> {
  for (const [index, id] of orderedIds.entries()) {
    const { error } = await supabase
      .from('supplies')
      .update({ sort_order: index })
      .eq('id', id)
    if (error) throw error
  }
}

// Deleting a category cascades its supply rows away in the database; their
// photo objects are removed afterwards (rows first, mirroring deleteMeal, so
// a failed storage call only leaves orphans, never dangling photo_paths).
export async function deleteSupplyCategory(
  id: string,
  photoPaths: (string | null | undefined)[],
): Promise<void> {
  const { error } = await supabase.from('supply_categories').delete().eq('id', id)
  if (error) throw error
  await deleteSupplyPhotos(photoPaths)
}

// Returns the new row's id so the caller can attach a photo to it (photo
// uploads are keyed by item id). Brand/link ride along in the insert so an
// item can be created fully formed from the add dialog.
export async function addSupply(
  categoryId: string,
  name: string,
  sortOrder: number,
  details?: { brand?: string | null; link?: string | null },
): Promise<string> {
  const { data, error } = await supabase
    .from('supplies')
    .insert({
      category_id: categoryId,
      name,
      sort_order: sortOrder,
      need: false,
      brand: details?.brand ?? null,
      link: details?.link ?? null,
    })
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

export interface SupplyPatch {
  name?: string
  need?: boolean
  brand?: string | null
  link?: string | null
  photoPath?: string | null
  categoryId?: string
  sortOrder?: number
}

export async function updateSupply(id: string, patch: SupplyPatch): Promise<void> {
  const update: Record<string, string | boolean | number | null> = {}
  if (patch.name !== undefined) update.name = patch.name
  if (patch.need !== undefined) update.need = patch.need
  if (patch.brand !== undefined) update.brand = patch.brand
  if (patch.link !== undefined) update.link = patch.link
  if (patch.photoPath !== undefined) update.photo_path = patch.photoPath
  if (patch.categoryId !== undefined) update.category_id = patch.categoryId
  if (patch.sortOrder !== undefined) update.sort_order = patch.sortOrder
  const { error } = await supabase.from('supplies').update(update).eq('id', id)
  if (error) throw error
}

export async function deleteSupply(
  id: string,
  photoPath?: string | null,
): Promise<void> {
  const { error } = await supabase.from('supplies').delete().eq('id', id)
  if (error) throw error
  await deleteSupplyPhotos([photoPath])
}

const SUPPLY_PHOTO_BUCKET = 'supply-photos'

// Same upload contract as uploadPhoto (compress client-side, public bucket,
// owner-id folder, timestamped name) for supply thumbnails.
export async function uploadSupplyPhoto(
  supplyId: string,
  file: File,
): Promise<string> {
  const blob = await compressImage(file)
  const path = `${supplyId}/${Date.now()}.jpg`
  const { error } = await supabase.storage
    .from(SUPPLY_PHOTO_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: true })
  if (error) throw error
  return path
}

export async function deleteSupplyPhotos(
  paths: (string | null | undefined)[],
): Promise<void> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p)))]
  if (unique.length === 0) return
  const { error } = await supabase.storage.from(SUPPLY_PHOTO_BUCKET).remove(unique)
  if (error) throw error
}

export function supplyPhotoUrl(path: string): string {
  return supabase.storage.from(SUPPLY_PHOTO_BUCKET).getPublicUrl(path).data.publicUrl
}

export async function fetchPushSettings(): Promise<PushSettings> {
  const { data, error } = await supabase
    .from('push_settings')
    .select('enabled, time, timezone, last_sent_on, last_attempt_at')
    .eq('id', true)
    .single()
  if (error) throw error
  return data as PushSettings
}

// The most recent send attempt, for the Settings "last send" line. Null
// until the first attempt has been logged (or while the schema update that
// adds push_send_log has not been applied yet — callers treat a failed
// fetch as "no history" rather than an error).
export async function fetchLatestPushSendLog(): Promise<PushSendLog | null> {
  const { data, error } = await supabase
    .from('push_send_log')
    .select('id, attempted_at, trigger, sent, expired, error')
    .order('attempted_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data as PushSendLog | null
}

export async function savePushSettings(
  settings: Pick<PushSettings, 'enabled' | 'time' | 'timezone'>,
): Promise<void> {
  const { error } = await supabase
    .from('push_settings')
    .update(settings)
    .eq('id', true)
  if (error) throw error
}

export async function upsertPushSubscription(sub: {
  endpoint: string
  p256dh: string
  auth: string
  user_agent: string
}): Promise<void> {
  // last_seen_at is refreshed on every (re-)register — push services rotate
  // endpoint URLs, so this is what lets run_maintenance() tell a device that
  // still opens the app apart from one whose endpoint was abandoned.
  const { error } = await supabase
    .from('push_subscriptions')
    .upsert({ ...sub, last_seen_at: new Date().toISOString() }, {
      onConflict: 'endpoint',
    })
  if (error) throw error
}

export async function deletePushSubscription(endpoint: string): Promise<void> {
  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', endpoint)
  if (error) throw error
}

// Forgets every device, not just this one. Needed because a household that
// re-installs browsers or stops using the app has no way to clear the rows the
// old endpoints left behind.
export async function deleteAllPushSubscriptions(): Promise<number> {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .delete()
    .not('endpoint', 'is', null)
    .select('endpoint')
  if (error) throw error
  return (data as { endpoint: string }[]).length
}

export async function countPushSubscriptions(): Promise<number> {
  const { count, error } = await supabase
    .from('push_subscriptions')
    .select('endpoint', { count: 'exact', head: true })
  if (error) throw error
  return count ?? 0
}

export async function sendTestPush(): Promise<{ sent: number }> {
  const res = await fetch(`${supabaseUrl}/functions/v1/send-to-buy-push`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      apikey: supabaseKey,
      authorization: `Bearer ${supabaseKey}`,
    },
    body: JSON.stringify({ force: true }),
  })
  const json = (await res.json().catch(() => ({}))) as {
    sent?: number
    error?: string
  }
  if (!res.ok || json.error) {
    throw new Error(json.error ?? `Push function failed (HTTP ${res.status})`)
  }
  return { sent: json.sent ?? 0 }
}
