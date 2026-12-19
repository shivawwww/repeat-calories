'use client'

import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import StatCard from '@/components/admin/StatCard'
import Skeleton from '@/components/ui/Skeleton'

interface Summary {
  order_value: number
  total_revenue: number
  total_unpaid: number
  total_expenses: number
  paid_expenses: number
  supplier_dues: number
  net: number
  total_orders: number
}
const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

// All-time headline figures, shown on the screen they belong to.
export default function AllTimeCards({ kind }: { kind: 'revenue' | 'expenses' }) {
  const [s, setS] = useState<Summary | null>(null)
  useEffect(() => {
    api.get<Summary>('/api/admin/analytics/summary').then((r) => setS(r.obj)).catch(() => {})
  }, [])

  const cards =
    kind === 'revenue'
      ? s && [
          <StatCard key="ov" label="Order Value" value={money(s.order_value)} icon="🧮" tone="orange" />,
          <StatCard key="co" label="Collected" value={money(s.total_revenue)} icon="💰" tone="green" />,
          <StatCard key="ou" label="Outstanding" value={money(s.total_unpaid)} icon="⏳" tone="gold" />,
          <StatCard key="cs" label="Cash Surplus" value={money(s.net)} icon="📈" tone={s.net >= 0 ? 'green' : 'orange'} />,
        ]
      : s && [
          <StatCard key="re" label="Recorded Expenses" value={money(s.total_expenses)} icon="🧾" tone="orange" />,
          <StatCard key="pe" label="Paid" value={money(s.paid_expenses)} icon="✅" tone="green" />,
          <StatCard key="sd" label="Supplier Dues" value={money(s.supplier_dues)} icon="🚚" tone="gold" />,
        ]

  return (
    <div>
      <span className="rounded-full bg-green-soft px-2.5 py-0.5 text-xs font-bold text-green-dark">All time</span>
      <div className={`mt-2 grid grid-cols-2 gap-3 ${kind === 'revenue' ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {cards ?? Array.from({ length: kind === 'revenue' ? 4 : 3 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
      </div>
      {s && kind === 'revenue' && (
        <p className="mt-2 text-xs text-ink-soft">
          {s.total_orders} orders in total. <b>Cash Surplus</b> = Collected − Paid Expenses ({money(s.paid_expenses)}); not profit — it
          ignores unrecorded costs and ingredients still in stock.
        </p>
      )}
    </div>
  )
}
