// Inventory maths shared by API routes and admin UI (no DB access).
import type { CostUnit, StockMovementType } from '@/types/db'
import { convertQty, isCostUnit } from '@/lib/costing'
import { round2 } from '@/lib/payments'

export const round3 = (n: number) => Math.round(n * 1000) / 1000

export const MOVEMENT_LABEL: Record<StockMovementType, string> = {
  opening: 'Opening stock',
  purchase: 'Purchase',
  usage: 'Used',
  wastage: 'Wasted',
  adjustment: 'Stock count',
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

interface IngredientLike {
  _id?: string
  id?: string
  name: string
  unit: CostUnit
  aliases?: string[]
  cost_per_unit?: number
}
const idOf = (i: IngredientLike) => String(i._id ?? i.id)

// The ingredient an expense line is a purchase of (by name or alias).
export function matchIngredient<T extends IngredientLike>(description: string, ingredients: T[]): T | undefined {
  const d = norm(description)
  return ingredients.find((i) => norm(i.name) === d || (i.aliases ?? []).some((a) => norm(a) === d))
}

// An expense's quantity in the ingredient's unit, or null if it can't convert.
export function purchaseQty(
  expense: { quantity?: number; unit?: string },
  ing: { unit: CostUnit }
): number | null {
  if (!(expense.quantity && expense.quantity > 0) || !isCostUnit(expense.unit)) return null
  const q = convertQty(expense.quantity, expense.unit, ing.unit)
  return q === null ? null : round3(q)
}

interface RecipeLike {
  _id?: string
  id?: string
  lines: { ingredient_id: string; quantity: number; unit: CostUnit }[]
}

// Ingredients needed for `meals` servings of each recipe, in ingredient units.
export function productionUsage(
  items: { recipe_id: string; meals: number }[],
  recipes: RecipeLike[],
  ingredients: IngredientLike[]
): { ingredient_id: string; quantity: number }[] {
  const rMap = new Map(recipes.map((r) => [String(r._id ?? r.id), r]))
  const iMap = new Map(ingredients.map((i) => [idOf(i), i]))
  const out = new Map<string, number>()
  for (const it of items) {
    const r = rMap.get(it.recipe_id)
    if (!r || !(it.meals > 0)) continue
    for (const l of r.lines) {
      const ing = iMap.get(l.ingredient_id)
      if (!ing) continue
      const q = convertQty(l.quantity, l.unit, ing.unit)
      if (q === null || !(q > 0)) continue
      out.set(l.ingredient_id, (out.get(l.ingredient_id) ?? 0) + q * it.meals)
    }
  }
  return [...out.entries()].map(([ingredient_id, q]) => ({ ingredient_id, quantity: round3(q) }))
}

interface MovementLike {
  ingredient_id: string
  type: StockMovementType
  quantity: number
  date: string
  cost_per_unit: number
}

// Tracking for an ingredient starts at its opening-stock entry (stock at the
// start of that day). Movements dated earlier are ignored; ingredients with no
// opening entry aren't tracked yet.
export function trackedMovements<T extends MovementLike>(movements: T[]): T[] {
  const opening = new Map<string, string>()
  for (const m of movements) if (m.type === 'opening') opening.set(m.ingredient_id, m.date)
  return movements.filter((m) => {
    const start = opening.get(m.ingredient_id)
    return start !== undefined && m.date >= start
  })
}

export function stockLevels(movements: MovementLike[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const m of trackedMovements(movements)) out.set(m.ingredient_id, (out.get(m.ingredient_id) ?? 0) + m.quantity)
  for (const [k, v] of out) out.set(k, round3(v))
  return out
}

export interface StockRow {
  opening: number
  purchased: number
  used: number // positive number
  wasted: number // positive number
  adjusted: number // signed (counts + opening entries in the period)
  closing: number
  purchase_value: number
  used_value: number // food cost actually consumed
  wasted_value: number
}

const emptyRow = (): StockRow => ({
  opening: 0, purchased: 0, used: 0, wasted: 0, adjusted: 0, closing: 0, purchase_value: 0, used_value: 0, wasted_value: 0,
})

// Per-ingredient movement summary for [from, to] (either end optional).
export function periodReport(movements: MovementLike[], from?: string, to?: string): Map<string, StockRow> {
  const rows = new Map<string, StockRow>()
  for (const m of trackedMovements(movements)) {
    if (to && m.date > to) continue
    const r = rows.get(m.ingredient_id) ?? emptyRow()
    rows.set(m.ingredient_id, r)
    if (from && m.date < from) {
      r.opening += m.quantity
      continue
    }
    const value = Math.abs(m.quantity) * (m.cost_per_unit || 0)
    if (m.type === 'purchase') {
      r.purchased += m.quantity
      r.purchase_value += value
    } else if (m.type === 'usage') {
      r.used += -m.quantity
      r.used_value += value
    } else if (m.type === 'wastage') {
      r.wasted += -m.quantity
      r.wasted_value += value
    } else r.adjusted += m.quantity
  }
  for (const r of rows.values()) {
    r.closing = round3(r.opening + r.purchased - r.used - r.wasted + r.adjusted)
    for (const k of ['opening', 'purchased', 'used', 'wasted', 'adjusted'] as const) r[k] = round3(r[k])
    for (const k of ['purchase_value', 'used_value', 'wasted_value'] as const) r[k] = round2(r[k])
  }
  return rows
}

export const fmtQty = (q: number, unit: string) =>
  `${q.toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${unit}`
