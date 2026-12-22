import { NextRequest } from 'next/server'
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST, todayISTDate } from '@/lib/datetime'
import { isValidDate, parseAmount } from '@/lib/adminValidation'
import { convertQty, isCostUnit } from '@/lib/costing'
import { matchIngredient, round3, trackedMovements } from '@/lib/inventory'
import { round2 } from '@/lib/payments'
import { allMovements, resyncAllPurchases } from '@/lib/inventoryServer'
import { snapshotRecipes } from '@/lib/costingServer'
import { CostUnit, IngredientDoc, StockMovementDoc } from '@/types/db'

// POST /api/admin/inventory/bulk
// { date?, items: [{ name, quantity, unit, total_cost? }] }
// Stock on hand for many items at once. New items are created; untracked items
// start tracking with this as their opening stock; tracked items get a stock
// count. A total cost sets the item's price per unit.
export async function POST(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const body = await req.json().catch(() => null)
  const date = body?.date ?? todayISTDate()
  if (!isValidDate(date) || date > todayISTDate()) return fail('Pick a date up to today', 400)
  if (!Array.isArray(body?.items) || body.items.length === 0) return fail('Add at least one item', 400)
  if (body.items.length > 200) return fail('Up to 200 items at a time', 400)

  const db = await getDb()
  const col = db.collection<IngredientDoc>('ingredients')
  const movCol = db.collection<StockMovementDoc>('stock_movements')
  const ings = await col.find({}).toArray()
  const movs = await allMovements(db)
  const now = nowIST()
  const results: { name: string; action: 'created' | 'opening' | 'counted' | 'skipped'; detail: string }[] = []
  let anyCreated = false
  const repriced = new Set<string>()

  for (const raw of body.items) {
    const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 80) : ''
    const qty = parseAmount(raw?.quantity)
    const unit = raw?.unit
    if (!name || qty === null || !isCostUnit(unit)) {
      results.push({ name: name || '(blank)', action: 'skipped', detail: 'needs a name, quantity and unit' })
      continue
    }
    const cost = raw?.total_cost === undefined || raw?.total_cost === '' || raw?.total_cost === null ? null : parseAmount(raw.total_cost)

    let ing = matchIngredient(name, ings)
    let created = false
    if (!ing) {
      const baseUnit: CostUnit = unit === 'g' ? 'kg' : unit === 'ml' ? 'L' : unit
      ing = { _id: uuidv4(), name, unit: baseUnit, cost_per_unit: 0, aliases: [], cost_history: [], created_at: now, updated_at: now }
      await col.insertOne(ing)
      ings.push(ing)
      created = anyCreated = true
    }
    const q = convertQty(qty, unit, ing.unit)
    if (q === null) {
      results.push({ name, action: 'skipped', detail: `${ing.name} is counted in ${ing.unit}, not ${unit}` })
      continue
    }
    const inUnit = round3(q)

    // Price from the total cost, if given.
    if (cost !== null && cost > 0 && inUnit > 0) {
      const rate = round2(cost / inUnit)
      const today = todayISTDate()
      const history = (ing.cost_history ?? []).filter((h) => h.from !== today)
      ing.cost_per_unit = rate
      ing.cost_history = [...history, { from: today, cost_per_unit: rate, source: 'manual' }]
      await col.updateOne({ _id: ing._id }, { $set: { cost_per_unit: rate, cost_history: ing.cost_history, updated_at: now } })
      repriced.add(ing._id)
    }

    const tracked = movs.some((m) => m.ingredient_id === ing!._id && m.type === 'opening')
    const base = { _id: uuidv4(), ingredient_id: ing._id, date, cost_per_unit: ing.cost_per_unit || 0, created_at: now }
    if (!tracked) {
      await movCol.insertOne({ ...base, type: 'opening', quantity: inUnit, note: 'Bulk stock entry' })
      movs.push({ ...base, type: 'opening', quantity: inUnit })
      results.push({ name: ing.name, action: created ? 'created' : 'opening', detail: `${inUnit} ${ing.unit}` })
    } else {
      const before = trackedMovements(movs)
        .filter((m) => m.ingredient_id === ing!._id && m.date <= date)
        .reduce((s, m) => s + m.quantity, 0)
      const diff = round3(inUnit - before)
      if (diff !== 0) {
        await movCol.insertOne({ ...base, type: 'adjustment', quantity: diff, note: `Counted ${inUnit} ${ing.unit} (bulk)` })
        movs.push({ ...base, type: 'adjustment', quantity: diff })
      }
      results.push({ name: ing.name, action: 'counted', detail: diff === 0 ? 'matches records' : `${diff > 0 ? '+' : ''}${diff} ${ing.unit}` })
    }
  }

  if (repriced.size) await snapshotRecipes(db, { 'lines.ingredient_id': { $in: [...repriced] } })
  if (anyCreated) await resyncAllPurchases(db)
  const saved = results.filter((r) => r.action !== 'skipped').length
  return success(`Saved ${saved} item${saved === 1 ? '' : 's'}`, { results })
}
