'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, withIds } from '@/lib/api'
import Skeleton from '@/components/ui/Skeleton'
import { formatIST, todayISTDate } from '@/lib/datetime'
import { downloadCSV, downloadPDF, pdfMoney, Cell } from '@/lib/exportReport'
import { Order } from '@/types/models'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

interface Bucket {
  orders: number
  meals: number
  total: number
  received: number
  pending: number
}

interface Report {
  summary: Bucket
  by_meal: Record<string, Bucket>
  by_day: (Bucket & { date: string })[]
}

function subDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() - n)
  return dt.toISOString().slice(0, 10)
}

function monthRange(today: string, offset: 0 | -1): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + offset, 1))
  const fy = first.getUTCFullYear()
  const fm = first.getUTCMonth() + 1
  const pad = (n: number) => String(n).padStart(2, '0')
  const from = `${fy}-${pad(fm)}-01`
  if (offset === 0) return { from, to: today }
  const lastDay = new Date(Date.UTC(fy, fm, 0)).getUTCDate()
  return { from, to: `${fy}-${pad(fm)}-${pad(lastDay)}` }
}

type Preset = 'today' | 'last10' | 'thismonth' | 'lastmonth' | 'all' | 'custom'

const PRESET_LABELS: Record<Preset, string> = {
  today: 'Today',
  last10: 'Last 10 days',
  thismonth: 'This month',
  lastmonth: 'Last month',
  all: 'All time',
  custom: 'Custom range',
}

const MEAL_LABELS: Record<string, string> = { lunch: 'Lunch', dinner: 'Dinner', other: 'Other' }

function rangeFor(preset: Preset, customFrom: string, customTo: string): { from?: string; to?: string } {
  const today = todayISTDate()
  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case 'last10':
      return { from: subDays(today, 9), to: today }
    case 'thismonth':
      return monthRange(today, 0)
    case 'lastmonth':
      return monthRange(today, -1)
    case 'all':
      return {}
    case 'custom':
      return { from: customFrom, to: customTo }
  }
}

