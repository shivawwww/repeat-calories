import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST } from '@/lib/datetime'
import { parseRecipe } from '@/lib/costingInput'
import { snapshotRecipes } from '@/lib/costingServer'
import { IngredientDoc, MealPlanSettingsDoc, RecipeDoc } from '@/types/db'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const body = await req.json().catch(() => null)
  const db = await getDb()
  const col = db.collection<RecipeDoc>('recipes')
  if (!(await col.findOne({ _id: id }, { projection: { _id: 1 } }))) return fail('Recipe not found', 404)

  const ids = new Set((await db.collection<IngredientDoc>('ingredients').find({}, { projection: { _id: 1 } }).toArray()).map((i) => i._id))
  const parsed = parseRecipe(body ?? {}, true, ids)
  if ('error' in parsed) return fail(parsed.error!, 400)
  const { menu_item_id, notes, ...rest } = parsed.value

  const set: Record<string, unknown> = { ...rest, updated_at: nowIST() }
  const unset: Record<string, ''> = {}
  if (menu_item_id) set.menu_item_id = menu_item_id
  else if (menu_item_id === null) unset.menu_item_id = ''
  if (notes) set.notes = notes
  else if (notes === null) unset.notes = ''
  if (typeof body?.is_active === 'boolean') set.is_active = body.is_active

  await col.updateOne({ _id: id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) })
  await snapshotRecipes(db, { _id: id })
  return success('Recipe updated', { id })
}

// Recipes with cost history are archived (hidden) rather than deleted, so past
// profit figures keep their costs. Brand-new ones with no history are deleted.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const db = await getDb()
  const plan = await db.collection<MealPlanSettingsDoc>('settings').findOne({ _id: 'meal_plan' })
  const inPlan =
    plan &&
    [plan.lunch, plan.dinner, plan.lunch_custom, plan.dinner_custom].some((m) => Object.values(m ?? {}).includes(id))
  if (inPlan) return fail('This menu is used on the daily menu in Costing — change that first', 400)

  const col = db.collection<RecipeDoc>('recipes')
  const r = await col.findOne({ _id: id })
  if (!r) return fail('Recipe not found', 404)
  if ((r.cost_history?.length ?? 0) > 1) {
    await col.updateOne({ _id: id }, { $set: { is_active: false, updated_at: nowIST() } })
    return success('Recipe archived', { id, archived: true })
  }
  await col.deleteOne({ _id: id })
  return success('Recipe deleted', { id, archived: false })
}
