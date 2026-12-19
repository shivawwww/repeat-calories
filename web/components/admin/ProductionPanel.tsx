'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Button from '@/components/ui/Button'
import { IconPlus, IconTrash } from '@/components/ui/icons'
import { formatIST, todayISTDate } from '@/lib/datetime'
import { fmtQty, productionUsage } from '@/lib/inventory'
import { CostUnit, Production } from '@/types/models'

type Meal = 'lunch' | 'dinner' | 'other'
interface ProdData {
  date: string
  counts: Record<'lunch' | 'dinner', { standard: number; custom: number }>
  planned: Record<'lunch' | 'dinner', string | null>
  planned_custom: Record<'lunch' | 'dinner', string | null>
  recipes: { id: string; name: string; lines: { ingredient_id: string; quantity: number; unit: CostUnit }[] }[]
  ingredients: { id: string; name: string; unit: CostUnit; cost_per_unit: number }[]
  productions: (Production & { _id: string })[]
}
interface MealDraft {
  items: { recipe_id: string; meals: string }[]
  overrides: Record<string, string> // ingredient_id → edited quantity
  adjust: boolean
}

const MEALS: Meal[] = ['lunch', 'dinner', 'other']
const field = 'rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm text-ink outline-none focus:border-green'
const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`

export default function ProductionPanel({ onSaved }: { onSaved: () => void }) {
  const { show } = useToast()
  const [date, setDate] = useState(() => todayISTDate())
  const [data, setData] = useState<ProdData | null>(null)
  const [drafts, setDrafts] = useState<Record<Meal, MealDraft>>({} as Record<Meal, MealDraft>)
  const [busy, setBusy] = useState<Meal | null>(null)

  const load = useCallback(async () => {
    setData(null)
    const { obj } = await api.get<ProdData>(`/api/admin/inventory/production?date=${date}`)
    setData(obj)
    const next = {} as Record<Meal, MealDraft>
    for (const m of MEALS) {
      const existing = obj.productions.find((p) => p.meal === m)
      if (existing) {
        const auto = productionUsage(existing.items, obj.recipes, obj.ingredients)
        const changed = existing.usage.some((u) => auto.find((a) => a.ingredient_id === u.ingredient_id)?.quantity !== u.quantity) || auto.length !== existing.usage.length
        next[m] = {
          items: existing.items.map((i) => ({ recipe_id: i.recipe_id, meals: String(i.meals) })),
          overrides: changed ? Object.fromEntries(existing.usage.map((u) => [u.ingredient_id, String(u.quantity)])) : {},
          adjust: changed,
        }
      } else if (m !== 'other' && obj.planned[m]) {
        const c = obj.counts[m]
        const customRecipe = obj.planned_custom?.[m]
        next[m] = {
          items:
            customRecipe && customRecipe !== obj.planned[m] && c.custom > 0
              ? [
                  { recipe_id: obj.planned[m]!, meals: String(c.standard) },
                  { recipe_id: customRecipe, meals: String(c.custom) },
                ]
              : [{ recipe_id: obj.planned[m]!, meals: String(c.standard + c.custom) }],
          overrides: {},
          adjust: false,
        }
      } else {
        next[m] = { items: [], overrides: {}, adjust: false }
      }
    }
    setDrafts(next)
  }, [date])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on date change
    load().catch(() => show('Could not load production', 'error'))
  }, [load, show])

  if (!data || !drafts.lunch) return <Skeleton className="mt-5 h-64" />

  const ingMap = new Map(data.ingredients.map((i) => [i.id, i]))
  const setDraft = (m: Meal, patch: Partial<MealDraft>) => setDrafts((d) => ({ ...d, [m]: { ...d[m], ...patch } }))

  function usageFor(m: Meal) {
    const d = drafts[m]
    const auto = productionUsage(
      d.items.map((i) => ({ recipe_id: i.recipe_id, meals: Number(i.meals) || 0 })),
      data!.recipes,
      data!.ingredients
    )
    if (!d.adjust) return auto
    const ids = new Set([...auto.map((a) => a.ingredient_id), ...Object.keys(d.overrides)])
    return [...ids].map((id) => ({
      ingredient_id: id,
      quantity: d.overrides[id] !== undefined ? Number(d.overrides[id]) || 0 : (auto.find((a) => a.ingredient_id === id)?.quantity ?? 0),
    }))
  }

  async function save(m: Meal) {
    const d = drafts[m]
    const items = d.items.filter((i) => Number(i.meals) > 0).map((i) => ({ recipe_id: i.recipe_id, meals: Number(i.meals) }))
    if (items.length === 0) return show('Add at least one recipe with meals', 'error')
    setBusy(m)
    try {
      await api.post('/api/admin/inventory/production', {
        date,
        meal: m,
        items,
        ...(d.adjust ? { usage: usageFor(m) } : {}),
      })
      show(`${m[0].toUpperCase() + m.slice(1)} production saved — stock updated`, 'success')
      await load()
      onSaved()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Could not save', 'error')
    } finally {
      setBusy(null)
    }
  }

  async function remove(p: Production & { _id: string }) {
    if (!confirm(`Remove ${p.meal} production for ${formatIST(p.date, 'DD MMM')}? Its ingredients go back into stock.`)) return
    try {
      await api.del(`/api/admin/inventory/production/${p._id}`)
      await load()
      onSaved()
    } catch {
      show('Could not remove', 'error')
    }
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-xs text-ink-soft">
          Record what was cooked. Meals are pre-filled from that day&apos;s orders using that day&apos;s menu in Costing; saving takes the
          ingredients out of stock. Saving again for the same day and meal replaces the earlier entry.
        </p>
        <input type="date" value={date} max={todayISTDate()} onChange={(e) => setDate(e.target.value)} className={field} />
      </div>

      {data.recipes.length === 0 && (
        <p className="mt-4 rounded-2xl bg-gold/10 p-3 text-sm text-gold">Add recipes on the Costing page first.</p>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {MEALS.map((m) => {
          const d = drafts[m]
          const existing = data.productions.find((p) => p.meal === m)
          const usage = usageFor(m)
          const cost = usage.reduce((s, u) => s + u.quantity * (ingMap.get(u.ingredient_id)?.cost_per_unit ?? 0), 0)
          const totalMeals = d.items.reduce((n, i) => n + (Number(i.meals) || 0), 0)
          return (
            <div key={m} className="rounded-3xl border border-cream-deep bg-cream-soft p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-display font-semibold capitalize text-ink">{m === 'other' ? 'Other / extras' : m}</p>
                {existing && <span className="rounded-full bg-green-soft px-2 py-0.5 text-[10px] font-bold text-green-dark">RECORDED</span>}
              </div>
              {m !== 'other' && (
                <p className="mt-0.5 text-xs text-ink-soft">
                  Orders: {data.counts[m].standard} standard
                  {data.counts[m].custom ? ` + ${data.counts[m].custom} custom` : ''}
                  {!data.planned[m] && ' · no menu set for this day in Costing'}
                </p>
              )}

              <div className="mt-3 space-y-2">
                {d.items.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-[1fr_4.5rem_auto] items-center gap-2">
                    <select
                      value={it.recipe_id}
                      onChange={(e) => setDraft(m, { items: d.items.map((x, j) => (j === idx ? { ...x, recipe_id: e.target.value } : x)) })}
                      className={`${field} w-full`}
                    >
                      {data.recipes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={it.meals}
                      onChange={(e) => setDraft(m, { items: d.items.map((x, j) => (j === idx ? { ...x, meals: e.target.value } : x)) })}
                      className={`${field} w-full text-right`}
                      aria-label="Meals"
                    />
                    <button
                      type="button"
                      onClick={() => setDraft(m, { items: d.items.filter((_, j) => j !== idx) })}
                      className="text-ink-soft hover:text-red"
                      aria-label="Remove"
                    >
                      <IconTrash />
                    </button>
                  </div>
                ))}
                {data.recipes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDraft(m, { items: [...d.items, { recipe_id: data.recipes[0].id, meals: '' }] })}
                    className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-green hover:underline"
                  >
                    <IconPlus className="h-4 w-4" /> Add recipe
                  </button>
                )}
              </div>

              {usage.length > 0 && (
                <div className="mt-3 rounded-2xl bg-white/60 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">Ingredients used</span>
                    <label className="flex items-center gap-1.5 text-ink-soft">
                      <input
                        type="checkbox"
                        checked={d.adjust}
                        onChange={(e) => setDraft(m, { adjust: e.target.checked, overrides: e.target.checked ? d.overrides : {} })}
                        className="accent-green"
                      />
                      Adjust
                    </label>
                  </div>
                  <div className="mt-2 space-y-1">
                    {usage.map((u) => {
                      const ing = ingMap.get(u.ingredient_id)
                      if (!ing) return null
                      return (
                        <div key={u.ingredient_id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate text-ink-soft">{ing.name}</span>
                          {d.adjust ? (
                            <span className="flex items-center gap-1">
                              <input
                                type="number"
                                inputMode="decimal"
                                step="any"
                                min={0}
                                value={d.overrides[u.ingredient_id] ?? String(u.quantity)}
                                onChange={(e) => setDraft(m, { overrides: { ...d.overrides, [u.ingredient_id]: e.target.value } })}
                                className="w-20 rounded-lg border border-cream-deep px-1.5 py-0.5 text-right text-xs"
                              />
                              <span className="w-8 text-ink-soft">{ing.unit}</span>
                            </span>
                          ) : (
                            <span className="stat-figure text-ink">{fmtQty(u.quantity, ing.unit)}</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                  <p className="mt-2 border-t border-cream-deep pt-2 text-xs text-ink-soft">
                    Food cost {money(cost)}
                    {totalMeals > 0 ? ` · ${money(cost / totalMeals)} per meal` : ''}
                  </p>
                </div>
              )}

              <div className="mt-3 flex items-center gap-3">
                <Button size="sm" loading={busy === m} disabled={d.items.length === 0} onClick={() => save(m)}>
                  {existing ? 'Update' : 'Save'} {m === 'other' ? 'extras' : m}
                </Button>
                {existing && (
                  <button type="button" onClick={() => remove(existing)} className="text-xs font-semibold text-ink-soft hover:text-red">
                    Remove
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
