import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { isValidDate } from '@/lib/adminValidation'
import { istDayRange, weekdayKey } from '@/lib/datetime'
import { entriesOf, paidOf, round2 } from '@/lib/payments'
import { costOn } from '@/lib/costing'
import { isExpensePaid } from '@/lib/expenses'
import { periodReport } from '@/lib/inventory'
import { allMovements } from '@/lib/inventoryServer'
import { ExpenseDoc, IngredientDoc, MealPlanSettingsDoc, OrderDoc, ProductionDoc, RecipeDoc } from '@/types/db'

// GET /api/admin/analytics/overview?from=YYYY-MM-DD&to=YYYY-MM-DD
// Everything the Analytics page / dashboard charts need for one period, plus
// the same KPIs for the previous period of equal length (for comparison).
//
// Bases (kept deliberately simple and labelled in the UI):
//  - order value / meals / profit: by the order's service date
//  - collected: by the date money was received (payment entries)
//  - expenses: by the expense date
//  - estimated food cost: each Standard/Custom meal × the weekly-menu recipe's
//    cost on that day (costOn); meals with no recipe mapped are "uncosted"
//  - actual food cost: ingredients recorded as used in Production

const DAY = 86400000
const toDate = (s: string) => new Date(s + 'T00:00:00Z')
const fmt = (d: Date) => d.toISOString().slice(0, 10)
const addDays = (s: string, n: number) => fmt(new Date(toDate(s).getTime() + n * DAY))
const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY)

type Bucket = 'day' | 'week' | 'month'
function bucketKey(date: string, b: Bucket): string {
  if (b === 'day') return date
  if (b === 'month') return date.slice(0, 7) + '-01'
  const d = toDate(date)
  const dow = (d.getUTCDay() + 6) % 7 // Monday = 0
  return fmt(new Date(d.getTime() - dow * DAY))
}
function bucketKeys(from: string, to: string, b: Bucket): string[] {
  const keys: string[] = []
  let k = bucketKey(from, b)
  while (k <= to) {
    keys.push(k)
    if (b === 'day') k = addDays(k, 1)
    else if (b === 'week') k = addDays(k, 7)
    else {
      const d = toDate(k)
      k = fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)))
    }
  }
  return keys
}

const qtyOf = (o: OrderDoc) => o.items?.reduce((n, i) => n + (i.quantity || 0), 0) || 1
const billable = (o: OrderDoc) => o.status !== 'cancelled' && ['paid', 'pending', 'partial'].includes(o.payment_status)

