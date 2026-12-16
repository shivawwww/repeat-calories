// Payment maths shared by server routes and admin UI. No DB access here — see
// lib/paymentsServer.ts for writes.
//
// Model: each order carries `payments[]` (entries) and `amount_paid`. A customer
// payment ("receipt") may be split over several orders, oldest first; its
// entries share a receipt_id. Orders marked paid before this existed have no
// entries — they count as fully paid at `paid_at` with method "unknown".

import type { PaymentMethodKind } from '@/types/db'

export const PAYMENT_METHODS: { key: Exclude<PaymentMethodKind, 'unknown'>; label: string }[] = [
  { key: 'upi', label: 'UPI' },
  { key: 'cash', label: 'Cash' },
  { key: 'bank', label: 'Bank transfer' },
  { key: 'other', label: 'Other' },
]

export const METHOD_LABEL: Record<PaymentMethodKind, string> = {
  upi: 'UPI',
  cash: 'Cash',
  bank: 'Bank',
  other: 'Other',
  unknown: 'Not recorded',
}

export const isPaymentMethod = (m: unknown): m is Exclude<PaymentMethodKind, 'unknown'> =>
  PAYMENT_METHODS.some((p) => p.key === m)

export const round2 = (n: number) => Math.round(n * 100) / 100

interface OrderLike {
  _id?: string
  id?: string
  total_amount: number
  payment_status: string
  paid_at?: string
  amount_paid?: number
  payments?: {
    id: string
    receipt_id: string
    amount: number
    method: PaymentMethodKind
    date: string
    paid_at: string
    note?: string
    recorded_at: string
  }[]
}

export function paidOf(o: OrderLike): number {
  if (typeof o.amount_paid === 'number') return o.amount_paid
  return o.payment_status === 'paid' ? o.total_amount : 0
}

export function balanceOf(o: OrderLike): number {
  if (o.payment_status === 'failed' || o.payment_status === 'refunded') return 0
  return Math.max(0, round2(o.total_amount - paidOf(o)))
}

export function statusFor(total: number, paid: number): 'pending' | 'partial' | 'paid' {
  if (paid >= total - 0.001) return 'paid'
  if (paid > 0) return 'partial'
  return 'pending'
}

export interface PaymentView {
  id: string
  receipt_id: string
  amount: number
  method: PaymentMethodKind
  date: string
  note?: string
  legacy?: boolean
}

// Entries for one order, synthesising one for legacy fully-paid orders.
export function entriesOf(o: OrderLike): PaymentView[] {
  if (o.payments && o.payments.length) return o.payments
  if (o.payment_status === 'paid' && typeof o.amount_paid !== 'number') {
    const id = `legacy-${o._id ?? o.id}`
    return [
      {
        id,
        receipt_id: id,
        amount: o.total_amount,
        method: 'unknown',
        date: (o.paid_at ?? '').slice(0, 10),
        legacy: true,
      },
    ]
  }
  return []
}

// Whole days from an order's service date to today (both 'YYYY-MM-DD', IST).
export function ageDays(serviceDate: string, today: string): number {
  const a = Date.UTC(+serviceDate.slice(0, 4), +serviceDate.slice(5, 7) - 1, +serviceDate.slice(8, 10))
  const b = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10))
  return Math.max(0, Math.round((b - a) / 86400000))
}

export const AGE_BUCKETS = [
  { key: 'd0_3', label: '0–3 days', max: 3 },
  { key: 'd4_7', label: '4–7 days', max: 7 },
  { key: 'd8_15', label: '8–15 days', max: 15 },
  { key: 'd15p', label: 'Over 15 days', max: Infinity },
] as const

export type AgeBucketKey = (typeof AGE_BUCKETS)[number]['key']
export type AgeingTotals = Record<AgeBucketKey, number>

export const emptyAgeing = (): AgeingTotals => ({ d0_3: 0, d4_7: 0, d8_15: 0, d15p: 0 })

export function bucketOf(days: number): AgeBucketKey {
  return AGE_BUCKETS.find((b) => days <= b.max)!.key
}

// ---- WhatsApp reminders (opens the admin's WhatsApp with a prefilled message) ----

export function waNumber(mobile: string): string | null {
  const digits = (mobile ?? '').replace(/\D/g, '')
  if (digits.length === 10) return `91${digits}`
  if (digits.length === 12 && digits.startsWith('91')) return digits
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`
  return null
}

export function reminderText(opts: {
  name: string
  balance: number
  meals: number
  from: string // formatted date
  to: string
}): string {
  const first = opts.name.trim().split(/\s+/)[0] || 'there'
  const span = opts.from === opts.to ? `on ${opts.from}` : `from ${opts.from} to ${opts.to}`
  return (
    `Hi ${first}, this is a gentle reminder from Repeat Calories 🙂\n\n` +
    `Your pending amount is ₹${opts.balance.toLocaleString('en-IN')} for ${opts.meals} meal${opts.meals === 1 ? '' : 's'} ${span}.\n\n` +
    `Please pay at your convenience. Thank you! — Rep. Eat. Repeat.`
  )
}

export function waLink(mobile: string, text: string): string | null {
  const n = waNumber(mobile)
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null
}

// ---- Customer ledger (statement + collections) ----

export interface Receipt {
  receipt_id: string
  date: string
  method: PaymentMethodKind
  note?: string
  amount: number
  legacy?: boolean
  orders: { order_id: string; order_number: string; amount: number }[]
}

interface LedgerOrder extends OrderLike {
  order_number: string
  created_at: string
  status?: string
}

// Group every payment entry across a customer's orders back into receipts.
export function receiptsOf(orders: LedgerOrder[]): Receipt[] {
  const map = new Map<string, Receipt>()
  for (const o of orders) {
    for (const e of entriesOf(o)) {
      const r =
        map.get(e.receipt_id) ??
        { receipt_id: e.receipt_id, date: e.date, method: e.method, note: e.note, amount: 0, legacy: e.legacy, orders: [] }
      r.amount = round2(r.amount + e.amount)
      r.orders.push({ order_id: String(o._id ?? o.id), order_number: o.order_number, amount: e.amount })
      map.set(e.receipt_id, r)
    }
  }
  return [...map.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

export interface LedgerTotals {
  orders: number
  order_value: number
  paid: number
  balance: number // everything unpaid, incl. future-dated orders
  due: number // unpaid with service date on/before today
  ageing: AgeingTotals
  oldest_due?: string // service date of the oldest unpaid due order
  unpaid_orders: number
}

export function ledgerTotals(orders: LedgerOrder[], today: string): LedgerTotals {
  const t: LedgerTotals = { orders: 0, order_value: 0, paid: 0, balance: 0, due: 0, ageing: emptyAgeing(), unpaid_orders: 0 }
  for (const o of orders) {
    if (o.status === 'cancelled' || o.payment_status === 'failed' || o.payment_status === 'refunded') continue
    t.orders += 1
    t.order_value = round2(t.order_value + o.total_amount)
    t.paid = round2(t.paid + paidOf(o))
    const bal = balanceOf(o)
    if (bal <= 0) continue
    t.balance = round2(t.balance + bal)
    t.unpaid_orders += 1
    const day = o.created_at.slice(0, 10)
    if (day > today) continue
    t.due = round2(t.due + bal)
    const k = bucketOf(ageDays(day, today))
    t.ageing[k] = round2(t.ageing[k] + bal)
    if (!t.oldest_due || day < t.oldest_due) t.oldest_due = day
  }
  return t
}
