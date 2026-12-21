import { createContext } from 'react'
import type {
  AllowedItem,
  Allocation,
  Meal,
  MealUntracked,
  MealWishlist,
  Purchase,
  Recipe,
  StockEntry,
  Supply,
  SupplyCategory,
  Unit,
} from '../lib/types'

export interface AppData {
  allowedItems: AllowedItem[]
  units: Unit[]
  entries: StockEntry[]
  purchases: Purchase[]
  meals: Meal[]
  allocations: Allocation[]
  wishlist: MealWishlist[]
  untracked: MealUntracked[]
  recipes: Recipe[]
  supplyCategories: SupplyCategory[]
  supplies: Supply[]
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
  run: (fn: () => Promise<void>) => Promise<boolean>
}

export const DataContext = createContext<AppData | null>(null)
