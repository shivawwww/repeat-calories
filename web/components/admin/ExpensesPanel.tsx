'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, withIds } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Modal from '@/components/ui/Modal'
import { IconTrash, IconEdit } from '@/components/ui/icons'
import { formatIST } from '@/lib/datetime'
import { isExpensePaid, qtyLabel } from '@/lib/expenses'
import { METHOD_LABEL } from '@/lib/payments'
import { Expense } from '@/types/models'
import ExpenseForm, { PayExpenseModal } from '@/components/admin/ExpenseForm'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

export function ExpenseLine({
  x,
  onEdit,
  onDelete,
  onPay,
  showDate,
}: {
  x: Expense
  onEdit?: () => void
  onDelete?: () => void
  onPay?: () => void
  showDate?: boolean
}) {
  const paid = isExpensePaid(x)
  const detail = [qtyLabel(x), x.supplier].filter(Boolean).join(' · ')
  return (
    <div className="flex items-start gap-3 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">
          {showDate && <span className="mr-1.5 font-normal text-ink-soft">{formatIST(x.date, 'DD MMM')}</span>}
          {x.description}
        </p>
        <p className="mt-0.5 text-xs text-ink-soft">
          <span className="capitalize">{x.category}</span>
          {detail ? ` · ${detail}` : ''}
          {paid && x.payment_method ? ` · ${METHOD_LABEL[x.payment_method]}` : ''}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {paid ? (
            x.payment_status === 'paid' && <span className="rounded-full bg-green-soft px-2 py-0.5 text-[10px] font-bold text-green-dark">PAID</span>
          ) : onPay ? (
            <button type="button" onClick={onPay} className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold hover:bg-gold/25">
              UNPAID · PAY NOW
            </button>
          ) : (
            <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-gold">UNPAID</span>
          )}
          {x.receipt_id && (
            <a
              href={`/api/admin/expenses/receipt/${x.receipt_id}`}
              target="_blank"
              rel="noopener"
              className="rounded-full bg-cream-deep/60 px-2 py-0.5 text-[10px] font-bold text-ink-soft hover:text-green"
            >
              📎 BILL
            </a>
          )}
          {x.notes && <span className="truncate text-[11px] text-ink-soft">“{x.notes}”</span>}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span className="stat-figure font-semibold text-ink">{money(x.amount)}</span>
        {(onEdit || onDelete) && (
          <div className="flex items-center gap-2">
            {onEdit && (
              <button type="button" onClick={onEdit} className="text-ink-soft hover:text-green" aria-label="Edit">
                <IconEdit />
              </button>
            )}
            {onDelete && (
              <button type="button" onClick={onDelete} className="text-ink-soft hover:text-red" aria-label="Delete">
                <IconTrash />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default function ExpensesPanel({ onMutate }: { onMutate?: () => void }) {
  const { show } = useToast()
  const [date, setDate] = useState(() => formatIST(new Date(), 'YYYY-MM-DD'))
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Expense | null>(null)
  const [paying, setPaying] = useState<Expense | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { obj } = await api.get<(Expense & { _id: string })[]>(`/api/admin/expenses/getall?date=${date}`)
      setExpenses(withIds(obj))
    } finally {
      setLoading(false)
    }
  }, [date])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount / on date change
    load()
  }, [load])

  function refresh() {
    load()
    onMutate?.()
  }

  async function remove(x: Expense) {
    if (!confirm(`Delete "${x.description}" (${money(x.amount)})?${x.receipt_id ? ' Its attached bill is deleted too.' : ''}`)) return
    try {
      await api.del(`/api/admin/expenses/${x.id}`)
      refresh()
    } catch {
      show('Could not delete', 'error')
    }
  }

  const total = expenses.reduce((s, e) => s + e.amount, 0)
  const unpaid = expenses.filter((e) => !isExpensePaid(e)).reduce((s, e) => s + e.amount, 0)

  return (
    <section className="rounded-3xl border border-cream-deep bg-cream-soft p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-ink">Daily Expenses</h2>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="rounded-xl border-2 border-cream-deep bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-green"
        />
      </div>

      <p className="mt-3 flex flex-wrap gap-x-4 text-sm">
        <span className="text-orange-dark">
          Total <b className="stat-figure">{money(total)}</b>
        </span>
        {unpaid > 0 && (
          <span className="text-gold">
            Unpaid to suppliers <b className="stat-figure">{money(unpaid)}</b>
          </span>
        )}
      </p>

      <div className="mt-2">
        {loading ? (
          <Skeleton className="h-20" />
        ) : expenses.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-soft">No expenses logged for this day.</p>
        ) : (
          <div className="flex flex-col divide-y divide-cream-deep">
            {expenses.map((x) => (
              <ExpenseLine
                key={x.id}
                x={x}
                onEdit={() => setEditing(x)}
                onDelete={() => remove(x)}
                onPay={() => setPaying(x)}
              />
            ))}
          </div>
        )}
      </div>

      <div className="mt-5 rounded-3xl border border-cream-deep bg-white/60 p-4">
        <p className="mb-3 font-display text-sm font-semibold text-ink">Add expense for {formatIST(date, 'DD MMM YYYY')}</p>
        <ExpenseForm date={date} onSaved={refresh} />
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit expense">
        {editing && (
          <ExpenseForm
            key={editing.id}
            date={editing.date}
            initial={editing}
            onSaved={() => {
              setEditing(null)
              refresh()
            }}
          />
        )}
      </Modal>

      {paying && <PayExpenseModal expense={paying} onClose={() => setPaying(null)} onDone={refresh} />}
    </section>
  )
}
