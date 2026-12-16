'use client'

import { useState } from 'react'
import Badge from '@/components/ui/Badge'
import { api } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import { formatIST } from '@/lib/datetime'
import { Order } from '@/types/models'
import BillModal from '@/components/admin/BillModal'
import RecordPaymentModal, { PayPill } from '@/components/admin/RecordPaymentModal'
import { balanceOf } from '@/lib/payments'

function elapsed(createdAt: string): string {
  const diffMs = Date.now() - new Date(createdAt).getTime()
  const mins = Math.max(0, Math.floor(diffMs / 60000))
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`
  return `${Math.floor(hrs / 24)}d ago`
}

export default function OrderRow({ order, onChanged }: { order: Order; onChanged?: () => void }) {
  const { show } = useToast()
  const [payBusy, setPayBusy] = useState(false)
  const [showBill, setShowBill] = useState(false)
  const [paying, setPaying] = useState(false)
  const isManual = order.source === 'manual'
  const paid = order.payment_status === 'paid'

  async function togglePaid() {
    if (!paid) return setPaying(true)
    if (!confirm(`Mark ${order.order_number} unpaid? This removes its recorded payments.`)) return
    setPayBusy(true)
    try {
      await api.patch(`/api/admin/orders/${order.id}/payment`, { paid: false })
      show('Payment removed', 'success')
      onChanged?.()
    } catch {
      show('Could not update payment', 'error')
    } finally {
      setPayBusy(false)
    }
  }

  return (
    <div className="rounded-3xl border border-cream-deep bg-cream-soft p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-display text-sm font-bold text-ink">{order.order_number}</p>
            {order.meal_type && (
              <Badge tone="orange">
                {order.meal_type}
                {order.meal_variant === 'custom' ? ' · custom' : ''}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            {formatIST(order.created_at, 'DD MMM, hh:mm A')} · {elapsed(order.created_at)}
          </p>
        </div>
        <div className="text-right">
          <p className="font-semibold text-ink">{order.user_snapshot.name}</p>
          <p className="text-xs text-ink-soft">{order.user_snapshot.mobile}</p>
        </div>
      </div>

      {order.items.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft">
          {order.items.map((i, idx) => (
            <span key={i.menu_item_id || idx}>
              {i.name} ×{i.quantity}
            </span>
          ))}
        </div>
      )}

      {(order.delivery_address.full_address || order.delivery_address.area) && (
        <p className="mt-2 text-xs text-ink-soft">
          📍 {order.delivery_address.full_address}, {order.delivery_address.area}, {order.delivery_address.city} -{' '}
          {order.delivery_address.pincode}
        </p>
      )}

      <div className="mt-4 flex items-center gap-2 flex-wrap">
        <span className="stat-figure font-display text-lg font-bold text-ink">₹{order.total_amount}</span>
        {isManual ? (
          <button type="button" onClick={togglePaid} disabled={payBusy} className="disabled:opacity-50">
            {order.payment_status === 'pending' ? (
              <span className="rounded-full bg-gold/15 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-gold">Mark paid</span>
            ) : (
              <PayPill status={order.payment_status} balance={balanceOf(order)} />
            )}
          </button>
        ) : (
          <Badge tone={paid ? 'green' : 'gold'}>{paid ? 'paid' : order.payment_status}</Badge>
        )}
        <button
          type="button"
          onClick={() => setShowBill(true)}
          className="ml-auto rounded-full border border-orange/40 px-3 py-1 text-xs font-semibold text-orange hover:bg-orange/10 transition-colors"
        >
          Bill
        </button>
      </div>

      {showBill && <BillModal order={order} onClose={() => setShowBill(false)} />}
      {paying && (
        <RecordPaymentModal
          customer={{ user_id: order.user_id, name: order.user_snapshot.name }}
          balance={balanceOf(order)}
          orderIds={[order.id]}
          onClose={() => setPaying(false)}
          onDone={() => onChanged?.()}
        />
      )}
    </div>
  )
}
