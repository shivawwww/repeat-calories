import { NextRequest } from 'next/server'
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST, todayISTDate } from '@/lib/datetime'
import { isValidDate, parseAmount } from '@/lib/adminValidation'
import { round3, trackedMovements } from '@/lib/inventory'
import { allMovements } from '@/lib/inventoryServer'
import { IngredientDoc, StockMovementDoc } from '@/types/db'

// POST /api/admin/inventory/movements
//   { ingredient_id, kind: 'opening', quantity, date }  start tracking (stock at start of that day; replaces an earlier opening)
//   { ingredient_id, kind: 'wastage', quantity, date, note }  quantity thrown away (positive)
//   { ingredient_id, kind: 'count',   quantity, date, note }  actual stock counted at end of that day
export async function POST(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const body = await req.json().catch(() => null)
  const { ingredient_id, kind, note } = body ?? {}
  const date = body?.date ?? todayISTDate()
  if (!['opening', 'wastage', 'count'].includes(kind)) return fail('kind must be opening, wastage or count', 400)
  if (!isValidDate(date) || date > todayISTDate()) return fail('Pick a date up to today', 400)
  const qty = parseAmount(body?.quantity)
  if (qty === null || (kind === 'wastage' && qty <= 0)) return fail('Enter a valid quantity', 400)

  const db = await getDb()
  const ing = await db.collection<IngredientDoc>('ingredients').findOne({ _id: ingredient_id })
  if (!ing) return fail('Ingredient not found', 404)
  const col = db.collection<StockMovementDoc>('stock_movements')
  const movs = await allMovements(db)
  const tracked = movs.some((m) => m.ingredient_id === ing._id && m.type === 'opening')
  if (kind !== 'opening' && !tracked) return fail(`Set opening stock for ${ing.name} first`, 400)

  const base = {
    _id: uuidv4(),
    ingredient_id: ing._id,
    date,
    cost_per_unit: ing.cost_per_unit || 0,
    note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : undefined,
    created_at: nowIST(),
  }

  if (kind === 'opening') {
    await col.deleteMany({ ingredient_id: ing._id, type: 'opening' })
    await col.insertOne({ ...base, type: 'opening', quantity: round3(qty) })
    return success('Opening stock set', { quantity: qty })
  }
  if (kind === 'wastage') {
    await col.insertOne({ ...base, type: 'wastage', quantity: -round3(qty) })
    return success('Wastage recorded', { quantity: qty })
  }

  // Count: stock at the end of `date` per records → record the difference.
  const before = trackedMovements(movs)
    .filter((m) => m.ingredient_id === ing._id && m.date <= date)
    .reduce((s, m) => s + m.quantity, 0)
  const diff = round3(qty - before)
  if (diff === 0) return success('Stock matches — nothing to adjust', { difference: 0 })
  await col.insertOne({ ...base, type: 'adjustment', quantity: diff, note: base.note ?? `Counted ${qty} ${ing.unit}` })
  return success('Stock count saved', { difference: diff })
}
