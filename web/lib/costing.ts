// Recipe costing maths, shared by API routes and the admin UI (no DB access).
import type { CostUnit } from '@/types/db'
import { round2 } from '@/lib/payments'

export const COST_UNITS: CostUnit[] = ['kg', 'g', 'L', 'ml', 'pcs', 'dozen', 'pack', 'box', 'bunch', 'serving']

// Units in the same group convert by factor (to the group's base unit).
const UNIT_BASE: Record<CostUnit, { group: string; factor: number }> = {
  kg: { group: 'mass', factor: 1000 },
  g: { group: 'mass', factor: 1 },
  L: { group: 'volume', factor: 1000 },
  ml: { group: 'volume', factor: 1 },
  pcs: { group: 'count', factor: 1 },
  dozen: { group: 'count', factor: 12 },
  pack: { group: 'pack', factor: 1 },
  box: { group: 'box', factor: 1 },
  bunch: { group: 'bunch', factor: 1 },
  serving: { group: 'serving', factor: 1 },
}

export const isCostUnit = (u: unknown): u is CostUnit => typeof u === 'string' && u in UNIT_BASE

// Units a recipe line may use for an ingredient priced in `unit`.
export const compatibleUnits = (unit: CostUnit): CostUnit[] =>
  COST_UNITS.filter((u) => UNIT_BASE[u].group === UNIT_BASE[unit].group)

// qty in `from` units expressed in `to` units; null when they can't convert (g → pcs).
export function convertQty(qty: number, from: CostUnit, to: CostUnit): number | null {
  const a = UNIT_BASE[from]
  const b = UNIT_BASE[to]
  if (!a || !b || a.group !== b.group) return null
  return (qty * a.factor) / b.factor
}

interface IngredientLike {
  id?: string
  _id?: string
  name: string
  unit: CostUnit
  cost_per_unit: number
}
interface LineLike {
  ingredient_id: string
  quantity: number
  unit: CostUnit
}
interface RecipeLike {
  lines: LineLike[]
  packaging_cost: number
  delivery_cost: number
  other_cost: number
  selling_price: number
  cost_history?: { from: string; food_cost: number; total_cost: number; selling_price: number }[]
}

export interface LineCost {
  ingredient?: IngredientLike
  cost: number
  problem?: 'missing_ingredient' | 'unit_mismatch' | 'no_rate' | 'no_quantity'
}

export function lineCost(line: LineLike, ing: IngredientLike | undefined): LineCost {
  if (!ing) return { cost: 0, problem: 'missing_ingredient' }
  if (!(line.quantity > 0)) return { ingredient: ing, cost: 0, problem: 'no_quantity' }
  const q = convertQty(line.quantity, line.unit, ing.unit)
  if (q === null) return { ingredient: ing, cost: 0, problem: 'unit_mismatch' }
  if (!(ing.cost_per_unit > 0)) return { ingredient: ing, cost: 0, problem: 'no_rate' }
  return { ingredient: ing, cost: round2(q * ing.cost_per_unit) }
}

export interface RecipeCost {
  lines: LineCost[]
  food_cost: number
  extras: number
  total_cost: number
  selling_price: number
  contribution: number
  margin_pct: number | null // contribution ÷ selling price
  food_cost_pct: number | null
  problems: number // lines that couldn't be costed
}

export function recipeCost(recipe: RecipeLike, ingredients: Map<string, IngredientLike>, sellingPrice?: number): RecipeCost {
  const lines = recipe.lines.map((l) => lineCost(l, ingredients.get(l.ingredient_id)))
  const food_cost = round2(lines.reduce((s, l) => s + l.cost, 0))
  const extras = round2((recipe.packaging_cost || 0) + (recipe.delivery_cost || 0) + (recipe.other_cost || 0))
  const total_cost = round2(food_cost + extras)
  const price = sellingPrice ?? recipe.selling_price ?? 0
  const contribution = round2(price - total_cost)
  return {
    lines,
    food_cost,
    extras,
    total_cost,
    selling_price: price,
    contribution,
    margin_pct: price > 0 ? round2((contribution / price) * 100) : null,
    food_cost_pct: price > 0 ? round2((food_cost / price) * 100) : null,
    problems: lines.filter((l) => l.problem).length,
  }
}

// The cost a recipe had on a given day (falls back to its earliest snapshot).
export function costOn(recipe: RecipeLike, date: string) {
  const h = recipe.cost_history ?? []
  let best = h[0]
  for (const s of h) if (s.from <= date && (!best || s.from >= best.from)) best = s
  return best
}

// ---- Latest purchase rate (from Expenses) ----

