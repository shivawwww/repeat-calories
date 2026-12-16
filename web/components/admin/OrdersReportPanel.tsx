'use client'

import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import Skeleton from '@/components/ui/Skeleton'
import { formatIST, todayISTDate } from '@/lib/datetime'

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

  const { from, to } = rangeFor(preset, customFrom, customTo)
  const s = report?.summary
  const rangeLabel =
    preset === 'all'
      ? 'All time'
      : from === to
        ? formatIST(from!, 'DD MMM YYYY')
        : `${formatIST(from!, 'DD MMM YYYY')} — ${formatIST(to!, 'DD MMM YYYY')}`

  return (
    <section className="rounded-3xl border border-cream-deep bg-cream-soft p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-ink">Orders &amp; Revenue</h2>
        <p className="text-xs text-ink-soft">{rangeLabel}</p>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {(Object.keys(PRESET_LABELS) as Preset[]).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPreset(p)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              preset === p ? 'bg-green text-cream-soft' : 'bg-cream-deep/50 text-ink-soft hover:bg-cream-deep'
            }`}
          >
            {PRESET_LABELS[p]}
          </button>
        ))}
      </div>

      {preset === 'custom' && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div>
            <p className="mb-1 text-xs text-ink-soft">From</p>
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="rounded-xl border-2 border-cream-deep bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-green"
            />
          </div>
          <div>
            <p className="mb-1 text-xs text-ink-soft">To</p>
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="rounded-xl border-2 border-cream-deep bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-green"
            />
          </div>
          <button
            type="button"
            onClick={() => fetchReport('custom')}
            className="rounded-full bg-green px-4 py-1.5 text-sm font-semibold text-cream-soft transition-colors hover:bg-green/90"
          >
            Show
          </button>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-red">{error}</p>}

      {loading && !report ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : s ? (
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Orders" value={String(s.orders)} sub={`${s.meals} meals`} tone="text-ink" />
            <Tile label="Total Amount" value={money(s.total)} tone="text-ink" />
            <Tile label="Received" value={money(s.received)} tone="text-green-dark" />
            <Tile label="Pending" value={money(s.pending)} tone="text-gold" />
          </div>

          {Object.keys(report.by_meal).length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-2xl border border-cream-deep bg-white/60">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-4 py-2 font-semibold">Meal</th>
                    <th className="px-4 py-2 text-right font-semibold">Orders</th>
                    <th className="px-4 py-2 text-right font-semibold">Total</th>
                    <th className="px-4 py-2 text-right font-semibold">Received</th>
                    <th className="px-4 py-2 text-right font-semibold">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-deep">
                  {Object.entries(report.by_meal).map(([meal, b]) => (
                    <tr key={meal}>
                      <td className="px-4 py-2 font-semibold text-ink">{MEAL_LABELS[meal] ?? meal}</td>
                      <td className="stat-figure px-4 py-2 text-right">{b.orders}</td>
                      <td className="stat-figure px-4 py-2 text-right">{money(b.total)}</td>
                      <td className="stat-figure px-4 py-2 text-right text-green-dark">{money(b.received)}</td>
                      <td className="stat-figure px-4 py-2 text-right text-gold">{money(b.pending)}</td>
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
                      <th className="px-4 py-2 font-semibold">Date</th>
                      <th className="px-4 py-2 text-right font-semibold">Orders</th>
                      <th className="px-4 py-2 text-right font-semibold">Total</th>
                      <th className="px-4 py-2 text-right font-semibold">Received</th>
                      <th className="px-4 py-2 text-right font-semibold">Pending</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-deep">
                    {report.by_day.map((d) => (
                      <tr key={d.date}>
                        <td className="px-4 py-1.5 text-ink">{formatIST(d.date, 'ddd, DD MMM')}</td>
                        <td className="stat-figure px-4 py-1.5 text-right">{d.orders}</td>
                        <td className="stat-figure px-4 py-1.5 text-right">{money(d.total)}</td>
                        <td className="stat-figure px-4 py-1.5 text-right text-green-dark">{money(d.received)}</td>
                        <td className="stat-figure px-4 py-1.5 text-right text-gold">{money(d.pending)}</td>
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
    <div className="rounded-2xl border border-cream-deep bg-white/60 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</p>
      <p className={`stat-figure mt-1 font-display text-2xl font-bold ${tone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-soft">{sub}</p>}
    </div>
  )
}
