import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { todayISTDate } from '@/lib/datetime'
import { isValidDate, parseAmount } from '@/lib/adminValidation'
import { isPaymentMethod } from '@/lib/payments'
import { applyPayment, PaymentError } from '@/lib/paymentsServer'

// POST /api/admin/payments/record
//   { user_id, amount, method, date?, note?, order_ids? }
// Records money received from a customer. It's applied to their oldest unpaid
// orders first (only `order_ids` if given) — partial amounts are fine.
export async function POST(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const body = await req.json().catch(() => null)
  const { user_id, amount, method, note, order_ids } = body ?? {}
  const date = body?.date ?? todayISTDate()

  if (typeof user_id !== 'string' || !user_id) return fail('user_id is required', 400)
  const amt = parseAmount(amount)
  if (amt === null || amt <= 0) return fail('A positive amount is required', 400)
  if (!isPaymentMethod(method)) return fail('method must be upi, cash, bank or other', 400)
  if (!isValidDate(date)) return fail('Invalid date', 400)
  if (date > todayISTDate()) return fail('Payment date cannot be in the future', 400)
  if (order_ids !== undefined && (!Array.isArray(order_ids) || !order_ids.every((x) => typeof x === 'string')))
    return fail('order_ids must be a list of ids', 400)

  try {
    const db = await getDb()
    const result = await applyPayment(db, {
      userId: user_id,
      amount: amt,
      method,
      date,
      note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : undefined,
      orderIds: order_ids,
    })
    return success('Payment recorded', result, { status: 201 })
  } catch (e) {
    if (e instanceof PaymentError) return fail(e.message, 400)
    throw e
  }
}
