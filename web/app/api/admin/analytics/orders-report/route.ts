import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { istDayRange } from '@/lib/datetime'
import { OrderDoc } from '@/types/db'
import { balanceOf, paidOf, round2 } from '@/lib/payments'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

interface Bucket {
  orders: number
  meals: number
  total: number
  received: number
  pending: number
}

// GET /api/admin/analytics/orders-report?from=YYYY-MM-DD&to=YYYY-MM-DD
// Orders whose service date (created_at, IST) falls in the range — counts plus
// billed / received / pending amounts, overall and per day and per meal.
export async function GET(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { searchParams } = new URL(req.url)
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) return fail('Invalid date', 400)
  if (from && to && from > to) return fail('From date must be before To date', 400)

  const createdAt: Record<string, string> = {}
  if (from) createdAt.$gte = istDayRange(from).start
  if (to) createdAt.$lte = istDayRange(to).end

  const db = await getDb()
  const rows = await db
    .collection<OrderDoc>('orders')
    .find(Object.keys(createdAt).length ? { created_at: createdAt } : {}, {
      projection: { created_at: 1, total_amount: 1, payment_status: 1, paid_at: 1, amount_paid: 1, meal_type: 1, items: 1, status: 1 },
    })
    .toArray()

  const empty = (): Bucket => ({ orders: 0, meals: 0, total: 0, received: 0, pending: 0 })
  const summary = empty()
  const byDay: Record<string, Bucket> = {}
  const byMeal: Record<string, Bucket> = {}

  for (const o of rows) {
    if (o.status === 'cancelled' || !['paid', 'pending', 'partial'].includes(o.payment_status)) continue
    const day = o.created_at.slice(0, 10)
    const meal = o.meal_type ?? 'other'
    const qty = (o.items ?? []).reduce((s, i) => s + (i.quantity || 0), 0) || 1
    const amt = o.total_amount || 0
    const paid = paidOf(o)
    const due = balanceOf(o)
    for (const b of [summary, (byDay[day] ??= empty()), (byMeal[meal] ??= empty())]) {
      b.orders += 1
      b.meals += qty
      b.total = round2(b.total + amt)
      b.received = round2(b.received + paid)
      b.pending = round2(b.pending + due)
    }
  }

  return success('Orders report fetched', {
    summary,
    by_meal: byMeal,
    by_day: Object.entries(byDay)
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, b]) => ({ date, ...b })),
  })
}
