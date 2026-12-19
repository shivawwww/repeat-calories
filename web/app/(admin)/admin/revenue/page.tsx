'use client'

import { useState } from 'react'
import { api } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Button from '@/components/ui/Button'
import OrdersReportPanel from '@/components/admin/OrdersReportPanel'
import AllTimeCards from '@/components/admin/AllTimeCards'

export default function OrdersRevenuePage() {
  const { show } = useToast()
  const [wiping, setWiping] = useState(false)

  async function resetAll() {
    if (prompt('This deletes ALL orders, expenses and customers. Type DELETE to confirm.') !== 'DELETE') return
    setWiping(true)
    try {
      const { obj } = await api.post<Record<string, number>>('/api/admin/reset', { confirm: 'DELETE EVERYTHING' })
      show(`Wiped: ${obj.orders} orders, ${obj.expenses} expenses, ${obj.walkin_customers} customers`, 'success')
      window.location.reload()
    } catch {
      show('Reset failed', 'error')
    } finally {
      setWiping(false)
    }
  }

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-ink">Orders &amp; Revenue</h1>
      <p className="mt-1 text-sm text-ink-soft">Orders, meals, order value, collected and outstanding for any period, with downloads.</p>
      <div className="mt-5">
        <AllTimeCards kind="revenue" />
      </div>
      <div className="mt-6">
        <OrdersReportPanel />
      </div>

      <div className="mt-10 rounded-3xl border border-red/30 bg-red-soft/40 p-5">
        <p className="text-sm font-semibold text-red">Danger zone</p>
        <p className="mt-1 text-xs text-ink-soft">
          Permanently deletes every order, expense, stock entry and walk-in customer. Your login, the menu and recipes are kept.
        </p>
        <Button variant="danger" size="sm" className="mt-3" loading={wiping} onClick={resetAll}>
          Reset all data
        </Button>
      </div>
    </div>
  )
}
