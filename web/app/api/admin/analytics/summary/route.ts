import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { istDayRange, todayISTDate } from '@/lib/datetime'
import { balanceOf, entriesOf, paidOf, round2 } from '@/lib/payments'
import { ExpenseDoc, IngredientDoc, OrderDoc } from '@/types/db'
import { stockLevels } from '@/lib/inventory'
import { allMovements } from '@/lib/inventoryServer'

// All-time dashboard figures. Computed in JS (not $group) because partial
// payments and pre-tracking paid orders need lib/payments.ts' rules; the order
// count is small enough for this to be cheap.
export async function GET() {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const db = await getDb()
  const today = todayISTDate()
  const todayEnd = istDayRange(today).end

  const [orders, expenseRows, ingredients, movs] = await Promise.all([
    db
      .collection<OrderDoc>('orders')
      .find(
        {},
        { projection: { total_amount: 1, payment_status: 1, paid_at: 1, amount_paid: 1, payments: 1, created_at: 1, status: 1 } }
      )
      .toArray(),
    db
      .collection<ExpenseDoc>('expenses')
      .aggregate<{ total: number; unpaid: number; today: number }>([
        {
          $group: {
            _id: null,
            total: { $sum: '$amount' },
            // Missing payment_status = logged before supplier tracking = paid.
            unpaid: { $sum: { $cond: [{ $eq: ['$payment_status', 'unpaid'] }, '$amount', 0] } },
            today: { $sum: { $cond: [{ $eq: ['$date', today] }, '$amount', 0] } },
          },
        },
      ])
      .toArray(),
    db.collection<IngredientDoc>('ingredients').find({ reorder_level: { $gt: 0 } }, { projection: { name: 1, reorder_level: 1 } }).toArray(),
    allMovements(db),
  ])
  const stock = stockLevels(movs)
  const low_stock = ingredients.filter((i) => stock.has(i._id) && stock.get(i._id)! <= (i.reorder_level ?? 0)).map((i) => i.name)

  let order_value = 0
  let collected = 0
  let outstanding = 0
  let today_received = 0
  let today_order_value = 0
  let today_orders = 0
  const { start: todayStart } = istDayRange(today)
  for (const o of orders) {
    const billable = o.status !== 'cancelled' && ['paid', 'pending', 'partial'].includes(o.payment_status)
    if (!billable) continue
    order_value += o.total_amount
    collected += paidOf(o)
    if (o.created_at <= todayEnd) outstanding += balanceOf(o)
    for (const e of entriesOf(o)) if (e.date === today) today_received += e.amount
    if (o.created_at >= todayStart && o.created_at <= todayEnd) {
      today_order_value += o.total_amount
      today_orders += 1
    }
  }

  const total_expenses = round2(expenseRows[0]?.total ?? 0)
  const supplier_dues = round2(expenseRows[0]?.unpaid ?? 0)
  const paid_expenses = round2(total_expenses - supplier_dues)
  // total_revenue = money collected (name kept for existing callers).
  // net = collected − expenses actually paid out: a cash surplus, NOT profit.
  return success('Analytics summary fetched', {
    order_value: round2(order_value),
    total_revenue: round2(collected),
    today_received: round2(today_received),
    today_order_value: round2(today_order_value),
    today_orders,
    today_expenses: round2(expenseRows[0]?.today ?? 0),
    total_unpaid: round2(outstanding),
    total_expenses,
    paid_expenses,
    supplier_dues,
    net: round2(collected - paid_expenses),
    total_orders: orders.length,
    low_stock,
  })
}
