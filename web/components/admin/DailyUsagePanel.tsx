'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Button from '@/components/ui/Button'
import { formatIST, todayISTDate } from '@/lib/datetime'
import { fmtQty } from '@/lib/inventory'
import { downloadCSV, Cell } from '@/lib/exportReport'
import { DownloadButtons } from '@/components/admin/OrdersReportPanel'
import { CostUnit } from '@/types/models'

interface MealUsage {
  meal: 'lunch' | 'dinner' | 'other'
  meals: number
  recipe_name: string | null
  status: 'recorded' | 'estimated' | 'no_recipe' | 'none'
  usage: Record<string, number>
}
interface UsageData {
  ingredients: { id: string; name: string; unit: CostUnit; tracked: boolean; stock: number }[]
  days: { date: string; total_meals: number; meals: MealUsage[]; usage: Record<string, number> }[]
  totals: Record<string, number>
}
type Preset = '7d' | 'month' | 'lastmonth' | 'custom'

const addDays = (d: string, n: number) => {
  const x = new Date(d + 'T00:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
function rangeFor(p: Preset, custom: { from: string; to: string }) {
  const today = todayISTDate()
  const [y, m] = today.split('-').map(Number)
  if (p === '7d') return { from: addDays(today, -6), to: today }
  if (p === 'month') return { from: `${today.slice(0, 7)}-01`, to: today }
  if (p === 'lastmonth')
    return {
      from: new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10),
      to: new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10),
    }
  return custom
}

const STATUS: Record<MealUsage['status'], { label: string; cls: string }> = {
  recorded: { label: '✓ recorded', cls: 'bg-green-soft text-green-dark' },
  estimated: { label: 'estimated', cls: 'bg-gold/15 text-gold' },
  no_recipe: { label: 'no recipe', cls: 'bg-red-soft text-red' },
  none: { label: '', cls: '' },
}

function MealCell({ m }: { m?: MealUsage }) {
  if (!m || (m.status === 'none' && m.meals === 0)) return <span className="text-ink-soft/50">—</span>
  return (
    <span className="flex flex-col items-start gap-0.5">
      <span className="font-semibold text-ink">{m.meals} meals</span>
      {m.status !== 'none' && <span className={`rounded-full px-1.5 text-[10px] font-bold ${STATUS[m.status].cls}`}>{STATUS[m.status].label}</span>}
    </span>
  )
}

