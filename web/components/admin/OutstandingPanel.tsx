'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api, withIds } from '@/lib/api'
import { useToast } from '@/components/ui/Toast'
import Skeleton from '@/components/ui/Skeleton'
import Button from '@/components/ui/Button'
import Modal from '@/components/ui/Modal'
import { IconChevronRight } from '@/components/ui/icons'
import { formatIST, todayISTDate } from '@/lib/datetime'
import { AGE_BUCKETS, AgeBucketKey, AgeingTotals, ageDays, balanceOf, paidOf, reminderText, waLink } from '@/lib/payments'
import { Order } from '@/types/models'
import BillModal from '@/components/admin/BillModal'
import RecordPaymentModal, { MethodPicker, PayMethod } from '@/components/admin/RecordPaymentModal'

const money = (n: number) => `₹${n.toLocaleString('en-IN')}`

interface CustomerDue {
  user_id: string
  name: string
  mobile: string
  last_reminder_at: string | null
  due: number
  ageing: AgeingTotals
  oldest_due?: string
  unpaid_orders: number
  meals: number
  orders: Order[]
}

interface Collections {
  total: number
  ageing: AgeingTotals
  customers: CustomerDue[]
}

const BUCKET_TONE: Record<AgeBucketKey, string> = {
  d0_3: 'bg-green-soft text-green-dark',
  d4_7: 'bg-gold/15 text-gold',
  d8_15: 'bg-orange-soft text-orange-dark',
  d15p: 'bg-red-soft text-red',
}
const BUCKET_BAR: Record<AgeBucketKey, string> = {
  d0_3: 'bg-green',
  d4_7: 'bg-gold',
  d8_15: 'bg-orange',
  d15p: 'bg-red',
}

function oldestBucket(c: CustomerDue): AgeBucketKey {
  return [...AGE_BUCKETS].reverse().find((b) => c.ageing[b.key] > 0)?.key ?? 'd0_3'
}

// Opens WhatsApp with a prefilled reminder and notes the time on the customer.
export async function sendReminder(c: { user_id: string; name: string; mobile: string; due: number; meals: number; orders: Order[] }) {
  const dates = c.orders.map((o) => o.created_at).sort()
  const link = waLink(
    c.mobile,
    reminderText({
      name: c.name,
      balance: c.due,
      meals: c.meals,
      from: formatIST(dates[0], 'DD MMM'),
      to: formatIST(dates[dates.length - 1], 'DD MMM'),
    })
  )
  if (!link) return false
  window.open(link, '_blank', 'noopener')
  await api.post(`/api/admin/customers/${c.user_id}/reminder`, {}).catch(() => {})
  return true
}