export async function GET(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const sp = new URL(req.url).searchParams
  const from = sp.get('from')
  const to = sp.get('to')
  if (!isValidDate(from) || !isValidDate(to) || from > to) return fail('Pick a valid from / to range', 400)
  const span = daysBetween(from, to) + 1
  if (span > 800) return fail('Pick a range under two years', 400)
  const prevTo = addDays(from, -1)
  const prevFrom = addDays(from, -span)
  const bucket: Bucket = span <= 45 ? 'day' : span <= 200 ? 'week' : 'month'

  const db = await getDb()
  const [orders, expenses, recipes, plan, ingredients, movements, productions, paidOrders] = await Promise.all([
    db
      .collection<OrderDoc>('orders')
      .find({ created_at: { $gte: istDayRange(prevFrom).start, $lte: istDayRange(to).end } })
      .toArray(),
    db.collection<ExpenseDoc>('expenses').find({ date: { $gte: prevFrom, $lte: to } }).toArray(),
    db.collection<RecipeDoc>('recipes').find({}).toArray(),
    db.collection<MealPlanSettingsDoc>('settings').findOne({ _id: 'meal_plan' }),
    db.collection<IngredientDoc>('ingredients').find({}).toArray(),
    allMovements(db),
    db.collection<ProductionDoc>('productions').find({ date: { $gte: prevFrom, $lte: to } }, { projection: { date: 1, items: 1 } }).toArray(),
    // Payments can land in the period for orders served earlier.
    db
      .collection<OrderDoc>('orders')
      .find(
        { $or: [{ 'payments.date': { $gte: prevFrom, $lte: to } }, { payment_status: 'paid', paid_at: { $gte: istDayRange(prevFrom).start, $lte: istDayRange(to).end } }] },
        { projection: { payments: 1, payment_status: 1, paid_at: 1, total_amount: 1, amount_paid: 1 } }
      )
      .toArray(),
  ])

  const recipeMap = new Map(recipes.map((r) => [r._id, r]))
  // Recipe for an order: the weekly menu's lunch/dinner on its weekday.
  const recipeFor = (o: OrderDoc) => {
    if (!o.meal_type || !plan) return undefined
    const id = plan[o.meal_type]?.[weekdayKey(o.created_at.slice(0, 10))]
    return id ? recipeMap.get(id) : undefined
  }

  // ---- KPIs for a window ----
  function kpis(f: string, t: string) {
    let order_value = 0
    let orders_n = 0
    let meals = 0
    let est_cost = 0
    let costed_value = 0
    let uncosted_meals = 0
    const customers = new Map<string, number>()
    for (const o of orders) {
      const day = o.created_at.slice(0, 10)
      if (day < f || day > t || !billable(o)) continue
      const q = qtyOf(o)
      order_value += o.total_amount
      orders_n += 1
      meals += q
      customers.set(o.user_id, (customers.get(o.user_id) ?? 0) + 1)
      const r = recipeFor(o)
      const snap = r ? costOn(r, day) : undefined
      if (snap && snap.total_cost > 0) {
        est_cost += snap.total_cost * q
        costed_value += o.total_amount
      } else uncosted_meals += q
    }
    let collected = 0
    for (const o of paidOrders) for (const e of entriesOf(o)) if (e.date >= f && e.date <= t) collected += e.amount
    let exp = 0
    let paidExp = 0
    for (const e of expenses) {
      if (e.date < f || e.date > t) continue
      exp += e.amount
      if (isExpensePaid(e)) paidExp += e.amount
    }
    const inv = periodReport(movements, f, t)
    const actual_food_cost = [...inv.values()].reduce((s, r) => s + r.used_value, 0)
    const wastage = [...inv.values()].reduce((s, r) => s + r.wasted_value, 0)
    const produced = productions.filter((p) => p.date >= f && p.date <= t).reduce((n, p) => n + p.items.reduce((m, i) => m + i.meals, 0), 0)
    const repeat = [...customers.values()].filter((n) => n >= 2).length
    const profit = costed_value - est_cost
    return {
      order_value: round2(order_value),
      collected: round2(collected),
      expenses: round2(exp),
      paid_expenses: round2(paidExp),
      cash_surplus: round2(collected - paidExp),
      orders: orders_n,
      meals,
      avg_order_value: orders_n ? round2(order_value / orders_n) : 0,
      customers: customers.size,
      repeat_customers: repeat,
      repeat_rate: customers.size ? round2((repeat / customers.size) * 100) : null,
      est_food_cost: round2(est_cost),
      est_profit: round2(profit),
      est_margin: costed_value > 0 ? round2((profit / costed_value) * 100) : null,
      costed_share: order_value > 0 ? round2((costed_value / order_value) * 100) : 0,
      uncosted_meals,
      actual_food_cost: round2(actual_food_cost),
      wastage: round2(wastage),
      meals_produced: produced,
    }
  }

  // ---- Time series (current period) ----
  const keys = bucketKeys(from, to, bucket)
  const series = new Map(
    keys.map((k) => [k, { key: k, order_value: 0, collected: 0, expenses: 0, lunch: 0, dinner: 0, lunch_meals: 0, dinner_meals: 0 }])
  )
  const inRange = (d: string) => d >= from && d <= to
  for (const o of orders) {
    const day = o.created_at.slice(0, 10)
    if (!inRange(day) || !billable(o)) continue
    const s = series.get(bucketKey(day, bucket))
    if (!s) continue
    s.order_value += o.total_amount
    if (o.meal_type === 'lunch') {
      s.lunch += o.total_amount
      s.lunch_meals += qtyOf(o)
    } else if (o.meal_type === 'dinner') {
      s.dinner += o.total_amount
      s.dinner_meals += qtyOf(o)
    }
  }
  for (const o of paidOrders)
    for (const e of entriesOf(o)) {
      if (!inRange(e.date)) continue
      const s = series.get(bucketKey(e.date, bucket))
      if (s) s.collected += e.amount
    }
  for (const e of expenses) {
    if (!inRange(e.date)) continue
    const s = series.get(bucketKey(e.date, bucket))
    if (s) s.expenses += e.amount
  }

  // ---- Meals: best sellers & profitability (current period) ----
  const meals = new Map<string, { name: string; meals: number; revenue: number; cost: number; costed: boolean }>()
  const topCustomers = new Map<string, { name: string; orders: number; meals: number; value: number; paid: number }>()
  for (const o of orders) {
    const day = o.created_at.slice(0, 10)
    if (!inRange(day) || !billable(o)) continue
    const q = qtyOf(o)
    const r = recipeFor(o)
    const snap = r ? costOn(r, day) : undefined
    const key = r ? r._id : o.meal_type ? `none-${o.meal_type}` : 'online'
    const name = r ? r.name : o.meal_type ? `${o.meal_type[0].toUpperCase() + o.meal_type.slice(1)} (no recipe on menu)` : 'Online orders'
    const m = meals.get(key) ?? { name, meals: 0, revenue: 0, cost: 0, costed: !!(snap && snap.total_cost > 0) }
    m.meals += q
    m.revenue += o.total_amount
    if (snap) m.cost += snap.total_cost * q
    meals.set(key, m)

    const c = topCustomers.get(o.user_id) ?? { name: o.user_snapshot.name, orders: 0, meals: 0, value: 0, paid: 0 }
    c.orders += 1
    c.meals += q
    c.value += o.total_amount
    c.paid += paidOf(o)
    topCustomers.set(o.user_id, c)
  }

  // ---- Ingredient cost changes over the period ----
  const ingredientTrend = ingredients
    .map((i) => {
      const h = [...(i.cost_history ?? [])].sort((a, b) => (a.from < b.from ? -1 : 1))
      const atStart = [...h].reverse().find((x) => x.from <= from)?.cost_per_unit
      const atEnd = [...h].reverse().find((x) => x.from <= to)?.cost_per_unit
      const changes = h.filter((x) => x.from > from && x.from <= to).length
      return {
        name: i.name,
        unit: i.unit,
        start: atStart ?? null,
        end: atEnd ?? null,
        change_pct: atStart && atEnd ? round2(((atEnd - atStart) / atStart) * 100) : null,
        changes,
      }
    })
    .filter((x) => x.end !== null)
    .sort((a, b) => Math.abs(b.change_pct ?? 0) - Math.abs(a.change_pct ?? 0))

  return success('Analytics overview', {
    range: { from, to, prev_from: prevFrom, prev_to: prevTo, bucket },
    current: kpis(from, to),
    previous: kpis(prevFrom, prevTo),
    series: [...series.values()].map((s) => ({
      ...s,
      order_value: round2(s.order_value),
      collected: round2(s.collected),
      expenses: round2(s.expenses),
      lunch: round2(s.lunch),
      dinner: round2(s.dinner),
    })),
    meals: [...meals.entries()]
      .map(([id, m]) => ({
        id,
        name: m.name,
        meals: m.meals,
        revenue: round2(m.revenue),
        cost: m.costed ? round2(m.cost) : null,
        contribution: m.costed ? round2(m.revenue - m.cost) : null,
        margin: m.costed && m.revenue > 0 ? round2(((m.revenue - m.cost) / m.revenue) * 100) : null,
      }))
      .sort((a, b) => b.revenue - a.revenue),
    top_customers: [...topCustomers.values()]
      .map((c) => ({ ...c, value: round2(c.value), paid: round2(c.paid) }))
      .sort((a, b) => b.orders - a.orders || b.value - a.value)
      .slice(0, 10),
    ingredient_costs: ingredientTrend.slice(0, 12),
  })
}