export default function DailyUsagePanel({ onRecorded }: { onRecorded: () => void }) {
  const { show } = useToast()
  const [preset, setPreset] = useState<Preset>('7d')
  const [custom, setCustom] = useState(() => ({ from: addDays(todayISTDate(), -13), to: todayISTDate() }))
  const [range, setRange] = useState(() => rangeFor('7d', custom))
  const [data, setData] = useState<UsageData | null>(null)
  const [loading, setLoading] = useState(false)
  const [recording, setRecording] = useState(false)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)

  const load = useCallback(
    async (r: { from: string; to: string }) => {
      if (r.from > r.to) return show('From date must be before To date', 'error')
      setLoading(true)
      try {
        const { obj } = await api.get<UsageData>(`/api/admin/inventory/usage?from=${r.from}&to=${r.to}`)
        setData(obj)
        setRange(r)
      } catch {
        show('Could not load daily usage', 'error')
      } finally {
        setLoading(false)
      }
    },
    [show]
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on preset change
    if (preset !== 'custom') load(rangeFor(preset, custom))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, load])

  async function recordEstimated() {
    if (!confirm('Take the estimated meals in this period out of stock? Days already recorded stay as they are.')) return
    setRecording(true)
    try {
      const { message } = await api.post('/api/admin/inventory/usage/record', range)
      show(message, 'success')
      await load(range)
      onRecorded()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Could not record', 'error')
    } finally {
      setRecording(false)
    }
  }

  // Only ingredients used in the period (or tracked) get a column.
  const cols = (data?.ingredients ?? []).filter((i) => (data?.totals[i.id] ?? 0) > 0)
  const estimatedCount = data?.days.reduce((n, d) => n + d.meals.filter((m) => m.status === 'estimated').length, 0) ?? 0
  const noRecipe = data?.days.some((d) => d.meals.some((m) => m.status === 'no_recipe'))
  const totalMeals = data?.days.reduce((n, d) => n + d.total_meals, 0) ?? 0

  async function exportUsage() {
    if (!data) return
    setExporting('csv')
    try {
      const meal = (d: UsageData['days'][number], k: MealUsage['meal']) => d.meals.find((m) => m.meal === k)?.meals ?? 0
      const rows: Cell[][] = [
        ['Daily ingredient usage', `${range.from} to ${range.to}`],
        [],
        ['Date', 'Lunch meals', 'Dinner meals', 'Other meals', 'Status', ...cols.map((c) => `${c.name} (${c.unit})`)],
        ...[...data.days].reverse().map((d) => [
          formatIST(d.date, 'DD-MM-YYYY'),
          meal(d, 'lunch'),
          meal(d, 'dinner'),
          meal(d, 'other'),
          d.meals.some((m) => m.status === 'estimated') ? 'Estimated' : d.meals.some((m) => m.status === 'recorded') ? 'Recorded' : '',
          ...cols.map((c) => d.usage[c.id] ?? 0),
        ]),
        ['Total used', '', '', '', '', ...cols.map((c) => data.totals[c.id] ?? 0)],
        ['In stock now', '', '', '', '', ...cols.map((c) => (c.tracked ? c.stock : 'not tracked'))],
      ]
      await downloadCSV(`ingredient-usage-${range.from}_to_${range.to}.csv`, rows)
    } finally {
      setExporting(null)
    }
  }

  return (
    <div className="mt-5">
      <p className="max-w-2xl text-xs text-ink-soft">
        How much of each ingredient was used every day. If you sell 10 meals, it works out the chicken, rice and vegetables from that
        day&apos;s menu in Costing. Days you recorded in Production show exactly what you entered.
      </p>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {(
            [
              ['7d', 'Last 7 days'],
              ['month', 'This month'],
              ['lastmonth', 'Last month'],
              ['custom', 'Custom'],
            ] as [Preset, string][]
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              onClick={() => setPreset(k)}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${
                preset === k ? 'bg-green text-cream-soft' : 'bg-cream-deep/50 text-ink-soft hover:bg-cream-deep'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
        <DownloadButtons disabled={!data || totalMeals === 0} exporting={exporting} onExport={() => exportUsage()} pdf={false} />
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

      {!data ? (
        <Skeleton className="mt-4 h-64" />
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          {noRecipe && (
            <p className="mt-3 rounded-2xl bg-red-soft/60 px-3 py-2 text-xs text-red">
              Some days have meals sold but no menu set in Costing, so their ingredients can&apos;t be worked out.{' '}
              <Link href="/admin/costing" className="font-semibold underline">
                Set the daily menu →
              </Link>
            </p>
          )}

          {/* Used vs in stock, per ingredient */}
          <div className="mt-4 rounded-3xl border border-cream-deep bg-cream-soft p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-display font-semibold text-ink">
                {totalMeals} meals · {formatIST(range.from, 'DD MMM')} – {formatIST(range.to, 'DD MMM')}
              </p>
              {estimatedCount > 0 && (
                <Button size="sm" loading={recording} onClick={recordEstimated}>
                  Take estimated days out of stock
                </Button>
              )}
            </div>
            {cols.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-soft">No ingredient usage in this period.</p>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {cols.map((c) => (
                  <div key={c.id} className="rounded-2xl border border-cream-deep bg-white/60 p-3">
                    <p className="truncate text-xs font-semibold text-ink">{c.name}</p>
                    <div className="mt-1 flex items-end justify-between gap-2">
                      <div>
                        <p className="text-[10px] uppercase tracking-wide text-ink-soft">Used</p>
                        <p className="font-display text-base font-bold text-ink">{fmtQty(data.totals[c.id] ?? 0, c.unit)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] uppercase tracking-wide text-ink-soft">In stock</p>
                        <p className={`text-sm font-semibold ${c.tracked && c.stock <= 0 ? 'text-red' : 'text-ink'}`}>
                          {c.tracked ? fmtQty(c.stock, c.unit) : '—'}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {estimatedCount > 0 && (
              <p className="mt-3 text-[11px] text-ink-soft">
                {estimatedCount} meal service{estimatedCount > 1 ? 's are' : ' is'} estimated and not yet taken out of stock. Use the
                button, or adjust a day in Production first if the real amounts were different.
              </p>
            )}
          </div>

          {/* Day by day */}
          {cols.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-3xl border border-cream-deep bg-cream-soft">
              <table className="w-full min-w-[560px] text-xs">
                <thead>
                  <tr className="border-b border-cream-deep text-left text-ink-soft">
                    <th className="sticky left-0 z-10 bg-cream-soft px-3 py-2.5 font-semibold">Date</th>
                    <th className="px-3 py-2.5 font-semibold">Lunch</th>
                    <th className="px-3 py-2.5 font-semibold">Dinner</th>
                    {cols.map((c) => (
                      <th key={c.id} className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                        {c.name}
                        <span className="block font-normal">({c.unit})</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-deep">
                  {data.days.map((d) => {
                    const other = d.meals.find((m) => m.meal === 'other')
                    return (
                      <tr key={d.date} className={d.total_meals === 0 ? 'text-ink-soft/60' : ''}>
                        <td className="sticky left-0 z-10 whitespace-nowrap bg-cream-soft px-3 py-2 font-semibold text-ink">
                          {formatIST(d.date, 'ddd, DD MMM')}
                          {other && <span className="block text-[10px] font-normal text-ink-soft">+{other.meals} other</span>}
                        </td>
                        <td className="px-3 py-2">
                          <MealCell m={d.meals.find((m) => m.meal === 'lunch')} />
                        </td>
                        <td className="px-3 py-2">
                          <MealCell m={d.meals.find((m) => m.meal === 'dinner')} />
                        </td>
                        {cols.map((c) => (
                          <td key={c.id} className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink">
                            {d.usage[c.id] ? d.usage[c.id].toLocaleString('en-IN', { maximumFractionDigits: 3 }) : '—'}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-cream-deep font-semibold text-ink">
                    <td className="sticky left-0 z-10 bg-cream-soft px-3 py-2">Total used</td>
                    <td className="px-3 py-2" colSpan={2}>
                      {totalMeals} meals
                    </td>
                    {cols.map((c) => (
                      <td key={c.id} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {(data.totals[c.id] ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })}
                      </td>
                    ))}
                  </tr>
                  <tr className="text-ink-soft">
                    <td className="sticky left-0 z-10 bg-cream-soft px-3 py-2">In stock now</td>
                    <td className="px-3 py-2" colSpan={2} />
                    {cols.map((c) => (
                      <td key={c.id} className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {c.tracked ? c.stock.toLocaleString('en-IN', { maximumFractionDigits: 3 }) : '—'}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
