'use client'

import { useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import { todayISTDate } from '@/lib/datetime'
import { PAYMENT_METHODS } from '@/lib/payments'
import { PaymentMethodKind } from '@/types/models'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

export type PayMethod = Exclude<PaymentMethodKind, 'unknown'>

export function MethodPicker({ value, onChange }: { value: PayMethod; onChange: (m: PayMethod) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {PAYMENT_METHODS.map((m) => (
        <button
          key={m.key}
          type="button"
          onClick={() => onChange(m.key)}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
            value === m.key ? 'bg-green text-cream-soft' : 'bg-cream-deep/50 text-ink-soft hover:bg-cream-deep'
          }`}
        >
          {m.label}
        </button>
      ))}
    </div>
  )
}

// Record money received from one customer. The amount is applied to their
// oldest unpaid orders first (only `orderIds` when given). Less than the full
// balance = partial payment.
export default function RecordPaymentModal({
  customer,
  balance,
  orderIds,
  onClose,
  onDone,
}: {
  customer: { user_id: string; name: string }
  balance: number
  orderIds?: string[]
  onClose: () => void
  onDone: () => void
}) {
  const { show } = useToast()
  const [amount, setAmount] = useState(String(balance))
  const [method, setMethod] = useState<PayMethod>('upi')
  const [date, setDate] = useState(() => todayISTDate())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const amt = Number(amount)
  const valid = amt > 0 && amt <= balance + 0.001

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) return setError(`Enter an amount between ₹1 and ${money(balance)}`)
    setBusy(true)
    setError('')
    try {
      await api.post('/api/admin/payments/record', {
        user_id: customer.user_id,
        amount: amt,
        method,
        date,
        note: note.trim() || undefined,
        order_ids: orderIds,
      })
      show(
        amt < balance - 0.001
          ? `Part payment of ${money(amt)} recorded — ${money(Math.round((balance - amt) * 100) / 100)} still due`
          : `${money(amt)} recorded — fully paid`,
        'success'
      )
      onDone()
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record payment')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Payment from ${customer.name}`}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="rounded-2xl bg-gold/10 px-4 py-3 text-sm">
          <span className="text-ink-soft">{orderIds?.length ? `Due on ${orderIds.length} selected order${orderIds.length > 1 ? 's' : ''}` : 'Total due'}</span>{' '}
          <b className="stat-figure text-ink">{money(balance)}</b>
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold text-ink-soft">Amount received</p>
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="decimal"
              min={1}
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-2 text-lg font-semibold text-ink outline-none focus:border-green"
              autoFocus
            />
            {amt !== balance && (
              <button
                type="button"
                onClick={() => setAmount(String(balance))}
                className="shrink-0 rounded-full border border-green px-3 py-1.5 text-xs font-semibold text-green"
              >
                Full
              </button>
            )}
          </div>
          {valid && amt < balance - 0.001 && (
            <p className="mt-1 text-xs text-gold">
              Part payment — {money(Math.round((balance - amt) * 100) / 100)} will stay due. Applied to the oldest orders first.
            </p>
          )}
        </div>

        <div>
          <p className="mb-1 text-xs font-semibold text-ink-soft">Method</p>
          <MethodPicker value={method} onChange={setMethod} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-soft">Received on</p>
            <input
              type="date"
              value={date}
              max={todayISTDate()}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-2 text-sm text-ink outline-none focus:border-green"
            />
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-soft">Note (optional)</p>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. UPI ref"
              maxLength={200}
              className="w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-2 text-sm text-ink outline-none focus:border-green"
            />
          </div>
        </div>

        {error && <p className="text-xs font-medium text-red">{error}</p>}

        <Button type="submit" full loading={busy} disabled={!valid}>
          Record {valid ? money(amt) : 'payment'}
        </Button>
      </form>
    </Modal>
  )
}

// Paid / Partial / Unpaid pill for an order.
export function PayPill({ status, balance }: { status: string; balance: number }) {
  if (status === 'paid') return <span className="rounded-full bg-green-soft px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-green-dark">Paid</span>
  if (status === 'partial')
    return (
      <span className="rounded-full bg-orange-soft px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-orange-dark">
        Partial · {money(balance)} due
      </span>
    )
  return <span className="rounded-full bg-gold/15 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-gold">Unpaid</span>
}
