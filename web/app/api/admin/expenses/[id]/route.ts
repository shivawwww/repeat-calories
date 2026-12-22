import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST } from '@/lib/datetime'
import { parseExpenseInput } from '@/lib/expenseInput'
import { deleteReceipt } from '@/lib/expenseReceipts'
import { ExpenseDoc } from '@/types/db'
import { ensureStockItem, syncExpenseStock } from '@/lib/inventoryServer'

// PATCH /api/admin/expenses/:id — any subset of the add fields; null/'' clears an
// optional field. Marking a supplier bill paid: { payment_status:'paid', payment_method, paid_date }.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('Body required', 400)

  const db = await getDb()
  const col = db.collection<ExpenseDoc>('expenses')
  const current = await col.findOne({ _id: id })
  if (!current) return fail('Expense not found', 404)

  const parsed = parseExpenseInput(body, current)
  if ('error' in parsed) return fail(parsed.error, 400)

  await col.updateOne(
    { _id: id },
    {
      $set: { ...parsed.set, updated_at: nowIST() },
      ...(parsed.unset.length ? { $unset: Object.fromEntries(parsed.unset.map((k) => [k, ''])) } : {}),
    }
  )
  // Receipt replaced or removed → drop the old file.
  const receiptChanged = 'receipt_id' in parsed.set || parsed.unset.includes('receipt_id')
  if (receiptChanged && current.receipt_id && current.receipt_id !== parsed.set.receipt_id) {
    await deleteReceipt(current.receipt_id)
  }
  const saved = await col.findOne({ _id: id })
  if (saved && body.add_to_stock === true) await ensureStockItem(db, saved)
  const stock = await syncExpenseStock(db, saved, id)
  return success('Expense updated', { id, stock })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const db = await getDb()
  const doc = await db.collection<ExpenseDoc>('expenses').findOneAndDelete({ _id: id })
  if (!doc) return fail('Expense not found', 404)
  await deleteReceipt(doc.receipt_id)
  await syncExpenseStock(db, null, id)
  return success('Expense deleted', { id })
}
