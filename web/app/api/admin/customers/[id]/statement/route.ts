import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { todayISTDate } from '@/lib/datetime'
import { ledgerTotals, receiptsOf } from '@/lib/payments'
import { OrderDoc, UserDoc } from '@/types/db'

// GET /api/admin/customers/:id/statement — every order, every payment and the
// running totals (order value, paid, balance, ageing) for one customer.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const db = await getDb()
  const customer = await db
    .collection<UserDoc>('users')
    .findOne({ _id: id }, { projection: { password_hash: 0, activation_token: 0, reset_token: 0, fcmTokens: 0 } })
  if (!customer) return fail('Customer not found', 404)

  const orders = await db.collection<OrderDoc>('orders').find({ user_id: id }).sort({ created_at: -1 }).toArray()

  return success('Statement fetched', {
    customer,
    totals: ledgerTotals(orders, todayISTDate()),
    orders,
    payments: receiptsOf(orders),
  })
}
