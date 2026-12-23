export interface AllowedItem {
  id: string
  name: string
  unit: string
  created_at: string
}

export interface Unit {
  id: string
  name: string
  created_at: string
}

export interface StockEntry {
  id: string
  item_id: string
  quantity: number
  unit: string
  expiry_date: string | null
  cost: number | null
  added_at: string
  consumed_at: string | null
  deleted_at: string | null
  deleted_why: string | null
  items?: { name: string }
}

export interface Purchase {
  id: string
  item_name: string
  quantity: number
  unit: string
  expiry_date: string | null
  cost: number | null
  purchased_at: string
}

export type MealSlot = 'breakfast' | 'lunch' | 'dinner'

export interface Meal {
  id: string
  name: string
  day: number
  slot: MealSlot
  meal_time: string | null
  people: number | null
  recipe_url: string | null
  photo_path: string | null
  remarks: string | null
  cooked: boolean
  created_at: string
}

export interface MealWishlist {
  id: string
  meal_id: string | null
  allowed_item_id: string
  unit: string
  quantity: number
  created_at: string
  allowed_items?: { id: string; name: string; unit: string }
}

export interface Allocation {
  id: string
  meal_id: string
  item_id: string
  unit: string
  quantity: number
  items?: { id: string; name: string }
}

export interface MealUntracked {
  id: string
  meal_id: string
  name: string
  unit: string
  quantity: number
  created_at: string
}

export interface RecipeIngredient {
  id: string
  recipe_id: string
  allowed_item_id: string
  unit: string
  quantity: number
  allowed_items?: { id: string; name: string; unit: string }
}

export interface RecipeUntracked {
  id: string
  recipe_id: string
  name: string
  unit: string
  quantity: number
  created_at: string
}

export interface Recipe {
  id: string
  name: string
  recipe_url: string | null
  photo_path: string | null
  remarks: string | null
  created_at: string
  recipe_ingredients?: RecipeIngredient[]
  recipe_untracked?: RecipeUntracked[]
}

export interface SupplyCategory {
  id: string
  name: string
  sort_order: number
  created_at: string
}

export interface Supply {
  id: string
  category_id: string
  name: string
  need: boolean
  brand: string | null
  link: string | null
  photo_path: string | null
  sort_order: number
  created_at: string
}

export interface PushSettings {
  enabled: boolean
  time: string
  timezone: string
  last_sent_on: string | null
  last_attempt_at: string | null
}

export interface PushSendLog {
  id: number
  attempted_at: string
  trigger: 'schedule' | 'test'
  sent: number
  expired: number
  error: string | null
}

export interface InventoryRow {
  itemId: string
  name: string
  unit: string
  total: number
  allocated: number
  leftover: number
  earliestExpiry: string | null
  entries: StockEntry[]
}

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

export const SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner']

export const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
}
