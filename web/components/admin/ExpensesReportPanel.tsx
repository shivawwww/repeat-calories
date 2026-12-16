'use client'

import { useState } from 'react'
import { api, withIds } from '@/lib/api'
import Skeleton from '@/components/ui/Skeleton'
import { formatIST, todayISTDate } from '@/lib/datetime'
import { Expense, ExpenseCategory } from '@/types/models'
import { IconChevronRight } from '@/components/ui/icons'
import { downloadCSV, downloadPDF, pdfMoney, Cell } from '@/lib/exportReport'
import { DownloadButtons } from '@/components/admin/OrdersReportPanel'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

function subDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() - n)
  return dt.toISOString().slice(0, 10)
}

function lastMonthRange(): { from: string; to: string } {
  const today = new Date()
  const y = today.getMonth() === 0 ? today.getFullYear() - 1 : today.getFullYear()
  const m = today.getMonth() === 0 ? 12 : today.getMonth()
  const lastDay = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 0)).getUTCDate()
  return {
    from: `${y}-${String(m).padStart(2, '0')}-01`,
    to: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
  }
}

type Preset = 'last10' | 'lastmonth' | 'custom'

const PRESET_LABELS: Record<Preset, string> = {
  last10: 'Last 10 days',
  lastmonth: 'Last month',
  custom: 'Custom range',
}

