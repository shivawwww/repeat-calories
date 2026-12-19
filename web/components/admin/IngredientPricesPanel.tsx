'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, withIds, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Button from '@/components/ui/Button'
import { IconTrash } from '@/components/ui/icons'
import { formatIST, todayISTDate } from '@/lib/datetime'
import { COST_UNITS } from '@/lib/costing'
import { CostUnit, Ingredient, Recipe } from '@/types/models'

// Ingredient rates (what you pay per kg / piece …), latest-purchase suggestions,
// and how each price moved over a period. Lives on the Inventory screen; recipe
// costs on the Costing screen update from these rates.

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const field = 'rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm text-ink outline-none focus:border-green'

type IngredientRow = Ingredient & {
  latest_purchase: { cost_per_unit: number; date: string; description: string; label: string } | null
}

const addDays = (d: string, n: number) => {
  const x = new Date(d + 'T00:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

// Rate on `since` vs now, from the ingredient's dated cost history.
function PriceChange({ i, since }: { i: IngredientRow; since: string }) {
  const h = [...(i.cost_history ?? [])].sort((a, b) => (a.from < b.from ? -1 : 1))
  const start = [...h].reverse().find((x) => x.from <= since)?.cost_per_unit
  const now = i.cost_per_unit
  const changes = h.filter((x) => x.from > since).length
  if (!start || !now || start === now) {
    return changes === 0 && now > 0 ? <p className="mt-1 text-[11px] text-ink-soft">No price change since {formatIST(since, 'DD MMM')}</p> : null
  }
  const pct = Math.round(((now - start) / start) * 1000) / 10
  return (
    <p className="mt-1 text-[11px] text-ink-soft">
      {money(start)} → <b className="text-ink">{money(now)}</b>/{i.unit} since {formatIST(since, 'DD MMM')}{' '}
      <span className={`font-semibold ${pct > 0 ? 'text-red' : 'text-green-dark'}`}>
        {pct > 0 ? '▲' : '▼'} {Math.abs(pct)}%
      </span>
    </p>
  )
}

export default function IngredientPricesPanel() {
  const { show } = useToast()
  const [rows, setRows] = useState<IngredientRow[] | null>(null)
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [period, setPeriod] = useState<'month' | '30d' | '90d'>('month')

  const load = useCallback(async () => {
    try {
      const { obj } = await api.get<{ ingredients: (IngredientRow & { _id: string })[]; recipes: (Recipe & { _id: string })[] }>('/api/admin/costing')
      setRows(withIds(obj.ingredients))
      setRecipes(withIds(obj.recipes).filter((r) => r.is_active))
    } catch {
      show('Could not load ingredient prices', 'error')
    }
  }, [show])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount
    load()
  }, [load])

  const today = todayISTDate()
  const since = period === 'month' ? `${today.slice(0, 7)}-01` : addDays(today, period === '30d' ? -30 : -90)

  if (!rows) return <Skeleton className="mt-5 h-64" />
  return (
    <div className="mt-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-ink-soft">Price change since</span>
        {([['month', 'start of month'], ['30d', '30 days ago'], ['90d', '3 months ago']] as const).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setPeriod(k)}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${period === k ? 'bg-green text-cream-soft' : 'bg-cream-deep/50 text-ink-soft hover:bg-cream-deep'}`}
          >
            {l}
          </button>
        ))}
      </div>
      <IngredientsList rows={rows} recipes={recipes} onChanged={load} since={since} />
    </div>
  )
}

function IngredientsList({ rows, recipes, onChanged, since }: { rows: IngredientRow[]; recipes: Recipe[]; onChanged: () => void; since: string }) {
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
    <div>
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
              <PriceChange i={i} since={since} />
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

