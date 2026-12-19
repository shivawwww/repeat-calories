import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { StockMovementDoc } from '@/types/db'

// DELETE /api/admin/inventory/movements/:id — undo an opening / wastage / count
// entry. Purchases follow their expense and usage follows its production record.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const db = await getDb()
  const col = db.collection<StockMovementDoc>('stock_movements')
  const m = await col.findOne({ _id: id })
  if (!m) return fail('Entry not found', 404)
  if (m.expense_id) return fail('This purchase comes from an expense — edit or delete the expense instead', 400)
  if (m.production_id) return fail('This comes from a production record — change that instead', 400)
  await col.deleteOne({ _id: id })
  return success('Entry removed', { id })
}
