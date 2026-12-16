import { AnyBulkWriteOperation, Db } from 'mongodb'
import { v4 as uuidv4 } from 'uuid'
import { istDateAtNoon, nowIST, todayISTDate } from '@/lib/datetime'
import { balanceOf, paidOf, round2, statusFor } from '@/lib/payments'
import { OrderDoc, PaymentEntryDoc, PaymentMethodKind } from '@/types/db'

export class PaymentError extends Error {}

// Timestamp to stamp on an order's paid_at for money received on `date`.
const paidAtFor = (date: string) => (date === todayISTDate() ? nowIST() : istDateAtNoon(date))

// Record one customer payment, split oldest-first across their unpaid orders
// (or only `orderIds` when given). Rejects amounts above the total balance.
export async function applyPayment(
  db: Db,
  input: {
    userId: string
    amount: number
    method: Exclude<PaymentMethodKind, 'unknown'>
    date: string
    note?: string
    orderIds?: string[]
  }
): Promise<{ receipt_id: string; applied: { order_id: string; order_number: string; amount: number }[] }> {
  const col = db.collection<OrderDoc>('orders')
  const filter: Record<string, unknown> = {
    user_id: input.userId,
    status: { $ne: 'cancelled' },
    payment_status: { $in: ['pending', 'partial'] },
  }
  if (input.orderIds?.length) filter._id = { $in: input.orderIds }

  const orders = (await col.find(filter).sort({ created_at: 1 }).toArray()).filter((o) => balanceOf(o) > 0)
  const totalBalance = round2(orders.reduce((s, o) => s + balanceOf(o), 0))
  if (orders.length === 0) throw new PaymentError('Nothing outstanding for this customer')
  if (input.amount > totalBalance + 0.001)
    throw new PaymentError(`Amount is more than the balance (₹${totalBalance.toLocaleString('en-IN')})`)

  const receipt_id = uuidv4()
  const recorded_at = nowIST()
  const paid_at = paidAtFor(input.date)
  let left = round2(input.amount)
  const ops: AnyBulkWriteOperation<OrderDoc>[] = []
  const applied: { order_id: string; order_number: string; amount: number }[] = []

  for (const o of orders) {
    if (left <= 0) break
    const take = round2(Math.min(left, balanceOf(o)))
    left = round2(left - take)
    const entry: PaymentEntryDoc = {
      id: uuidv4(),
      receipt_id,
      amount: take,
      method: input.method,
      date: input.date,
      paid_at,
      note: input.note,
      recorded_at,
    }
    const newPaid = round2(paidOf(o) + take)
    const status = statusFor(o.total_amount, newPaid)
    ops.push({
      updateOne: {
        filter: { _id: o._id },
        update: {
          $push: { payments: entry },
          $set: {
            amount_paid: newPaid,
            payment_status: status,
            updated_at: recorded_at,
            ...(status === 'paid' ? { paid_at } : {}),
          },
        },
      },
    })
    applied.push({ order_id: o._id, order_number: o.order_number, amount: take })
  }

  if (ops.length) await col.bulkWrite(ops)
  return { receipt_id, applied }
}

// Pay off whatever is left on a single order.
export async function payOrderInFull(
  db: Db,
  order: OrderDoc,
  method: Exclude<PaymentMethodKind, 'unknown'>,
  date: string,
  note?: string
) {
  const bal = balanceOf(order)
  if (bal <= 0) return null
  return applyPayment(db, { userId: order.user_id, amount: bal, method, date, note, orderIds: [order._id] })
}

// Undo one recorded payment everywhere it was applied.
export async function removeReceipt(db: Db, receiptId: string): Promise<number> {
  const col = db.collection<OrderDoc>('orders')
  const orders = await col.find({ 'payments.receipt_id': receiptId }).toArray()
  const now = nowIST()
  const ops: AnyBulkWriteOperation<OrderDoc>[] = orders.map((o) => {
    const keep = (o.payments ?? []).filter((p) => p.receipt_id !== receiptId)
    const paid = round2(keep.reduce((s, p) => s + p.amount, 0))
    const status = statusFor(o.total_amount, paid)
    const lastPaidAt = keep.length ? keep[keep.length - 1].paid_at : undefined
    return {
      updateOne: {
        filter: { _id: o._id },
        update:
          status === 'paid'
            ? { $set: { payments: keep, amount_paid: paid, payment_status: status, paid_at: lastPaidAt, updated_at: now } }
            : {
                $set: { payments: keep, amount_paid: paid, payment_status: status, updated_at: now },
                $unset: { paid_at: '' },
              },
      },
    }
  })
  if (ops.length) await col.bulkWrite(ops)
  return orders.length
}

// Wipe all payments on one order (the "mark unpaid" action).
export async function clearOrderPayments(db: Db, orderId: string) {
  await db.collection<OrderDoc>('orders').updateOne(
    { _id: orderId },
    {
      $set: { payments: [], amount_paid: 0, payment_status: 'pending', updated_at: nowIST() },
      $unset: { paid_at: '' },
    }
  )
}

// After an order's total changes, keep its payment fields consistent with what's
// been paid. Returns the $set / $unset parts to merge into the update.
export function paymentFieldsAfterTotalChange(
  order: OrderDoc,
  newTotal: number
): { set: Record<string, unknown>; unset: Record<string, ''> } {
  const paid = paidOf(order)
  const status = statusFor(newTotal, paid)
  const set: Record<string, unknown> = { amount_paid: paid, payment_status: status }
  // A pre-tracking paid order: materialise its payment so history isn't lost.
  if (typeof order.amount_paid !== 'number' && paid > 0 && !order.payments?.length) {
    const id = `legacy-${order._id}`
    set.payments = [
      {
        id,
        receipt_id: id,
        amount: paid,
        method: 'unknown',
        date: (order.paid_at ?? order.created_at).slice(0, 10),
        paid_at: order.paid_at ?? order.created_at,
        recorded_at: nowIST(),
      } satisfies PaymentEntryDoc,
    ]
  }
  if (status === 'paid') {
    if (!order.paid_at) set.paid_at = nowIST()
    return { set, unset: {} }
  }
  return { set, unset: { paid_at: '' } }
}