interface PurchaseLike {
  description: string
  date: string
  quantity?: number
  unit?: string
  rate?: number
  amount: number
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

// Most recent expense matching the ingredient's name/aliases that has a
// quantity + unit, converted to the ingredient's unit price.
export function latestPurchaseRate(
  ing: { name: string; unit: CostUnit; aliases?: string[] },
  purchases: PurchaseLike[]
): { cost_per_unit: number; date: string; description: string; label: string } | null {
  const names = new Set([ing.name, ...(ing.aliases ?? [])].map(norm))
  const sorted = [...purchases].sort((a, b) => (a.date < b.date ? 1 : -1))
  for (const p of sorted) {
    if (!names.has(norm(p.description)) || !(p.quantity && p.quantity > 0) || !isCostUnit(p.unit)) continue
    const perPurchaseUnit = p.rate && p.rate > 0 ? p.rate : p.amount / p.quantity
    const oneIngUnitInPurchaseUnits = convertQty(1, ing.unit, p.unit)
    if (oneIngUnitInPurchaseUnits === null) continue
    const cost = round2(perPurchaseUnit * oneIngUnitInPurchaseUnits)
    return {
      cost_per_unit: cost,
      date: p.date,
      description: p.description,
      label: `${p.quantity} ${p.unit} for ₹${p.amount.toLocaleString('en-IN')}`,
    }
  }
  return null
}

// ---- Starter recipes from assets/Meal_Plan_Nutrition-3.xlsx (quantities only; rates start at 0) ----

export const STARTER_INGREDIENTS: { key: string; name: string; unit: CostUnit }[] = [
  { key: 'chicken', name: 'Chicken breast', unit: 'kg' },
  { key: 'rice', name: 'Rice', unit: 'kg' },
  { key: 'salad', name: 'Salad vegetables', unit: 'kg' },
  { key: 'soya', name: 'Soya chunks', unit: 'kg' },
  { key: 'dressing', name: 'Light dressing', unit: 'serving' },
  { key: 'marinade', name: 'Curd / tandoori marinade', unit: 'kg' },
  { key: 'chapathi', name: 'Wheat chapathi', unit: 'pcs' },
  { key: 'veg', name: 'Vegetables (wrap)', unit: 'kg' },
  { key: 'sauce', name: 'Light sauce', unit: 'serving' },
  { key: 'paneer', name: 'Low-fat paneer', unit: 'kg' },
  { key: 'eggs', name: 'Eggs', unit: 'pcs' },
]

export const STARTER_RECIPES: { name: string; notes?: string; lines: { key: string; quantity: number; unit: CostUnit }[] }[] = [
  {
    name: 'Chicken Protein Meal',
    lines: [
      { key: 'chicken', quantity: 160, unit: 'g' },
      { key: 'rice', quantity: 180, unit: 'g' },
      { key: 'salad', quantity: 100, unit: 'g' },
    ],
    notes: 'Sheet weights may be cooked weights — cost uses what you buy (raw).',
  },
  {
    name: 'Veg Protein Meal',
    lines: [
      { key: 'soya', quantity: 75, unit: 'g' },
      { key: 'rice', quantity: 180, unit: 'g' },
      { key: 'salad', quantity: 100, unit: 'g' },
    ],
  },
  {
    name: 'Chicken Caesar Salad',
    lines: [
      { key: 'chicken', quantity: 120, unit: 'g' },
      { key: 'salad', quantity: 100, unit: 'g' },
      { key: 'dressing', quantity: 1, unit: 'serving' },
    ],
  },
  {
    name: 'Tandoori Chicken Salad',
    lines: [
      { key: 'chicken', quantity: 120, unit: 'g' },
      { key: 'salad', quantity: 100, unit: 'g' },
      { key: 'marinade', quantity: 100, unit: 'g' },
    ],
  },
  {
    name: 'Chicken Wrap',
    lines: [
      { key: 'chicken', quantity: 120, unit: 'g' },
      { key: 'chapathi', quantity: 2, unit: 'pcs' },
      { key: 'veg', quantity: 100, unit: 'g' },
      { key: 'sauce', quantity: 1, unit: 'serving' },
    ],
  },
  {
    name: 'Paneer Wrap',
    lines: [
      { key: 'paneer', quantity: 100, unit: 'g' },
      { key: 'chapathi', quantity: 2, unit: 'pcs' },
      { key: 'veg', quantity: 100, unit: 'g' },
    ],
  },
  {
    name: 'Boiled Egg Wrap',
    lines: [
      { key: 'eggs', quantity: 0, unit: 'pcs' },
      { key: 'chapathi', quantity: 2, unit: 'pcs' },
      { key: 'veg', quantity: 100, unit: 'g' },
      { key: 'sauce', quantity: 1, unit: 'serving' },
    ],
    notes: 'Sheet says "eggs + whites, ~45 g protein" — set how many eggs you use.',
  },
]

// ---- Which recipe an order is costed with ----

type DayMap = Partial<Record<'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat', string | null>>
export interface PlanLike {
  lunch?: DayMap
  dinner?: DayMap
  lunch_custom?: DayMap
  dinner_custom?: DayMap
}
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const dayOf = (date: string) => DAY_KEYS[new Date(date + 'T00:00:00Z').getUTCDay()]

// The weekly-menu recipe for a meal on a date. Custom orders use the day's
// custom recipe when one is set, otherwise the day's menu.
export function planRecipeId(
  plan: PlanLike | null | undefined,
  meal: 'lunch' | 'dinner',
  variant: string | undefined,
  date: string
): string | null {
  if (!plan) return null
  const d = dayOf(date)
  if (variant === 'custom') {
    const c = (meal === 'lunch' ? plan.lunch_custom : plan.dinner_custom)?.[d]
    if (c) return c
  }
  return plan[meal]?.[d] ?? null
}
