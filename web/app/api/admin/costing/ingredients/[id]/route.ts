import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST, todayISTDate } from '@/lib/datetime'
import { parseIngredient } from '@/lib/costingInput'
import { snapshotRecipes } from '@/lib/costingServer'
import { resyncAllPurchases } from '@/lib/inventoryServer'
import { IngredientDoc, RecipeDoc, StockMovementDoc } from '@/types/db'

// PATCH /api/admin/costing/ingredients/:id { name?, unit?, cost_per_unit?, aliases?, source? }
// A cost change is logged in cost_history (dated today) and every recipe using
// the ingredient gets a new cost snapshot — earlier snapshots stay as they were.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const body = await req.json().catch(() => null)
  const parsed = parseIngredient(body ?? {}, true)
  if ('error' in parsed) return fail(parsed.error!, 400)
  const v = parsed.value

  const db = await getDb()
  const col = db.collection<IngredientDoc>('ingredients')
  const cur = await col.findOne({ _id: id })
  if (!cur) return fail('Ingredient not found', 404)

  const set: Record<string, unknown> = { ...v, updated_at: nowIST() }
  const unitChanged = v.unit !== undefined && v.unit !== cur.unit
  const costChanged = v.cost_per_unit !== undefined && v.cost_per_unit !== cur.cost_per_unit
  if (unitChanged && v.cost_per_unit === undefined) return fail('Changing the unit needs a new cost for that unit', 400)
  if (unitChanged && (await db.collection<StockMovementDoc>('stock_movements').countDocuments({ ingredient_id: id }, { limit: 1 })))
    return fail('This ingredient already has stock recorded in ' + cur.unit + ' — add a new ingredient for the other unit', 400)
  if (costChanged || unitChanged) {
    const today = todayISTDate()
    const entry = { from: today, cost_per_unit: v.cost_per_unit!, source: body?.source === 'purchase' ? 'purchase' : 'manual' } as const
    const history = (cur.cost_history ?? []).filter((h) => h.from !== today)
    set.cost_history = [...history, entry]
  }
  await col.updateOne({ _id: id }, { $set: set })
  const updated = costChanged || unitChanged ? await snapshotRecipes(db, { 'lines.ingredient_id': id }) : 0
  const namesChanged =
    (v.name !== undefined && v.name !== cur.name) || (v.aliases !== undefined && v.aliases.join('|') !== cur.aliases.join('|'))
  if (namesChanged) await resyncAllPurchases(db)
  return success('Ingredient updated', { id, recipes_updated: updated })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const db = await getDb()
  const used = await db.collection<RecipeDoc>('recipes').find({ 'lines.ingredient_id': id }, { projection: { name: 1 } }).toArray()
  if (used.length) return fail(`Used in ${used.map((r) => r.name).join(', ')} — remove it from those recipes first`, 400)
  const manual = await db
    .collection<StockMovementDoc>('stock_movements')
    .countDocuments({ ingredient_id: id, expense_id: { $exists: false } }, { limit: 1 })
  if (manual) return fail('This ingredient has stock history (production / counts / wastage) — it can’t be deleted', 400)
  const res = await db.collection<IngredientDoc>('ingredients').deleteOne({ _id: id })
  if (!res.deletedCount) return fail('Ingredient not found', 404)
  await resyncAllPurchases(db)
  return success('Ingredient deleted', { id })
}