export default function OrdersReportPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const [preset, setPreset] = useState<Preset>('thismonth')
  const [customFrom, setCustomFrom] = useState(() => subDays(todayISTDate(), 30))
  const [customTo, setCustomTo] = useState(() => todayISTDate())
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // The range the shown report was actually loaded for (custom dates may be edited after).
  const [loaded, setLoaded] = useState<{ from?: string; to?: string; preset: Preset } | null>(null)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)

  const fetchReport = useCallback(
    async (p: Preset) => {
      const { from, to } = rangeFor(p, customFrom, customTo)
      if (from && to && from > to) {
        setError('From date must be before To date')
        return
      }
      setError('')
      setLoading(true)
      try {
        const qs = new URLSearchParams()
        if (from) qs.set('from', from)
        if (to) qs.set('to', to)
        const { obj } = await api.get<Report>(`/api/admin/analytics/orders-report?${qs}`)
        setReport(obj)
        setLoaded({ from, to, preset: p })
      } catch {
        setError('Could not load report')
      } finally {
        setLoading(false)
      }
    },
    [customFrom, customTo]
  )

  // Presets load straight away; custom waits for "Show". Also reloads when the
  // dashboard data changes (order added / marked paid).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
    if (preset !== 'custom') fetchReport(preset)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, refreshKey])

  const s = report?.summary
  const rangeLabel = !loaded
    ? ''
    : loaded.preset === 'all'
      ? 'All time'
      : loaded.from === loaded.to
        ? formatIST(loaded.from!, 'DD MMM YYYY')
        : `${formatIST(loaded.from!, 'DD MMM YYYY')} — ${formatIST(loaded.to!, 'DD MMM YYYY')}`

  async function exportReport(kind: 'csv' | 'pdf') {
    if (!loaded || !report) return
    setExporting(kind)
    setError('')
    try {
      const qs = new URLSearchParams()
      if (loaded.from) qs.set('from', loaded.from)
      if (loaded.to) qs.set('to', loaded.to)
      const { obj } = await api.get<(Order & { _id: string })[]>(`/api/admin/orders/getall?${qs}`)
      const orders = withIds(obj).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
      const fileRange = loaded.preset === 'all' ? 'all-time' : loaded.from === loaded.to ? loaded.from : `${loaded.from}_to_${loaded.to}`
      const qty = (o: Order) => o.items.reduce((n, i) => n + (i.quantity || 0), 0) || 1
      const meal = (o: Order) => (o.meal_type ? MEAL_LABELS[o.meal_type] : o.items.map((i) => i.name).join(', '))
      const variant = (o: Order) => (o.meal_variant === 'custom' ? 'Custom' : o.meal_variant === 'standard' ? 'Standard' : '')
      const sm = report.summary

      if (kind === 'csv') {
        const rows: Cell[][] = [
          ['Orders Report', rangeLabel],
          [],
          ['Orders', sm.orders],
          ['Meals', sm.meals],
          ['Order Value', sm.total],
          ['Collected', sm.received],
          ['Outstanding', sm.pending],
          [],
          ['Date', 'Order No', 'Customer', 'Mobile', 'Meal', 'Variant', 'Qty', 'Amount', 'Status', 'Paid On'],
          ...orders.map((o) => [
            formatIST(o.created_at, 'DD-MM-YYYY'),
            o.order_number,
            o.user_snapshot.name,
            o.user_snapshot.mobile,
            meal(o),
            variant(o),
            qty(o),
            o.total_amount,
            o.payment_status === 'paid' ? 'Paid' : 'Unpaid',
            o.paid_at ? formatIST(o.paid_at, 'DD-MM-YYYY') : '',
          ]),
          ['', '', '', '', '', 'Total', sm.meals, sm.total, '', ''],
        ]
        await downloadCSV(`orders-${fileRange}.csv`, rows)
      } else {
        await downloadPDF(
          `orders-${fileRange}.pdf`,
          'Orders & Revenue Report',
          `${rangeLabel}  ·  Generated ${formatIST(new Date(), 'DD MMM YYYY, hh:mm A')}`,
          [
            ['Orders', `${sm.orders} (${sm.meals} meals)`],
            ['Order Value', pdfMoney(sm.total)],
            ['Collected', pdfMoney(sm.received)],
            ['Outstanding', pdfMoney(sm.pending)],
          ],
          [
            {
              heading: 'By meal',
              columns: ['Meal', 'Orders', 'Value', 'Collected', 'Outstanding'],
              right: [1, 2, 3, 4],
              rows: Object.entries(report.by_meal).map(([m, b]) => [
                MEAL_LABELS[m] ?? m, b.orders, pdfMoney(b.total), pdfMoney(b.received), pdfMoney(b.pending),
              ]),
            },
            {
              heading: 'Day-wise',
              columns: ['Date', 'Orders', 'Value', 'Collected', 'Outstanding'],
              right: [1, 2, 3, 4],
              totalRow: true,
              rows: [
                ...[...report.by_day].reverse().map((d) => [
                  formatIST(d.date, 'ddd, DD MMM YYYY'), d.orders, pdfMoney(d.total), pdfMoney(d.received), pdfMoney(d.pending),
                ]),
                ['Total', sm.orders, pdfMoney(sm.total), pdfMoney(sm.received), pdfMoney(sm.pending)],
              ],
            },
            {
              heading: 'All orders',
              columns: ['Date', 'Order No', 'Customer', 'Meal', 'Qty', 'Amount', 'Status'],
              widths: [1.1, 1.3, 2, 1.4, 0.5, 1, 0.8],
              right: [4, 5],
              totalRow: true,
              rows: [
                ...orders.map((o) => [
                  formatIST(o.created_at, 'DD MMM'),
                  o.order_number,
                  o.user_snapshot.name,
                  [meal(o), variant(o)].filter(Boolean).join(' · '),
                  qty(o),
                  pdfMoney(o.total_amount),
                  o.payment_status === 'paid' ? 'Paid' : 'Unpaid',
                ]),
                ['Total', '', '', '', sm.meals, pdfMoney(sm.total), ''],
              ],
            },
          ]
        )
      }
    } catch {
      setError('Download failed')
    } finally {
      setExporting(null)
    }
  }

  return (
    <section className="rounded-3xl border border-cream-deep bg-cream-soft p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-semibold text-ink">Orders &amp; Revenue</h2>
          {rangeLabel && (
            <span className="mt-1 inline-block rounded-full bg-green-soft px-2.5 py-0.5 text-xs font-bold text-green-dark">
              {rangeLabel}
            </span>
          )}
        </div>
        <DownloadButtons
          disabled={!report || loading || !s?.orders}
          exporting={exporting}
          onExport={exportReport}
        />
      </div>

      <div className="-mx-6 mt-4 flex gap-2 overflow-x-auto px-6 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        {(Object.keys(PRESET_LABELS) as Preset[]).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPreset(p)}
            className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              preset === p ? 'bg-green text-cream-soft' : 'bg-cream-deep/50 text-ink-soft hover:bg-cream-deep'
            }`}
          >
            {PRESET_LABELS[p]}
          </button>
        ))}
      </div>

      {preset === 'custom' && (
        <div className="mt-3 grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
          <div>
            <p className="mb-1 text-xs text-ink-soft">From</p>
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-green"
            />
          </div>
          <div>
            <p className="mb-1 text-xs text-ink-soft">To</p>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-green"
            />
          </div>
          <button
            type="button"
            onClick={() => fetchReport('custom')}
            className="col-span-2 rounded-full bg-green px-4 py-1.5 text-sm font-semibold text-cream-soft transition-colors hover:bg-green/90"
          >
            Show
          </button>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-red">{error}</p>}

      {loading && !report ? (
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : s ? (
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Orders" value={String(s.orders)} sub={`${s.meals} meals`} tone="text-ink" />
            <Tile label="Order Value" value={money(s.total)} tone="text-ink" />
            <Tile label="Collected" value={money(s.received)} tone="text-green-dark" />
            <Tile label="Outstanding" value={money(s.pending)} tone="text-gold" />
          </div>

          {Object.keys(report.by_meal).length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-2xl border border-cream-deep bg-white/60">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-3 py-2 sm:px-4 font-semibold">Meal</th>
                    <th className="px-3 py-2 sm:px-4 text-right font-semibold">Orders</th>
                    <th className="px-3 py-2 sm:px-4 text-right font-semibold">Value</th>
                    <th className="px-3 py-2 sm:px-4 text-right font-semibold">Collected</th>
                    <th className="px-3 py-2 sm:px-4 text-right font-semibold">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-deep">
                  {Object.entries(report.by_meal).map(([meal, b]) => (
                    <tr key={meal}>
                      <td className="px-3 py-2 sm:px-4 font-semibold text-ink">{MEAL_LABELS[meal] ?? meal}</td>
                      <td className="stat-figure px-3 py-2 sm:px-4 text-right">{b.orders}</td>
                      <td className="stat-figure px-3 py-2 sm:px-4 text-right">{money(b.total)}</td>
                      <td className="stat-figure px-3 py-2 sm:px-4 text-right text-green-dark">{money(b.received)}</td>
                      <td className="stat-figure px-3 py-2 sm:px-4 text-right text-gold">{money(b.pending)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {report.by_day.length > 1 && (
            <details className="mt-3 rounded-2xl border border-cream-deep bg-white/60">
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink">
                Day-wise breakdown ({report.by_day.length} days)
              </summary>
              <div className="overflow-x-auto border-t border-cream-deep">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left uppercase tracking-wide text-ink-soft">
                      <th className="px-3 py-2 sm:px-4 font-semibold">Date</th>
                      <th className="px-3 py-2 sm:px-4 text-right font-semibold">Orders</th>
                      <th className="px-3 py-2 sm:px-4 text-right font-semibold">Value</th>
                      <th className="px-3 py-2 sm:px-4 text-right font-semibold">Collected</th>
                      <th className="px-3 py-2 sm:px-4 text-right font-semibold">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-deep">
                    {report.by_day.map((d) => (
                      <tr key={d.date}>
                        <td className="whitespace-nowrap px-3 py-1.5 sm:px-4 text-ink">{formatIST(d.date, 'ddd, DD MMM')}</td>
                        <td className="stat-figure px-3 py-1.5 sm:px-4 text-right">{d.orders}</td>
                        <td className="stat-figure px-3 py-1.5 sm:px-4 text-right">{money(d.total)}</td>
                        <td className="stat-figure px-3 py-1.5 sm:px-4 text-right text-green-dark">{money(d.received)}</td>
                        <td className="stat-figure px-3 py-1.5 sm:px-4 text-right text-gold">{money(d.pending)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          {s.orders === 0 && <p className="mt-4 py-4 text-center text-sm text-ink-soft">No orders in this period.</p>}
        </div>
      ) : null}
    </section>
  )
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-cream-deep bg-white/60 p-3 sm:p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft sm:text-xs">{label}</p>
      <p className={`stat-figure mt-1 truncate font-display text-xl font-bold sm:text-2xl ${tone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-soft">{sub}</p>}
    </div>
  )
}

export function DownloadButtons({
  disabled,
  exporting,
  onExport,
  pdf = true,
}: {
  disabled: boolean
  exporting: 'csv' | 'pdf' | null
  onExport: (kind: 'csv' | 'pdf') => void
  pdf?: boolean
}) {
  const cls =
    'inline-flex items-center gap-1.5 rounded-full border-2 border-green px-3 py-1.5 text-xs font-semibold text-green transition-colors hover:bg-green hover:text-cream-soft disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-green'
  return (
    <div className="flex shrink-0 gap-2">
      <button type="button" className={cls} disabled={disabled || !!exporting} onClick={() => onExport('csv')}>
        <span aria-hidden>⬇</span> {exporting === 'csv' ? 'Preparing…' : 'Excel'}
      </button>
      {pdf && (
        <button type="button" className={cls} disabled={disabled || !!exporting} onClick={() => onExport('pdf')}>
          <span aria-hidden>⬇</span> {exporting === 'pdf' ? 'Preparing…' : 'PDF'}
        </button>
      )}
    </div>
  )
}
