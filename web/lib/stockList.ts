// Reads a pasted grocery / stock list ("Rajma    1.5 kg", "Shell pasta 1 packet",
// "Vermicelli ½ packet", "Penne  Approx. 100 g (one variety)") into rows.
// Headings, table headers and lines without a quantity are skipped.
import type { CostUnit } from '@/types/db'
import { convertQty } from '@/lib/costing'

export interface StockRow {
  name: string
  quantity: number
  unit: CostUnit
  note?: string
}

const UNIT_WORDS: [RegExp, CostUnit][] = [
  [/^(kg|kgs|kilo|kilos|kilograms?)$/i, 'kg'],
  [/^(g|gm|gms|grams?)$/i, 'g'],
  [/^(l|ltr|ltrs|litres?|liters?)$/i, 'L'],
  [/^(ml|mls)$/i, 'ml'],
  [/^(pc|pcs|pieces?|nos?)$/i, 'pcs'],
  [/^(packets?|packs?|pkts?|pouch(es)?|sachets?)$/i, 'pack'],
  [/^dozens?$/i, 'dozen'],
  [/^(box|boxes)$/i, 'box'],
  [/^(bunch|bunches)$/i, 'bunch'],
]
const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }

function parseNumber(s: string): number | null {
  const t = s.trim()
  if (t in FRACTIONS) return FRACTIONS[t]
  const mixed = t.match(/^(\d+)\s*([½¼¾⅓⅔])$/) // "1½"
  if (mixed) return Number(mixed[1]) + FRACTIONS[mixed[2]]
  const frac = t.match(/^(\d+)\/(\d+)$/)
  if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : null
  const n = Number(t)
  return Number.isFinite(n) && n > 0 ? n : null
}
const unitOf = (w: string) => UNIT_WORDS.find(([re]) => re.test(w))?.[1]

const QTY = String.raw`(?:approx\.?|about|around|~)?\s*(\d+(?:\.\d+)?\s*[½¼¾⅓⅔]?|[½¼¾⅓⅔]|\d+\/\d+)\s*([a-zA-Z]+)\b`

export function parseStockList(text: string): StockRow[] {
  const rows: StockRow[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line || /^item\s+quantity$/i.test(line)) continue
    const m = line.match(new RegExp(`^(.+?)\\s+${QTY}(.*)$`, 'i'))
    if (!m) continue
    const name = m[1].replace(/[-–:|]+$/, '').trim()
    const quantity = parseNumber(m[2])
    const unit = unitOf(m[3])
    if (!name || quantity === null || !unit || /^\d+\.\s/.test(name)) continue
    const note = m[4].replace(/^[\s,.-]+/, '').replace(/^\((.*)\)$/, '$1').trim()
    rows.push({ name, quantity: Math.round(quantity * 1000) / 1000, unit, ...(note ? { note } : {}) })
  }
  return mergeRows(rows)
}

// Same item twice: add up when the units convert (g + kg); otherwise keep a
// separate "(loose)" row, since one stock item has one unit.
export function mergeRows(rows: StockRow[]): StockRow[] {
  const out: StockRow[] = []
  for (let r of rows) {
    const same = out.find((o) => o.name.toLowerCase() === r.name.toLowerCase())
    if (!same) {
      out.push({ ...r })
      continue
    }
    const q = convertQty(r.quantity, r.unit, same.unit)
    if (q !== null) {
      same.quantity = Math.round((same.quantity + q) * 1000) / 1000
      same.note = [same.note, r.note, 'added up from more than one line'].filter(Boolean).join('; ')
      continue
    }
    // The weighed amount (g/kg/ml/L) is the "loose" one; packs/pieces keep the name.
    const weighed = (u: CostUnit) => ['kg', 'g', 'L', 'ml'].includes(u)
    if (weighed(same.unit) && !weighed(r.unit)) {
      const prev = { ...same }
      Object.assign(same, { note: undefined, ...r })
      r = prev
    }
    const loose = `${r.name} (loose)`
    const other = out.find((o) => o.name.toLowerCase() === loose.toLowerCase())
    const q2 = other ? convertQty(r.quantity, r.unit, other.unit) : null
    if (other && q2 !== null) other.quantity = Math.round((other.quantity + q2) * 1000) / 1000
    else out.push({ ...r, name: loose, note: [r.note, `different unit from "${r.name}"`].filter(Boolean).join('; ') })
  }
  return out
}
