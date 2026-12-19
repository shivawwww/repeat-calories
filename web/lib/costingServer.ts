import { AnyBulkWriteOperation, Db } from 'mongodb'
import { todayISTDate } from '@/lib/datetime'
import { recipeCost } from '@/lib/costing'
import { IngredientDoc, RecipeCostSnapshot, RecipeDoc } from '@/types/db'

export async function ingredientMap(db: Db) {
  const list = await db.collection<IngredientDoc>('ingredients').find({}).toArray()
  return new Map(list.map((i) => [i._id, i]))
}

// Add (or replace today's) cost snapshot on each recipe whose cost changed.
// Past snapshots are never touched, so old orders keep the cost of their day.
export async function snapshotRecipes(db: Db, filter: Record<string, unknown> = {}) {
  const ings = await ingredientMap(db)
  const recipes = await db.collection<RecipeDoc>('recipes').find(filter).toArray()
  const today = todayISTDate()
  const ops: AnyBulkWriteOperation<RecipeDoc>[] = []

  for (const r of recipes) {
    const c = recipeCost(r, ings)
    const snap: RecipeCostSnapshot = { from: today, food_cost: c.food_cost, total_cost: c.total_cost, selling_price: r.selling_price }
    const history = [...(r.cost_history ?? [])]
    const last = history[history.length - 1]
    if (last && last.food_cost === snap.food_cost && last.total_cost === snap.total_cost && last.selling_price === snap.selling_price) continue
    if (last?.from === today) history[history.length - 1] = snap
    else history.push(snap)
    ops.push({ updateOne: { filter: { _id: r._id }, update: { $set: { cost_history: history } } } })
  }
  if (ops.length) await db.collection<RecipeDoc>('recipes').bulkWrite(ops)
  return ops.length
}
