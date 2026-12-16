'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { api, withIds } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Button from '@/components/ui/Button'
import { formatIST } from '@/lib/datetime'
import {
  AGE_BUCKETS,
  AgeingTotals,
  balanceOf,
  METHOD_LABEL,
  paidOf,
  Receipt,
} from '@/lib/payments'
import { downloadCSV, downloadPDF, pdfMoney, Cell } from '@/lib/exportReport'
import { Order, User } from '@/types/models'
import RecordPaymentModal, { PayPill } from '@/components/admin/RecordPaymentModal'
import { DownloadButtons } from '@/components/admin/OrdersReportPanel'
import { sendReminder } from '@/components/admin/OutstandingPanel'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

interface Statement {
  customer: User
  totals: {
    orders: number
    order_value: number
    paid: number
    balance: number
    due: number
    ageing: AgeingTotals
    oldest_due?: string
    unpaid_orders: number
  }
  orders: Order[]
  payments: Receipt[]
}

const mealText = (o: Order) =>
  [o.meal_type ? o.meal_type[0].toUpperCase() + o.meal_type.slice(1) : o.items.map((i) => i.name).join(', '), o.meal_variant === 'custom' ? 'Custom' : '']
    .filter(Boolean)
    .join(' · ') + ((o.items[0]?.quantity ?? 1) > 1 ? ` ×${o.items[0].quantity}` : '')

