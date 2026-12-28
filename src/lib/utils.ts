export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export function fmtQty(n: number): string {
  return String(round2(n))
}

const costFormatter = new Intl.NumberFormat('en-SG', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function fmtCost(n: number): string {
  return `S$${costFormatter.format(n)}`
}

export function formatTime12(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':')
  const h = Number(hStr)
  if (!Number.isFinite(h) || !mStr) return hhmm
  const period = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${hour12}:${mStr} ${period}`
}

// A meal counts as saved to Recipes when a recipe carries the same name
// (trimmed, case-insensitive). There is no stored link between a meal and the
// recipe it was snapshot into — save_meal_to_recipe always inserts a new
// recipe — so the name is the identity both the meal dialog and the week-view
// cards use for the already-saved indication.
export function isSavedToRecipes(
  mealName: string,
  recipes: { name: string }[],
): boolean {
  const target = mealName.trim().toLowerCase()
  if (!target) return false
  return recipes.some((r) => r.name.trim().toLowerCase() === target)
}

export function mealDetailsLabel(meal: {
  meal_time: string | null
  people: number | null
}): string | null {
  const parts: string[] = []
  if (meal.meal_time) parts.push(formatTime12(meal.meal_time))
  if (meal.people != null) {
    parts.push(`${meal.people} ${meal.people === 1 ? 'person' : 'people'}`)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}
