import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { clearOrderPayments, removeReceipt } from '@/lib/paymentsServer'
import { OrderDoc } from '@/types/db'

// DELETE /api/admin/payments/:receiptId — undo a recorded payment (all the
// orders it was split across go back to unpaid/partial).
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ receiptId: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { receiptId } = await params
  const db = await getDb()
  const touched = await removeReceipt(db, receiptId)
  if (touched > 0) return success('Payment removed', { receipt_id: receiptId, orders: touched })

  // Payment marked before tracking existed: "legacy-<orderId>", not stored as an entry.
  if (receiptId.startsWith('legacy-')) {
    const orderId = receiptId.slice('legacy-'.length)
    const order = await db.collection<OrderDoc>('orders').findOne({ _id: orderId })
    if (order?.source === 'manual' && order.payment_status === 'paid') {
      await clearOrderPayments(db, orderId)
      return success('Payment removed', { receipt_id: receiptId, orders: 1 })
    }
  }
  return fail('Payment not found', 404)
}
