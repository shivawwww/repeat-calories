'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import { formatIST, todayISTDate } from '@/lib/datetime'
import { fmtQty, MOVEMENT_LABEL } from '@/lib/inventory'
import { downloadCSV, downloadPDF, pdfMoney, Cell } from '@/lib/exportReport'
import { CostUnit, StockMovement } from '@/types/models'
import ProductionPanel from '@/components/admin/ProductionPanel'
import DailyUsagePanel from '@/components/admin/DailyUsagePanel'
import IngredientPricesPanel from '@/components/admin/IngredientPricesPanel'
import BulkStockModal from '@/components/admin/BulkStockModal'
import { DownloadButtons } from '@/components/admin/OrdersReportPanel'

const money = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const field = 'w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-2 text-sm text-ink outline-none focus:border-green'

interface StockItem {
  id: string
  name: string
  unit: CostUnit
  cost_per_unit: number
  reorder_level: number
  tracked: boolean
  tracking_since: string | null
  stock: number
  value: number
  low: boolean
}
interface InventoryData {
  items: StockItem[]
  total_value: number
  low_count: number
  recent: (StockMovement & { _id: string })[]
}
type Tab = 'stock' | 'usage' | 'prices' | 'production' | 'history' | 'report'
type Action = { kind: 'opening' | 'count' | 'wastage' | 'level'; item: StockItem }

