'use client'

import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Button from '@/components/ui/Button'
import Modal from '@/components/ui/Modal'
import { todayISTDate } from '@/lib/datetime'
import { EXPENSE_UNITS } from '@/lib/expenses'
import { EXPENSE_CATEGORIES } from '@/lib/adminValidation'
import { Expense, ExpenseCategory, ExpenseUnit } from '@/types/models'
import { MethodPicker, PayMethod } from '@/components/admin/RecordPaymentModal'
import Combobox from '@/components/ui/Combobox'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

interface Suggestions {
  items: { description: string; category?: ExpenseCategory; unit?: ExpenseUnit; rate?: number; supplier?: string; ingredient?: boolean }[]
  suppliers: string[]
}

// One fetch per page load, shared by every form on the page.
let suggestionsPromise: Promise<Suggestions> | null = null
export function invalidateExpenseSuggestions() {
  suggestionsPromise = null
}
function useSuggestions(): Suggestions {
  const [s, setS] = useState<Suggestions>({ items: [], suppliers: [] })
  useEffect(() => {
    suggestionsPromise ??= api
      .get<Suggestions>('/api/admin/expenses/suggestions')
      .then((r) => r.obj)
      .catch(() => ({ items: [], suppliers: [] }))
    let alive = true
    suggestionsPromise.then((v) => alive && setS(v))
    return () => {
      alive = false
    }
  }, [])
  return s
}

const field =
  'w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-2 text-sm text-ink outline-none focus:border-green'
const label = 'mb-1 block text-xs font-semibold text-ink-soft'

