import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { istDayRange, todayISTDate } from '@/lib/datetime'
import { balanceOf, entriesOf, paidOf, round2 } from '@/lib/payments'
import { ExpenseDoc, OrderDoc } from '@/types/db'

// All-time dashboard figures. Computed in JS (not $group) because partial
// payments and pre-tracking paid orders need lib/payments.ts' rules; the order
// count is small enough for this to be cheap.
export async function GET() {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const db = await getDb()
  const today = todayISTDate()
  const todayEnd = istDayRange(today).end

  const [orders, expenseRows] = await Promise.all([
    db
      .collection<OrderDoc>('orders')
      .find(
        {},
        { projection: { total_amount: 1, payment_status: 1, paid_at: 1, amount_paid: 1, payments: 1, created_at: 1, status: 1 } }
      )
      .toArray(),
    db
      .collection<ExpenseDoc>('expenses')
      .aggregate<{ total: number }>([{ $group: { _id: null, total: { $sum: '$amount' } } }])
      .toArray(),
  ])

  let order_value = 0
  let collected = 0
  let outstanding = 0
  let today_received = 0
  for (const o of orders) {
    const billable = o.status !== 'cancelled' && ['paid', 'pending', 'partial'].includes(o.payment_status)
    if (!billable) continue
    order_value += o.total_amount
    collected += paidOf(o)
    if (o.created_at <= todayEnd) outstanding += balanceOf(o)
    for (const e of entriesOf(o)) if (e.date === today) today_received += e.amount
  }

  const total_expenses = expenseRows[0]?.total ?? 0
  // total_revenue = money collected (name kept for existing callers).
  // net = collected − recorded expenses: a cash surplus, NOT profit.
  return success('Analytics summary fetched', {
    order_value: round2(order_value),
    total_revenue: round2(collected),
    today_received: round2(today_received),
    total_unpaid: round2(outstanding),
    total_expenses,
    net: round2(collected - total_expenses),
    total_orders: orders.length,
  })
}