export default function OutstandingPanel({
  total = 0,
  onMutate,
  defaultOpen = false,
}: {
  total?: number
  onMutate?: () => void
  defaultOpen?: boolean
}) {
  const { show } = useToast()
  const [open, setOpen] = useState(defaultOpen)
  const [data, setData] = useState<Collections | null>(null)
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [viewing, setViewing] = useState<CustomerDue | null>(null)
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set())
  const [billFor, setBillFor] = useState<{ c: CustomerDue; orders: Order[] } | null>(null)
  const [paying, setPaying] = useState<{ c: CustomerDue; balance: number; orderIds?: string[] } | null>(null)
  const [bulkPay, setBulkPay] = useState(false)
  const [bulkMethod, setBulkMethod] = useState<PayMethod>('upi')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [reminding, setReminding] = useState(false)
  const [sentNow, setSentNow] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { obj } = await api.get<Collections>('/api/admin/collections')
      setData({ ...obj, customers: obj.customers.map((c) => ({ ...c, orders: withIds(c.orders as (Order & { _id: string })[]) })) })
    } finally {
      setLoading(false)
    }
  }, [])

  function refresh() {
    setSelected(new Set())
    setSelectedOrders(new Set())
    setViewing(null)
    load()
    onMutate?.()
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- open-by-default pages load on mount
    if (defaultOpen) load()
  }, [defaultOpen, load])

  function toggle() {
    const next = !open
    setOpen(next)
    if (next && data === null) load()
    if (!next) setSelected(new Set())
  }

  const toggleIn = (set: Set<string>, id: string) => {
    const n = new Set(set)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    return n
  }

  const customers = data?.customers ?? []
  const selectedCustomers = customers.filter((c) => selected.has(c.user_id))
  const selectedTotal = selectedCustomers.reduce((s, c) => s + c.due, 0)
  const allSelected = customers.length > 0 && selected.size === customers.length

  async function payAllSelected() {
    setBulkBusy(true)
    try {
      const today = todayISTDate()
      for (const c of selectedCustomers) {
        await api.post('/api/admin/payments/record', {
          user_id: c.user_id,
          amount: c.due,
          method: bulkMethod,
          date: today,
          order_ids: c.orders.map((o) => o.id),
        })
      }
      show(`${selectedCustomers.length} customer${selectedCustomers.length > 1 ? 's' : ''} marked paid (${money(selectedTotal)})`, 'success')
      setBulkPay(false)
      refresh()
    } catch {
      show('Some payments could not be recorded', 'error')
      load()
    } finally {
      setBulkBusy(false)
    }
  }

  const today = todayISTDate()
  const viewingOrders = viewing ? [...viewing.orders].sort((a, b) => (a.created_at < b.created_at ? -1 : 1)) : []
  const chosenOrders = selectedOrders.size > 0 ? viewingOrders.filter((o) => selectedOrders.has(o.id)) : viewingOrders
  const chosenBalance = Math.round(chosenOrders.reduce((s, o) => s + balanceOf(o), 0) * 100) / 100

  return (
    <section className="rounded-3xl border border-cream-deep bg-cream-soft p-5 sm:p-6">
      <button type="button" onClick={toggle} className="flex w-full items-center justify-between gap-3">
        <div className="text-left">
          <h2 className="font-display text-lg font-semibold text-ink">Collections</h2>
          <p className="text-xs text-ink-soft">Outstanding payments · as of today</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="stat-figure font-display text-lg font-bold text-gold">{money(data?.total ?? total)}</span>
          <IconChevronRight className={`h-5 w-5 text-ink-soft transition-transform ${open ? 'rotate-90' : ''}`} />
        </div>
      </button>

      {open && (
        <div className="mt-4">
          {loading && !data ? (
            <Skeleton className="h-24" />
          ) : !data || customers.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-soft">Everyone is paid up. 🎉</p>
          ) : (
            <>
              {/* Ageing */}
              <div className="flex h-2.5 overflow-hidden rounded-full bg-cream-deep/60">
                {AGE_BUCKETS.map((b) =>
                  data.ageing[b.key] > 0 ? (
                    <div key={b.key} className={BUCKET_BAR[b.key]} style={{ width: `${(data.ageing[b.key] / data.total) * 100}%` }} />
                  ) : null
                )}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {AGE_BUCKETS.map((b) => (
                  <div key={b.key} className="rounded-2xl border border-cream-deep bg-white/60 px-3 py-2">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                      <span className={`h-2 w-2 rounded-full ${BUCKET_BAR[b.key]}`} />
                      {b.label}
                    </p>
                    <p className="stat-figure mt-0.5 font-display text-base font-bold text-ink">{money(data.ageing[b.key])}</p>
                  </div>
                ))}
              </div>

              {/* Bulk bar */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cream-deep/40 px-3 py-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-ink">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(customers.map((c) => c.user_id)))}
                    className="h-4 w-4 accent-green"
                  />
                  {selected.size > 0 ? `${selected.size} selected · ${money(selectedTotal)}` : `Select all (${customers.length})`}
                </label>
                {selected.size > 0 && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => { setSentNow(new Set()); setReminding(true) }}
                      className="rounded-full border-2 border-green px-3 py-1 text-xs font-semibold text-green hover:bg-green hover:text-cream-soft"
                    >
                      WhatsApp reminders
                    </button>
                    <Button size="sm" onClick={() => setBulkPay(true)}>
                      Mark paid
                    </Button>
                  </div>
                )}
              </div>

              <div className="mt-2 flex flex-col divide-y divide-cream-deep">
                {customers.map((c) => {
                  const days = c.oldest_due ? ageDays(c.oldest_due, today) : 0
                  const bucket = oldestBucket(c)
                  return (
                    <div key={c.user_id} className="flex items-center gap-3 py-3">
                      <input
                        type="checkbox"
                        checked={selected.has(c.user_id)}
                        onChange={() => setSelected((s) => toggleIn(s, c.user_id))}
                        className="h-4 w-4 shrink-0 accent-green"
                      />
                      <button
                        type="button"
                        onClick={() => { setSelectedOrders(new Set()); setViewing(c) }}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">{c.name}</p>
                          <p className="text-xs text-ink-soft">
                            {c.unpaid_orders} order{c.unpaid_orders > 1 ? 's' : ''} · since {c.oldest_due ? formatIST(c.oldest_due, 'DD MMM') : '—'}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${BUCKET_TONE[bucket]}`}>
                              {days === 0 ? 'Today' : `${days} day${days > 1 ? 's' : ''} old`}
                            </span>
                            {c.last_reminder_at && (
                              <span className="rounded-full bg-cream-deep/60 px-2 py-0.5 text-[10px] font-semibold text-ink-soft">
                                Reminded {formatIST(c.last_reminder_at, 'DD MMM')}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="stat-figure font-semibold text-ink">{money(c.due)}</span>
                          <IconChevronRight className="h-4 w-4 text-ink-soft" />
                        </div>
                      </button>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Customer drill-down */}
      <Modal
        open={!!viewing}
        onClose={() => { setViewing(null); setSelectedOrders(new Set()) }}
        title={viewing ? viewing.name : undefined}
      >
        {viewing && (
          <>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-ink-soft">{viewing.mobile}</span>
              <Link href={`/admin/customers/${viewing.user_id}`} className="text-xs font-bold uppercase tracking-wide text-green hover:underline">
                Full statement →
              </Link>
            </div>
            <div className="mt-3 flex flex-col divide-y divide-cream-deep">
              {viewingOrders.map((o) => (
                <label key={o.id} className="flex cursor-pointer items-center gap-3 py-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={selectedOrders.has(o.id)}
                    onChange={() => setSelectedOrders((s) => toggleIn(s, o.id))}
                    className="h-4 w-4 shrink-0 accent-green"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium capitalize text-ink">
                      {formatIST(o.created_at, 'DD MMM')} · {o.meal_type ?? '—'}
                      {o.meal_variant === 'custom' ? ' · custom' : ''}
                      {(o.items[0]?.quantity ?? 1) > 1 ? ` ×${o.items[0].quantity}` : ''}
                    </p>
                    <p className="text-xs text-ink-soft">
                      {o.order_number}
                      {paidOf(o) > 0 ? ` · ${money(paidOf(o))} of ${money(o.total_amount)} paid` : ''}
                    </p>
                  </div>
                  <span className="stat-figure shrink-0 font-semibold text-ink">{money(balanceOf(o))}</span>
                </label>
              ))}
            </div>
            <div className="mt-4 border-t border-cream-deep pt-4">
              <p className="text-sm text-ink-soft">
                {selectedOrders.size > 0 ? `${selectedOrders.size} selected` : 'Total due'}{' '}
                <b className="stat-figure text-ink">{money(chosenBalance)}</b>
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setPaying({ c: viewing, balance: chosenBalance, orderIds: chosenOrders.map((o) => o.id) })}>
                  Record payment
                </Button>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await sendReminder(viewing)
                    if (!ok) show('No valid mobile number for WhatsApp', 'error')
                    else load()
                  }}
                  className="rounded-full border-2 border-green px-3 py-1.5 text-xs font-semibold text-green hover:bg-green hover:text-cream-soft"
                >
                  WhatsApp reminder
                </button>
                <button
                  type="button"
                  onClick={() => setBillFor({ c: viewing, orders: chosenOrders })}
                  className="rounded-full border border-orange/40 px-3 py-1.5 text-xs font-semibold text-orange transition-colors hover:bg-orange/10"
                >
                  {selectedOrders.size > 0 ? `Bill (${selectedOrders.size})` : 'Bill'}
                </button>
              </div>
            </div>
          </>
        )}
      </Modal>

      {paying && (
        <RecordPaymentModal
          customer={{ user_id: paying.c.user_id, name: paying.c.name }}
          balance={paying.balance}
          orderIds={paying.orderIds}
          onClose={() => setPaying(null)}
          onDone={refresh}
        />
      )}

      {billFor && (
        <BillModal orders={billFor.orders} customer={{ name: billFor.c.name, mobile: billFor.c.mobile }} onClose={() => setBillFor(null)} />
      )}

      {/* Bulk: mark selected customers fully paid */}
      <Modal open={bulkPay} onClose={() => setBulkPay(false)} title="Mark selected as paid">
        <p className="text-sm text-ink-soft">
          Records full payment for <b className="text-ink">{selectedCustomers.length}</b> customer{selectedCustomers.length > 1 ? 's' : ''}, received today:{' '}
          <b className="stat-figure text-ink">{money(selectedTotal)}</b>
        </p>
        <p className="mb-1 mt-4 text-xs font-semibold text-ink-soft">Method</p>
        <MethodPicker value={bulkMethod} onChange={setBulkMethod} />
        <Button full className="mt-5" loading={bulkBusy} onClick={payAllSelected}>
          Record {money(selectedTotal)}
        </Button>
      </Modal>

      {/* Bulk: WhatsApp reminders, one tap each (browsers only allow one WhatsApp window per tap) */}
      <Modal open={reminding} onClose={() => { setReminding(false); if (sentNow.size) load() }} title="WhatsApp reminders">
        <p className="text-xs text-ink-soft">Tap Send for each customer. WhatsApp opens with the message ready; press send there.</p>
        <div className="mt-3 flex flex-col divide-y divide-cream-deep">
          {selectedCustomers.map((c) => {
            const hasNumber = !!waLink(c.mobile, '')
            const sent = sentNow.has(c.user_id)
            return (
              <div key={c.user_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink">{c.name}</p>
                  <p className="text-xs text-ink-soft">{money(c.due)} due</p>
                </div>
                {hasNumber ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await sendReminder(c)
                      setSentNow((s) => new Set(s).add(c.user_id))
                    }}
                    className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      sent ? 'bg-green-soft text-green-dark' : 'bg-green text-cream-soft hover:bg-green/90'
                    }`}
                  >
                    {sent ? 'Opened ✓' : 'Send'}
                  </button>
                ) : (
                  <span className="shrink-0 text-xs text-red">No valid mobile</span>
                )}
              </div>
            )
          })}
        </div>
        <p className="mt-3 text-xs text-ink-soft">
          {sentNow.size} of {selectedCustomers.length} opened
        </p>
      </Modal>
    </section>
  )
}