export default function ExpenseForm({
  date,
  initial,
  onSaved,
  submitLabel,
}: {
  date: string
  initial?: Expense
  onSaved: () => void
  submitLabel?: string
}) {
  const { show } = useToast()
  const sugg = useSuggestions()
  const fileRef = useRef<HTMLInputElement>(null)

  const [item, setItem] = useState(initial?.description ?? '')
  const [category, setCategory] = useState<ExpenseCategory>(initial?.category ?? 'groceries')
  const [qty, setQty] = useState(initial?.quantity != null ? String(initial.quantity) : '')
  const [unit, setUnit] = useState<ExpenseUnit | ''>(initial?.unit ?? '')
  const [rate, setRate] = useState(initial?.rate != null ? String(initial.rate) : '')
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '')
  // Once the total is typed by hand (discount / rounding) stop auto-calculating it.
  const [amountTouched, setAmountTouched] = useState(
    !!initial && !(initial.quantity && initial.rate && Math.abs(initial.quantity * initial.rate - initial.amount) < 0.01)
  )
  const [supplier, setSupplier] = useState(initial?.supplier ?? '')
  const [paid, setPaid] = useState(initial ? initial.payment_status !== 'unpaid' : true)
  const [method, setMethod] = useState<PayMethod>(
    initial?.payment_method && initial.payment_method !== 'unknown' ? initial.payment_method : 'cash'
  )
  const [receiptId, setReceiptId] = useState<string | null>(initial?.receipt_id ?? null)
  const [notes, setNotes] = useState(initial?.notes ?? '')
  // "Add to stock": on by default for food purchases (new entries only) until the admin changes it.
  const [stockChoice, setStockChoice] = useState<boolean | null>(initial ? false : null)
  const addToStock = stockChoice ?? (category === 'chicken' || category === 'groceries')
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const q = Number(qty)
  const r = Number(rate)
  const computed = q > 0 && r >= 0 && rate !== '' ? Math.round(q * r * 100) / 100 : null
  const shownAmount = !amountTouched && computed !== null ? String(computed) : amount

  function pickItem(name: string) {
    setItem(name)
    if (initial) return // don't overwrite an entry being edited
    const hit = sugg.items.find((i) => i.description.toLowerCase() === name.trim().toLowerCase())
    if (!hit) return
    if (hit.category) setCategory(hit.category)
    if (hit.unit) setUnit(hit.unit)
    if (hit.rate != null && rate === '') setRate(String(hit.rate))
    if (hit.supplier && !supplier) setSupplier(hit.supplier)
  }

  async function upload(file: File) {
    setUploading(true)
    setError(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const { obj } = await api.upload<{ id: string }>('/api/admin/expenses/receipt', fd)
      setReceiptId(obj.id)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not upload the bill')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!item.trim()) return setError('What was bought?')
    if (qty !== '' && !(q > 0)) return setError('Quantity must be more than 0')
    if (qty !== '' && !unit) return setError('Pick a unit')
    const amt = Number(shownAmount)
    if (!(amt > 0)) return setError('Enter the total, or quantity and rate')

    const body = {
      date: initial?.date ?? date,
      category,
      description: item.trim(),
      quantity: qty === '' ? null : q,
      unit: qty === '' ? null : unit,
      rate: rate === '' ? null : r,
      amount: amt,
      supplier: supplier.trim() || null,
      payment_status: paid ? 'paid' : 'unpaid',
      ...(paid
        ? {
            payment_method: method,
            // Newly paid while editing → paid today; otherwise keep / use the expense date.
            paid_date: initial
              ? initial.payment_status === 'unpaid'
                ? todayISTDate()
                : (initial.paid_date ?? initial.date)
              : date,
          }
        : {}),
      receipt_id: receiptId,
      add_to_stock: addToStock && qty !== '' && !!unit,
      notes: notes.trim() || null,
    }
    if (paid && body.paid_date && body.paid_date > todayISTDate()) body.paid_date = todayISTDate()

    setBusy(true)
    try {
      type Saved = { stock?: { ingredient: string; quantity: number; unit: string } | null }
      const { obj } = initial
        ? await api.patch<Saved>(`/api/admin/expenses/${initial.id}`, body)
        : await api.post<Saved>('/api/admin/expenses/add', body)
      const stockNote = obj?.stock ? ` · ${obj.stock.quantity} ${obj.stock.unit} in ${obj.stock.ingredient} stock` : ''
      show(`${initial ? 'Expense updated' : 'Expense added'}${stockNote}`, 'success')
      invalidateExpenseSuggestions()
      if (!initial) {
        setItem('')
        setQty('')
        setRate('')
        setAmount('')
        setAmountTouched(false)
        setReceiptId(null)
        setNotes('')
        setStockChoice(null)
      }
      onSaved()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save expense')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className="col-span-2">
        <label className={label}>Item</label>
        <Combobox
          value={item}
          onChange={pickItem}
          options={sugg.items.map((i) => ({
            value: i.description,
            hint:
              i.rate != null
                ? `₹${i.rate.toLocaleString('en-IN')}${i.unit ? `/${i.unit}` : ''}${i.ingredient ? ' · stock' : ''}`
                : i.ingredient
                  ? 'stock item'
                  : undefined,
          }))}
          placeholder="Type or pick, e.g. Chicken breast"
          className={field}
          ariaLabel="Item"
        />
      </div>
      <div className="col-span-2">
        <label className={label}>Category</label>
        <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} className={`${field} capitalize`}>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className={label}>Quantity</label>
        <input type="number" inputMode="decimal" step="any" min={0} value={qty} onChange={(e) => setQty(e.target.value)} placeholder="5" className={field} />
      </div>
      <div>
        <label className={label}>Unit</label>
        <select value={unit} onChange={(e) => setUnit(e.target.value as ExpenseUnit | '')} className={field}>
          <option value="">—</option>
          {EXPENSE_UNITS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={label}>Rate / unit ₹</label>
        <input type="number" inputMode="decimal" step="any" min={0} value={rate} onChange={(e) => setRate(e.target.value)} placeholder="390" className={field} />
      </div>
      <div>
        <label className={label}>
          Total ₹{' '}
          {amountTouched && computed !== null && (
            <button type="button" onClick={() => setAmountTouched(false)} className="font-normal text-green underline">
              = {money(computed)}
            </button>
          )}
        </label>
        <input
          type="number"
          inputMode="decimal"
          step="any"
          min={0}
          value={shownAmount}
          onChange={(e) => {
            setAmount(e.target.value)
            setAmountTouched(true)
          }}
          className={`${field} font-semibold`}
        />
      </div>

      <div className="col-span-2">
        <label className={label}>Supplier (optional)</label>
        <Combobox
          value={supplier}
          onChange={setSupplier}
          options={sugg.suppliers.map((s) => ({ value: s }))}
          placeholder="Type or pick a supplier"
          className={field}
          ariaLabel="Supplier"
        />
      </div>
      <div className="col-span-2">
        <label className={label}>Notes (optional)</label>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} className={field} />
      </div>

      {qty !== '' && unit && (
        <label className="col-span-2 flex items-start gap-2 rounded-2xl bg-green-soft/50 px-3 py-2 text-xs text-ink sm:col-span-4">
          <input
            type="checkbox"
            checked={addToStock}
            onChange={(e) => setStockChoice(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-green"
          />
          <span>
            <b>Add to stock</b> — {qty} {unit} of “{item.trim() || 'this item'}” goes into Inventory and its price becomes{' '}
            {Number(shownAmount) > 0 && q > 0 ? `₹${(Math.round((Number(shownAmount) / q) * 100) / 100).toLocaleString('en-IN')}/${unit}` : 'this rate'}.
            New items are created automatically.
          </span>
        </label>
      )}

      <div className="col-span-2 sm:col-span-4">
        <label className={label}>Payment to supplier</label>
        <div className="flex flex-wrap items-center gap-2">
          {(['paid', 'unpaid'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPaid(p === 'paid')}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                (p === 'paid') === paid
                  ? p === 'paid'
                    ? 'bg-green text-cream-soft'
                    : 'bg-gold text-white'
                  : 'bg-cream-deep/50 text-ink-soft hover:bg-cream-deep'
              }`}
            >
              {p === 'paid' ? 'Paid' : 'Unpaid (pay later)'}
            </button>
          ))}
          {paid && (
            <>
              <span className="mx-1 hidden h-4 w-px bg-cream-deep sm:block" />
              <MethodPicker value={method} onChange={setMethod} />
            </>
          )}
        </div>
      </div>

      <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-4">
        <input
          ref={fileRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
        {receiptId ? (
          <>
            <a
              href={`/api/admin/expenses/receipt/${receiptId}`}
              target="_blank"
              rel="noopener"
              className="rounded-full bg-green-soft px-3 py-1.5 text-xs font-semibold text-green-dark"
            >
              📎 Bill attached · View
            </a>
            <button type="button" onClick={() => setReceiptId(null)} className="text-xs font-semibold text-ink-soft hover:text-red">
              Remove
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="rounded-full border-2 border-dashed border-cream-deep px-3 py-1.5 text-xs font-semibold text-ink-soft hover:border-green hover:text-green disabled:opacity-50"
          >
            {uploading ? 'Uploading…' : '📎 Attach bill (photo / PDF)'}
          </button>
        )}
      </div>

      {error && <p className="col-span-2 text-xs font-medium text-red sm:col-span-4">{error}</p>}

      <div className="col-span-2 sm:col-span-4">
        <Button type="submit" size="sm" loading={busy} disabled={uploading}>
          {submitLabel ?? (initial ? 'Save changes' : 'Add expense')}
        </Button>
      </div>
    </form>
  )
}

// Mark an unpaid supplier bill as paid.
export function PayExpenseModal({ expense, onClose, onDone }: { expense: Expense; onClose: () => void; onDone: () => void }) {
  const { show } = useToast()
  const [method, setMethod] = useState<PayMethod>('cash')
  const [date, setDate] = useState(() => todayISTDate())
  const [busy, setBusy] = useState(false)

  async function pay() {
    setBusy(true)
    try {
      await api.patch(`/api/admin/expenses/${expense.id}`, { payment_status: 'paid', payment_method: method, paid_date: date })
      show(`${money(expense.amount)} paid${expense.supplier ? ` to ${expense.supplier}` : ''}`, 'success')
      onDone()
      onClose()
    } catch (e) {
      show(e instanceof ApiError ? e.message : 'Could not update', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Pay supplier bill">
      <p className="text-sm text-ink-soft">
        {expense.description}
        {expense.supplier ? ` · ${expense.supplier}` : ''} — <b className="stat-figure text-ink">{money(expense.amount)}</b>
      </p>
      <p className={`${label} mt-4`}>Method</p>
      <MethodPicker value={method} onChange={setMethod} />
      <p className={`${label} mt-4`}>Paid on</p>
      <input type="date" value={date} max={todayISTDate()} onChange={(e) => setDate(e.target.value)} className={field} />
      <Button full className="mt-5" loading={busy} onClick={pay}>
        Mark paid
      </Button>
    </Modal>
  )
}
