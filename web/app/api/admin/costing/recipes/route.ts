import { NextRequest } from 'next/server'
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST } from '@/lib/datetime'
import { parseRecipe } from '@/lib/costingInput'
import { snapshotRecipes } from '@/lib/costingServer'
import { IngredientDoc, RecipeDoc } from '@/types/db'

// POST /api/admin/costing/recipes
// { name, lines:[{ingredient_id, quantity, unit}], packaging_cost, delivery_cost, other_cost, selling_price, menu_item_id?, notes? }
export async function POST(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const body = await req.json().catch(() => null)
  const db = await getDb()
  const ids = new Set((await db.collection<IngredientDoc>('ingredients').find({}, { projection: { _id: 1 } }).toArray()).map((i) => i._id))
  const parsed = parseRecipe(body ?? {}, false, ids)
  if ('error' in parsed) return fail(parsed.error!, 400)
  const v = parsed.value

  const now = nowIST()
  const doc: RecipeDoc = {
    _id: uuidv4(),
    name: v.name!,
    lines: v.lines!,
    packaging_cost: v.packaging_cost ?? 0,
    delivery_cost: v.delivery_cost ?? 0,
    other_cost: v.other_cost ?? 0,
    selling_price: v.selling_price ?? 0,
    ...(v.menu_item_id ? { menu_item_id: v.menu_item_id } : {}),
    ...(v.notes ? { notes: v.notes } : {}),
    is_active: true,
    cost_history: [],
    created_at: now,
    updated_at: now,
  }
  await db.collection<RecipeDoc>('recipes').insertOne(doc)
  await snapshotRecipes(db, { _id: doc._id })
  return success('Recipe added', { id: doc._id }, { status: 201 })
}
