'use client'

import { useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import Combobox from '@/components/ui/Combobox'
import { IconPlus, IconTrash } from '@/components/ui/icons'
import { todayISTDate } from '@/lib/datetime'
import { COST_UNITS } from '@/lib/costing'
import { parseStockList } from '@/lib/stockList'
import { CostUnit } from '@/types/models'

interface Row {
  name: string
  quantity: string
  unit: CostUnit
  cost: string
  note?: string
}
const blank = (): Row => ({ name: '', quantity: '', unit: 'kg', cost: '' })
const cell = 'w-full rounded-lg border border-cream-deep bg-white px-2 py-1.5 text-sm text-ink outline-none focus:border-green'

// Enter what's in the kitchen for many items at once — type rows, or paste a list.
export default function BulkStockModal({
  known,
  onClose,
  onDone,
}: {
  known: { name: string; unit: CostUnit }[]
  onClose: () => void
  onDone: () => void
}) {
  const { show } = useToast()
  const [text, setText] = useState('')
  const [rows, setRows] = useState<Row[]>([blank()])
  const [date, setDate] = useState(() => todayISTDate())
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<{ name: string; action: string; detail: string }[] | null>(null)

  function readList() {
    const parsed = parseStockList(text)
    if (parsed.length === 0) return show('No items with a quantity found — one item per line, e.g. "Rajma 1.5 kg"', 'error')
    const filled = rows.filter((r) => r.name.trim())
    setRows([...filled, ...parsed.map((p) => ({ name: p.name, quantity: String(p.quantity), unit: p.unit, cost: '', note: p.note }))])
    setText('')
    show(`Read ${parsed.length} item${parsed.length > 1 ? 's' : ''} — check them, then save`, 'success')
  }

  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  async function save() {
    const items = rows
      .filter((r) => r.name.trim() && Number(r.quantity) >= 0 && r.quantity !== '')
      .map((r) => ({ name: r.name.trim(), quantity: Number(r.quantity), unit: r.unit, total_cost: r.cost === '' ? undefined : Number(r.cost) }))
    if (items.length === 0) return show('Add at least one item with a quantity', 'error')
    setBusy(true)
    try {
      const { message, obj } = await api.post<{ results: { name: string; action: string; detail: string }[] }>('/api/admin/inventory/bulk', { date, items })
      show(message, 'success')
      setResults(obj.results)
      onDone()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Could not save', 'error')
    } finally {
      setBusy(false)
    }
  }

  const ACTION: Record<string, string> = {
    created: 'New item · opening stock',
    opening: 'Opening stock',
    counted: 'Stock count',
    skipped: 'Skipped',
  }

  return (
    <Modal open onClose={onClose} title="Add stock in bulk">
      {results ? (
        <div>
          <div className="divide-y divide-cream-deep">
            {results.map((r, i) => (
              <div key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="truncate font-semibold text-ink">{r.name}</span>
                <span className={`shrink-0 text-xs ${r.action === 'skipped' ? 'text-red' : 'text-ink-soft'}`}>
                  {ACTION[r.action] ?? r.action} · {r.detail}
                </span>
              </div>
            ))}
          </div>
          <Button full className="mt-4" onClick={onClose}>
            Done
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-1 text-xs font-semibold text-ink-soft">Paste a list (optional)</p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              placeholder={'Rajma 1.5 kg\nShell pasta 1 packet\nMutton masala 2 packets'}
              className="w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-2 text-sm text-ink outline-none focus:border-green"
            />
            <button
              type="button"
              onClick={readList}
              disabled={!text.trim()}
              className="mt-1 rounded-full border-2 border-green px-3 py-1 text-xs font-semibold text-green hover:bg-green hover:text-cream-soft disabled:opacity-40"
            >
              Read list into rows
            </button>
          </div>

          <div>
            <div className="mb-1 grid grid-cols-[1fr_4rem_4.5rem_4.5rem_1.5rem] gap-1.5 text-[11px] font-semibold text-ink-soft">
              <span>Item</span>
              <span>Qty</span>
              <span>Unit</span>
              <span>Cost ₹</span>
              <span />
            </div>
            <div className="space-y-1.5">
              {rows.map((r, i) => (
                <div key={i}>
                  <div className="grid grid-cols-[1fr_4rem_4.5rem_4.5rem_1.5rem] items-center gap-1.5">
                    <Combobox
                      value={r.name}
                      onChange={(v) => setRow(i, { name: v })}
                      onPick={(v) => {
                        const k = known.find((x) => x.name === v)
                        if (k) setRow(i, { unit: k.unit })
                      }}
                      options={known.map((k) => ({ value: k.name, hint: k.unit }))}
                      placeholder="Item"
                      className={cell}
                      ariaLabel="Item"
                    />
                    <input type="number" inputMode="decimal" step="any" min={0} value={r.quantity} onChange={(e) => setRow(i, { quantity: e.target.value })} className={cell} aria-label="Quantity" />
                    <select value={r.unit} onChange={(e) => setRow(i, { unit: e.target.value as CostUnit })} className={cell} aria-label="Unit">
                      {COST_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <input type="number" inputMode="decimal" step="any" min={0} value={r.cost} onChange={(e) => setRow(i, { cost: e.target.value })} placeholder="—" className={cell} aria-label="Total cost" />
                    <button type="button" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} className="text-ink-soft hover:text-red" aria-label="Remove row">
                      <IconTrash />
                    </button>
                  </div>
                  {r.note && <p className="mt-0.5 pl-1 text-[11px] text-gold">{r.note}</p>}
                </div>
              ))}
            </div>
            <button type="button" onClick={() => setRows((rs) => [...rs, blank()])} className="mt-2 inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-green hover:underline">
              <IconPlus className="h-4 w-4" /> Add row
            </button>
          </div>

          <div className="grid grid-cols-2 items-end gap-3">
            <div>
              <p className="mb-1 text-xs font-semibold text-ink-soft">Stock as on</p>
              <input type="date" value={date} max={todayISTDate()} onChange={(e) => setDate(e.target.value)} className={cell} />
            </div>
            <p className="text-[11px] text-ink-soft">Cost = what you paid for that whole quantity (sets the price per unit). Leave blank if unsure.</p>
          </div>

          <p className="text-[11px] text-ink-soft">
            New items are created. Items not tracked yet start tracking with this as opening stock; tracked items are counted to this amount.
          </p>
          <Button full loading={busy} onClick={save}>
            Save {rows.filter((r) => r.name.trim()).length} item{rows.filter((r) => r.name.trim()).length === 1 ? '' : 's'}
          </Button>
        </div>
      )}
    </Modal>
  )
}
