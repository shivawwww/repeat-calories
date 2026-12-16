import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST, todayISTDate } from '@/lib/datetime'
import { isValidDate, parseAmount } from '@/lib/adminValidation'
import { isPaymentMethod } from '@/lib/payments'
import { clearOrderPayments, PaymentError, paymentFieldsAfterTotalChange, payOrderInFull } from '@/lib/paymentsServer'
import { OrderDoc } from '@/types/db'

// PATCH /api/admin/orders/:id/payment
//   { paid: true,  method?, date?, note?, amount? }  pay off the remaining balance
//   { paid: false }                                  remove every payment on the order
// `amount` (optional) corrects the order's line total first.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const body = await req.json().catch(() => null)
  if (!body || typeof body.paid !== 'boolean') return fail('paid (boolean) is required', 400)
  const method = body.method ?? 'cash'
  if (!isPaymentMethod(method)) return fail('method must be upi, cash, bank or other', 400)
  const date = body.date ?? todayISTDate()
  if (!isValidDate(date)) return fail('Invalid date', 400)
  if (date > todayISTDate()) return fail('Payment date cannot be in the future', 400)

  const db = await getDb()
  const col = db.collection<OrderDoc>('orders')
  let order = await col.findOne({ _id: id })
  if (!order) return fail('Order not found', 404)
  if (order.source !== 'manual') return fail('Only manually-logged orders can be updated here', 400)

  if (body.amount !== undefined) {
    // `amount` here is the new line total; keep the recorded quantity.
    const amt = parseAmount(body.amount)
    if (amt === null || amt <= 0) return fail('A positive amount is required', 400)
    const name = order.items[0]?.name ?? 'Meal'
    const qty = order.items[0]?.quantity ?? 1
    const pay = paymentFieldsAfterTotalChange(order, amt)
    await col.updateOne(
      { _id: id },
      {
        $set: {
          total_amount: amt,
          subtotal: amt,
          items: [{ menu_item_id: '', name, price: qty > 0 ? amt / qty : amt, quantity: qty, subtotal: amt }],
          updated_at: nowIST(),
          ...pay.set,
        },
        ...(Object.keys(pay.unset).length ? { $unset: pay.unset } : {}),
      }
    )
    order = (await col.findOne({ _id: id }))!
  }

  if (!body.paid) {
    await clearOrderPayments(db, id)
    return success('Payment removed', { id, paid: false })
  }

  try {
    await payOrderInFull(db, order, method, date, typeof body.note === 'string' ? body.note.trim() || undefined : undefined)
  } catch (e) {
    if (e instanceof PaymentError) return fail(e.message, 400)
    throw e
  }
  return success('Payment recorded', { id, paid: true })
}
