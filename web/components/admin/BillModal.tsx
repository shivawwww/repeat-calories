'use client'

import { useRef } from 'react'
import { formatIST } from '@/lib/datetime'
import { Order } from '@/types/models'
import { balanceOf, paidOf } from '@/lib/payments'

const statusLabel = (o: Order) => (o.payment_status === 'paid' ? 'Paid' : o.payment_status === 'partial' ? 'Partly paid' : 'Unpaid')

interface SingleProps {
  order: Order
  onClose: () => void
}

interface MultiProps {
  orders: Order[]
  customer: { name: string; mobile: string }
  onClose: () => void
}

type Props = SingleProps | MultiProps

const HTML_SHELL = (title: string, body: string) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${title}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:system-ui,sans-serif;background:#F5EFE7;display:flex;justify-content:center;padding:32px 16px}
  .bill{background:#fff;border-radius:16px;padding:32px;max-width:480px;width:100%;box-shadow:0 4px 24px rgba(0,0,0,.08)}
  .header{text-align:center;margin-bottom:24px}
  .logo{font-size:22px;font-weight:800;color:#E87722;letter-spacing:-.5px}
  .tagline{font-size:11px;color:#2D6A4F;letter-spacing:.5px;text-transform:uppercase;margin-top:2px}
  .divider{border:none;border-top:1px dashed #d9cfc4;margin:16px 0}
  .label{font-size:11px;color:#9b8d80;text-transform:uppercase;letter-spacing:.4px;margin-bottom:2px}
  .value{font-size:13px;color:#2a2219;font-weight:500}
  table{width:100%;border-collapse:collapse;font-size:13px}
  thead th{background:#F5EFE7;padding:6px 8px;font-size:11px;text-transform:uppercase;color:#9b8d80;text-align:left;font-weight:600}
  thead th:nth-child(2){text-align:center}
  thead th:nth-child(3),thead th:nth-child(4){text-align:right}
  .totals td{padding:4px 8px;font-size:13px}
  .total-row td{font-weight:700;font-size:15px;color:#2a2219;padding-top:8px}
  .status{display:inline-block;padding:4px 12px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.4px;text-transform:uppercase}
  .status-paid{background:#d1fae5;color:#065f46}
  .status-unpaid{background:#fef3c7;color:#92400e}
  .footer{font-size:11px;color:#9b8d80;text-align:center;margin-top:24px}
  .order-block{margin-bottom:12px}
  .order-date{font-size:11px;color:#9b8d80;margin-bottom:4px}
  @media print{body{background:#fff;padding:0}
    .bill{box-shadow:none;border-radius:0;max-width:100%}}
</style>
</head>
<body><div class="bill">${body}</div></body>
</html>`

function buildBillHtml(order: Order): string {
  const dateStr = formatIST(order.created_at, 'DD MMM YYYY, hh:mm A')
  const rows = order.items
    .map(
      (i) =>
        `<tr>
          <td style="padding:4px 8px;border-bottom:1px solid #e8dfd2">${i.name}</td>
          <td style="padding:4px 8px;border-bottom:1px solid #e8dfd2;text-align:center">${i.quantity}</td>
          <td style="padding:4px 8px;border-bottom:1px solid #e8dfd2;text-align:right">₹${i.price}</td>
          <td style="padding:4px 8px;border-bottom:1px solid #e8dfd2;text-align:right">₹${i.subtotal ?? i.price * i.quantity}</td>
        </tr>`,
    )
    .join('')
  const paid = order.payment_status === 'paid'
  const partial = order.payment_status === 'partial'

  const body = `
  <div class="header"><div class="logo">Repeat Calories</div><div class="tagline">Rep. Eat. Repeat.</div></div>
  <hr class="divider"/>
  <div style="display:flex;justify-content:space-between;gap:16px;margin-bottom:12px">
    <div><div class="label">Order</div><div class="value">${order.order_number}</div></div>
    <div style="text-align:right"><div class="label">Date</div><div class="value">${dateStr}</div></div>
  </div>
  <div style="margin-bottom:12px">
    <div class="label">Bill To</div>
    <div class="value">${order.user_snapshot.name}</div>
    <div style="font-size:12px;color:#9b8d80">${order.user_snapshot.mobile}</div>
    ${order.delivery_address.full_address ? `<div style="font-size:12px;color:#9b8d80;margin-top:2px">${order.delivery_address.full_address}${order.delivery_address.area ? ', ' + order.delivery_address.area : ''}${order.delivery_address.city ? ', ' + order.delivery_address.city : ''}</div>` : ''}
  </div>
  <hr class="divider"/>
  <table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <hr class="divider"/>
  <table class="totals"><tbody>
    <tr><td style="color:#9b8d80">Subtotal</td><td style="text-align:right">₹${order.subtotal}</td></tr>
    <tr><td style="color:#9b8d80">Delivery</td><td style="text-align:right">₹${order.delivery_charge}</td></tr>
    <tr class="total-row"><td>Total</td><td style="text-align:right">₹${order.total_amount}</td></tr>
    ${partial ? `<tr><td style="color:#9b8d80">Paid</td><td style="text-align:right">₹${paidOf(order)}</td></tr><tr class="total-row"><td>Balance due</td><td style="text-align:right">₹${balanceOf(order)}</td></tr>` : ''}
  </tbody></table>
  <hr class="divider"/>
  <div style="display:flex;align-items:center;justify-content:space-between">
    <div><div class="label">Payment</div><div class="value" style="text-transform:capitalize">${order.payment_method}</div></div>
    <span class="status ${paid ? 'status-paid' : 'status-unpaid'}">${statusLabel(order)}</span>
  </div>
  ${order.notes ? `<hr class="divider"/><div class="label">Notes</div><div style="font-size:12px;color:#2a2219;margin-top:2px">${order.notes}</div>` : ''}
  <div class="footer" style="margin-top:16px">Thank you for ordering! 🧡</div>`

  return HTML_SHELL(`Bill – ${order.order_number}`, body)
}

function buildConsolidatedBillHtml(orders: Order[], customer: { name: string; mobile: string }): string {
  const sorted = [...orders].sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
  const grandTotal = sorted.reduce((s, o) => s + o.total_amount, 0)
  const paidTotal = sorted.reduce((s, o) => s + paidOf(o), 0)
  const dueTotal = sorted.reduce((s, o) => s + balanceOf(o), 0)

  const orderBlocks = sorted
    .map((o) => {
      const rows = o.items
        .map(
          (i) =>
            `<tr>
              <td style="padding:4px 8px;border-bottom:1px solid #e8dfd2">${i.name}</td>
              <td style="padding:4px 8px;border-bottom:1px solid #e8dfd2;text-align:center">${i.quantity}</td>
              <td style="padding:4px 8px;border-bottom:1px solid #e8dfd2;text-align:right">₹${i.price}</td>
              <td style="padding:4px 8px;border-bottom:1px solid #e8dfd2;text-align:right">₹${i.subtotal ?? i.price * i.quantity}</td>
            </tr>`,
        )
        .join('')
      return `
      <div class="order-block">
        <div class="order-date">${formatIST(o.created_at, 'DD MMM YYYY')} · ${o.order_number}${o.meal_type ? ' · ' + o.meal_type : ''}</div>
        <table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table>
        <div style="text-align:right;font-size:12px;padding:4px 8px;color:#9b8d80">Subtotal ₹${o.subtotal} + Delivery ₹${o.delivery_charge} = <b style="color:#2a2219">₹${o.total_amount}</b></div>
      </div>`
    })
    .join('<hr class="divider"/>')

  const body = `
  <div class="header"><div class="logo">Repeat Calories</div><div class="tagline">Rep. Eat. Repeat.</div></div>
  <hr class="divider"/>
  <div style="display:flex;justify-content:space-between;gap:16px;margin-bottom:12px">
    <div>
      <div class="label">Bill To</div>
      <div class="value">${customer.name}</div>
      <div style="font-size:12px;color:#9b8d80">${customer.mobile}</div>
    </div>
    <div style="text-align:right">
      <div class="label">Orders</div>
      <div class="value">${sorted.length}</div>
    </div>
  </div>
  <hr class="divider"/>
  ${orderBlocks}
  <hr class="divider"/>
  <table class="totals"><tbody>
    ${paidTotal > 0 ? `<tr><td style="color:#9b8d80">Total</td><td style="text-align:right">₹${grandTotal.toLocaleString('en-IN')}</td></tr><tr><td style="color:#9b8d80">Paid</td><td style="text-align:right">₹${paidTotal.toLocaleString('en-IN')}</td></tr>` : ''}
    <tr class="total-row"><td>Balance Due</td><td style="text-align:right">₹${dueTotal.toLocaleString('en-IN')}</td></tr>
  </tbody></table>
  <hr class="divider"/>
  <div style="display:flex;align-items:center;justify-content:space-between">
    <div class="label">Payment Status</div>
    <span class="status ${dueTotal <= 0 ? 'status-paid' : 'status-unpaid'}">${dueTotal <= 0 ? 'Paid' : paidTotal > 0 ? 'Partly paid' : 'Unpaid'}</span>
  </div>
  <div class="footer" style="margin-top:16px">Thank you for ordering! 🧡</div>`

  return HTML_SHELL(`Bill – ${customer.name}`, body)
}

export default function BillModal(props: Props) {
  const { onClose } = props
  const isMulti = 'orders' in props
  const billRef = useRef<HTMLDivElement>(null)

  const customer = isMulti ? props.customer : { name: props.order.user_snapshot.name, mobile: props.order.user_snapshot.mobile }
  const ordersArr = isMulti ? props.orders : [props.order]
  const grandTotal = ordersArr.reduce((s, o) => s + o.total_amount, 0)
  const paidTotal = ordersArr.reduce((s, o) => s + paidOf(o), 0)
  const dueTotal = ordersArr.reduce((s, o) => s + balanceOf(o), 0)
  const previewStatus = dueTotal <= 0 ? 'Paid' : paidTotal > 0 ? 'Partly paid' : 'Unpaid'
  const sortedOrders = [...ordersArr].sort((a, b) => (a.created_at < b.created_at ? -1 : 1))

  function getHtml() {
    return isMulti
      ? buildConsolidatedBillHtml(props.orders, props.customer)
      : buildBillHtml(props.order)
  }

  function handlePrint() {
    const iframe = document.createElement('iframe')
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;border:none'
    document.body.appendChild(iframe)
    const doc = iframe.contentDocument ?? iframe.contentWindow?.document
    if (!doc) return
    doc.open()
    doc.write(getHtml())
    doc.close()
    iframe.contentWindow?.focus()
    setTimeout(() => {
      iframe.contentWindow?.print()
      setTimeout(() => document.body.removeChild(iframe), 1000)
    }, 400)
  }

  async function handleDownload() {
    const filename = isMulti ? `Bill-${props.customer.name}.pdf` : `Bill-${props.order.order_number}.pdf`

    const { default: html2canvas } = await import('html2canvas')
    const { jsPDF } = await import('jspdf')

    // Render the bill in a hidden iframe so all styles apply correctly
    const iframe = document.createElement('iframe')
    iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:512px;height:1px;border:none;visibility:hidden'
    document.body.appendChild(iframe)

    await new Promise<void>((resolve) => {
      iframe.onload = () => resolve()
      const doc = iframe.contentDocument ?? iframe.contentWindow?.document
      if (doc) { doc.open(); doc.write(getHtml()); doc.close() }
      else resolve()
    })

    try {
      const billEl = iframe.contentDocument?.querySelector('.bill') as HTMLElement | null
      if (!billEl) return
      iframe.style.height = billEl.scrollHeight + 'px'
      await new Promise((r) => setTimeout(r, 100))

      const canvas = await html2canvas(billEl, { scale: 2, useCORS: true, backgroundColor: '#ffffff' })
      const imgData = canvas.toDataURL('image/png')
      const pxW = 480
      const pxH = (canvas.height * pxW) / canvas.width
      const pdf = new jsPDF({ unit: 'px', format: [pxW, pxH] })
      pdf.addImage(imgData, 'PNG', 0, 0, pxW, pxH)
      pdf.save(filename)
    } finally {
      document.body.removeChild(iframe)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-sm rounded-3xl bg-cream-soft shadow-2xl overflow-hidden">
        {/* Modal header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-cream-deep">
          <h2 className="font-display text-base font-bold text-ink">Bill Preview</h2>
          <button onClick={onClose} className="text-ink-soft hover:text-ink text-xl leading-none">×</button>
        </div>

        {/* Bill content */}
        <div ref={billRef} className="px-5 py-4 max-h-[65vh] overflow-y-auto">
          {/* Brand header */}
          <div className="text-center mb-4">
            <p className="font-display text-lg font-extrabold text-orange">Repeat Calories</p>
            <p className="text-[10px] text-green font-semibold tracking-widest uppercase">Rep. Eat. Repeat.</p>
          </div>

          <hr className="border-dashed border-cream-deep my-3" />

          {/* Bill to + order count */}
          <div className="flex justify-between text-xs mb-3">
            <div>
              <p className="text-ink-soft uppercase tracking-wide text-[10px] mb-0.5">Bill To</p>
              <p className="font-semibold text-ink">{customer.name}</p>
              <p className="text-ink-soft">{customer.mobile}</p>
            </div>
            <div className="text-right">
              <p className="text-ink-soft uppercase tracking-wide text-[10px] mb-0.5">Orders</p>
              <p className="font-semibold text-ink">{ordersArr.length}</p>
            </div>
          </div>

          <hr className="border-dashed border-cream-deep my-3" />

          {/* Per-order blocks */}
          {sortedOrders.map((order, oi) => (
            <div key={order.id} className={oi > 0 ? 'mt-3 pt-3 border-t border-dashed border-cream-deep' : ''}>
              {isMulti && (
                <p className="text-[10px] text-ink-soft mb-1">
                  {formatIST(order.created_at, 'DD MMM YYYY')} · {order.order_number}
                  {order.meal_type ? ` · ${order.meal_type}` : ''}
                </p>
              )}
              {!isMulti && (
                <div className="flex justify-between text-xs mb-2">
                  <div>
                    <p className="text-ink-soft uppercase tracking-wide text-[10px]">Order</p>
                    <p className="font-semibold text-ink">{order.order_number}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-ink-soft uppercase tracking-wide text-[10px]">Date</p>
                    <p className="font-semibold text-ink">{formatIST(order.created_at, 'DD MMM YYYY, hh:mm A')}</p>
                  </div>
                </div>
              )}
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-cream-deep/50">
                    <th className="text-left py-1.5 px-2 text-ink-soft font-semibold uppercase text-[10px] tracking-wide rounded-l">Item</th>
                    <th className="py-1.5 px-2 text-ink-soft font-semibold uppercase text-[10px] tracking-wide text-center">Qty</th>
                    <th className="py-1.5 px-2 text-ink-soft font-semibold uppercase text-[10px] tracking-wide text-right">Rate</th>
                    <th className="py-1.5 px-2 text-ink-soft font-semibold uppercase text-[10px] tracking-wide text-right rounded-r">Amt</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item, idx) => (
                    <tr key={item.menu_item_id || idx} className="border-b border-cream-deep/50">
                      <td className="py-1.5 px-2 text-ink">{item.name}</td>
                      <td className="py-1.5 px-2 text-ink text-center">{item.quantity}</td>
                      <td className="py-1.5 px-2 text-ink text-right">₹{item.price}</td>
                      <td className="py-1.5 px-2 text-ink text-right font-medium">₹{item.subtotal ?? item.price * item.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {isMulti && (
                <p className="text-right text-[10px] text-ink-soft px-2 pt-1">
                  Subtotal ₹{order.subtotal} + Delivery ₹{order.delivery_charge} = <span className="font-semibold text-ink">₹{order.total_amount}</span>
                </p>
              )}
              {!isMulti && (
                <div className="space-y-1 text-xs mt-2">
                  <div className="flex justify-between text-ink-soft"><span>Subtotal</span><span>₹{order.subtotal}</span></div>
                  <div className="flex justify-between text-ink-soft"><span>Delivery</span><span>₹{order.delivery_charge}</span></div>
                </div>
              )}
            </div>
          ))}

          <hr className="border-dashed border-cream-deep my-3" />

          {/* Grand total */}
          <div className="flex justify-between font-bold text-sm text-ink">
            <span>Total</span>
            <span>₹{grandTotal.toLocaleString('en-IN')}</span>
          </div>
          {paidTotal > 0 && dueTotal > 0 && (
            <>
              <div className="mt-1 flex justify-between text-xs text-ink-soft">
                <span>Paid</span>
                <span>₹{paidTotal.toLocaleString('en-IN')}</span>
              </div>
              <div className="mt-1 flex justify-between text-sm font-bold text-ink">
                <span>Balance due</span>
                <span>₹{dueTotal.toLocaleString('en-IN')}</span>
              </div>
            </>
          )}

          <hr className="border-dashed border-cream-deep my-3" />

          {/* Payment status */}
          <div className="flex items-center justify-between">
            <p className="text-ink-soft uppercase tracking-wide text-[10px]">Payment Status</p>
            <span
              className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wide ${
                dueTotal <= 0 ? 'bg-green-soft text-green-dark' : 'bg-gold/15 text-gold'
              }`}
            >
              {previewStatus}
            </span>
          </div>

          <p className="text-center text-[10px] text-ink-soft mt-4">Thank you for ordering!</p>
        </div>

        {/* Action buttons */}
        <div className="flex gap-2 px-5 py-4 border-t border-cream-deep">
          <button
            onClick={handlePrint}
            className="flex-1 rounded-full bg-green py-2.5 text-sm font-semibold text-cream-soft hover:bg-green/90 transition-colors"
          >
            Print
          </button>
          <button
            onClick={handleDownload}
            className="flex-1 rounded-full border border-green py-2.5 text-sm font-semibold text-green hover:bg-green/10 transition-colors"
          >
            Download
          </button>
        </div>
      </div>
    </div>
  )
}