export default function InventoryPage() {
  const [data, setData] = useState<InventoryData | null>(null)
  const [tab, setTab] = useState<Tab>('stock')
  const [action, setAction] = useState<Action | null>(null)
  const [bulk, setBulk] = useState(false)
  const { show } = useToast()

  const load = useCallback(async () => {
    try {
      const { obj } = await api.get<InventoryData>('/api/admin/inventory')
      setData(obj)
    } catch {
      show('Could not load inventory', 'error')
    }
  }, [show])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount
    load()
  }, [load])

  if (!data) return <Skeleton className="h-64" />

  const names = new Map(data.items.map((i) => [i.id, i]))
  const tracked = data.items.filter((i) => i.tracked)
  const untracked = data.items.filter((i) => !i.tracked)

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-ink">Inventory</h1>
      <p className="mt-1 text-sm text-ink-soft">Stock in the kitchen: what came in, what was cooked or wasted, and what&apos;s left.</p>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-cream-deep bg-cream-soft p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Stock value</p>
          <p className="stat-figure mt-1 font-display text-2xl font-bold text-ink">{money(data.total_value)}</p>
        </div>
        <div className="rounded-2xl border border-cream-deep bg-cream-soft p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Low stock</p>
          <p className={`stat-figure mt-1 font-display text-2xl font-bold ${data.low_count ? 'text-red' : 'text-green-dark'}`}>{data.low_count}</p>
        </div>
        <div className="col-span-2 rounded-2xl border border-cream-deep bg-cream-soft p-4 sm:col-span-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Tracked</p>
          <p className="stat-figure mt-1 font-display text-2xl font-bold text-ink">
            {tracked.length} <span className="text-sm font-normal text-ink-soft">of {data.items.length} ingredients</span>
          </p>
        </div>
      </div>

      <div className="mt-5 flex gap-2 overflow-x-auto border-b border-cream-deep">
        {(
          [
            ['stock', 'Stock'],
            ['usage', 'Daily usage'],
            ['prices', 'Prices'],
            ['production', 'Production'],
            ['history', 'History'],
            ['report', 'Report'],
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

      {tab === 'stock' && (
        <div className="mt-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-xl text-xs text-ink-soft">
              Enter what you have now with <b>Add stock in bulk</b> (type rows or paste a list). Purchases logged in Expenses with
              &ldquo;Add to stock&rdquo; come in automatically.
            </p>
            <Button size="sm" onClick={() => setBulk(true)}>
              Add stock in bulk
            </Button>
          </div>
          {data.items.length === 0 ? (
            <p className="rounded-3xl border border-dashed border-cream-deep p-8 text-center text-sm text-ink-soft">
              Nothing in stock yet — tap <b>Add stock in bulk</b> and paste your grocery list.
            </p>
          ) : (
            <>
              <div className="mt-3 flex flex-col divide-y divide-cream-deep rounded-3xl border border-cream-deep bg-cream-soft px-4">
                {[...tracked].sort((a, b) => Number(b.low) - Number(a.low)).map((i) => (
                  <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">
                        {i.name}
                        {i.low && <span className="ml-2 rounded-full bg-red-soft px-2 py-0.5 text-[10px] font-bold text-red">LOW</span>}
                      </p>
                      <p className="text-xs text-ink-soft">
                        {money(i.value)} · since {formatIST(i.tracking_since!, 'DD MMM')} ·{' '}
                        <button type="button" onClick={() => setAction({ kind: 'level', item: i })} className="text-green underline">
                          {i.reorder_level ? `alert at ${fmtQty(i.reorder_level, i.unit)}` : 'set low-stock alert'}
                        </button>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`stat-figure text-lg font-bold ${i.stock < 0 ? 'text-red' : i.low ? 'text-red' : 'text-ink'}`}>
                        {fmtQty(i.stock, i.unit)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAction({ kind: 'count', item: i })}
                        className="rounded-full border border-green px-2.5 py-1 text-xs font-semibold text-green hover:bg-green hover:text-cream-soft"
                      >
                        Count
                      </button>
                      <button
                        type="button"
                        onClick={() => setAction({ kind: 'wastage', item: i })}
                        className="rounded-full border border-cream-deep px-2.5 py-1 text-xs font-semibold text-ink-soft hover:border-red hover:text-red"
                      >
                        Waste
                      </button>
                    </div>
                  </div>
                ))}
                {tracked.length === 0 && <p className="py-6 text-center text-sm text-ink-soft">Nothing tracked yet — start below.</p>}
              </div>

              {untracked.length > 0 && (
                <div className="mt-5">
                  <p className="text-sm font-semibold text-ink">Not tracked yet</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {untracked.map((i) => (
                      <button
                        key={i.id}
                        type="button"
                        onClick={() => setAction({ kind: 'opening', item: i })}
                        className="rounded-full border-2 border-dashed border-cream-deep px-3 py-1.5 text-xs font-semibold text-ink-soft hover:border-green hover:text-green"
                      >
                        + {i.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'usage' && <DailyUsagePanel onRecorded={load} />}

      {tab === 'prices' && <IngredientPricesPanel />}

      {tab === 'production' && <ProductionPanel onSaved={load} />}

      {tab === 'history' && (
        <HistoryTab movements={data.recent} names={names} onChanged={load} />
      )}

      {tab === 'report' && <ReportTab />}

      {action && <StockActionModal action={action} onClose={() => setAction(null)} onDone={load} />}
      {bulk && <BulkStockModal known={data.items.map((i) => ({ name: i.name, unit: i.unit }))} onClose={() => setBulk(false)} onDone={load} />}
    </div>
  )
}

function StockActionModal({ action, onClose, onDone }: { action: Action; onClose: () => void; onDone: () => void }) {
  const { show } = useToast()
  const { kind, item } = action
  const [qty, setQty] = useState(kind === 'level' ? String(item.reorder_level || '') : kind === 'count' ? String(Math.max(0, item.stock)) : '')
  const [date, setDate] = useState(() => todayISTDate())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const title = {
    opening: `Start tracking ${item.name}`,
    count: `Count ${item.name}`,
    wastage: `Wastage — ${item.name}`,
    level: `Low-stock alert — ${item.name}`,
  }[kind]
  const help = {
    opening: 'How much do you have at the start of this day? Purchases and usage from this date on are tracked.',
    count: `How much is actually there at the end of this day? The records say ${fmtQty(item.stock, item.unit)} today — any difference is saved as a stock count.`,
    wastage: 'How much was thrown away or spoiled?',
    level: 'Flag this ingredient as low when stock falls to this amount. 0 turns the alert off.',
  }[kind]

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const q = Number(qty)
    if (qty === '' || !(q >= 0) || (kind === 'wastage' && q <= 0)) return show('Enter a valid quantity', 'error')
    setBusy(true)
    try {
      if (kind === 'level') {
        await api.patch(`/api/admin/costing/ingredients/${item.id}`, { reorder_level: q })
        show('Alert level saved', 'success')
      } else {
        const { message } = await api.post('/api/admin/inventory/movements', { ingredient_id: item.id, kind, quantity: q, date, note: note.trim() || undefined })
        show(message, 'success')
      }
      onDone()
      onClose()
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'Could not save', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={title}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm text-ink-soft">{help}</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-soft">Quantity ({item.unit})</p>
            <input type="number" inputMode="decimal" step="any" min={0} value={qty} onChange={(e) => setQty(e.target.value)} className={field} autoFocus />
          </div>
          {kind !== 'level' && (
            <div>
              <p className="mb-1 text-xs font-semibold text-ink-soft">Date</p>
              <input type="date" value={date} max={todayISTDate()} onChange={(e) => setDate(e.target.value)} className={field} />
            </div>
          )}
        </div>
        {(kind === 'wastage' || kind === 'count') && (
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-soft">Reason / note (optional)</p>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className={field} placeholder={kind === 'wastage' ? 'e.g. spoiled, burnt' : ''} />
          </div>
        )}
        <Button type="submit" full loading={busy}>
          Save
        </Button>
      </form>
    </Modal>
  )
}

function HistoryTab({
  movements,
  names,
  onChanged,
}: {
  movements: (StockMovement & { _id: string })[]
  names: Map<string, StockItem>
  onChanged: () => void
}) {
  const { show } = useToast()
  const [filter, setFilter] = useState('all')
  const list = movements.filter((m) => filter === 'all' || m.ingredient_id === filter)

  async function remove(m: StockMovement & { _id: string }) {
    if (!confirm(`Remove this ${MOVEMENT_LABEL[m.type].toLowerCase()} entry?`)) return
    try {
      await api.del(`/api/admin/inventory/movements/${m._id}`)
      onChanged()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Could not remove', 'error')
    }
  }

  return (
    <div className="mt-5">
      <select value={filter} onChange={(e) => setFilter(e.target.value)} className="rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm">
        <option value="all">All ingredients</option>
        {[...names.values()].filter((i) => i.tracked).map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </select>
      <div className="mt-3 flex flex-col divide-y divide-cream-deep rounded-3xl border border-cream-deep bg-cream-soft px-4">
        {list.length === 0 && <p className="py-8 text-center text-sm text-ink-soft">No stock movements yet.</p>}
        {list.map((m) => {
          const ing = names.get(m.ingredient_id)
          const manual = !m.expense_id && !m.production_id
          return (
            <div key={m._id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-semibold text-ink">
                  {ing?.name ?? '—'} <span className="font-normal text-ink-soft">· {MOVEMENT_LABEL[m.type]}</span>
                </p>
                <p className="truncate text-xs text-ink-soft">
                  {formatIST(m.date, 'DD MMM YYYY')}
                  {m.expense_id ? ' · from Expenses' : ''}
                  {m.note ? ` · ${m.note}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className={`stat-figure font-semibold ${m.type === 'opening' ? 'text-ink' : m.quantity >= 0 ? 'text-green-dark' : 'text-red'}`}>
                  {m.type === 'opening' ? '' : m.quantity >= 0 ? '+' : ''}
                  {fmtQty(m.quantity, ing?.unit ?? '')}
                </span>
                {manual && (
                  <button type="button" onClick={() => remove(m)} className="text-xs font-semibold text-ink-soft hover:text-red">
                    Undo
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-ink-soft">Latest 200 entries.</p>
    </div>
  )
}

interface ReportRow {
  id: string
  name: string
  unit: CostUnit
  opening: number
  purchased: number
  used: number
  wasted: number
  adjusted: number
  closing: number
  purchase_value: number
  used_value: number
  wasted_value: number
}
interface ReportData {
  rows: ReportRow[]
  totals: { purchase_value: number; used_value: number; wasted_value: number; meals_produced: number; food_cost_per_meal: number | null }
}

function monthStart(d: string, back = 0) {
  const [y, m] = d.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1 - back, 1))
  return dt.toISOString().slice(0, 10)
}
function monthEnd(d: string, back: number) {
  const [y, m] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - back, 0)).toISOString().slice(0, 10)
}

function ReportTab() {
  const today = todayISTDate()
  const [from, setFrom] = useState(() => monthStart(today))
  const [to, setTo] = useState(today)
  const [data, setData] = useState<ReportData | null>(null)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)
  const { show } = useToast()

  const run = useCallback(async (f: string, t: string) => {
    if (f > t) return show('From date must be before To date', 'error')
    setLoading(true)
    try {
      const { obj } = await api.get<ReportData>(`/api/admin/inventory/report?from=${f}&to=${t}`)
      setData(obj)
    } catch {
      show('Could not load report', 'error')
    } finally {
      setLoading(false)
    }
  }, [show])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    run(monthStart(today), today)
  }, [run, today])

  function preset(f: string, t: string) {
    setFrom(f)
    setTo(t)
    run(f, t)
  }

  const label = `${formatIST(from, 'DD MMM YYYY')} — ${formatIST(to, 'DD MMM YYYY')}`

  async function exportReport(kind: 'csv' | 'pdf') {
    if (!data) return
    setExporting(kind)
    try {
      const t = data.totals
      if (kind === 'csv') {
        const rows: Cell[][] = [
          ['Inventory Report', label],
          [],
          ['Purchases value', t.purchase_value],
          ['Food cost used', t.used_value],
          ['Wastage value', t.wasted_value],
          ['Meals produced', t.meals_produced],
          ['Food cost per meal', t.food_cost_per_meal ?? ''],
          [],
          ['Ingredient', 'Unit', 'Opening', 'Purchased', 'Used', 'Wasted', 'Count adj.', 'Closing', 'Used value', 'Wasted value'],
          ...data.rows.map((r) => [r.name, r.unit, r.opening, r.purchased, r.used, r.wasted, r.adjusted, r.closing, r.used_value, r.wasted_value]),
        ]
        await downloadCSV(`inventory-${from}_to_${to}.csv`, rows)
      } else {
        const q = (n: number, u: string) => fmtQty(n, u)
        await downloadPDF(
          `inventory-${from}_to_${to}.pdf`,
          'Inventory Report',
          `${label}  ·  Generated ${formatIST(new Date(), 'DD MMM YYYY, hh:mm A')}`,
          [
            ['Food cost used', pdfMoney(t.used_value)],
            ['Wastage', pdfMoney(t.wasted_value)],
            ['Meals made', String(t.meals_produced)],
            ['Per meal', t.food_cost_per_meal !== null ? pdfMoney(t.food_cost_per_meal) : '—'],
          ],
          [
            {
              heading: 'By ingredient',
              columns: ['Ingredient', 'Opening', 'Bought', 'Used', 'Wasted', 'Adj.', 'Closing', 'Used Rs.'],
              widths: [1.6, 1, 1, 1, 1, 0.8, 1, 1],
              right: [1, 2, 3, 4, 5, 6, 7],
              rows: data.rows.map((r) => [
                r.name,
                q(r.opening, r.unit),
                q(r.purchased, r.unit),
                q(r.used, r.unit),
                q(r.wasted, r.unit),
                q(r.adjusted, r.unit),
                q(r.closing, r.unit),
                pdfMoney(r.used_value),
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

  const chip = 'shrink-0 whitespace-nowrap rounded-full bg-cream-deep/50 px-3 py-1.5 text-xs font-semibold text-ink-soft hover:bg-cream-deep'
  const subDays = (n: number) => {
    const d = new Date(today + 'T00:00:00Z')
    d.setUTCDate(d.getUTCDate() - n)
    return d.toISOString().slice(0, 10)
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button type="button" className={chip} onClick={() => preset(subDays(6), today)}>Last 7 days</button>
          <button type="button" className={chip} onClick={() => preset(monthStart(today), today)}>This month</button>
          <button type="button" className={chip} onClick={() => preset(monthStart(today, 1), monthEnd(today, 1))}>Last month</button>
        </div>
        <DownloadButtons disabled={!data || loading || data.rows.length === 0} exporting={exporting} onExport={exportReport} />
      </div>
      <div className="mt-3 grid grid-cols-2 items-end gap-2 sm:flex">
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm" />
        <input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-sm" />
        <button type="button" onClick={() => run(from, to)} className="col-span-2 rounded-full bg-green px-4 py-1.5 text-sm font-semibold text-cream-soft">
          Show
        </button>
      </div>

      {loading && !data ? (
        <Skeleton className="mt-4 h-40" />
      ) : data ? (
        <div className={loading ? 'opacity-60' : ''}>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ['Food cost used', money(data.totals.used_value)],
              ['Wastage', money(data.totals.wasted_value)],
              ['Meals made', String(data.totals.meals_produced)],
              ['Food cost / meal', data.totals.food_cost_per_meal !== null ? money(data.totals.food_cost_per_meal) : '—'],
            ].map(([l, v]) => (
              <div key={l} className="rounded-2xl border border-cream-deep bg-white/60 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{l}</p>
                <p className="stat-figure mt-1 font-display text-xl font-bold text-ink">{v}</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-soft">
            Purchases in this period: {money(data.totals.purchase_value)}. Food cost counts only what was recorded as used in Production, at the rate on that day.
          </p>
          {data.rows.length === 0 ? (
            <p className="mt-4 py-6 text-center text-sm text-ink-soft">No tracked stock movements in this period.</p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-2xl border border-cream-deep bg-white/60">
              <table className="w-full min-w-[640px] text-xs">
                <thead>
                  <tr className="text-left uppercase tracking-wide text-ink-soft">
                    {['Ingredient', 'Opening', 'Bought', 'Used', 'Wasted', 'Count adj.', 'Closing', 'Used ₹'].map((h, i) => (
                      <th key={h} className={`px-3 py-2 font-semibold ${i ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-deep">
                  {data.rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-semibold text-ink">{r.name}</td>
                      {[r.opening, r.purchased, r.used, r.wasted, r.adjusted, r.closing].map((n, i) => (
                        <td key={i} className={`stat-figure whitespace-nowrap px-3 py-2 text-right ${i === 3 && n > 0 ? 'text-red' : ''}`}>
                          {fmtQty(n, r.unit)}
                        </td>
                      ))}
                      <td className="stat-figure whitespace-nowrap px-3 py-2 text-right">{money(r.used_value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
