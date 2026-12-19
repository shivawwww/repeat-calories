'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/lib/api'
import Skeleton from '@/components/ui/Skeleton'
import { formatIST, todayISTDate } from '@/lib/datetime'
import { ChartCard, ColumnChart, LineChart, RankedBars, Row, SERIES } from '@/components/charts/Charts'

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`

interface Kpis {
  order_value: number
  collected: number
  expenses: number
  paid_expenses: number
  cash_surplus: number
  orders: number
  meals: number
  avg_order_value: number
  customers: number
  repeat_customers: number
  repeat_rate: number | null
  est_food_cost: number
  est_profit: number
  est_margin: number | null
  costed_share: number
  uncosted_meals: number
  actual_food_cost: number
  wastage: number
  meals_produced: number
}
interface Overview {
  range: { from: string; to: string; prev_from: string; prev_to: string; bucket: 'day' | 'week' | 'month' }
  current: Kpis
  previous: Kpis
  series: (Row & { key: string })[]
  meals: { id: string; name: string; meals: number; revenue: number; cost: number | null; contribution: number | null; margin: number | null }[]
  top_customers: { name: string; orders: number; meals: number; value: number; paid: number }[]
  ingredient_costs: { name: string; unit: string; start: number | null; end: number | null; change_pct: number | null; changes: number }[]
}

type Preset = '7d' | '30d' | 'month' | 'lastmonth' | 'custom'
const PRESETS: [Preset, string][] = [
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['month', 'This month'],
  ['lastmonth', 'Last month'],
  ['custom', 'Custom'],
]

function addDays(d: string, n: number) {
  const x = new Date(d + 'T00:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
function rangeFor(p: Preset, custom: { from: string; to: string }) {
  const today = todayISTDate()
  const [y, m] = today.split('-').map(Number)
  if (p === '7d') return { from: addDays(today, -6), to: today }
  if (p === '30d') return { from: addDays(today, -29), to: today }
  if (p === 'month') return { from: `${today.slice(0, 7)}-01`, to: today }
  if (p === 'lastmonth') {
    const first = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10)
    const last = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10)
    return { from: first, to: last }
  }
  return custom
}

// Delta vs previous period: colour = direction × whether up is good.
function Delta({ now, prev, upIsGood = true, pct = true }: { now: number; prev: number; upIsGood?: boolean; pct?: boolean }) {
  if (!(prev > 0) && !(now > 0)) return null
  if (!(prev > 0)) return <span className="text-[11px] text-ink-soft">new this period</span>
  const change = pct ? ((now - prev) / prev) * 100 : now - prev
  if (Math.abs(change) < 0.5) return <span className="text-[11px] text-ink-soft">same as before</span>
  const up = change > 0
  const good = up === upIsGood
  return (
    <span className={`text-[11px] font-semibold ${good ? 'text-green-dark' : 'text-red'}`}>
      {up ? '▲' : '▼'} {pct ? `${Math.abs(Math.round(change))}%` : Math.abs(Math.round(change))}
      <span className="font-normal text-ink-soft"> vs previous</span>
    </span>
  )
}

function Tile({ label, value, sub, children }: { label: string; value: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl border border-cream-deep bg-cream-soft p-3 sm:p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{label}</p>
      <p className="mt-1 truncate font-display text-xl font-bold text-ink sm:text-2xl">{value}</p>
      {sub && <p className="text-[11px] text-ink-soft">{sub}</p>}
      <div className="mt-0.5">{children}</div>
    </div>
  )
}

export default function AnalyticsOverview({ compact = false, refreshKey = 0 }: { compact?: boolean; refreshKey?: number }) {
  const [preset, setPreset] = useState<Preset>(compact ? 'month' : '30d')
  const [custom, setCustom] = useState(() => ({ from: addDays(todayISTDate(), -29), to: todayISTDate() }))
  const [data, setData] = useState<Overview | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async (r: { from: string; to: string }) => {
    if (r.from > r.to) return setError('From date must be before To date')
    setError('')
    setLoading(true)
    try {
      const { obj } = await api.get<Overview>(`/api/admin/analytics/overview?from=${r.from}&to=${r.to}`)
      setData(obj)
    } catch {
      setError('Could not load analytics')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
    if (preset !== 'custom') load(rangeFor(preset, custom))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, load, refreshKey])

  const bucket = data?.range.bucket ?? 'day'
  const fmtX = (k: string) => (bucket === 'month' ? formatIST(k, 'MMM YY') : formatIST(k, 'DD MMM'))
  const fmtTip = (k: string) =>
    bucket === 'day' ? formatIST(k, 'ddd, DD MMM YYYY') : bucket === 'week' ? `Week of ${formatIST(k, 'DD MMM')}` : formatIST(k, 'MMMM YYYY')
  const per = bucket === 'day' ? 'Daily' : bucket === 'week' ? 'Weekly' : 'Monthly'

  const c = data?.current
  const p = data?.previous
  const lunchTotal = data?.series.reduce((s, r) => s + Number(r.lunch), 0) ?? 0
  const dinnerTotal = data?.series.reduce((s, r) => s + Number(r.dinner), 0) ?? 0
  const costedMeals = data?.meals.filter((m) => m.margin !== null) ?? []
  const best = data?.meals[0]
  const bestContribution = [...costedMeals].sort((a, b) => (b.contribution ?? 0) - (a.contribution ?? 0))[0]
  const lowestMargin = [...costedMeals].sort((a, b) => (a.margin ?? 0) - (b.margin ?? 0))[0]

  return (
    <div>
      {/* One filter row scoping everything below */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {PRESETS.map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPreset(k)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                preset === k ? 'bg-green text-cream-soft' : 'bg-cream-deep/50 text-ink-soft hover:bg-cream-deep'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
        {data && (
          <span className="rounded-full bg-green-soft px-2.5 py-0.5 text-xs font-bold text-green-dark">
            {formatIST(data.range.from, 'DD MMM')} – {formatIST(data.range.to, 'DD MMM YYYY')}
          </span>
        )}
      </div>
      {preset === 'custom' && (
        <div className="mt-2 grid grid-cols-2 items-end gap-2 sm:flex">
          <input type="date" value={custom.from} onChange={(e) => setCustom((x) => ({ ...x, from: e.target.value }))} className="rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm" />
          <input type="date" value={custom.to} max={todayISTDate()} onChange={(e) => setCustom((x) => ({ ...x, to: e.target.value }))} className="rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm" />
          <button type="button" onClick={() => load(custom)} className="col-span-2 rounded-full bg-green px-4 py-1.5 text-sm font-semibold text-cream-soft">
            Show
          </button>
        </div>
      )}
      {data && (
        <p className="mt-1 text-[11px] text-ink-soft">
          Compared with {formatIST(data.range.prev_from, 'DD MMM')} – {formatIST(data.range.prev_to, 'DD MMM YYYY')}.
        </p>
      )}
      {error && <p className="mt-2 text-sm text-red">{error}</p>}

      {!data ? (
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          {/* KPIs vs previous period */}
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Order value" value={inr(c!.order_value)} sub={`${c!.orders} orders · ${c!.meals} meals`}>
              <Delta now={c!.order_value} prev={p!.order_value} />
            </Tile>
            <Tile label="Collected" value={inr(c!.collected)} sub="money received in this period">
              <Delta now={c!.collected} prev={p!.collected} />
            </Tile>
            <Tile label="Expenses" value={inr(c!.expenses)} sub={`${inr(c!.paid_expenses)} paid`}>
              <Delta now={c!.expenses} prev={p!.expenses} upIsGood={false} />
            </Tile>
            <Tile label="Cash surplus" value={inr(c!.cash_surplus)} sub="collected − paid expenses">
              <Delta now={c!.cash_surplus} prev={p!.cash_surplus} />
            </Tile>
            <Tile
              label="Est. profit on meals"
              value={c!.est_margin !== null ? inr(c!.est_profit) : '—'}
              sub={c!.est_margin !== null ? `${c!.est_margin}% margin · ${Math.round(c!.costed_share)}% of sales costed` : 'set recipes & weekly menu'}
            >
              {c!.est_margin !== null && <Delta now={c!.est_profit} prev={p!.est_profit} />}
            </Tile>
            <Tile label="Avg order value" value={inr(c!.avg_order_value)}>
              <Delta now={c!.avg_order_value} prev={p!.avg_order_value} />
            </Tile>
            <Tile label="Customers" value={String(c!.customers)} sub={c!.repeat_rate !== null ? `${c!.repeat_rate}% ordered 2+ times` : undefined}>
              <Delta now={c!.customers} prev={p!.customers} />
            </Tile>
            <Tile
              label="Food cost used"
              value={c!.actual_food_cost ? inr(c!.actual_food_cost) : '—'}
              sub={c!.actual_food_cost ? `${c!.meals_produced} meals produced · ${inr(c!.wastage)} wasted` : 'from Inventory → Production'}
            >
              {c!.actual_food_cost > 0 && <Delta now={c!.actual_food_cost} prev={p!.actual_food_cost} upIsGood={false} />}
            </Tile>
          </div>
          {c!.uncosted_meals > 0 && (
            <p className="mt-2 text-[11px] text-ink-soft">
              Profit is an estimate from recipe costs; {c!.uncosted_meals} meal{c!.uncosted_meals > 1 ? 's' : ''} had no costed recipe on the{' '}
              <Link href="/admin/costing" className="text-green underline">
                weekly menu
              </Link>{' '}
              and are left out of it.
            </p>
          )}

          {/* Charts */}
          <div className="mt-5 grid gap-4 xl:grid-cols-2">
            <ChartCard
              title="Revenue vs expenses"
              subtitle={`${per} order value and expenses recorded`}
              series={[
                { key: 'order_value', label: 'Order value', color: SERIES.green },
                { key: 'expenses', label: 'Expenses', color: SERIES.orange },
              ]}
              shape="line"
              rows={data.series}
              xLabel="Date"
              formatX={fmtTip}
              dim={loading}
            >
              <LineChart
                rows={data.series}
                series={[
                  { key: 'order_value', label: 'Order value', color: SERIES.green },
                  { key: 'expenses', label: 'Expenses', color: SERIES.orange },
                ]}
                formatX={fmtX}
                formatTip={fmtTip}
              />
            </ChartCard>
            <ChartCard
              title={`${per} cash collected`}
              subtitle={`By the date money was received · ${inr(c!.collected)} total`}
              series={[{ key: 'collected', label: 'Collected', color: SERIES.green }]}
              shape="rect"
              rows={data.series}
              xLabel="Date"
              formatX={fmtTip}
              dim={loading}
            >
              <ColumnChart rows={data.series} series={[{ key: 'collected', label: 'Collected', color: SERIES.green }]} formatX={fmtX} formatTip={fmtTip} />
            </ChartCard>
            <ChartCard
              title="Lunch vs dinner"
              subtitle={`Order value · lunch ${inr(lunchTotal)} (${lunchTotal + dinnerTotal ? Math.round((lunchTotal / (lunchTotal + dinnerTotal)) * 100) : 0}%) · dinner ${inr(dinnerTotal)}`}
              series={[
                { key: 'lunch', label: 'Lunch', color: SERIES.orange },
                { key: 'dinner', label: 'Dinner', color: SERIES.green },
              ]}
              shape="rect"
              rows={data.series}
              xLabel="Date"
              formatX={fmtTip}
              dim={loading}
            >
              <ColumnChart
                rows={data.series}
                series={[
                  { key: 'lunch', label: 'Lunch', color: SERIES.orange },
                  { key: 'dinner', label: 'Dinner', color: SERIES.green },
                ]}
                formatX={fmtX}
                formatTip={fmtTip}
              />
            </ChartCard>
            <section className="min-w-0 rounded-3xl border border-cream-deep bg-cream-soft p-4 sm:p-5">
              <h3 className="font-display text-base font-semibold text-ink">Best sellers</h3>
              <p className="text-xs text-ink-soft">Meals sold, by the recipe on the weekly menu that day</p>
              <div className="mt-4">
                <RankedBars
                  items={data.meals.map((m) => ({ label: m.name, value: m.meals, note: inr(m.revenue) }))}
                  format={(n) => `${n} meals`}
                  max={compact ? 5 : 8}
                />
              </div>
              {best && (
                <p className="mt-4 rounded-xl bg-green-soft/60 px-3 py-2 text-xs text-green-dark">
                  🏆 <b>{best.name}</b> earned the most: {inr(best.revenue)} from {best.meals} meals.
                </p>
              )}
            </section>
          </div>

          {compact ? (
            <div className="mt-3 text-right">
              <Link href="/admin/analytics" className="text-xs font-bold uppercase tracking-wide text-green hover:underline">
                Profit per meal, customers & more →
              </Link>
            </div>
          ) : (
            <>
              {/* Profitability per meal */}
              <section className="mt-4 min-w-0 rounded-3xl border border-cream-deep bg-cream-soft p-4 sm:p-5">
                <h3 className="font-display text-base font-semibold text-ink">Profit per meal</h3>
                <p className="text-xs text-ink-soft">
                  Revenue minus recipe cost on each order&apos;s date (food + packaging + delivery + other). Custom orders use that day&apos;s
                  recipe as an estimate.
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  {bestContribution && (
                    <span className="rounded-full bg-green-soft px-2.5 py-1 text-green-dark">
                      Most profit: <b>{bestContribution.name}</b> ({inr(bestContribution.contribution ?? 0)})
                    </span>
                  )}
                  {lowestMargin && costedMeals.length > 1 && (
                    <span className="rounded-full bg-gold/15 px-2.5 py-1 text-gold">
                      Lowest margin: <b>{lowestMargin.name}</b> ({lowestMargin.margin}%)
                    </span>
                  )}
                </div>
                <div className="mt-3 overflow-x-auto rounded-2xl border border-cream-deep bg-white/60">
                  <table className="w-full min-w-[560px] text-xs">
                    <thead>
                      <tr className="text-left text-ink-soft">
                        {['Meal', 'Meals', 'Revenue', 'Cost', 'Profit', 'Margin'].map((h, i) => (
                          <th key={h} className={`px-3 py-2 font-semibold ${i ? 'text-right' : ''}`}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-deep">
                      {data.meals.map((m) => (
                        <tr key={m.id}>
                          <td className="px-3 py-2 font-semibold text-ink">{m.name}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{m.meals}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{inr(m.revenue)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{m.cost !== null ? inr(m.cost) : '—'}</td>
                          <td className={`px-3 py-2 text-right tabular-nums ${m.contribution !== null && m.contribution < 0 ? 'text-red' : ''}`}>
                            {m.contribution !== null ? inr(m.contribution) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{m.margin !== null ? `${m.margin}%` : 'not costed'}</td>
                        </tr>
                      ))}
                      {data.meals.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-3 py-6 text-center text-ink-soft">
                            No orders in this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <div className="mt-4 grid gap-4 xl:grid-cols-2">
                <section className="min-w-0 rounded-3xl border border-cream-deep bg-cream-soft p-4 sm:p-5">
                  <h3 className="font-display text-base font-semibold text-ink">Most frequent customers</h3>
                  <p className="text-xs text-ink-soft">
                    {c!.customers} customers ordered · {c!.repeat_customers} came back 2+ times
                    {c!.repeat_rate !== null ? ` (${c!.repeat_rate}%)` : ''}
                  </p>
                  <div className="mt-3 divide-y divide-cream-deep">
                    {data.top_customers.map((t) => (
                      <div key={t.name + t.orders} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">{t.name}</p>
                          <p className="text-xs text-ink-soft">
                            {t.orders} orders · {t.meals} meals
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="tabular-nums font-semibold text-ink">{inr(t.value)}</p>
                          {t.value - t.paid > 0.5 && <p className="text-[11px] text-gold">{inr(t.value - t.paid)} due</p>}
                        </div>
                      </div>
                    ))}
                    {data.top_customers.length === 0 && <p className="py-6 text-center text-sm text-ink-soft">No orders in this period.</p>}
                  </div>
                </section>

                <section className="min-w-0 rounded-3xl border border-cream-deep bg-cream-soft p-4 sm:p-5">
                  <h3 className="font-display text-base font-semibold text-ink">Ingredient prices</h3>
                  <p className="text-xs text-ink-soft">Rate at the start vs end of the period (from Costing)</p>
                  <div className="mt-3 divide-y divide-cream-deep">
                    {data.ingredient_costs.map((i) => (
                      <div key={i.name} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <span className="truncate font-semibold text-ink">{i.name}</span>
                        <span className="shrink-0 text-right text-xs tabular-nums text-ink-soft">
                          {i.start !== null && i.start !== i.end ? `₹${i.start} → ` : ''}
                          <b className="text-ink">₹{i.end}</b>/{i.unit}
                          {i.change_pct !== null && Math.abs(i.change_pct) >= 0.5 && (
                            <span className={`ml-2 font-semibold ${i.change_pct > 0 ? 'text-red' : 'text-green-dark'}`}>
                              {i.change_pct > 0 ? '▲' : '▼'} {Math.abs(i.change_pct)}%
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                    {data.ingredient_costs.length === 0 && (
                      <p className="py-6 text-center text-sm text-ink-soft">
                        No ingredient rates yet —{' '}
                        <Link href="/admin/costing" className="text-green underline">
                          add them on Costing
                        </Link>
                        .
                      </p>
                    )}
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
