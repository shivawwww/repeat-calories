import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { isValidDate } from '@/lib/adminValidation'
import { periodReport } from '@/lib/inventory'
import { round2 } from '@/lib/payments'
import { allMovements } from '@/lib/inventoryServer'
import { IngredientDoc, ProductionDoc } from '@/types/db'

// GET /api/admin/inventory/report?from&to — per ingredient: opening, purchased,
// used, wasted, counted adjustments, closing; plus food cost actually used.
export async function GET(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const sp = new URL(req.url).searchParams
  const from = sp.get('from') ?? undefined
  const to = sp.get('to') ?? undefined
  if ((from && !isValidDate(from)) || (to && !isValidDate(to))) return fail('Invalid date', 400)
  if (from && to && from > to) return fail('From date must be before To date', 400)

  const db = await getDb()
  const prodFilter: Record<string, unknown> = {}
  if (from || to) prodFilter.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) }
  const [ings, movs, prods] = await Promise.all([
    db.collection<IngredientDoc>('ingredients').find({}).sort({ name: 1 }).toArray(),
    allMovements(db),
    db.collection<ProductionDoc>('productions').find(prodFilter, { projection: { items: 1 } }).toArray(),
  ])
  const report = periodReport(movs, from, to)
  const rows = ings
    .filter((i) => report.has(i._id))
    .map((i) => ({ id: i._id, name: i.name, unit: i.unit, ...report.get(i._id)! }))

  const meals = prods.reduce((n, p) => n + p.items.reduce((m, it) => m + it.meals, 0), 0)
  const used_value = round2(rows.reduce((s, r) => s + r.used_value, 0))
  return success('Inventory report', {
    rows,
    totals: {
      purchase_value: round2(rows.reduce((s, r) => s + r.purchase_value, 0)),
      used_value,
      wasted_value: round2(rows.reduce((s, r) => s + r.wasted_value, 0)),
      meals_produced: meals,
      food_cost_per_meal: meals > 0 ? round2(used_value / meals) : null,
    },
  })
}
