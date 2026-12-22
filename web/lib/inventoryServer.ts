import { Db } from 'mongodb'
import { v4 as uuidv4 } from 'uuid'
import { nowIST, todayISTDate } from '@/lib/datetime'
import { isCostUnit } from '@/lib/costing'
import { snapshotRecipes } from '@/lib/costingServer'
import { matchIngredient, purchaseQty, round3, stockLevels } from '@/lib/inventory'
import { round2 } from '@/lib/payments'
import { ExpenseDoc, IngredientDoc, ProductionDoc, StockMovementDoc } from '@/types/db'

const movements = (db: Db) => db.collection<StockMovementDoc>('stock_movements')

// Keep an expense's stock purchase in step with the expense: called after add,
// edit and delete. Only expenses with a quantity whose item matches an
// ingredient (name or alias) and whose unit converts become stock.
export async function syncExpenseStock(db: Db, expense: ExpenseDoc | null, expenseId: string) {
  await movements(db).deleteMany({ expense_id: expenseId })
  if (!expense) return null
  const ings = await db.collection<IngredientDoc>('ingredients').find({}).toArray()
  const ing = matchIngredient(expense.description, ings)
  if (!ing) return null
  const q = purchaseQty(expense, ing)
  if (q === null || q <= 0) return null
  const doc: StockMovementDoc = {
    _id: uuidv4(),
    ingredient_id: ing._id,
    type: 'purchase',
    quantity: q,
    date: expense.date,
    cost_per_unit: round2(expense.amount / q),
    expense_id: expenseId,
    created_at: nowIST(),
  }
  await movements(db).insertOne(doc)
  return { ingredient: ing.name, quantity: q, unit: ing.unit }
}

// Current stock per tracked ingredient id (ingredient units).
export async function currentStock(db: Db): Promise<Map<string, number>> {
  return stockLevels(await allMovements(db))
}

export const allMovements = (db: Db) =>
  movements(db)
    .find({}, { projection: { ingredient_id: 1, type: 1, quantity: 1, date: 1, cost_per_unit: 1 } })
    .toArray()

// Record (or re-record) one meal's production for a day: replaces any earlier
// record for the same date + meal so stock is never deducted twice.
export async function saveProduction(
  db: Db,
  input: Pick<ProductionDoc, 'date' | 'meal' | 'items' | 'usage' | 'note'>
): Promise<ProductionDoc> {
  const col = db.collection<ProductionDoc>('productions')
  const now = nowIST()
  const existing = await col.findOne({ date: input.date, meal: input.meal })
  const id = existing?._id ?? uuidv4()

  const ings = new Map((await db.collection<IngredientDoc>('ingredients').find({}).toArray()).map((i) => [i._id, i]))
  await movements(db).deleteMany({ production_id: id })
  const docs: StockMovementDoc[] = input.usage
    .filter((u) => u.quantity > 0 && ings.has(u.ingredient_id))
    .map((u) => ({
      _id: uuidv4(),
      ingredient_id: u.ingredient_id,
      type: 'usage',
      quantity: -round3(u.quantity),
      date: input.date,
      cost_per_unit: ings.get(u.ingredient_id)!.cost_per_unit || 0,
      production_id: id,
      note: `${input.meal} production`,
      created_at: now,
    }))
  if (docs.length) await movements(db).insertMany(docs)

  const doc: ProductionDoc = {
    _id: id,
    ...input,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }
  await col.replaceOne({ _id: id }, doc, { upsert: true })
  return doc
}

export async function deleteProduction(db: Db, id: string) {
  await movements(db).deleteMany({ production_id: id })
  const res = await db.collection<ProductionDoc>('productions').deleteOne({ _id: id })
  return res.deletedCount > 0
}

// Rebuild every expense-linked purchase movement (after an ingredient is added,
// renamed or its matching names change). Idempotent.
export async function resyncAllPurchases(db: Db) {
  const ings = await db.collection<IngredientDoc>('ingredients').find({}).toArray()
  const expenses = await db.collection<ExpenseDoc>('expenses').find({ quantity: { $gt: 0 } }).toArray()
  const now = nowIST()
  const docs: StockMovementDoc[] = []
  for (const e of expenses) {
    const ing = matchIngredient(e.description, ings)
    const q = ing ? purchaseQty(e, ing) : null
    if (!ing || q === null || q <= 0) continue
    docs.push({
      _id: uuidv4(),
      ingredient_id: ing._id,
      type: 'purchase',
      quantity: q,
      date: e.date,
      cost_per_unit: round2(e.amount / q),
      expense_id: e._id,
      created_at: now,
    })
  }
  await movements(db).deleteMany({ type: 'purchase', expense_id: { $exists: true } })
  if (docs.length) await movements(db).insertMany(docs)
  return docs.length
}

// "Add to stock" on an expense: make sure the item is a tracked stock
// ingredient (create it / start tracking on the purchase date if needed) and
// take its rate from this purchase. syncExpenseStock then adds the quantity.
export async function ensureStockItem(db: Db, expense: ExpenseDoc): Promise<string | null> {
  const unit = expense.unit
  if (!(expense.quantity && expense.quantity > 0) || !isCostUnit(unit)) return null
  const col = db.collection<IngredientDoc>('ingredients')
  const ings = await col.find({}).toArray()
  let ing = matchIngredient(expense.description, ings)
  const now = nowIST()
  if (!ing) {
    // Price kg/L items per kg/L even when bought in g/ml.
    const baseUnit = unit === 'g' ? 'kg' : unit === 'ml' ? 'L' : unit
    ing = {
      _id: uuidv4(),
      name: expense.description.trim(),
      unit: baseUnit,
      cost_per_unit: 0,
      aliases: [],
      cost_history: [],
      created_at: now,
      updated_at: now,
    }
    await col.insertOne(ing)
  }
  const q = purchaseQty(expense, ing)
  if (q === null || q <= 0) return null // unit doesn't convert (e.g. pcs vs kg)

  // Start tracking from the purchase date if it isn't tracked yet.
  const opening = await movements(db).findOne({ ingredient_id: ing._id, type: 'opening' })
  if (!opening) {
    await movements(db).insertOne({
      _id: uuidv4(),
      ingredient_id: ing._id,
      type: 'opening',
      quantity: 0,
      date: expense.date,
      cost_per_unit: 0,
      note: 'Started from a purchase',
      created_at: now,
    })
  }

  // Latest purchase sets the rate (dated today, like a manual rate change).
  const rate = round2(expense.amount / q)
  if (rate > 0 && Math.abs(rate - ing.cost_per_unit) > 0.005) {
    const today = todayISTDate()
    const history = (ing.cost_history ?? []).filter((h) => h.from !== today)
    await col.updateOne(
      { _id: ing._id },
      { $set: { cost_per_unit: rate, cost_history: [...history, { from: today, cost_per_unit: rate, source: 'purchase' }], updated_at: now } }
    )
    await snapshotRecipes(db, { 'lines.ingredient_id': ing._id })
  }
  return ing._id
}
