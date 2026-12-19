'use client'

// Small dependency-free SVG charts for the admin analytics.
// Specs follow the dataviz method: thin marks (2px lines, ≤24px columns with a
// 4px rounded data-end), hairline solid grid, one y-axis, 2px surface gap in
// stacks, crosshair tooltip on lines, per-mark tooltip on columns, a legend for
// ≥2 series and a table view for every chart.
// Palette validated with the dataviz validator (light, surface #fbf8f3):
// green #1e7a52 + orange #e8873a — CVD ΔE 13.2; orange is <3:1 vs surface, so
// every chart carries a legend + table view.

import { useEffect, useRef, useState } from 'react'

export const SERIES = { green: '#1e7a52', orange: '#e8873a' } as const
const SURFACE = '#fbf8f3'
const GRID = '#e9decb'
const AXIS_TEXT = '#4b5a4f'

export interface Series {
  key: string
  label: string
  color: string
}
export type Row = Record<string, number | string>

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`
function compact(n: number): string {
  const a = Math.abs(n)
  if (a >= 1e7) return `${(n / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`
  if (a >= 1e5) return `${(n / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`
  if (a >= 1e4) return `${Math.round(n / 1e3)}K`
  return n.toLocaleString('en-IN')
}

// Clean, round y ticks (0 … max) — 4 or 5 of them.
function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!
  const top = Math.ceil(max / step) * step
  const out: number[] = []
  for (let v = 0; v <= top + step / 2; v += step) out.push(v)
  return out
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

export function Legend({ series, shape }: { series: Series[]; shape: 'line' | 'rect' }) {
  if (series.length < 2) return null
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
      {series.map((s) => (
        <span key={s.key} className="flex items-center gap-1.5">
          {shape === 'line' ? (
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />
          ) : (
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
          )}
          {s.label}
        </span>
      ))}
    </div>
  )
}

// Card shell: title, subtitle, legend, chart ⇄ table toggle.
export function ChartCard({
  title,
  subtitle,
  series,
  shape,
  rows,
  xLabel,
  formatX,
  format = inr,
  children,
  dim,
}: {
  title: string
  subtitle?: string
  series: Series[]
  shape: 'line' | 'rect'
  rows: Row[]
  xLabel: string
  formatX: (k: string) => string
  format?: (n: number) => string
  children: React.ReactNode
  dim?: boolean
}) {
  const [table, setTable] = useState(false)
  return (
    <section className="min-w-0 rounded-3xl border border-cream-deep bg-cream-soft p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-semibold text-ink">{title}</h3>
          {subtitle && <p className="text-xs text-ink-soft">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={() => setTable((t) => !t)}
          className="shrink-0 rounded-full border border-cream-deep px-2.5 py-1 text-[11px] font-semibold text-ink-soft hover:border-green hover:text-green"
        >
          {table ? 'Chart' : 'Table'}
        </button>
      </div>
      <div className="mt-2">
        <Legend series={series} shape={shape} />
      </div>
      <div className={`mt-3 transition-opacity ${dim ? 'opacity-50' : ''}`}>
        {table ? (
          <div className="max-h-72 overflow-auto rounded-xl border border-cream-deep bg-white/60">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-cream-soft">
                <tr className="text-left text-ink-soft">
                  <th className="px-3 py-2 font-semibold">{xLabel}</th>
                  {series.map((s) => (
                    <th key={s.key} className="px-3 py-2 text-right font-semibold">
                      {s.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-deep">
                {rows.map((r) => (
                  <tr key={String(r.key)}>
                    <td className="px-3 py-1.5 text-ink">{formatX(String(r.key))}</td>
                    {series.map((s) => (
                      <td key={s.key} className="px-3 py-1.5 text-right tabular-nums text-ink">
                        {format(Number(r[s.key]) || 0)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  )
}

interface TooltipState {
  x: number
  y: number
  title: string
  rows: { label: string; value: string; color: string }[]
}

function Tooltip({ t, width }: { t: TooltipState | null; width: number }) {
  if (!t) return null
  const left = Math.min(Math.max(t.x + 12, 0), Math.max(0, width - 170))
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-[150px] rounded-xl border border-cream-deep bg-white px-3 py-2 text-xs shadow-lg"
      style={{ left, top: Math.max(0, t.y - 10) }}
    >
      <p className="mb-1 text-ink-soft">{t.title}</p>
      {t.rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-ink-soft">
            <span className="inline-block h-0.5 w-3 rounded" style={{ background: r.color }} />
            {r.label}
          </span>
          <b className="tabular-nums text-ink">{r.value}</b>
        </p>
      ))}
    </div>
  )
}

const PAD = { top: 10, right: 12, bottom: 24, left: 44 }
const HEIGHT = 220

function xTickIndexes(n: number, plotW: number): number[] {
  const maxLabels = Math.max(2, Math.floor(plotW / 64))
  if (n <= maxLabels) return [...Array(n).keys()]
  const step = Math.ceil(n / maxLabels)
  const out: number[] = []
  for (let i = 0; i < n; i += step) out.push(i)
  return out
}

// Multi-series line chart (same unit, one y-axis) with crosshair tooltip.
export function LineChart({
  rows,
  series,
  formatX,
  formatTip = (k) => k,
  format = inr,
}: {
  rows: Row[]
  series: Series[]
  formatX: (k: string) => string
  formatTip?: (k: string) => string
  format?: (n: number) => string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const plotW = Math.max(0, width - PAD.left - PAD.right)
  const plotH = HEIGHT - PAD.top - PAD.bottom
  const max = Math.max(0, ...rows.flatMap((r) => series.map((s) => Number(r[s.key]) || 0)))
  const ticks = niceTicks(max)
  const top = ticks[ticks.length - 1] || 1
  const n = rows.length
  const x = (i: number) => PAD.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW)
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect()
    const px = e.clientX - box.left
    const i = n <= 1 ? 0 : Math.round((px / box.width) * (n - 1))
    setHover(Math.max(0, Math.min(n - 1, i)))
  }

  const tip: TooltipState | null =
    hover !== null && rows[hover]
      ? {
          x: x(hover),
          y: PAD.top,
          title: formatTip(String(rows[hover].key)),
          rows: series.map((s) => ({ label: s.label, value: format(Number(rows[hover][s.key]) || 0), color: s.color })),
        }
      : null

  return (
    <div ref={ref} className="relative w-full min-w-0 overflow-hidden">
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={series.map((s) => s.label).join(' and ') + ' over time'}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fill={AXIS_TEXT} className="tabular-nums">
                {compact(t)}
              </text>
            </g>
          ))}
          {xTickIndexes(n, plotW).map((i) => (
            <text key={i} x={x(i)} y={HEIGHT - 6} textAnchor="middle" fontSize={10} fill={AXIS_TEXT}>
              {formatX(String(rows[i].key))}
            </text>
          ))}
          {series.map((s) => {
            const pts = rows.map((r, i) => `${x(i)},${y(Number(r[s.key]) || 0)}`).join(' ')
            return (
              <g key={s.key}>
                <polygon
                  points={`${x(0)},${y(0)} ${pts} ${x(n - 1)},${y(0)}`}
                  fill={s.color}
                  opacity={0.08}
                />
                <polyline points={pts} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {n > 0 && (
                  <circle cx={x(n - 1)} cy={y(Number(rows[n - 1][s.key]) || 0)} r={4} fill={s.color} stroke={SURFACE} strokeWidth={2} />
                )}
              </g>
            )
          })}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} stroke={AXIS_TEXT} strokeWidth={1} opacity={0.4} />
              {series.map((s) => (
                <circle key={s.key} cx={x(hover)} cy={y(Number(rows[hover][s.key]) || 0)} r={4} fill={s.color} stroke={SURFACE} strokeWidth={2} />
              ))}
            </g>
          )}
          <rect
            x={PAD.left}
            y={PAD.top}
            width={plotW}
            height={plotH}
            fill="transparent"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      )}
      <Tooltip t={tip} width={width} />
    </div>
  )
}

// Column chart: one series, or a 2-part stack. Per-column hover tooltip.
export function ColumnChart({
  rows,
  series,
  formatX,
  formatTip = (k) => k,
  format = inr,
}: {
  rows: Row[]
  series: Series[] // 1 = simple, >1 = stacked bottom→top
  formatX: (k: string) => string
  formatTip?: (k: string) => string
  format?: (n: number) => string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const plotW = Math.max(0, width - PAD.left - PAD.right)
  const plotH = HEIGHT - PAD.top - PAD.bottom
  const totals = rows.map((r) => series.reduce((s, x) => s + (Number(r[x.key]) || 0), 0))
  const ticks = niceTicks(Math.max(0, ...totals))
  const top = ticks[ticks.length - 1] || 1
  const n = rows.length
  const band = n ? plotW / n : 0
  const barW = Math.max(2, Math.min(24, band * 0.7))
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH
  const GAP = 2

  const tip: TooltipState | null =
    hover !== null && rows[hover]
      ? {
          x: PAD.left + band * hover + band / 2,
          y: PAD.top,
          title: formatTip(String(rows[hover].key)),
          rows: [
            ...[...series].reverse().map((s) => ({ label: s.label, value: format(Number(rows[hover][s.key]) || 0), color: s.color })),
            ...(series.length > 1 ? [{ label: 'Total', value: format(totals[hover]), color: 'transparent' }] : []),
          ],
        }
      : null

  return (
    <div ref={ref} className="relative w-full min-w-0 overflow-hidden">
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={series.map((s) => s.label).join(' and ')}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fill={AXIS_TEXT}>
                {compact(t)}
              </text>
            </g>
          ))}
          {xTickIndexes(n, plotW).map((i) => (
            <text key={i} x={PAD.left + band * i + band / 2} y={HEIGHT - 6} textAnchor="middle" fontSize={10} fill={AXIS_TEXT}>
              {formatX(String(rows[i].key))}
            </text>
          ))}
          {rows.map((r, i) => {
            const cx = PAD.left + band * i + band / 2
            let acc = 0
            const parts = series
              .map((s) => ({ s, v: Number(r[s.key]) || 0 }))
              .filter((p) => p.v > 0)
            return (
              <g
                key={String(r.key)}
                onPointerEnter={() => setHover(i)}
                onPointerDown={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                opacity={hover === null || hover === i ? 1 : 0.55}
              >
                <rect x={PAD.left + band * i} y={PAD.top} width={band} height={plotH} fill="transparent" />
                {parts.map((p, pi) => {
                  const y0 = y(acc)
                  acc += p.v
                  const y1 = y(acc)
                  const isTop = pi === parts.length - 1
                  const h = Math.max(0, y0 - y1 - (pi > 0 ? GAP : 0))
                  const yy = y1
                  const rr = isTop ? Math.min(4, h, barW / 2) : 0
                  // Rounded data-end on top, square at the baseline / between segments.
                  const path = `M${cx - barW / 2},${yy + h} V${yy + rr} Q${cx - barW / 2},${yy} ${cx - barW / 2 + rr},${yy} H${cx + barW / 2 - rr} Q${cx + barW / 2},${yy} ${cx + barW / 2},${yy + rr} V${yy + h} Z`
                  return <path key={p.s.key} d={path} fill={p.s.color} />
                })}
              </g>
            )
          })}
          <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke={GRID} strokeWidth={1} />
        </svg>
      )}
      <Tooltip t={tip} width={width} />
    </div>
  )
}

// Ranked horizontal bars, one series, value at the tip.
export function RankedBars({
  items,
  color = SERIES.green,
  format = (n: number) => n.toLocaleString('en-IN'),
  max: maxItems = 8,
}: {
  items: { label: string; value: number; note?: string }[]
  color?: string
  format?: (n: number) => string
  max?: number
}) {
  const shown = items.slice(0, maxItems)
  const max = Math.max(1, ...shown.map((i) => i.value))
  if (shown.length === 0) return <p className="py-8 text-center text-sm text-ink-soft">Nothing in this period.</p>
  return (
    <div className="flex flex-col gap-3">
      {shown.map((it) => (
        <div key={it.label} title={`${it.label}: ${format(it.value)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate font-semibold text-ink">{it.label}</span>
            <span className="shrink-0 tabular-nums text-ink-soft">
              <b className="text-ink">{format(it.value)}</b>
              {it.note ? ` · ${it.note}` : ''}
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-cream-deep/40">
            <div className="h-full rounded-full" style={{ width: `${Math.max(2, (it.value / max) * 100)}%`, background: color }} />
          </div>
        </div>
      ))}
    </div>
  )
}
