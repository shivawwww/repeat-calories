'use client'

import { useRef } from 'react'
import { formatIST } from '@/lib/datetime'
import { Order } from '@/types/models'

interface Props {
  order: Order
  onClose: () => void
}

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

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Bill – ${order.order_number}</title>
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
  @media print{body{background:#fff;padding:0}
    .bill{box-shadow:none;border-radius:0;max-width:100%}}
</style>
</head>
<body>
<div class="bill">
  <div class="header">
    <div class="logo">Repeat Calories</div>
    <div class="tagline">Rep. Eat. Repeat.</div>
  </div>
  <hr class="divider"/>
  <div style="display:flex;justify-content:space-between;gap:16px;margin-bottom:12px">
    <div>
      <div class="label">Order</div>
      <div class="value">${order.order_number}</div>
    </div>
    <div style="text-align:right">
      <div class="label">Date</div>
      <div class="value">${dateStr}</div>
    </div>
  </div>
  <div style="margin-bottom:12px">
    <div class="label">Bill To</div>
    <div class="value">${order.user_snapshot.name}</div>
    <div style="font-size:12px;color:#9b8d80">${order.user_snapshot.mobile}</div>
    ${order.delivery_address.full_address ? `<div style="font-size:12px;color:#9b8d80;margin-top:2px">${order.delivery_address.full_address}${order.delivery_address.area ? ', ' + order.delivery_address.area : ''}${order.delivery_address.city ? ', ' + order.delivery_address.city : ''}</div>` : ''}
  </div>
  <hr class="divider"/>
  <table>
    <thead><tr>
      <th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <hr class="divider"/>
  <table class="totals">
    <tbody>
      <tr><td style="color:#9b8d80">Subtotal</td><td style="text-align:right">₹${order.subtotal}</td></tr>
      <tr><td style="color:#9b8d80">Delivery</td><td style="text-align:right">₹${order.delivery_charge}</td></tr>
      <tr class="total-row"><td>Total</td><td style="text-align:right">₹${order.total_amount}</td></tr>
    </tbody>
  </table>
  <hr class="divider"/>
  <div style="display:flex;align-items:center;justify-content:space-between">
    <div>
      <div class="label">Payment</div>
      <div class="value" style="text-transform:capitalize">${order.payment_method}</div>
    </div>
    <span class="status ${paid ? 'status-paid' : 'status-unpaid'}">${paid ? 'Paid' : 'Unpaid'}</span>
  </div>
  ${order.notes ? `<hr class="divider"/><div class="label">Notes</div><div style="font-size:12px;color:#2a2219;margin-top:2px">${order.notes}</div>` : ''}
  <div class="footer" style="margin-top:16px">Thank you for ordering! 🧡</div>
</div>
</body>
</html>`
}

export default function BillModal({ order, onClose }: Props) {
  const billRef = useRef<HTMLDivElement>(null)

  function handlePrint() {
    const html = buildBillHtml(order)
    const win = window.open('', '_blank', 'width=600,height=800')
    if (!win) return
    win.document.write(html)
    win.document.close()
    win.focus()
    setTimeout(() => win.print(), 400)
  }

  function handleDownload() {
    const html = buildBillHtml(order)
    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `Bill-${order.order_number}.html`
    a.click()
    URL.revokeObjectURL(url)
  }

  const dateStr = formatIST(order.created_at, 'DD MMM YYYY, hh:mm A')
  const paid = order.payment_status === 'paid'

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

          {/* Order meta */}
          <div className="flex justify-between text-xs mb-3">
            <div>
              <p className="text-ink-soft uppercase tracking-wide text-[10px]">Order</p>
              <p className="font-semibold text-ink">{order.order_number}</p>
            </div>
            <div className="text-right">
              <p className="text-ink-soft uppercase tracking-wide text-[10px]">Date</p>
              <p className="font-semibold text-ink">{dateStr}</p>
            </div>
          </div>

          {/* Bill to */}
          <div className="mb-3">
            <p className="text-ink-soft uppercase tracking-wide text-[10px] mb-0.5">Bill To</p>
            <p className="text-sm font-semibold text-ink">{order.user_snapshot.name}</p>
            <p className="text-xs text-ink-soft">{order.user_snapshot.mobile}</p>
            {order.delivery_address.full_address && (
              <p className="text-xs text-ink-soft mt-0.5">
                {order.delivery_address.full_address}
                {order.delivery_address.area && `, ${order.delivery_address.area}`}
                {order.delivery_address.city && `, ${order.delivery_address.city}`}
              </p>
            )}
          </div>

          <hr className="border-dashed border-cream-deep my-3" />

          {/* Items table */}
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

          <hr className="border-dashed border-cream-deep my-3" />

          {/* Totals */}
          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-ink-soft">
              <span>Subtotal</span><span>₹{order.subtotal}</span>
            </div>
            <div className="flex justify-between text-ink-soft">
              <span>Delivery</span><span>₹{order.delivery_charge}</span>
            </div>
            <div className="flex justify-between font-bold text-sm text-ink border-t border-cream-deep pt-1 mt-1">
              <span>Total</span><span>₹{order.total_amount}</span>
            </div>
          </div>

          <hr className="border-dashed border-cream-deep my-3" />

          {/* Payment status */}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-ink-soft uppercase tracking-wide text-[10px]">Payment</p>
              <p className="text-xs font-semibold text-ink capitalize">{order.payment_method}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wide ${
              paid ? 'bg-green-soft text-green-dark' : 'bg-gold/15 text-gold'
            }`}>
              {paid ? 'Paid' : 'Unpaid'}
            </span>
          </div>

          {order.notes && (
            <>
              <hr className="border-dashed border-cream-deep my-3" />
              <div>
                <p className="text-ink-soft uppercase tracking-wide text-[10px] mb-0.5">Notes</p>
                <p className="text-xs text-ink">{order.notes}</p>
              </div>
            </>
          )}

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
