'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, withIds, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Button from '@/components/ui/Button'
import { IconTrash } from '@/components/ui/icons'
import { formatIST, WeekdayKey } from '@/lib/datetime'
import { COST_UNITS, recipeCost } from '@/lib/costing'
import { CostUnit, DayPrices, Ingredient, MealPlanSettings, Recipe } from '@/types/models'
import RecipeEditor, { MarginPill } from '@/components/admin/RecipeEditor'

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const DAY_LABEL: Record<WeekdayKey, string> = { sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat' }
const WEEK_ORDER: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const field = 'rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm text-ink outline-none focus:border-green'

type IngredientRow = Ingredient & {
  latest_purchase: { cost_per_unit: number; date: string; description: string; label: string } | null
}
interface CostingData {
  ingredients: IngredientRow[]
  recipes: Recipe[]
  meal_plan: Pick<MealPlanSettings, 'lunch' | 'dinner'>
  pricing: { lunch: DayPrices; dinner: DayPrices }
  menu_items: { id: string; name: string; price: number }[]
}

type Tab = 'recipes' | 'ingredients' | 'menu'

export default function CostingPage() {
  const { show } = useToast()
  const [data, setData] = useState<CostingData | null>(null)
  const [tab, setTab] = useState<Tab>('recipes')
  const [editing, setEditing] = useState<Recipe | 'new' | null>(null)
  const [seeding, setSeeding] = useState(false)

  const load = useCallback(async () => {
    try {
      const { obj } = await api.get<
        Omit<CostingData, 'ingredients' | 'recipes'> & {
          ingredients: (IngredientRow & { _id: string })[]
          recipes: (Recipe & { _id: string })[]
        }
      >('/api/admin/costing')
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
      show(`Imported ${obj.recipes} recipes and ${obj.ingredients} ingredients — now set the rates`, 'success')
      setTab('ingredients')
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
  const unpriced = data.ingredients.filter((i) => !(i.cost_per_unit > 0)).length

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-ink">Costing</h1>
      <p className="mt-1 text-sm text-ink-soft">What each meal costs to make, and what you keep from its price.</p>

      <div className="mt-5 flex gap-2 border-b border-cream-deep">
        {(
          [
            ['recipes', `Recipes (${active.length})`],
            ['ingredients', `Ingredients (${data.ingredients.length})`],
            ['menu', 'Weekly menu'],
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
            {k === 'ingredients' && unpriced > 0 && (
              <span className="ml-1.5 rounded-full bg-gold/20 px-1.5 text-[10px] font-bold text-gold">{unpriced} no rate</span>
            )}
          </button>
        ))}
      </div>

      {tab === 'recipes' && (
        <div className="mt-5">
          {active.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-cream-deep p-8 text-center">
              <p className="text-sm text-ink-soft">No recipes yet.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button size="sm" loading={seeding} onClick={seed}>
                  Import 7 meals from the meal-plan sheet
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEditing('new')}>
                  New recipe
                </Button>
              </div>
              <p className="mt-3 text-xs text-ink-soft">The import adds ingredients and quantities; you then fill in what you pay for each ingredient.</p>
            </div>
          ) : (
            <>
              <div className="flex justify-end">
                <Button size="sm" onClick={() => setEditing('new')}>
                  New recipe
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
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-display font-semibold text-ink">{r.name}</p>
                        <MarginPill pct={c.margin_pct} />
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <p className="text-ink-soft">Cost</p>
                          <p className="stat-figure text-base font-bold text-ink">{money(c.total_cost)}</p>
                        </div>
                        <div>
                          <p className="text-ink-soft">Price</p>
                          <p className="stat-figure text-base font-bold text-ink">{c.selling_price ? money(c.selling_price) : '—'}</p>
                        </div>
                        <div>
                          <p className="text-ink-soft">You keep</p>
                          <p className={`stat-figure text-base font-bold ${c.contribution >= 0 ? 'text-green-dark' : 'text-red'}`}>
                            {c.selling_price ? money(c.contribution) : '—'}
                          </p>
                        </div>
                      </div>
                      {c.total_cost > 0 && (
                        <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-cream-deep/60">
                          <div className="bg-orange" style={{ width: `${Math.min(100, (c.food_cost / Math.max(c.selling_price, c.total_cost)) * 100)}%` }} />
                          <div className="bg-gold" style={{ width: `${Math.min(100, (c.extras / Math.max(c.selling_price, c.total_cost)) * 100)}%` }} />
                        </div>
                      )}
                      <p className="mt-2 text-[11px] text-ink-soft">
                        Food {money(c.food_cost)}
                        {c.food_cost_pct !== null ? ` (${c.food_cost_pct}%)` : ''} · Packaging/delivery/other {money(c.extras)}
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
            </>
          )}
        </div>
      )}

      {tab === 'ingredients' && <IngredientsTab rows={data.ingredients} recipes={active} onChanged={load} />}

      {tab === 'menu' && <WeeklyMenuTab data={data} ingMap={ingMap} onSaved={load} />}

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

function IngredientsTab({ rows, recipes, onChanged }: { rows: IngredientRow[]; recipes: Recipe[]; onChanged: () => void }) {
  const { show } = useToast()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [newUnit, setNewUnit] = useState<CostUnit>('kg')
  const [newCost, setNewCost] = useState('')
  const [adding, setAdding] = useState(false)

  const usedIn = (id: string) => recipes.filter((r) => r.lines.some((l) => l.ingredient_id === id)).length

  async function patch(i: IngredientRow, body: Record<string, unknown>, msg: string) {
    setBusyId(i.id)
    try {
      const { obj } = await api.patch<{ recipes_updated: number }>(`/api/admin/costing/ingredients/${i.id}`, body)
      show(obj.recipes_updated ? `${msg} · ${obj.recipes_updated} recipe cost${obj.recipes_updated > 1 ? 's' : ''} updated` : msg, 'success')
      setDrafts((d) => {
        const next = { ...d }
        delete next[i.id]
        return next
      })
      onChanged()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Could not save', 'error')
    } finally {
      setBusyId(null)
    }
  }

  async function saveCost(i: IngredientRow) {
    const v = drafts[i.id]
    if (v === undefined || Number(v) === i.cost_per_unit) return
    if (!(Number(v) >= 0)) return show('Enter a valid cost', 'error')
    await patch(i, { cost_per_unit: Number(v) }, `${i.name} updated`)
  }

  async function editAliases(i: IngredientRow) {
    const v = prompt(
      `Expense item names that mean "${i.name}" (comma separated) — used to find its latest purchase rate:`,
      i.aliases.join(', ')
    )
    if (v === null) return
    await patch(i, { aliases: v.split(',').map((s) => s.trim()).filter(Boolean) }, 'Matching names saved')
  }

  async function remove(i: IngredientRow) {
    if (!confirm(`Delete ${i.name}?`)) return
    try {
      await api.del(`/api/admin/costing/ingredients/${i.id}`)
      onChanged()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Could not delete', 'error')
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!newName.trim()) return
    setAdding(true)
    try {
      await api.post('/api/admin/costing/ingredients', { name: newName.trim(), unit: newUnit, cost_per_unit: Number(newCost) || 0 })
      setNewName('')
      setNewCost('')
      onChanged()
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not add', 'error')
    } finally {
      setAdding(false)
    }
  }

  return (
    <div className="mt-5">
      <p className="text-xs text-ink-soft">
        Price each ingredient the way you buy it (e.g. chicken per kg). Recipes can use g/kg, ml/L or pcs/dozen and convert
        automatically. A rate change applies from today — past costs stay as they were.
      </p>
      <div className="mt-3 flex flex-col divide-y divide-cream-deep rounded-3xl border border-cream-deep bg-cream-soft px-4">
        {rows.length === 0 && <p className="py-8 text-center text-sm text-ink-soft">No ingredients yet.</p>}
        {rows.map((i) => {
          const draft = drafts[i.id]
          const lp = i.latest_purchase
          const showSuggestion = lp && Math.abs(lp.cost_per_unit - i.cost_per_unit) > 0.005
          const n = usedIn(i.id)
          const lastChange = i.cost_history[i.cost_history.length - 1]
          return (
            <div key={i.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{i.name}</p>
                  <p className="text-xs text-ink-soft">
                    {n ? `In ${n} recipe${n > 1 ? 's' : ''}` : 'Not used yet'}
                    {lastChange ? ` · rate since ${formatIST(lastChange.from, 'DD MMM')}` : ''}
                    {' · '}
                    <button type="button" onClick={() => editAliases(i)} className="text-green underline">
                      {i.aliases.length ? `matches ${i.aliases.length} expense name${i.aliases.length > 1 ? 's' : ''}` : 'match expense names'}
                    </button>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-ink-soft">₹</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={0}
                    value={draft ?? String(i.cost_per_unit || '')}
                    placeholder="0"
                    onChange={(e) => setDrafts((d) => ({ ...d, [i.id]: e.target.value }))}
                    onBlur={() => saveCost(i)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
                    disabled={busyId === i.id}
                    className={`${field} w-24 text-right ${!(i.cost_per_unit > 0) && draft === undefined ? 'border-gold/60' : ''}`}
                  />
                  <span className="w-14 text-sm text-ink-soft">/ {i.unit}</span>
                  <button type="button" onClick={() => remove(i)} className="text-ink-soft hover:text-red" aria-label="Delete">
                    <IconTrash />
                  </button>
                </div>
              </div>
              {showSuggestion && (
                <button
                  type="button"
                  disabled={busyId === i.id}
                  onClick={() => patch(i, { cost_per_unit: lp.cost_per_unit, source: 'purchase' }, `${i.name} set from latest purchase`)}
                  className="mt-1.5 rounded-full bg-green-soft px-2.5 py-1 text-[11px] font-semibold text-green-dark hover:bg-green-soft/70"
                >
                  Use latest purchase: {money(lp.cost_per_unit)}/{i.unit} ({lp.label}, {formatIST(lp.date, 'DD MMM')})
                </button>
              )}
            </div>
          )
        })}
      </div>

      <form onSubmit={add} className="mt-4 grid grid-cols-[1fr_auto] gap-2 rounded-3xl border border-cream-deep bg-white/60 p-3 sm:grid-cols-[1fr_auto_auto_auto]">
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New ingredient, e.g. Olive oil" className={`${field} col-span-2 sm:col-span-1`} />
        <input type="number" inputMode="decimal" step="any" min={0} value={newCost} onChange={(e) => setNewCost(e.target.value)} placeholder="₹ cost" className={`${field} w-full sm:w-24`} />
        <select value={newUnit} onChange={(e) => setNewUnit(e.target.value as CostUnit)} className={field}>
          {COST_UNITS.map((u) => (
            <option key={u} value={u}>
              per {u}
            </option>
          ))}
        </select>
        <Button type="submit" size="sm" loading={adding} className="col-span-2 sm:col-span-1">
          Add
        </Button>
      </form>
    </div>
  )
}

function WeeklyMenuTab({
  data,
  ingMap,
  onSaved,
}: {
  data: CostingData
  ingMap: Map<string, Ingredient>
  onSaved: () => void
}) {
  const { show } = useToast()
  const [plan, setPlan] = useState(data.meal_plan)
  const [busy, setBusy] = useState(false)
  const active = data.recipes.filter((r) => r.is_active)
  const byId = new Map(active.map((r) => [r.id, r]))
  const dirty = JSON.stringify(plan) !== JSON.stringify(data.meal_plan)

  async function save() {
    setBusy(true)
    try {
      await api.patch('/api/admin/costing/meal-plan', plan)
      show('Weekly menu saved', 'success')
      onSaved()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Could not save', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-5">
      <p className="text-xs text-ink-soft">
        Which recipe is the <b>Standard</b> lunch and dinner each day. The price is your Standard price for that day (set on the
        Dashboard), so you can see what each day earns per meal.
      </p>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {(['lunch', 'dinner'] as const).map((meal) => (
          <div key={meal} className="rounded-3xl border border-cream-deep bg-cream-soft p-4">
            <p className="font-display font-semibold capitalize text-ink">{meal}</p>
            <div className="mt-2 divide-y divide-cream-deep">
              {WEEK_ORDER.map((day) => {
                const price = data.pricing[meal][day]
                const r = plan[meal][day] ? byId.get(plan[meal][day]!) : undefined
                const c = r ? recipeCost(r, ingMap, price) : null
                return (
                  <div key={day} className="grid grid-cols-[2.5rem_1fr] items-center gap-2 py-2 sm:grid-cols-[2.5rem_1fr_auto]">
                    <span className="text-sm font-semibold text-ink">{DAY_LABEL[day]}</span>
                    <select
                      value={plan[meal][day] ?? ''}
                      onChange={(e) => setPlan((p) => ({ ...p, [meal]: { ...p[meal], [day]: e.target.value || null } }))}
                      className={`${field} w-full`}
                      disabled={price === 0 && !plan[meal][day]}
                    >
                      <option value="">{price === 0 ? 'Closed' : '— pick recipe —'}</option>
                      {active.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                    <div className="col-span-2 flex items-center justify-end gap-2 text-xs sm:col-span-1">
                      {price > 0 && <span className="text-ink-soft">{money(price)}</span>}
                      {c && price > 0 && (
                        <>
                          <span className={`stat-figure font-semibold ${c.contribution >= 0 ? 'text-green-dark' : 'text-red'}`}>
                            keep {money(c.contribution)}
                          </span>
                          <MarginPill pct={c.margin_pct} />
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <Button className="mt-4" size="sm" loading={busy} disabled={!dirty} onClick={save}>
        Save weekly menu
      </Button>
    </div>
  )
}
