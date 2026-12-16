import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST } from '@/lib/datetime'
import { OrderDoc } from '@/types/db'
import { paymentFieldsAfterTotalChange } from '@/lib/paymentsServer'

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const body = await req.json().catch(() => null)
  if (!body) return fail('Body required', 400)

  const db = await getDb()
  const order = await db.collection<OrderDoc>('orders').findOne({ _id: id })
  if (!order) return fail('Order not found', 404)
  if (order.source !== 'manual') return fail('Only manual orders can be edited', 400)

  const { meal_type, meal_variant, quantity, amount } = body
  const qty = Number(quantity)
  const price = Number(amount)

  if (!['lunch', 'dinner'].includes(meal_type)) return fail('Invalid meal_type', 400)
  if (!['standard', 'custom'].includes(meal_variant)) return fail('Invalid meal_variant', 400)
  if (!(qty >= 1)) return fail('Quantity must be ≥ 1', 400)
  if (!(price > 0)) return fail('Amount must be > 0', 400)

  const subtotal = price * qty
  const total_amount = subtotal + (order.delivery_charge ?? 0)

  const updatedItem = { ...order.items[0], price, quantity: qty, subtotal }

  const pay = paymentFieldsAfterTotalChange(order, total_amount)
  await db.collection<OrderDoc>('orders').updateOne({ _id: id }, {
    $set: {
      meal_type,
      meal_variant,
      items: [updatedItem],
      subtotal,
      total_amount,
      updated_at: nowIST(),
      ...pay.set,
    },
    ...(Object.keys(pay.unset).length ? { $unset: pay.unset } : {}),
  })

  return success('Order updated', { id })
}

// Delete a hand-logged order (wrong entry). Website (Razorpay/COD) orders are
// never deletable here.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const db = await getDb()
  const order = await db.collection<OrderDoc>('orders').findOne({ _id: id })
  if (!order) return fail('Order not found', 404)
  if (order.source !== 'manual') return fail('Website orders cannot be deleted', 400)

  await db.collection<OrderDoc>('orders').deleteOne({ _id: id })
  return success('Order deleted', { id })
}
