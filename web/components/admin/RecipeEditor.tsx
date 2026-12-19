'use client'

import { useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import { IconTrash, IconPlus } from '@/components/ui/icons'
import { formatIST } from '@/lib/datetime'
import { compatibleUnits, lineCost, recipeCost } from '@/lib/costing'
import { CostUnit, Ingredient, Recipe } from '@/types/models'

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const field = 'w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-2 text-sm text-ink outline-none focus:border-green'
const label = 'mb-1 block text-xs font-semibold text-ink-soft'

const PROBLEM_TEXT = {
  missing_ingredient: 'ingredient missing',
  unit_mismatch: 'unit doesn’t match',
  no_rate: 'no rate set',
  no_quantity: 'set quantity',
} as const

interface Draft {
  name: string
  lines: { ingredient_id: string; quantity: string; unit: CostUnit }[]
  packaging_cost: string
  delivery_cost: string
  other_cost: string
  selling_price: string
  menu_item_id: string
  notes: string
}

const toDraft = (r?: Recipe): Draft => ({
  name: r?.name ?? '',
  lines: r?.lines.map((l) => ({ ingredient_id: l.ingredient_id, quantity: String(l.quantity), unit: l.unit })) ?? [],
  packaging_cost: String(r?.packaging_cost ?? 0),
  delivery_cost: String(r?.delivery_cost ?? 0),
  other_cost: String(r?.other_cost ?? 0),
  selling_price: String(r?.selling_price ?? 0),
  menu_item_id: r?.menu_item_id ?? '',
  notes: r?.notes ?? '',
})

export function MarginPill({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="rounded-full bg-cream-deep/60 px-2 py-0.5 text-[11px] font-bold text-ink-soft">No price</span>
  const tone = pct >= 40 ? 'bg-green-soft text-green-dark' : pct >= 20 ? 'bg-gold/15 text-gold' : 'bg-red-soft text-red'
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${tone}`}>{pct}% margin</span>
}

export default function RecipeEditor({
  recipe,
  ingredients,
  menuItems,
  onClose,
  onSaved,
}: {
  recipe?: Recipe
  ingredients: Ingredient[]
  menuItems: { id: string; name: string; price: number }[]
  onClose: () => void
  onSaved: () => void
}) {
  const { show } = useToast()
  const [d, setD] = useState<Draft>(() => toDraft(recipe))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ingMap = new Map(ingredients.map((i) => [i.id, i]))

  const asRecipe = {
    lines: d.lines.map((l) => ({ ingredient_id: l.ingredient_id, quantity: Number(l.quantity) || 0, unit: l.unit })),
    packaging_cost: Number(d.packaging_cost) || 0,
    delivery_cost: Number(d.delivery_cost) || 0,
    other_cost: Number(d.other_cost) || 0,
    selling_price: Number(d.selling_price) || 0,
  }
  const cost = recipeCost(asRecipe, ingMap)
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const setLine = (i: number, patch: Partial<Draft['lines'][number]>) =>
    setD((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }))

  function addLine() {
    const used = new Set(d.lines.map((l) => l.ingredient_id))
    const ing = ingredients.find((i) => !used.has(i.id)) ?? ingredients[0]
    if (!ing) return setError('Add ingredients first (Ingredients tab)')
    const unit = ing.unit === 'kg' ? 'g' : ing.unit === 'L' ? 'ml' : ing.unit
    setD((x) => ({ ...x, lines: [...x.lines, { ingredient_id: ing.id, quantity: '', unit }] }))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!d.name.trim()) return setError('Give the recipe a name')
    setBusy(true)
    try {
      const body = { name: d.name.trim(), ...asRecipe, menu_item_id: d.menu_item_id || null, notes: d.notes.trim() || null }
      if (recipe) await api.patch(`/api/admin/costing/recipes/${recipe.id}`, body)
      else await api.post('/api/admin/costing/recipes', body)
      show(recipe ? 'Recipe saved' : 'Recipe added', 'success')
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save recipe')
    } finally {
      setBusy(false)
    }
  }

  async function archive() {
    if (!recipe || !confirm(`Remove "${recipe.name}"? If it has cost history it's archived (kept for past reports).`)) return
    try {
      const { obj } = await api.del<{ archived: boolean }>(`/api/admin/costing/recipes/${recipe.id}`)
      show(obj.archived ? 'Recipe archived' : 'Recipe deleted', 'success')
      onSaved()
      onClose()
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not remove', 'error')
    }
  }

  const linkedItem = menuItems.find((m) => m.id === d.menu_item_id)
  const history = [...(recipe?.cost_history ?? [])].reverse()

  return (
    <Modal open onClose={onClose} title={recipe ? 'Edit recipe' : 'New recipe'}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div>
          <label className={label}>Name</label>
          <input value={d.name} onChange={(e) => set({ name: e.target.value })} className={field} placeholder="e.g. Chicken Protein Bowl" />
        </div>

        <div>
          <p className={label}>Ingredients per serving</p>
          <div className="space-y-2">
            {d.lines.map((l, i) => {
              const ing = ingMap.get(l.ingredient_id)
              const lc = lineCost({ ...asRecipe.lines[i] }, ing)
              return (
                <div key={i} className="rounded-2xl border border-cream-deep bg-white/60 p-2">
                  <div className="grid grid-cols-[1fr_auto] gap-2">
                    <select
                      value={l.ingredient_id}
                      onChange={(e) => {
                        const next = ingMap.get(e.target.value)
                        const units = next ? compatibleUnits(next.unit) : []
                        setLine(i, { ingredient_id: e.target.value, unit: units.includes(l.unit) ? l.unit : (next?.unit ?? l.unit) })
                      }}
                      className={field}
                    >
                      {ingredients.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setD((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))}
                      className="flex w-9 items-center justify-center text-ink-soft hover:text-red"
                      aria-label="Remove ingredient"
                    >
                      <IconTrash />
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      value={l.quantity}
                      onChange={(e) => setLine(i, { quantity: e.target.value })}
                      placeholder="Qty"
                      className={field}
                    />
                    <select value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value as CostUnit })} className={field}>
                      {(ing ? compatibleUnits(ing.unit) : [l.unit]).map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <span className={`min-w-[72px] text-right text-sm font-semibold ${lc.problem ? 'text-gold' : 'text-ink'}`}>
                      {lc.problem ? PROBLEM_TEXT[lc.problem] : money(lc.cost)}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
          <button type="button" onClick={addLine} className="mt-2 inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-green hover:underline">
            <IconPlus className="h-4 w-4" /> Add ingredient
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className={label}>Packaging ₹</label>
            <input type="number" inputMode="decimal" step="any" min={0} value={d.packaging_cost} onChange={(e) => set({ packaging_cost: e.target.value })} className={field} />
          </div>
          <div>
            <label className={label}>Delivery ₹</label>
            <input type="number" inputMode="decimal" step="any" min={0} value={d.delivery_cost} onChange={(e) => set({ delivery_cost: e.target.value })} className={field} />
          </div>
          <div>
            <label className={label}>Other ₹</label>
            <input type="number" inputMode="decimal" step="any" min={0} value={d.other_cost} onChange={(e) => set({ other_cost: e.target.value })} className={field} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={label}>Selling price ₹</label>
            <input type="number" inputMode="decimal" step="any" min={0} value={d.selling_price} onChange={(e) => set({ selling_price: e.target.value })} className={field} />
          </div>
          <div>
            <label className={label}>Menu item (optional)</label>
            <select
              value={d.menu_item_id}
              onChange={(e) => {
                const m = menuItems.find((x) => x.id === e.target.value)
                set({ menu_item_id: e.target.value, ...(m && !(Number(d.selling_price) > 0) ? { selling_price: String(m.price) } : {}) })
              }}
              className={field}
            >
              <option value="">—</option>
              {menuItems.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        {linkedItem && linkedItem.price !== Number(d.selling_price) && (
          <button type="button" onClick={() => set({ selling_price: String(linkedItem.price) })} className="-mt-2 self-start text-xs text-green underline">
            Use menu price {money(linkedItem.price)}
          </button>
        )}

        <div>
          <label className={label}>Notes (optional)</label>
          <input value={d.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={300} className={field} />
        </div>

        {/* Live costing */}
        <div className="rounded-2xl bg-cream-deep/40 p-4 text-sm">
          <div className="flex justify-between text-ink-soft">
            <span>Food cost</span>
            <span className="stat-figure">{money(cost.food_cost)}</span>
          </div>
          <div className="flex justify-between text-ink-soft">
            <span>Packaging + delivery + other</span>
            <span className="stat-figure">{money(cost.extras)}</span>
          </div>
          <div className="mt-1 flex justify-between font-semibold text-ink">
            <span>Total cost per meal</span>
            <span className="stat-figure">{money(cost.total_cost)}</span>
          </div>
          <div className="flex justify-between text-ink-soft">
            <span>Selling price</span>
            <span className="stat-figure">{money(cost.selling_price)}</span>
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-cream-deep pt-2 font-display font-bold">
            <span className={cost.contribution >= 0 ? 'text-green-dark' : 'text-red'}>Contribution {money(cost.contribution)}</span>
            <MarginPill pct={cost.margin_pct} />
          </div>
          {cost.problems > 0 && (
            <p className="mt-2 text-xs text-gold">
              {cost.problems} ingredient line{cost.problems > 1 ? 's' : ''} not costed yet — the cost above is too low.
            </p>
          )}
        </div>

        {history.length > 0 && (
          <details className="rounded-2xl border border-cream-deep bg-white/60 px-4 py-2 text-xs">
            <summary className="cursor-pointer font-semibold text-ink">Cost history ({history.length})</summary>
            <div className="mt-2 divide-y divide-cream-deep">
              {history.map((h) => (
                <div key={h.from} className="flex justify-between py-1.5">
                  <span className="text-ink-soft">from {formatIST(h.from, 'DD MMM YYYY')}</span>
                  <span className="stat-figure text-ink">
                    {money(h.total_cost)} cost · {money(h.selling_price)} price
                  </span>
                </div>
              ))}
            </div>
          </details>
        )}

        {error && <p className="text-xs font-medium text-red">{error}</p>}

        <div className="flex items-center gap-3">
          <Button type="submit" loading={busy}>
            {recipe ? 'Save recipe' : 'Add recipe'}
          </Button>
          {recipe && (
            <button type="button" onClick={archive} className="text-xs font-semibold text-ink-soft hover:text-red">
              Remove recipe
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}
