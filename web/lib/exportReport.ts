'use client'

// Client-side report export (CSV for Excel, PDF for sharing). Works on phones:
// where the browser can share files (iOS home-screen PWA, Android), we hand the
// file to the native share sheet as a fallback when a plain download won't work.

export type Cell = string | number

function isStandaloneIOS(): boolean {
  if (typeof window === 'undefined') return false
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  return ios && standalone
}

export async function saveBlob(blob: Blob, filename: string): Promise<void> {
  // iOS home-screen apps ignore <a download>; use the share sheet ("Save to Files").
  if (isStandaloneIOS()) {
    const file = new File([blob], filename, { type: blob.type })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename })
        return
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

function csvCell(v: Cell): string {
  const s = String(v ?? '')
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// rows: first row is usually the header. Empty arrays become blank lines.
export async function downloadCSV(filename: string, rows: Cell[][]): Promise<void> {
  const body = rows.map((r) => r.map(csvCell).join(',')).join('\r\n')
  // BOM so Excel opens it as UTF-8.
  await saveBlob(new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' }), filename)
}

export interface PdfTable {
  heading?: string
  columns: string[]
  rows: Cell[][]
  // Relative column widths; defaults to equal.
  widths?: number[]
  // Columns to right-align (numbers).
  right?: number[]
  // Bold last row (totals).
  totalRow?: boolean
}

// Built-in PDF fonts have no ₹ glyph, so amounts use "Rs." in PDFs.
export const pdfMoney = (n: number) => `Rs. ${n.toLocaleString('en-IN')}`

export async function downloadPDF(
  filename: string,
  title: string,
  subtitle: string,
  summary: [string, string][],
  tables: PdfTable[]
): Promise<void> {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = pdf.internal.pageSize.getWidth()
  const H = pdf.internal.pageSize.getHeight()
  const M = 36
  const rowH = 18
  let y = M

  const ensure = (h: number) => {
    if (y + h > H - M) {
      pdf.addPage()
      y = M
    }
  }

  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(16)
  pdf.setTextColor(232, 119, 34)
  pdf.text('Repeat Calories', M, y + 12)
  y += 30
  pdf.setTextColor(30, 30, 30)
  pdf.setFontSize(13)
  pdf.text(title, M, y)
  y += 16
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(9)
  pdf.setTextColor(110, 110, 110)
  pdf.text(subtitle, M, y)
  y += 20

  if (summary.length) {
    const boxW = (W - 2 * M) / summary.length
    summary.forEach(([label, value], i) => {
      const x = M + i * boxW
      pdf.setDrawColor(225, 215, 200)
      pdf.setFillColor(245, 239, 231)
      pdf.roundedRect(x + 2, y, boxW - 4, 42, 4, 4, 'FD')
      pdf.setFontSize(8)
      pdf.setTextColor(110, 110, 110)
      pdf.text(label.toUpperCase(), x + 10, y + 15)
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(12)
      pdf.setTextColor(30, 30, 30)
      pdf.text(value, x + 10, y + 32)
      pdf.setFont('helvetica', 'normal')
    })
    y += 58
  }

  for (const t of tables) {
    const widths = t.widths ?? t.columns.map(() => 1)
    const sum = widths.reduce((a, b) => a + b, 0)
    const colW = widths.map((w) => (w / sum) * (W - 2 * M))
    const colX = colW.map((_, i) => M + colW.slice(0, i).reduce((a, b) => a + b, 0))
    const right = new Set(t.right ?? [])

    const drawRow = (cells: Cell[], bold: boolean, fill?: [number, number, number]) => {
      ensure(rowH)
      if (fill) {
        pdf.setFillColor(...fill)
        pdf.rect(M, y, W - 2 * M, rowH, 'F')
      }
      pdf.setFont('helvetica', bold ? 'bold' : 'normal')
      pdf.setFontSize(8.5)
      pdf.setTextColor(30, 30, 30)
      cells.forEach((c, i) => {
        const maxW = colW[i] - 8
        let s = String(c ?? '')
        while (s.length > 1 && pdf.getTextWidth(s) > maxW) s = s.slice(0, -2) + '…'
        if (right.has(i)) pdf.text(s, colX[i] + colW[i] - 4, y + 12, { align: 'right' })
        else pdf.text(s, colX[i] + 4, y + 12)
      })
      pdf.setDrawColor(230, 225, 215)
      pdf.line(M, y + rowH, W - M, y + rowH)
      y += rowH
    }

    if (t.heading) {
      ensure(rowH * 3)
      pdf.setFont('helvetica', 'bold')
      pdf.setFontSize(11)
      pdf.setTextColor(45, 106, 79)
      pdf.text(t.heading, M, y + 10)
      y += 18
    }
    drawRow(t.columns, true, [232, 240, 235])
    t.rows.forEach((r, i) => {
      const isTotal = t.totalRow && i === t.rows.length - 1
      // Repeat the header after a page break.
      if (y + rowH > H - M) {
        pdf.addPage()
        y = M
        drawRow(t.columns, true, [232, 240, 235])
      }
      drawRow(r, !!isTotal, isTotal ? [253, 238, 225] : undefined)
    })
    y += 16
  }

  const pages = pdf.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p)
    pdf.setFont('helvetica', 'normal')
    pdf.setFontSize(8)
    pdf.setTextColor(150, 150, 150)
    pdf.text(`Page ${p} of ${pages}`, W - M, H - 16, { align: 'right' })
  }

  await saveBlob(pdf.output('blob'), filename)
}
