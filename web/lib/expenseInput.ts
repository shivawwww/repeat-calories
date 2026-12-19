import { EXPENSE_CATEGORIES, isValidDate, parseAmount } from '@/lib/adminValidation'
import { EXPENSE_UNITS } from '@/lib/expenses'
import { isPaymentMethod, round2 } from '@/lib/payments'
import { todayISTDate } from '@/lib/datetime'
import { ExpenseDoc } from '@/types/db'

type Fields = Partial<Omit<ExpenseDoc, '_id' | 'created_by' | 'created_at' | 'updated_at'>>

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
const has = (b: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(b, k)

// Validates an add (full) or edit (partial) expense body. For edits, `current`
// is the stored doc so derived values (amount from qty × rate, paid date) stay
// consistent. Returns fields to $set and keys to $unset, or an error message.
export function parseExpenseInput(
  body: Record<string, unknown>,
  current?: ExpenseDoc
): { set: Fields; unset: string[] } | { error: string } {
  const set: Fields = {}
  const unset: string[] = []
  const isAdd = !current
  const want = (k: string) => isAdd || has(body, k)

  if (want('date')) {
    if (body.date === undefined && isAdd) set.date = todayISTDate()
    else if (!isValidDate(body.date)) return { error: 'Invalid date' }
    else set.date = body.date
  }
  if (want('category')) {
    if (!EXPENSE_CATEGORIES.includes(body.category as never)) return { error: 'Invalid category' }
    set.category = body.category as ExpenseDoc['category']
  }
  if (want('description')) {
    const d = str(body.description, 120)
    if (!d) return { error: 'Item / description is required' }
    set.description = d
  }
  for (const k of ['supplier', 'notes'] as const) {
    if (!has(body, k)) continue
    const v = str(body[k], k === 'notes' ? 300 : 80)
    if (v) set[k] = v
    else if (!isAdd) unset.push(k)
  }

  // Quantity / unit / rate — all optional, cleared with null/''.
  const num = (k: 'quantity' | 'rate') => {
    if (!has(body, k)) return { keep: true as const }
    const raw = body[k]
    if (raw === null || raw === '' || raw === undefined) return { clear: true as const }
    const n = parseAmount(raw)
    if (n === null || (k === 'quantity' && n <= 0)) return { error: `Invalid ${k}` }
    return { value: n }
  }
  const q = num('quantity')
  const r = num('rate')
  if ('error' in q) return { error: q.error! }
  if ('error' in r) return { error: r.error! }
  if ('value' in q) set.quantity = q.value
  else if ('clear' in q && !isAdd) unset.push('quantity')
  if ('value' in r) set.rate = r.value
  else if ('clear' in r && !isAdd) unset.push('rate')
  if (has(body, 'unit')) {
    if (body.unit === null || body.unit === '') {
      if (!isAdd) unset.push('unit')
    } else if (!EXPENSE_UNITS.includes(body.unit as never)) return { error: 'Invalid unit' }
    else set.unit = body.unit as ExpenseDoc['unit']
  }

  const quantity = 'value' in q ? q.value : 'clear' in q ? undefined : current?.quantity
  const rate = 'value' in r ? r.value : 'clear' in r ? undefined : current?.rate
  const unit = set.unit ?? (unset.includes('unit') ? undefined : current?.unit)
  if (quantity !== undefined && !unit) return { error: 'Pick a unit for the quantity' }

  // Amount: explicit wins (discounts / rounding); otherwise quantity × rate.
  if (has(body, 'amount') && body.amount !== '' && body.amount !== null) {
    const a = parseAmount(body.amount)
    if (a === null || a <= 0) return { error: 'A positive amount is required' }
    set.amount = a
  } else if (quantity !== undefined && rate !== undefined && (has(body, 'quantity') || has(body, 'rate') || isAdd)) {
    set.amount = round2(quantity * rate)
    if (!(set.amount > 0)) return { error: 'A positive amount is required' }
  } else if (isAdd) {
    return { error: 'Enter the amount, or quantity and rate' }
  }

  // Payment to the supplier.
  if (want('payment_status')) {
    const st = body.payment_status ?? 'paid'
    if (st !== 'paid' && st !== 'unpaid') return { error: 'payment_status must be paid or unpaid' }
    set.payment_status = st
    if (st === 'paid') {
      const m = body.payment_method ?? current?.payment_method ?? 'cash'
      if (!isPaymentMethod(m)) return { error: 'Invalid payment method' }
      set.payment_method = m
      const pd = body.paid_date ?? current?.paid_date ?? set.date ?? current?.date ?? todayISTDate()
      if (!isValidDate(pd)) return { error: 'Invalid paid date' }
      if (pd > todayISTDate()) return { error: 'Paid date cannot be in the future' }
      set.paid_date = pd as string
    } else if (!isAdd) {
      unset.push('payment_method', 'paid_date')
    }
  } else if (has(body, 'payment_method')) {
    if (!isPaymentMethod(body.payment_method)) return { error: 'Invalid payment method' }
    set.payment_method = body.payment_method
  }

  if (has(body, 'receipt_id')) {
    if (body.receipt_id === null || body.receipt_id === '') {
      if (!isAdd) unset.push('receipt_id')
    } else if (typeof body.receipt_id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.receipt_id)) {
      return { error: 'Invalid receipt' }
    } else set.receipt_id = body.receipt_id
  }

  return { set, unset }
}
