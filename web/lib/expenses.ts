// Expense helpers shared by API routes and admin UI (no DB access).
import type { ExpenseUnit } from '@/types/db'

export const EXPENSE_UNITS: ExpenseUnit[] = ['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'dozen', 'box', 'bunch']

// Expenses logged before purchase tracking have no payment_status — they were paid.
export const isExpensePaid = (e: { payment_status?: string }) => e.payment_status !== 'unpaid'

export function qtyLabel(e: { quantity?: number; unit?: string; rate?: number }): string {
  if (!e.quantity) return ''
  const q = `${e.quantity} ${e.unit ?? ''}`.trim()
  return e.rate ? `${q} × ₹${e.rate.toLocaleString('en-IN')}` : q
}
