import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { istDayRange, todayISTDate } from '@/lib/datetime'
import { emptyAgeing, ledgerTotals, round2, AgeBucketKey } from '@/lib/payments'
import { OrderDoc, UserDoc } from '@/types/db'

// GET /api/admin/collections
// Every customer with money due (unpaid/partial orders dated today or earlier),
// with ageing buckets, their unpaid orders and when they were last reminded.
export async function GET() {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const db = await getDb()
  const today = todayISTDate()
  const orders = await db
    .collection<OrderDoc>('orders')
    .find({
      payment_status: { $in: ['pending', 'partial'] },
      status: { $ne: 'cancelled' },
      created_at: { $lte: istDayRange(today).end },
    })
    .sort({ created_at: 1 })
    .toArray()

  const byUser = new Map<string, OrderDoc[]>()
  for (const o of orders) byUser.set(o.user_id, [...(byUser.get(o.user_id) ?? []), o])

  const users = await db
    .collection<UserDoc>('users')
    .find({ _id: { $in: [...byUser.keys()] } }, { projection: { name: 1, mobile: 1, last_reminder_at: 1 } })
    .toArray()
  const userMap = new Map(users.map((u) => [u._id, u]))

  const ageing = emptyAgeing()
  let total = 0
  const customers = [...byUser.entries()]
    .map(([user_id, list]) => {
      const t = ledgerTotals(list, today)
      const u = userMap.get(user_id)
      for (const k of Object.keys(ageing) as AgeBucketKey[]) ageing[k] = round2(ageing[k] + t.ageing[k])
      total = round2(total + t.due)
      const meals = list.reduce((n, o) => n + (o.items?.reduce((m, i) => m + (i.quantity || 0), 0) || 1), 0)
      return {
        user_id,
        name: u?.name ?? list[0].user_snapshot.name,
        mobile: u?.mobile ?? list[0].user_snapshot.mobile,
        last_reminder_at: u?.last_reminder_at ?? null,
        due: t.due,
        ageing: t.ageing,
        oldest_due: t.oldest_due,
        unpaid_orders: t.unpaid_orders,
        meals,
        orders: list,
      }
    })
    .filter((c) => c.due > 0)
    .sort((a, b) => b.due - a.due)

  return success('Collections fetched', { total, ageing, customers })
}