export default function CustomerStatementPage() {
  const { id } = useParams<{ id: string }>()
  const { show } = useToast()
  const [data, setData] = useState<Statement | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'orders' | 'payments'>('orders')
  const [paying, setPaying] = useState<{ balance: number; orderIds?: string[] } | null>(null)
  const [undoing, setUndoing] = useState<string | null>(null)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)

  const load = useCallback(async () => {
    try {
      const { obj } = await api.get<Statement & { customer: User & { _id: string }; orders: (Order & { _id: string })[] }>(
        `/api/admin/customers/${id}/statement`
      )
      setData({ ...obj, customer: withIds([obj.customer])[0], orders: withIds(obj.orders) })
    } catch {
      show('Could not load statement', 'error')
    } finally {
      setLoading(false)
    }
  }, [id, show])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount
    load()
  }, [load])

  async function undo(r: Receipt) {
    if (!confirm(`Remove the ${money(r.amount)} payment from ${formatIST(r.date, 'DD MMM')}? The orders it covered will show as unpaid again.`)) return
    setUndoing(r.receipt_id)
    try {
      await api.del(`/api/admin/payments/${r.receipt_id}`)
      show('Payment removed', 'success')
      load()
    } catch {
      show('Could not remove payment', 'error')
    } finally {
      setUndoing(null)
    }
  }

  async function exportStatement(kind: 'csv' | 'pdf') {
    if (!data) return
    setExporting(kind)
    try {
      const { customer: c, totals: t } = data
      const orders = [...data.orders].sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
      const fname = `statement-${c.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${formatIST(new Date(), 'YYYY-MM-DD')}`
      const status = (o: Order) => (o.payment_status === 'paid' ? 'Paid' : o.payment_status === 'partial' ? 'Partial' : 'Unpaid')
      if (kind === 'csv') {
        const rows: Cell[][] = [
          ['Customer Statement', c.name, c.mobile],
          ['Generated', formatIST(new Date(), 'DD-MM-YYYY hh:mm A')],
          [],
          ['Orders', t.orders],
          ['Order Value', t.order_value],
          ['Paid', t.paid],
          ['Balance', t.balance],
          [],
          ['Date', 'Order No', 'Meal', 'Amount', 'Paid', 'Balance', 'Status'],
          ...orders.map((o) => [formatIST(o.created_at, 'DD-MM-YYYY'), o.order_number, mealText(o), o.total_amount, paidOf(o), balanceOf(o), status(o)]),
          ['', '', 'Total', t.order_value, t.paid, t.balance, ''],
          [],
          ['Payment Date', 'Method', 'Amount', 'Orders', 'Note'],
          ...data.payments.map((p) => [
            p.date ? formatIST(p.date, 'DD-MM-YYYY') : '',
            METHOD_LABEL[p.method],
            p.amount,
            p.orders.map((x) => x.order_number).join(' '),
            p.note ?? '',
          ]),
        ]
        await downloadCSV(`${fname}.csv`, rows)
      } else {
        await downloadPDF(
          `${fname}.pdf`,
          `Statement — ${c.name}`,
          `${c.mobile}  ·  Generated ${formatIST(new Date(), 'DD MMM YYYY, hh:mm A')}`,
          [
            ['Orders', String(t.orders)],
            ['Order Value', pdfMoney(t.order_value)],
            ['Paid', pdfMoney(t.paid)],
            ['Balance', pdfMoney(t.balance)],
          ],
          [
            {
              heading: 'Orders',
              columns: ['Date', 'Order No', 'Meal', 'Amount', 'Paid', 'Balance', 'Status'],
              widths: [1, 1.3, 1.6, 1, 1, 1, 0.8],
              right: [3, 4, 5],
              totalRow: true,
              rows: [
                ...orders.map((o) => [
                  formatIST(o.created_at, 'DD MMM YY'),
                  o.order_number,
                  mealText(o),
                  pdfMoney(o.total_amount),
                  pdfMoney(paidOf(o)),
                  pdfMoney(balanceOf(o)),
                  status(o),
                ]),
                ['Total', '', '', pdfMoney(t.order_value), pdfMoney(t.paid), pdfMoney(t.balance), ''],
              ],
            },
            {
              heading: 'Payments received',
              columns: ['Date', 'Method', 'Amount', 'Note'],
              widths: [1, 1, 1, 3],
              right: [2],
              rows: data.payments.map((p) => [
                p.date ? formatIST(p.date, 'DD MMM YYYY') : '—',
                METHOD_LABEL[p.method],
                pdfMoney(p.amount),
                p.note ?? '',
              ]),
            },
          ]
        )
      }
    } catch {
      show('Download failed', 'error')
    } finally {
      setExporting(null)
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    )
  }
  if (!data) return <p className="py-16 text-center text-sm text-ink-soft">Customer not found.</p>

  const { customer: c, totals: t } = data
  const unpaid = data.orders.filter((o) => balanceOf(o) > 0)
  const meals = unpaid.reduce((n, o) => n + (o.items.reduce((m, i) => m + i.quantity, 0) || 1), 0)

  return (
    <div>
      <Link href="/admin/customers" className="text-xs font-bold uppercase tracking-wide text-green hover:underline">
        ← Customers
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold text-ink sm:text-3xl">{c.name}</h1>
          <p className="text-sm text-ink-soft">
            {c.mobile}
            {c.last_reminder_at ? ` · Reminded ${formatIST(c.last_reminder_at, 'DD MMM, hh:mm A')}` : ''}
          </p>
        </div>
        <DownloadButtons disabled={t.orders === 0} exporting={exporting} onExport={exportStatement} />
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Orders" value={String(t.orders)} tone="text-ink" />
        <Tile label="Order Value" value={money(t.order_value)} tone="text-ink" />
        <Tile label="Paid" value={money(t.paid)} tone="text-green-dark" />
        <Tile label="Balance" value={money(t.balance)} tone={t.balance > 0 ? 'text-gold' : 'text-green-dark'} />
      </div>

      {t.due > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {AGE_BUCKETS.filter((b) => t.ageing[b.key] > 0).map((b) => (
            <span key={b.key} className="rounded-full bg-cream-deep/60 px-2.5 py-1 text-xs font-semibold text-ink-soft">
              {b.label}: <b className="stat-figure text-ink">{money(t.ageing[b.key])}</b>
            </span>
          ))}
        </div>
      )}

      {t.balance > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setPaying({ balance: t.balance })}>
            Record payment
          </Button>
          {t.due > 0 && (
            <button
              type="button"
              onClick={async () => {
                const ok = await sendReminder({
                  user_id: c.id,
                  name: c.name,
                  mobile: c.mobile,
                  due: t.due,
                  meals,
                  orders: unpaid.filter((o) => o.created_at.slice(0, 10) <= formatIST(new Date(), 'YYYY-MM-DD')),
                })
                if (!ok) show('No valid mobile number for WhatsApp', 'error')
                else load()
              }}
              className="rounded-full border-2 border-green px-4 py-1.5 text-xs font-semibold text-green hover:bg-green hover:text-cream-soft"
            >
              WhatsApp reminder
            </button>
          )}
        </div>
      )}

      <div className="mt-6 flex gap-2 border-b border-cream-deep">
        {(['orders', 'payments'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold capitalize ${
              tab === k ? 'border-green text-green' : 'border-transparent text-ink-soft hover:text-ink'
            }`}
          >
            {k} ({k === 'orders' ? data.orders.length : data.payments.length})
          </button>
        ))}
      </div>

      {tab === 'orders' ? (
        <div className="mt-3 flex flex-col divide-y divide-cream-deep rounded-3xl border border-cream-deep bg-cream-soft px-4 sm:px-5">
          {data.orders.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-soft">No orders yet.</p>
          ) : (
            data.orders.map((o) => {
              const bal = balanceOf(o)
              return (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      {formatIST(o.created_at, 'ddd, DD MMM YYYY')} · <span className="font-normal">{mealText(o)}</span>
                    </p>
                    <p className="text-xs text-ink-soft">
                      {o.order_number}
                      {o.payment_status === 'partial' ? ` · ${money(paidOf(o))} of ${money(o.total_amount)} paid` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="stat-figure font-semibold text-ink">{money(o.total_amount)}</span>
                    <PayPill status={o.payment_status} balance={bal} />
                    {bal > 0 && o.source === 'manual' && (
                      <button
                        type="button"
                        onClick={() => setPaying({ balance: bal, orderIds: [o.id] })}
                        className="rounded-full border border-green px-2.5 py-1 text-xs font-semibold text-green hover:bg-green hover:text-cream-soft"
                      >
                        Pay
                      </button>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      ) : (
        <div className="mt-3 flex flex-col divide-y divide-cream-deep rounded-3xl border border-cream-deep bg-cream-soft px-4 sm:px-5">
          {data.payments.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-soft">No payments yet.</p>
          ) : (
            data.payments.map((p) => (
              <div key={p.receipt_id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {p.date ? formatIST(p.date, 'DD MMM YYYY') : '—'} ·{' '}
                    <span className="font-normal">{p.legacy ? 'Paid before tracking' : METHOD_LABEL[p.method]}</span>
                  </p>
                  <p className="text-xs text-ink-soft">
                    {p.orders.length === 1 ? p.orders[0].order_number : `Split over ${p.orders.length} orders`}
                    {p.note ? ` · ${p.note}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="stat-figure font-semibold text-green-dark">{money(p.amount)}</span>
                  <button
                    type="button"
                    disabled={undoing === p.receipt_id}
                    onClick={() => undo(p)}
                    className="text-xs font-semibold text-ink-soft hover:text-red disabled:opacity-40"
                  >
                    Undo
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {paying && (
        <RecordPaymentModal
          customer={{ user_id: c.id, name: c.name }}
          balance={paying.balance}
          orderIds={paying.orderIds}
          onClose={() => setPaying(null)}
          onDone={load}
        />
      )}
    </div>
  )
}

function Tile({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-cream-deep bg-cream-soft p-3 sm:p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft sm:text-xs">{label}</p>
      <p className={`stat-figure mt-1 truncate font-display text-xl font-bold sm:text-2xl ${tone}`}>{value}</p>
    </div>
  )
}
