'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/lib/api'
import DailyOrdersPanel from '@/components/admin/DailyOrdersPanel'
import ExpensesPanel from '@/components/admin/ExpensesPanel'
import Skeleton from '@/components/ui/Skeleton'

interface Summary {
  today_received: number
  today_order_value: number
  today_orders: number
  today_expenses: number
  low_stock: string[]
}

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

// The daily screen: today's collection + log today's orders and expenses.
// All-time figures and reports live on their own screens.
export default function AdminDashboardPage() {
  const [s, setS] = useState<Summary | null>(null)

  const load = useCallback(async () => {
    const r = await api.get<Summary>('/api/admin/analytics/summary')
    setS(r.obj)
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount
    load()
  }, [load])

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-ink">Dashboard</h1>

      {(s?.low_stock?.length ?? 0) > 0 && (
        <Link
          href="/admin/inventory"
          className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-red/30 bg-red-soft/50 px-4 py-3 text-sm"
        >
          <span className="text-red">
            <b>Low stock:</b> {s!.low_stock.join(', ')}
          </span>
          <span className="shrink-0 text-xs font-bold uppercase tracking-wide text-red">Inventory →</span>
        </Link>
      )}

      <div className="mt-5 grid grid-cols-3 gap-3">
        {!s ? (
          Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20" />)
        ) : (
          <>
            <TodayTile label="Collected today" value={money(s.today_received)} tone="text-green-dark" />
            <TodayTile label="Orders today" value={money(s.today_order_value)} sub={`${s.today_orders} order${s.today_orders === 1 ? '' : 's'}`} tone="text-ink" />
            <TodayTile label="Expenses today" value={money(s.today_expenses)} tone="text-orange-dark" />
          </>
        )}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <DailyOrdersPanel onMutate={load} />
        <ExpensesPanel onMutate={load} />
      </div>
    </div>
  )
}

function TodayTile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone: string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-cream-deep bg-cream-soft p-3 sm:p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{label}</p>
      <p className={`mt-1 truncate font-display text-lg font-bold sm:text-2xl ${tone}`}>{value}</p>
      {sub && <p className="text-[11px] text-ink-soft">{sub}</p>}
    </div>
  )
}
