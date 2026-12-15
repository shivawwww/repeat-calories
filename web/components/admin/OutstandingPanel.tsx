'use client'

import { useCallback, useState } from 'react'
import { api, withIds } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Button from '@/components/ui/Button'
import Modal from '@/components/ui/Modal'
import { IconChevronRight } from '@/components/ui/icons'
import { formatIST } from '@/lib/datetime'
import { Order } from '@/types/models'
import BillModal from '@/components/admin/BillModal'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

interface Group {
  key: string
  name: string
  mobile: string
  total: number
  orders: Order[]
  oldest: string
}

export default function OutstandingPanel({ total, onMutate }: { total: number; onMutate?: () => void }) {
  const { show } = useToast()
  const [open, setOpen] = useState(false)
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [viewing, setViewing] = useState<Group | null>(null)
  const [billGroup, setBillGroup] = useState<Group | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set())
  const [orderBusy, setOrderBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { obj } = await api.get<(Order & { _id: string })[]>('/api/admin/orders/getall?payment=owed')
      const orders = withIds(obj)
      const map = new Map<string, Group>()
      for (const o of orders) {
        const key = o.user_snapshot.mobile || o.user_id
        const g =
          map.get(key) ??
          { key, name: o.user_snapshot.name, mobile: o.user_snapshot.mobile, total: 0, orders: [], oldest: o.created_at }
        g.total += o.total_amount
        g.orders.push(o)
        if (o.created_at < g.oldest) g.oldest = o.created_at
        map.set(key, g)
      }
      setGroups([...map.values()].sort((a, b) => b.total - a.total))
    } finally {
      setLoading(false)
    }
  }, [])

  function toggle() {
    const next = !open
    setOpen(next)
    if (next && groups === null) load()
    if (!next) setSelected(new Set())
  }

  function toggleSelect(key: string) {
    setSelected((s) => {
      const next = new Set(s)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }

  async function markSelectedPaid() {
    if (!groups || selected.size === 0) return
    setBulkBusy(true)
    try {
      const toMark = groups.filter((g) => selected.has(g.key))
      for (const g of toMark) {
        for (const o of g.orders) {
          await api.patch(`/api/admin/orders/${o.id}/payment`, { paid: true })
        }
      }
      const total = toMark.reduce((s, g) => s + g.total, 0)
      show(`${toMark.length} customer${toMark.length > 1 ? 's' : ''} marked paid (${money(total)})`, 'success')
      setSelected(new Set())
      load()
      onMutate?.()
    } catch {
      show('Could not update payments', 'error')
    } finally {
      setBulkBusy(false)
    }
  }

  async function markPaid(g: Group) {
    setBusyKey(g.key)
    try {
      for (const o of g.orders) {
        await api.patch(`/api/admin/orders/${o.id}/payment`, { paid: true })
      }
      show(`${g.name} marked paid (${money(g.total)})`, 'success')
      setViewing(null)
      load()
      onMutate?.()
    } catch {
      show('Could not update', 'error')
    } finally {
      setBusyKey(null)
    }
  }

  const viewingOrders = viewing
    ? [...viewing.orders].sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
    : []

  function toggleOrderSelect(id: string) {
    setSelectedOrders((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  }

  async function markSelectedOrdersPaid() {
    if (!viewing || selectedOrders.size === 0) return
    setOrderBusy(true)
    try {
      for (const id of selectedOrders) {
        await api.patch(`/api/admin/orders/${id}/payment`, { paid: true })
      }
      const paidTotal = viewingOrders.filter((o) => selectedOrders.has(o.id)).reduce((s, o) => s + o.total_amount, 0)
      show(`${selectedOrders.size} order${selectedOrders.size > 1 ? 's' : ''} marked paid (${money(paidTotal)})`, 'success')
      setSelectedOrders(new Set())
      setViewing(null)
      load()
      onMutate?.()
    } catch {
      show('Could not update', 'error')
    } finally {
      setOrderBusy(false)
    }
  }

  return (
    <section className="rounded-3xl border border-cream-deep bg-cream-soft p-6">
      <button type="button" onClick={toggle} className="flex w-full items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-ink">Outstanding Payments</h2>
        <div className="flex items-center gap-2">
          <span className="stat-figure font-display text-lg font-bold text-gold">{money(total)}</span>
          <IconChevronRight className={`h-5 w-5 text-ink-soft transition-transform ${open ? 'rotate-90' : ''}`} />
        </div>
      </button>

      {open && (
        <div className="mt-4">
          {loading || groups === null ? (
            <Skeleton className="h-24" />
          ) : groups.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-soft">Everyone is paid up.</p>
          ) : (
            <>
              {selected.size > 0 && (
                <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl bg-green/10 px-4 py-2.5">
                  <p className="text-sm font-semibold text-green">{selected.size} selected</p>
                  <Button size="sm" loading={bulkBusy} onClick={markSelectedPaid}>
                    Mark selected paid
                  </Button>
                </div>
              )}
              <div className="flex flex-col divide-y divide-cream-deep">
                {groups.map((g) => (
                  <div key={g.key} className="flex items-center gap-3 py-3">
                    <input
                      type="checkbox"
                      checked={selected.has(g.key)}
                      onChange={() => toggleSelect(g.key)}
                      className="h-4 w-4 shrink-0 accent-green"
                    />
                    <button
                      type="button"
                      onClick={() => setViewing(g)}
                      className="flex flex-1 flex-wrap items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-ink">{g.name}</p>
                        <p className="text-xs text-ink-soft">
                          {g.mobile} · {g.orders.length} order{g.orders.length > 1 ? 's' : ''} · since {formatIST(g.oldest, 'DD MMM')}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="stat-figure font-semibold text-ink">{money(g.total)}</span>
                        <IconChevronRight className="h-4 w-4 text-ink-soft" />
                      </div>
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {billGroup && (
        <BillModal
          orders={billGroup.orders}
          customer={{ name: billGroup.name, mobile: billGroup.mobile }}
          onClose={() => setBillGroup(null)}
        />
      )}

      <Modal open={!!viewing} onClose={() => { setViewing(null); setSelectedOrders(new Set()) }} title={viewing ? `${viewing.name} — unpaid meals` : undefined}>
        {viewing && (
          <>
            <div className="flex flex-col divide-y divide-cream-deep">
              {viewingOrders.map((o) => (
                <div key={o.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={selectedOrders.has(o.id)}
                    onChange={() => toggleOrderSelect(o.id)}
                    className="h-4 w-4 shrink-0 accent-green"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium capitalize text-ink">
                      {formatIST(o.created_at, 'DD MMM YYYY')} · {o.meal_type ?? '—'}
                      {o.meal_variant === 'custom' ? ' · custom' : ''}
                      {(o.items[0]?.quantity ?? 1) > 1 ? ` ×${o.items[0].quantity}` : ''}
                    </p>
                    <p className="text-xs text-ink-soft">{o.order_number}</p>
                  </div>
                  <span className="stat-figure shrink-0 font-semibold text-ink">{money(o.total_amount)}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-cream-deep pt-4">
              <span className="text-sm text-ink-soft">
                Total <b className="stat-figure text-ink">{money(viewing.total)}</b>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const orders = selectedOrders.size > 0
                      ? viewingOrders.filter((o) => selectedOrders.has(o.id))
                      : viewingOrders
                    setBillGroup({ ...viewing, orders, total: orders.reduce((s, o) => s + o.total_amount, 0) })
                  }}
                  className="rounded-full border border-orange/40 px-3 py-1.5 text-xs font-semibold text-orange hover:bg-orange/10 transition-colors"
                >
                  {selectedOrders.size > 0 ? `Print ${selectedOrders.size} Bill` : 'Print Bill'}
                </button>
                {selectedOrders.size > 0 ? (
                  <Button size="sm" loading={orderBusy} onClick={markSelectedOrdersPaid}>
                    Mark {selectedOrders.size} paid
                  </Button>
                ) : (
                  <Button size="sm" loading={busyKey === viewing.key} onClick={() => markPaid(viewing)}>
                    Mark all paid
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </Modal>
    </section>
  )
}
