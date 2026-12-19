import { v4 as uuidv4 } from 'uuid'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST } from '@/lib/datetime'
import { STARTER_INGREDIENTS, STARTER_RECIPES } from '@/lib/costing'
import { snapshotRecipes } from '@/lib/costingServer'
import { resyncAllPurchases } from '@/lib/inventoryServer'
import { IngredientDoc, RecipeDoc } from '@/types/db'

// POST /api/admin/costing/seed — one-time import of the meal-plan sheet's
// recipes (quantities only, rates 0). Refuses if any recipe already exists.
export async function POST() {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const db = await getDb()
  if (await db.collection<RecipeDoc>('recipes').countDocuments({}, { limit: 1 })) return fail('Recipes already exist', 400)

  const now = nowIST()
  const ingCol = db.collection<IngredientDoc>('ingredients')
  const existing = await ingCol.find({}).toArray()
  const idByKey: Record<string, string> = {}
  const newIngs: IngredientDoc[] = []
  for (const s of STARTER_INGREDIENTS) {
    const hit = existing.find((e) => e.name.toLowerCase() === s.name.toLowerCase())
    if (hit) {
      idByKey[s.key] = hit._id
      continue
    }
    const doc: IngredientDoc = { _id: uuidv4(), name: s.name, unit: s.unit, cost_per_unit: 0, aliases: [], cost_history: [], created_at: now, updated_at: now }
    idByKey[s.key] = doc._id
    newIngs.push(doc)
  }
  if (newIngs.length) await ingCol.insertMany(newIngs)

  const recipes: RecipeDoc[] = STARTER_RECIPES.map((r) => ({
    _id: uuidv4(),
    name: r.name,
    lines: r.lines.map((l) => ({ ingredient_id: idByKey[l.key], quantity: l.quantity, unit: l.unit })),
    packaging_cost: 0,
    delivery_cost: 0,
    other_cost: 0,
    selling_price: 0,
    ...(r.notes ? { notes: r.notes } : {}),
    is_active: true,
    cost_history: [],
    created_at: now,
    updated_at: now,
  }))
  await db.collection<RecipeDoc>('recipes').insertMany(recipes)
  await snapshotRecipes(db)
  await resyncAllPurchases(db)
  return success('Starter recipes imported', { ingredients: newIngs.length, recipes: recipes.length }, { status: 201 })
}
