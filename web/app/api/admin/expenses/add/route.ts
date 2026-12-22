import { NextRequest } from 'next/server'
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST } from '@/lib/datetime'
import { parseExpenseInput } from '@/lib/expenseInput'
import { ExpenseDoc } from '@/types/db'
import { ensureStockItem, syncExpenseStock } from '@/lib/inventoryServer'

// POST /api/admin/expenses/add
// { date, category, description (item), amount?, supplier?, quantity?, unit?, rate?,
//   payment_status?: 'paid'|'unpaid', payment_method?, paid_date?, receipt_id?, notes? }
// amount defaults to quantity × rate when omitted.
export async function POST(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return fail('Body required', 400)
  const parsed = parseExpenseInput(body)
  if ('error' in parsed) return fail(parsed.error, 400)

  const now = nowIST()
  const expense = {
    _id: uuidv4(),
    ...parsed.set,
    created_by: admin.userId,
    created_at: now,
    updated_at: now,
  } as ExpenseDoc

  const db = await getDb()
  await db.collection<ExpenseDoc>('expenses').insertOne(expense)
  // "Add to stock": create / start tracking the item and take its rate from this purchase.
  if (body.add_to_stock === true) await ensureStockItem(db, expense)
  // A purchase of a tracked ingredient (with quantity) goes into stock.
  const stock = await syncExpenseStock(db, expense, expense._id)
  return success('Expense added', { ...expense, stock }, { status: 201 })
}
