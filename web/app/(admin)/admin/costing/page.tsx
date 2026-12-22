'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api, withIds, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Button from '@/components/ui/Button'
import { formatIST, todayISTDate, WeekdayKey } from '@/lib/datetime'
import { recipeCost } from '@/lib/costing'
import { downloadCSV, Cell } from '@/lib/exportReport'
import { DayPrices, Ingredient, MealPlanSettings, Recipe } from '@/types/models'
import RecipeEditor, { MarginPill } from '@/components/admin/RecipeEditor'
import { DownloadButtons } from '@/components/admin/OrdersReportPanel'

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const DAY_LABEL: Record<WeekdayKey, string> = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' }
const WEEK_ORDER: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const field = 'rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm text-ink outline-none focus:border-green'

type Plan = Required<Pick<MealPlanSettings, 'lunch' | 'dinner' | 'lunch_custom' | 'dinner_custom'>>
interface CostingData {
  ingredients: (Ingredient & { _id?: string })[]
  recipes: Recipe[]
  meal_plan: Plan
  pricing: { lunch: DayPrices; dinner: DayPrices }
  menu_items: { id: string; name: string; price: number }[]
}
type Tab = 'daily' | 'days' | 'menus'

export default function CostingPage() {
  const { show } = useToast()
  const [data, setData] = useState<CostingData | null>(null)
  const [tab, setTab] = useState<Tab>('daily')
  const [editing, setEditing] = useState<Recipe | 'new' | null>(null)
  const [seeding, setSeeding] = useState(false)

  const load = useCallback(async () => {
    try {
      const { obj } = await api.get<Omit<CostingData, 'ingredients' | 'recipes'> & { ingredients: (Ingredient & { _id: string })[]; recipes: (Recipe & { _id: string })[] }>(
        '/api/admin/costing'
      )
      setData({ ...obj, ingredients: withIds(obj.ingredients), recipes: withIds(obj.recipes) })
    } catch {
      show('Could not load costing', 'error')
    }
  }, [show])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount
    load()
  }, [load])

  async function seed() {
    setSeeding(true)
    try {
      const { obj } = await api.post<{ ingredients: number; recipes: number }>('/api/admin/costing/seed')
      show(`Imported ${obj.recipes} menus — now set ingredient prices in Inventory → Prices`, 'success')
      load()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Import failed', 'error')
    } finally {
      setSeeding(false)
    }
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64" />
      </div>
    )
  }

  const ingMap = new Map(data.ingredients.map((i) => [i.id, i]))
  const active = data.recipes.filter((r) => r.is_active)

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-ink">Costing</h1>
      <p className="mt-1 text-sm text-ink-soft">What each day&apos;s menu costs to make, its price, and what you keep — including custom orders.</p>

      <div className="mt-5 flex gap-2 overflow-x-auto border-b border-cream-deep">
        {(
          [
            ['daily', 'Daily menu'],
            ['days', 'Day by day'],
            ['menus', `Menus (${active.length})`],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${
              tab === k ? 'border-green text-green' : 'border-transparent text-ink-soft hover:text-ink'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === 'daily' &&
        (active.length === 0 ? (
          <EmptyMenus seeding={seeding} onSeed={seed} onNew={() => setEditing('new')} />
        ) : (
          <DailyMenuTab data={data} ingMap={ingMap} onSaved={load} onEditMenu={(r) => setEditing(r)} />
        ))}

      {tab === 'days' && <DayByDayTab />}

      {tab === 'menus' &&
        (active.length === 0 ? (
          <EmptyMenus seeding={seeding} onSeed={seed} onNew={() => setEditing('new')} />
        ) : (
          <div className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-ink-soft">
                Each menu&apos;s ingredients per meal. Ingredient prices are set in{' '}
                <Link href="/admin/inventory" className="text-green underline">
                  Inventory → Prices
                </Link>
                .
              </p>
              <Button size="sm" onClick={() => setEditing('new')}>
                New menu
              </Button>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {active.map((r) => {
                const c = recipeCost(r, ingMap)
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setEditing(r)}
                    className="rounded-3xl border border-cream-deep bg-cream-soft p-4 text-left transition-colors hover:border-green"
                  >
                    <p className="font-display font-semibold text-ink">{r.name}</p>
                    <p className="mt-1 text-xs text-ink-soft">
                      {r.lines.length} ingredient{r.lines.length === 1 ? '' : 's'} · food {money(c.food_cost)} + packaging/delivery/other {money(c.extras)}
                    </p>
                    <p className="mt-2 font-display text-lg font-bold text-ink">
                      {money(c.total_cost)} <span className="text-xs font-normal text-ink-soft">per meal</span>
                    </p>
                    {c.problems > 0 && (
                      <p className="mt-1 text-[11px] font-semibold text-gold">
                        ⚠ {c.problems} ingredient{c.problems > 1 ? 's' : ''} not costed yet
                      </p>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ))}

      {editing && (
        <RecipeEditor
          recipe={editing === 'new' ? undefined : editing}
          ingredients={data.ingredients}
          menuItems={data.menu_items}
          onClose={() => setEditing(null)}
          onSaved={load}
        />
      )}
    </div>
  )
}

function EmptyMenus({ seeding, onSeed, onNew }: { seeding: boolean; onSeed: () => void; onNew: () => void }) {
  return (
    <div className="mt-5 rounded-3xl border border-dashed border-cream-deep p-8 text-center">
      <p className="text-sm text-ink-soft">No menus yet.</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button size="sm" loading={seeding} onClick={onSeed}>
          Import 7 meals from the meal-plan sheet
        </Button>
        <Button size="sm" variant="secondary" onClick={onNew}>
          New menu
        </Button>
      </div>
      <p className="mt-3 text-xs text-ink-soft">The import adds each menu&apos;s ingredients and quantities; then set ingredient prices in Inventory → Prices.</p>
    </div>
  )
}

// Each weekday: lunch & dinner menu, its price, cost, profit — and custom orders.
function DailyMenuTab({
  data,
  ingMap,
  onSaved,
  onEditMenu,
}: {
  data: CostingData
  ingMap: Map<string, Ingredient>
  onSaved: () => void
  onEditMenu: (r: Recipe) => void
}) {
  const { show } = useToast()
  const [plan, setPlan] = useState<Plan>(data.meal_plan)
  const [prices, setPrices] = useState(() => ({
    lunch: Object.fromEntries(WEEK_ORDER.map((d) => [d, String(data.pricing.lunch[d] || '')])) as Record<WeekdayKey, string>,
    dinner: Object.fromEntries(WEEK_ORDER.map((d) => [d, String(data.pricing.dinner[d] || '')])) as Record<WeekdayKey, string>,
  }))
  const [busy, setBusy] = useState(false)
  const active = data.recipes.filter((r) => r.is_active)
  const byId = new Map(active.map((r) => [r.id, r]))

  const priceNum = (meal: 'lunch' | 'dinner', d: WeekdayKey) => Number(prices[meal][d]) || 0
  const dirtyPlan = JSON.stringify(plan) !== JSON.stringify(data.meal_plan)
  const dirtyPrices = WEEK_ORDER.some((d) => priceNum('lunch', d) !== (data.pricing.lunch[d] || 0) || priceNum('dinner', d) !== (data.pricing.dinner[d] || 0))

  async function save() {
    setBusy(true)
    try {
      if (dirtyPrices) {
        const body = {
          lunch: Object.fromEntries(WEEK_ORDER.map((d) => [d, priceNum('lunch', d)])),
          dinner: Object.fromEntries(WEEK_ORDER.map((d) => [d, priceNum('dinner', d)])),
        }
        await api.patch('/api/admin/settings/pricing', body)
      }
      if (dirtyPlan) await api.patch('/api/admin/costing/meal-plan', plan)
      show('Daily menu saved', 'success')
      onSaved()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Could not save', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-5">
      <p className="max-w-2xl text-xs text-ink-soft">
        Pick each day&apos;s lunch and dinner menu and its price. Cost is per meal from today&apos;s ingredient prices. Custom orders are
        costed with the day&apos;s menu unless you pick a different recipe for them. Price 0 = closed.
      </p>

      <div className="mt-4 space-y-3">
        {WEEK_ORDER.map((day) => (
          <div key={day} className="rounded-3xl border border-cream-deep bg-cream-soft p-4">
            <p className="font-display font-semibold text-ink">{DAY_LABEL[day]}</p>
            <div className="mt-2 grid gap-3 lg:grid-cols-2">
              {(['lunch', 'dinner'] as const).map((meal) => {
                const price = priceNum(meal, day)
                const r = plan[meal][day] ? byId.get(plan[meal][day]!) : undefined
                const c = r ? recipeCost(r, ingMap, price) : null
                const customKey = `${meal}_custom` as const
                const cr = plan[customKey][day] ? byId.get(plan[customKey][day]!) : undefined
                const cc = cr ? recipeCost(cr, ingMap) : null
                return (
                  <div key={meal} className="rounded-2xl border border-cream-deep bg-white/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">{meal}</p>
                      {c && price > 0 && <MarginPill pct={c.margin_pct} />}
                    </div>
                    <div className="mt-2 grid grid-cols-[1fr_6rem] gap-2">
                      <select
                        value={plan[meal][day] ?? ''}
                        onChange={(e) => setPlan((p) => ({ ...p, [meal]: { ...p[meal], [day]: e.target.value || null } }))}
                        className={`${field} w-full`}
                        aria-label={`${DAY_LABEL[day]} ${meal} menu`}
                      >
                        <option value="">— no menu —</option>
                        {active.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1">
                        <span className="text-sm text-ink-soft">₹</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          value={prices[meal][day]}
                          placeholder="0"
                          onChange={(e) => setPrices((p) => ({ ...p, [meal]: { ...p[meal], [day]: e.target.value } }))}
                          className={`${field} w-full text-right`}
                          aria-label={`${DAY_LABEL[day]} ${meal} price`}
                        />
                      </div>
                    </div>
                    {c ? (
                      <p className="mt-2 text-xs text-ink-soft">
                        Cost <b className="text-ink">{money(c.total_cost)}</b>
                        {price > 0 && (
                          <>
                            {' '}
                            · you keep <b className={c.contribution >= 0 ? 'text-green-dark' : 'text-red'}>{money(c.contribution)}</b> per meal
                          </>
                        )}
                        {c.problems > 0 && <span className="text-gold"> · ⚠ not fully costed</span>}{' '}
                        <button type="button" onClick={() => onEditMenu(r!)} className="text-green underline">
                          edit menu
                        </button>
                      </p>
                    ) : (
                      price > 0 && <p className="mt-2 text-xs text-gold">Pick a menu to see the cost.</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-cream-deep pt-2 text-xs">
                      <span className="text-ink-soft">Custom orders:</span>
                      <select
                        value={plan[customKey][day] ?? ''}
                        onChange={(e) => setPlan((p) => ({ ...p, [customKey]: { ...p[customKey], [day]: e.target.value || null } }))}
                        className="rounded-lg border border-cream-deep bg-white px-1.5 py-1 text-xs"
                        aria-label={`${DAY_LABEL[day]} ${meal} custom recipe`}
                      >
                        <option value="">same as menu</option>
                        {active.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                      <span className="text-ink-soft">
                        cost <b className="text-ink">{cc ? money(cc.total_cost) : c ? money(c.total_cost) : '—'}</b> per meal (price set per order)
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="sticky bottom-0 mt-4 flex items-center gap-3 bg-cream/90 py-3 backdrop-blur">
        <Button loading={busy} disabled={!dirtyPlan && !dirtyPrices} onClick={save}>
          Save daily menu
        </Button>
        {(dirtyPlan || dirtyPrices) && <span className="text-xs text-gold">Unsaved changes</span>}
      </div>
    </div>
  )
}

interface DailyRow {
  date: string
  revenue: number
  food_cost: number
  profit: number // gross, after food cost
  other_expenses: Record<string, number>
  other_total: number
  net_profit: number
  meals: {
    meal: 'lunch' | 'dinner'
    menu: string | null
    standard: { meals: number; revenue: number; cost: number; uncosted: number }
    custom: { meals: number; revenue: number; cost: number; uncosted: number }
    revenue: number
    cost: number
    profit: number
    margin: number | null
    uncosted: number
  }[]
}
interface DailyData {
  days: DailyRow[]
  totals: {
    meals: number
    revenue: number
    cost: number
    profit: number
    margin: number | null
    uncosted: number
    other_expenses: number
    net_profit: number
  }
}

// Actual cost & profit for every date, per meal, standard + custom.
function DayByDayTab() {
  const { show } = useToast()
  const today = todayISTDate()
  const addDays = (d: string, n: number) => {
    const x = new Date(d + 'T00:00:00Z')
    x.setUTCDate(x.getUTCDate() + n)
    return x.toISOString().slice(0, 10)
  }
  const [range, setRange] = useState({ from: addDays(today, -6), to: today })
  const [data, setData] = useState<DailyData | null>(null)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)

  const load = useCallback(
    async (r: { from: string; to: string }) => {
      if (r.from > r.to) return show('From date must be before To date', 'error')
      setLoading(true)
      try {
        const { obj } = await api.get<DailyData>(`/api/admin/costing/daily?from=${r.from}&to=${r.to}`)
        setData(obj)
        setRange(r)
      } catch {
        show('Could not load daily costing', 'error')
      } finally {
        setLoading(false)
      }
    },
    [show]
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    load({ from: addDays(today, -6), to: today })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load])

  async function exportCsv() {
    if (!data) return
    setExporting('csv')
    try {
      const rows: Cell[][] = [
        ['Daily costing', `${range.from} to ${range.to}`],
        [],
        ['Date', 'Meals', 'Revenue', 'Food cost', 'Gross profit', 'Other expenses', 'Net profit', 'Lunch menu', 'Dinner menu'],
        ...[...data.days].reverse().map((d) => [
          formatIST(d.date, 'DD-MM-YYYY'),
          d.meals.reduce((n, m) => n + m.standard.meals + m.custom.meals, 0),
          d.revenue,
          d.food_cost,
          d.profit,
          d.other_total,
          d.net_profit,
          d.meals[0]?.menu ?? '',
          d.meals[1]?.menu ?? '',
        ]),
        ['Total', data.totals.meals, data.totals.revenue, data.totals.cost, data.totals.profit, data.totals.other_expenses, data.totals.net_profit, '', ''],
      ]
      await downloadCSV(`daily-costing-${range.from}_to_${range.to}.csv`, rows)
    } finally {
      setExporting(null)
    }
  }

  const chip = 'shrink-0 whitespace-nowrap rounded-full bg-cream-deep/50 px-3 py-1.5 text-xs font-semibold text-ink-soft hover:bg-cream-deep'
  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button type="button" className={chip} onClick={() => load({ from: addDays(today, -6), to: today })}>Last 7 days</button>
          <button type="button" className={chip} onClick={() => load({ from: `${today.slice(0, 7)}-01`, to: today })}>This month</button>
          <button type="button" className={chip} onClick={() => load({ from: addDays(today, -29), to: today })}>Last 30 days</button>
        </div>
        <DownloadButtons disabled={!data || data.days.length === 0} exporting={exporting} onExport={() => exportCsv()} pdf={false} />
      </div>
      <div className="mt-2 grid grid-cols-2 items-end gap-2 sm:flex">
        <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className="rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm" />
        <input type="date" value={range.to} max={today} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className="rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm" />
        <button type="button" onClick={() => load(range)} className="col-span-2 rounded-full bg-green px-4 py-1.5 text-sm font-semibold text-cream-soft">
          Show
        </button>
      </div>

      {!data ? (
        <Skeleton className="mt-4 h-64" />
      ) : (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            {[
              ['Revenue', money(data.totals.revenue), `${data.totals.meals} meals`, 'text-ink'],
              ['Food cost', money(data.totals.cost), 'ingredients used', 'text-ink'],
              ['Gross profit', money(data.totals.profit), data.totals.margin !== null ? `${data.totals.margin}% of costed sales` : '', 'text-ink'],
              ['Other expenses', money(data.totals.other_expenses), 'gas, staff, packaging…', 'text-ink'],
              ['Net profit', money(data.totals.net_profit), 'revenue − food − other', data.totals.net_profit >= 0 ? 'text-green-dark' : 'text-red'],
            ].map(([l, v, sub, tone]) => (
              <div key={l} className={`rounded-2xl border border-cream-deep bg-cream-soft p-3 ${l === 'Net profit' ? 'col-span-2 lg:col-span-1' : ''}`}>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{l}</p>
                <p className={`mt-1 truncate font-display text-lg font-bold sm:text-xl ${tone}`}>{v}</p>
                {sub && <p className="text-[11px] text-ink-soft">{sub}</p>}
              </div>
            ))}
          </div>
          {data.totals.uncosted > 0 && (
            <p className="mt-2 text-[11px] text-gold">
              {data.totals.uncosted} meal{data.totals.uncosted > 1 ? 's' : ''} had no costed menu that day and {data.totals.uncosted > 1 ? 'are' : 'is'} left out of profit.
            </p>
          )}

          {data.days.length === 0 ? (
            <p className="mt-6 text-center text-sm text-ink-soft">No orders in this period.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {data.days.map((d) => (
                <div key={d.date} className="rounded-3xl border border-cream-deep bg-cream-soft p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display font-semibold text-ink">{formatIST(d.date, 'dddd, DD MMM')}</p>
                    <p className={`text-sm font-bold ${d.net_profit >= 0 ? 'text-green-dark' : 'text-red'}`}>Net {money(d.net_profit)}</p>
                  </div>
                  <p className="mt-1 text-xs text-ink-soft">
                    {money(d.revenue)} revenue − {money(d.food_cost)} food = <b className="text-ink">{money(d.profit)}</b>
                    {d.other_total > 0 && (
                      <>
                        {' '}
                        − {money(d.other_total)} other ({Object.entries(d.other_expenses).map(([k, v]) => `${k} ${money(v)}`).join(', ')})
                      </>
                    )}
                  </p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {d.meals
                      .filter((m) => m.standard.meals + m.custom.meals > 0)
                      .map((m) => (
                        <div key={m.meal} className="rounded-2xl bg-white/60 p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-bold uppercase tracking-wide text-ink-soft">
                              {m.meal}
                              {m.menu && <span className="ml-1 font-semibold normal-case tracking-normal text-ink">· {m.menu}</span>}
                            </p>
                            {m.margin !== null && <MarginPill pct={m.margin} />}
                          </div>
                          <div className="mt-1.5 space-y-0.5 text-ink-soft">
                            {m.standard.meals > 0 && (
                              <p>
                                Standard: {m.standard.meals} meals · {money(m.standard.revenue)}
                                {m.standard.uncosted ? ' · not costed' : ` · food ${money(m.standard.cost)}`}
                              </p>
                            )}
                            {m.custom.meals > 0 && (
                              <p>
                                Custom: {m.custom.meals} meals · {money(m.custom.revenue)}
                                {m.custom.uncosted ? ' · not costed' : ` · food ${money(m.custom.cost)}`}
                              </p>
                            )}
                          </div>
                          <p className="mt-1.5 border-t border-cream-deep pt-1.5 font-semibold text-ink">
                            {money(m.revenue)} − {money(m.cost)} food = {m.margin !== null ? money(m.profit) : '—'}
                          </p>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
