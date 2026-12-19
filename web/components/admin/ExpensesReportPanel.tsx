'use client'

import { useEffect, useState } from 'react'
import { api, withIds } from '@/lib/api'
import Skeleton from '@/components/ui/Skeleton'
import { formatIST, todayISTDate } from '@/lib/datetime'
import { Expense } from '@/types/models'
import { IconChevronRight } from '@/components/ui/icons'
import { downloadCSV, downloadPDF, pdfMoney, Cell } from '@/lib/exportReport'
import { isExpensePaid, qtyLabel } from '@/lib/expenses'
import { METHOD_LABEL } from '@/lib/payments'
import { EXPENSE_CATEGORIES } from '@/lib/adminValidation'
import { DownloadButtons } from '@/components/admin/OrdersReportPanel'
import { ExpenseLine } from '@/components/admin/ExpensesPanel'
import { PayExpenseModal } from '@/components/admin/ExpenseForm'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`
const cap = (c: string) => c.charAt(0).toUpperCase() + c.slice(1)
const NO_SUPPLIER = '(no supplier)'

function subDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() - n)
  return dt.toISOString().slice(0, 10)
}

function monthRange(today: string, offset: 0 | -1): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + offset, 1))
  const fy = first.getUTCFullYear()
  const fm = first.getUTCMonth() + 1
  const pad = (n: number) => String(n).padStart(2, '0')
  const from = `${fy}-${pad(fm)}-01`
  if (offset === 0) return { from, to: today }
  return { from, to: `${fy}-${pad(fm)}-${pad(new Date(Date.UTC(fy, fm, 0)).getUTCDate())}` }
}

type Preset = 'last10' | 'thismonth' | 'lastmonth' | 'all' | 'custom'
const PRESET_LABELS: Record<Preset, string> = {
  last10: 'Last 10 days',
  thismonth: 'This month',
  lastmonth: 'Last month',
  all: 'All time',
  custom: 'Custom range',
}
type GroupBy = 'category' | 'supplier'
type StatusFilter = 'all' | 'paid' | 'unpaid'

export default function ExpensesReportPanel({ onMutate, defaultOpen = false }: { onMutate?: () => void; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const [preset, setPreset] = useState<Preset>('last10')
  const [customFrom, setCustomFrom] = useState(() => subDays(todayISTDate(), 30))
  const [customTo, setCustomTo] = useState(() => todayISTDate())
  const [expenses, setExpenses] = useState<Expense[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState<{ from?: string; to?: string } | null>(null)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)
  const [error, setError] = useState('')
  const [catFilter, setCatFilter] = useState('all')
  const [supFilter, setSupFilter] = useState('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [groupBy, setGroupBy] = useState<GroupBy>('category')
  const [paying, setPaying] = useState<Expense | null>(null)

  function getRange(p: Preset = preset): { from?: string; to?: string } {
    const today = todayISTDate()
    if (p === 'last10') return { from: subDays(today, 9), to: today }
    if (p === 'thismonth') return monthRange(today, 0)
    if (p === 'lastmonth') return monthRange(today, -1)
    if (p === 'all') return {}
    return { from: customFrom, to: customTo }
  }

  async function fetchReport(p: Preset = preset) {
    const { from, to } = getRange(p)
    if (from && to && from > to) return setError('From date must be before To date')
    setError('')
    setLoading(true)
    try {
      const qs = new URLSearchParams()
      if (from) qs.set('from', from)
      if (to) qs.set('to', to)
      const { obj } = await api.get<(Expense & { _id: string })[]>(`/api/admin/expenses/getall?${qs}`)
      setExpenses(withIds(obj))
      setLoaded({ from, to })
    } catch {
      setError('Could not load expenses')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- open-by-default pages load on mount
    if (defaultOpen) fetchReport()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleToggle() {
    const next = !open
    setOpen(next)
    if (next && expenses === null) fetchReport()
  }

  function choosePreset(p: Preset) {
    setPreset(p)
    if (p === 'custom') {
      setExpenses(null)
      setLoaded(null)
    } else fetchReport(p)
  }

  const supplierOf = (e: Expense) => e.supplier?.trim() || NO_SUPPLIER
  const suppliers = [...new Set((expenses ?? []).map(supplierOf))].sort()
  const filtered = (expenses ?? []).filter(
    (e) =>
      (catFilter === 'all' || e.category === catFilter) &&
      (supFilter === 'all' || supplierOf(e) === supFilter) &&
      (status === 'all' || (status === 'paid') === isExpensePaid(e))
  )
  const grandTotal = filtered.reduce((s, e) => s + e.amount, 0)
  const unpaidTotal = filtered.filter((e) => !isExpensePaid(e)).reduce((s, e) => s + e.amount, 0)

  const groups = Object.entries(
    filtered.reduce<Record<string, { total: number; unpaid: number; items: Expense[] }>>((acc, e) => {
      const k = groupBy === 'category' ? e.category : supplierOf(e)
      acc[k] ??= { total: 0, unpaid: 0, items: [] }
      acc[k].total += e.amount
      if (!isExpensePaid(e)) acc[k].unpaid += e.amount
      acc[k].items.push(e)
      return acc
    }, {})
  ).sort((a, b) => b[1].total - a[1].total)

  const rangeLabel = !loaded
    ? ''
    : !loaded.from
      ? 'All time'
      : `${formatIST(loaded.from, 'DD MMM YYYY')} — ${formatIST(loaded.to!, 'DD MMM YYYY')}`
  const filterLabel = [
    catFilter !== 'all' ? cap(catFilter) : '',
    supFilter !== 'all' ? supFilter : '',
    status !== 'all' ? cap(status) : '',
  ]
    .filter(Boolean)
    .join(' · ')

  async function exportReport(kind: 'csv' | 'pdf') {
    if (!loaded || !filtered.length) return
    setExporting(kind)
    setError('')
    try {
      const fileRange = !loaded.from ? 'all-time' : loaded.from === loaded.to ? loaded.from : `${loaded.from}_to_${loaded.to}`
      const sorted = [...filtered].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      const groupHead = groupBy === 'category' ? 'Category' : 'Supplier'
      const label = rangeLabel + (filterLabel ? ` · ${filterLabel}` : '')

      if (kind === 'csv') {
        const rows: Cell[][] = [
          ['Expenses Report', label],
          [],
          [groupHead, 'Entries', 'Total', 'Unpaid'],
          ...groups.map(([k, g]) => [groupBy === 'category' ? cap(k) : k, g.items.length, g.total, g.unpaid]),
          ['Total', filtered.length, grandTotal, unpaidTotal],
          [],
          ['Date', 'Category', 'Item', 'Quantity', 'Unit', 'Rate', 'Amount', 'Supplier', 'Status', 'Method', 'Paid On', 'Bill', 'Notes'],
          ...sorted.map((e) => [
            formatIST(e.date, 'DD-MM-YYYY'),
            cap(e.category),
            e.description,
            e.quantity ?? '',
            e.unit ?? '',
            e.rate ?? '',
            e.amount,
            e.supplier ?? '',
            isExpensePaid(e) ? 'Paid' : 'Unpaid',
            e.payment_method ? METHOD_LABEL[e.payment_method] : '',
            e.paid_date ? formatIST(e.paid_date, 'DD-MM-YYYY') : '',
            e.receipt_id ? 'Yes' : '',
            e.notes ?? '',
          ]),
          ['', '', 'Total', '', '', '', grandTotal, '', '', '', '', '', ''],
        ]
        await downloadCSV(`expenses-${fileRange}.csv`, rows)
      } else {
        await downloadPDF(
          `expenses-${fileRange}.pdf`,
          'Expenses Report',
          `${label}  ·  Generated ${formatIST(new Date(), 'DD MMM YYYY, hh:mm A')}`,
          [
            ['Total Expenses', pdfMoney(grandTotal)],
            ['Unpaid to suppliers', pdfMoney(unpaidTotal)],
            ['Entries', String(filtered.length)],
          ],
          [
            {
              heading: `By ${groupBy}`,
              columns: [groupHead, 'Entries', 'Total', 'Unpaid'],
              right: [1, 2, 3],
              totalRow: true,
              rows: [
                ...groups.map(([k, g]) => [groupBy === 'category' ? cap(k) : k, g.items.length, pdfMoney(g.total), pdfMoney(g.unpaid)]),
                ['Total', filtered.length, pdfMoney(grandTotal), pdfMoney(unpaidTotal)],
              ],
            },
            {
              heading: 'All expenses',
              columns: ['Date', 'Category', 'Item', 'Qty × Rate', 'Supplier', 'Amount', 'Status'],
              widths: [0.9, 1, 1.8, 1.3, 1.3, 1, 0.7],
              right: [5],
              totalRow: true,
              rows: [
                ...sorted.map((e) => [
                  formatIST(e.date, 'DD MMM YY'),
                  cap(e.category),
                  e.description,
                  qtyLabel(e).replace('₹', 'Rs.'),
                  e.supplier ?? '',
                  pdfMoney(e.amount),
                  isExpensePaid(e) ? 'Paid' : 'Unpaid',
                ]),
                ['Total', '', '', '', '', pdfMoney(grandTotal), ''],
              ],
            },
          ]
        )
      }
    } catch {
      setError('Download failed')
    } finally {
      setExporting(null)
    }
  }

  const sel = 'rounded-xl border-2 border-cream-deep bg-white px-2.5 py-1.5 text-xs text-ink outline-none focus:border-green'

  return (
    <section className="rounded-3xl border border-cream-deep bg-cream-soft p-5 sm:p-6">
      <button type="button" onClick={handleToggle} className="flex w-full items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-ink">Expenses Report</h2>
        <div className="flex items-center gap-2">
          {expenses !== null && <span className="stat-figure font-display text-lg font-bold text-orange">{money(grandTotal)}</span>}
          <IconChevronRight className={`h-5 w-5 text-ink-soft transition-transform ${open ? 'rotate-90' : ''}`} />
        </div>
      </button>

      {open && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
              {(Object.keys(PRESET_LABELS) as Preset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => choosePreset(p)}
                  className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                    preset === p ? 'bg-green text-cream-soft' : 'bg-cream-deep/50 text-ink-soft hover:bg-cream-deep'
                  }`}
                >
                  {PRESET_LABELS[p]}
                </button>
              ))}
            </div>
            <DownloadButtons disabled={!expenses || loading || filtered.length === 0} exporting={exporting} onExport={exportReport} />
          </div>

          {preset === 'custom' && (
            <div className="mt-3 grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
              <div>
                <p className="mb-1 text-xs text-ink-soft">From</p>
                <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className={`${sel} w-full text-sm`} />
              </div>
              <div>
                <p className="mb-1 text-xs text-ink-soft">To</p>
                <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className={`${sel} w-full text-sm`} />
              </div>
              <button
                type="button"
                onClick={() => fetchReport('custom')}
                className="col-span-2 rounded-full bg-green px-4 py-1.5 text-sm font-semibold text-cream-soft transition-colors hover:bg-green/90"
              >
                Show
              </button>
            </div>
          )}

          {expenses !== null && (
            <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className={`${sel} capitalize`}>
                <option value="all">All categories</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select value={supFilter} onChange={(e) => setSupFilter(e.target.value)} className={sel}>
                <option value="all">All suppliers</option>
                {suppliers.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className={sel}>
                <option value="all">Paid + unpaid</option>
                <option value="paid">Paid only</option>
                <option value="unpaid">Unpaid only</option>
              </select>
              <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className={sel}>
                <option value="category">Group by category</option>
                <option value="supplier">Group by supplier</option>
              </select>
            </div>
          )}

          {error && <p className="mt-3 text-sm text-red">{error}</p>}
          {loading && <Skeleton className="mt-4 h-32" />}

          {!loading && expenses !== null && (
            <>
              <p className="mt-3 text-xs text-ink-soft">
                <span className="mr-1 inline-block rounded-full bg-green-soft px-2.5 py-0.5 font-bold text-green-dark">{rangeLabel}</span>{' '}
                {filtered.length} entries{filterLabel ? ` · ${filterLabel}` : ''}
                {unpaidTotal > 0 && (
                  <>
                    {' '}
                    · <b className="text-gold">{money(unpaidTotal)} unpaid</b>
                  </>
                )}
              </p>

              {filtered.length === 0 ? (
                <p className="mt-4 py-6 text-center text-sm text-ink-soft">No expenses match.</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {groups.map(([k, g]) => (
                    <details key={k} className="rounded-2xl border border-cream-deep bg-white/60">
                      <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm">
                        <span className={`font-semibold text-ink ${groupBy === 'category' ? 'capitalize' : ''}`}>
                          {k} <span className="font-normal text-ink-soft">({g.items.length})</span>
                        </span>
                        <span className="text-right">
                          <span className="stat-figure font-semibold text-orange">{money(g.total)}</span>
                          {g.unpaid > 0 && <span className="block text-[11px] text-gold">{money(g.unpaid)} unpaid</span>}
                        </span>
                      </summary>
                      <div className="divide-y divide-cream-deep border-t border-cream-deep px-4">
                        {[...g.items]
                          .sort((a, b) => (a.date < b.date ? 1 : -1))
                          .map((e) => (
                            <ExpenseLine key={e.id} x={e} showDate onPay={() => setPaying(e)} />
                          ))}
                      </div>
                    </details>
                  ))}

                  <div className="flex items-center justify-between rounded-2xl bg-orange/10 px-4 py-3">
                    <span className="font-display text-sm font-bold text-ink">Total</span>
                    <span className="stat-figure font-display text-lg font-bold text-orange">{money(grandTotal)}</span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {paying && (
        <PayExpenseModal
          expense={paying}
          onClose={() => setPaying(null)}
          onDone={() => {
            fetchReport()
            onMutate?.()
          }}
        />
      )}
    </section>
  )
}