export default function ExpensesReportPanel() {
  const [open, setOpen] = useState(false)
  const [preset, setPreset] = useState<Preset>('last10')
  const [customFrom, setCustomFrom] = useState(() => subDays(todayISTDate(), 30))
  const [customTo, setCustomTo] = useState(() => todayISTDate())
  const [expenses, setExpenses] = useState<Expense[] | null>(null)
  const [loading, setLoading] = useState(false)
  // Range the shown data was loaded for (custom dates may be edited after "Show").
  const [loaded, setLoaded] = useState<{ from: string; to: string } | null>(null)
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null)
  const [error, setError] = useState('')

  function getRange(): { from: string; to: string } {
    const today = todayISTDate()
    if (preset === 'last10') return { from: subDays(today, 9), to: today }
    if (preset === 'lastmonth') return lastMonthRange()
    return { from: customFrom, to: customTo }
  }

  async function fetchReport() {
    const { from, to } = getRange()
    if (from > to) {
      setError('From date must be before To date')
      return
    }
    setError('')
    setLoading(true)
    try {
      const { obj } = await api.get<(Expense & { _id: string })[]>(
        `/api/admin/expenses/getall?from=${from}&to=${to}`
      )
      setExpenses(withIds(obj))
      setLoaded({ from, to })
    } catch {
      setError('Could not load expenses')
    } finally {
      setLoading(false)
    }
  }

  function handleToggle() {
    const next = !open
    setOpen(next)
    if (next && expenses === null) fetchReport()
  }

  const grandTotal = expenses?.reduce((s, e) => s + e.amount, 0) ?? 0

  // Group by category
  const byCategory = expenses
    ? Object.entries(
        expenses.reduce<Record<string, { total: number; items: Expense[] }>>((acc, e) => {
          if (!acc[e.category]) acc[e.category] = { total: 0, items: [] }
          acc[e.category].total += e.amount
          acc[e.category].items.push(e)
          return acc
        }, {})
      ).sort((a, b) => b[1].total - a[1].total)
    : []

  const from = loaded?.from ?? getRange().from
  const to = loaded?.to ?? getRange().to

  async function exportReport(kind: 'csv' | 'pdf') {
    if (!expenses || !loaded) return
    setExporting(kind)
    setError('')
    try {
      const label = `${formatIST(loaded.from, 'DD MMM YYYY')} — ${formatIST(loaded.to, 'DD MMM YYYY')}`
      const fileRange = loaded.from === loaded.to ? loaded.from : `${loaded.from}_to_${loaded.to}`
      const sorted = [...expenses].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      const cap = (c: string) => c.charAt(0).toUpperCase() + c.slice(1)

      if (kind === 'csv') {
        const rows: Cell[][] = [
          ['Expenses Report', label],
          [],
          ['Category', 'Total'],
          ...byCategory.map(([c, { total }]) => [cap(c), total]),
          ['Total', grandTotal],
          [],
          ['Date', 'Category', 'Description', 'Amount', 'Notes'],
          ...sorted.map((e) => [formatIST(e.date, 'DD-MM-YYYY'), cap(e.category), e.description, e.amount, e.notes ?? '']),
          ['', '', 'Total', grandTotal, ''],
        ]
        await downloadCSV(`expenses-${fileRange}.csv`, rows)
      } else {
        await downloadPDF(
          `expenses-${fileRange}.pdf`,
          'Expenses Report',
          `${label}  ·  Generated ${formatIST(new Date(), 'DD MMM YYYY, hh:mm A')}`,
          [
            ['Total Expenses', pdfMoney(grandTotal)],
            ['Entries', String(expenses.length)],
            ['Categories', String(byCategory.length)],
          ],
          [
            {
              heading: 'By category',
              columns: ['Category', 'Entries', 'Total'],
              right: [1, 2],
              totalRow: true,
              rows: [
                ...byCategory.map(([c, { total, items }]) => [cap(c), items.length, pdfMoney(total)]),
                ['Total', expenses.length, pdfMoney(grandTotal)],
              ],
            },
            {
              heading: 'All expenses',
              columns: ['Date', 'Category', 'Description', 'Amount'],
              widths: [1, 1.2, 3, 1],
              right: [3],
              totalRow: true,
              rows: [
                ...sorted.map((e) => [formatIST(e.date, 'DD MMM YYYY'), cap(e.category), e.description, pdfMoney(e.amount)]),
                ['Total', '', '', pdfMoney(grandTotal)],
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

  return (
    <section className="rounded-3xl border border-cream-deep bg-cream-soft p-6">
      <button type="button" onClick={handleToggle} className="flex w-full items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-ink">Expenses Report</h2>
        <div className="flex items-center gap-2">
          {expenses !== null && (
            <span className="stat-figure font-display text-lg font-bold text-orange">{money(grandTotal)}</span>
          )}
          <IconChevronRight className={`h-5 w-5 text-ink-soft transition-transform ${open ? 'rotate-90' : ''}`} />
        </div>
      </button>

      {open && (
        <div className="mt-4">
          {/* Preset selector */}
          <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(Object.keys(PRESET_LABELS) as Preset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => { setPreset(p); setExpenses(null); setLoaded(null) }}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  preset === p ? 'bg-green text-cream-soft' : 'bg-cream-deep/50 text-ink-soft hover:bg-cream-deep'
                }`}
              >
                {PRESET_LABELS[p]}
              </button>
            ))}
          </div>
          <DownloadButtons
            disabled={!expenses || loading || expenses.length === 0}
            exporting={exporting}
            onExport={exportReport}
          />
          </div>

          {preset === 'custom' && (
            <div className="mt-3 grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
              <div>
                <p className="mb-1 text-xs text-ink-soft">From</p>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => { setCustomFrom(e.target.value); setExpenses(null) }}
                  className="w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-green"
                />
              </div>
              <div>
                <p className="mb-1 text-xs text-ink-soft">To</p>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => { setCustomTo(e.target.value); setExpenses(null) }}
                  className="w-full rounded-xl border-2 border-cream-deep bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-green"
                />
              </div>
              <button
                type="button"
                onClick={fetchReport}
                className="col-span-2 rounded-full bg-green px-4 py-1.5 text-sm font-semibold text-cream-soft hover:bg-green/90 transition-colors"
              >
                Show
              </button>
            </div>
          )}

          {preset !== 'custom' && expenses === null && (
            <button
              type="button"
              onClick={fetchReport}
              className="mt-3 rounded-full bg-green px-4 py-1.5 text-sm font-semibold text-cream-soft hover:bg-green/90 transition-colors"
            >
              Show
            </button>
          )}

          {error && <p className="mt-3 text-sm text-red">{error}</p>}

          {loading && <Skeleton className="mt-4 h-32" />}

          {!loading && expenses !== null && (
            <>
              <p className="mt-3 text-xs text-ink-soft">
                <span className="mr-1 inline-block rounded-full bg-green-soft px-2.5 py-0.5 font-bold text-green-dark">
                  {formatIST(from, 'DD MMM YYYY')} — {formatIST(to, 'DD MMM YYYY')}
                </span>{' '}
                {expenses.length} entries
              </p>

              {expenses.length === 0 ? (
                <p className="mt-4 py-6 text-center text-sm text-ink-soft">No expenses in this period.</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {/* Category breakdown */}
                  {byCategory.map(([cat, { total, items }]) => (
                    <details key={cat} className="rounded-2xl border border-cream-deep bg-white/60">
                      <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm">
                        <span className="font-semibold capitalize text-ink">{cat}</span>
                        <span className="stat-figure font-semibold text-orange">{money(total)}</span>
                      </summary>
                      <div className="border-t border-cream-deep px-4 pb-3">
                        {items
                          .sort((a, b) => (a.date < b.date ? 1 : -1))
                          .map((e) => (
                            <div key={e.id} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                              <div className="min-w-0">
                                <span className="text-ink-soft">{formatIST(e.date, 'DD MMM')}</span>
                                <span className="ml-2 text-ink">{e.description}</span>
                              </div>
                              <span className="shrink-0 font-medium text-ink">{money(e.amount)}</span>
                            </div>
                          ))}
                      </div>
                    </details>
                  ))}

                  {/* Grand total */}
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
    </section>
  )
}
