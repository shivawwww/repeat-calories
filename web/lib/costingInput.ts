import { parseAmount } from '@/lib/adminValidation'
import { isCostUnit } from '@/lib/costing'
import { CostUnit, RecipeLineDoc } from '@/types/db'

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)

export function parseIngredient(body: Record<string, unknown>, partial: boolean) {
  const out: { name?: string; unit?: CostUnit; cost_per_unit?: number; aliases?: string[]; reorder_level?: number } = {}
  if (!partial || 'name' in body) {
    const n = str(body.name, 80)
    if (!n) return { error: 'Ingredient name is required' }
    out.name = n
  }
  if (!partial || 'unit' in body) {
    if (!isCostUnit(body.unit)) return { error: 'Invalid unit' }
    out.unit = body.unit
  }
  if (!partial || 'cost_per_unit' in body) {
    const c = parseAmount(body.cost_per_unit ?? 0)
    if (c === null) return { error: 'Cost must be 0 or more' }
    out.cost_per_unit = c
  }
  if ('reorder_level' in body) {
    const r = parseAmount(body.reorder_level ?? 0)
    if (r === null) return { error: 'Low-stock level must be 0 or more' }
    out.reorder_level = r
  }
  if ('aliases' in body) {
    if (!Array.isArray(body.aliases)) return { error: 'aliases must be a list' }
    out.aliases = [...new Set(body.aliases.map((a) => str(a, 120)).filter((a): a is string => !!a))].slice(0, 20)
  }
  return { value: out }
}

export function parseRecipe(body: Record<string, unknown>, partial: boolean, ingredientIds: Set<string>) {
  const out: {
    name?: string
    menu_item_id?: string | null
    lines?: RecipeLineDoc[]
    packaging_cost?: number
    delivery_cost?: number
    other_cost?: number
    selling_price?: number
    notes?: string | null
  } = {}
  if (!partial || 'name' in body) {
    const n = str(body.name, 80)
    if (!n) return { error: 'Recipe name is required' }
    out.name = n
  }
  if (!partial || 'lines' in body) {
    if (!Array.isArray(body.lines)) return { error: 'lines must be a list' }
    const lines: RecipeLineDoc[] = []
    for (const l of body.lines as Record<string, unknown>[]) {
      if (typeof l?.ingredient_id !== 'string' || !ingredientIds.has(l.ingredient_id)) return { error: 'Unknown ingredient in recipe' }
      const q = parseAmount(l.quantity ?? 0)
      if (q === null) return { error: 'Quantity must be 0 or more' }
      if (!isCostUnit(l.unit)) return { error: 'Invalid unit in recipe' }
      lines.push({ ingredient_id: l.ingredient_id, quantity: q, unit: l.unit })
    }
    out.lines = lines
  }
  for (const k of ['packaging_cost', 'delivery_cost', 'other_cost', 'selling_price'] as const) {
    if (partial && !(k in body)) continue
    const v = parseAmount(body[k] ?? 0)
    if (v === null) return { error: `${k.replace('_', ' ')} must be 0 or more` }
    out[k] = v
  }
  if ('menu_item_id' in body) out.menu_item_id = str(body.menu_item_id, 64) ?? null
  if ('notes' in body) out.notes = str(body.notes, 300) ?? null
  return { value: out }
}
