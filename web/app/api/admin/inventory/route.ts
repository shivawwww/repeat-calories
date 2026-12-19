import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { round2 } from '@/lib/payments'
import { stockLevels } from '@/lib/inventory'
import { allMovements } from '@/lib/inventoryServer'
import { IngredientDoc, StockMovementDoc } from '@/types/db'

// GET /api/admin/inventory — stock on hand per ingredient + recent movements.
export async function GET() {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const db = await getDb()
  const [ings, movs, recent] = await Promise.all([
    db.collection<IngredientDoc>('ingredients').find({}).sort({ name: 1 }).toArray(),
    allMovements(db),
    db.collection<StockMovementDoc>('stock_movements').find({}).sort({ date: -1, created_at: -1 }).limit(200).toArray(),
  ])
  const opening = new Map(movs.filter((m) => m.type === 'opening').map((m) => [m.ingredient_id, m.date]))
  const stock = stockLevels(movs)

  const items = ings.map((i) => {
    const qty = stock.get(i._id) ?? 0
    const tracked = opening.has(i._id)
    const level = i.reorder_level ?? 0
    return {
      id: i._id,
      name: i.name,
      unit: i.unit,
      cost_per_unit: i.cost_per_unit,
      reorder_level: level,
      tracked,
      tracking_since: opening.get(i._id) ?? null,
      stock: qty,
      value: round2(Math.max(0, qty) * (i.cost_per_unit || 0)),
      low: tracked && level > 0 && qty <= level,
    }
  })

  return success('Inventory fetched', {
    items,
    total_value: round2(items.reduce((s, i) => s + i.value, 0)),
    low_count: items.filter((i) => i.low).length,
    recent: recent.filter((m) => opening.has(m.ingredient_id) && m.date >= opening.get(m.ingredient_id)!),
  })
}
