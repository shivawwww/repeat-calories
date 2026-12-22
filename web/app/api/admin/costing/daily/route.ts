import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { isValidDate } from '@/lib/adminValidation'
import { istDayRange } from '@/lib/datetime'
import { costOn, planRecipeId } from '@/lib/costing'
import { round2 } from '@/lib/payments'
import { ExpenseDoc, MealPlanSettingsDoc, OrderDoc, RecipeDoc } from '@/types/db'

// Food purchases are covered by food cost (ingredients used), so they are not
// subtracted again as "other expenses".
const FOOD_CATEGORIES = new Set(['chicken', 'groceries'])

interface Part {
  meals: number
  revenue: number
  cost: number
  uncosted: number // meals with no costed recipe
}
const emptyPart = (): Part => ({ meals: 0, revenue: 0, cost: 0, uncosted: 0 })

// GET /api/admin/costing/daily?from&to — profit per day.
//   revenue (orders that day)
// − food cost (meals × the day's menu / custom recipe food cost on that date)
// = gross profit
// − other expenses logged that day (gas, staff, packaging, rent … — not food)
// = net profit
export async function GET(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const sp = new URL(req.url).searchParams
  const from = sp.get('from')
  const to = sp.get('to')
  if (!isValidDate(from) || !isValidDate(to) || from > to) return fail('Pick a valid from / to range', 400)

  const db = await getDb()
  const [orders, recipes, plan, expenses] = await Promise.all([
    db
      .collection<OrderDoc>('orders')
      .find(
        { created_at: { $gte: istDayRange(from).start, $lte: istDayRange(to).end }, status: { $ne: 'cancelled' }, meal_type: { $in: ['lunch', 'dinner'] } },
        { projection: { created_at: 1, meal_type: 1, meal_variant: 1, items: 1, total_amount: 1, payment_status: 1 } }
      )
      .toArray(),
    db.collection<RecipeDoc>('recipes').find({}).toArray(),
    db.collection<MealPlanSettingsDoc>('settings').findOne({ _id: 'meal_plan' }),
    db.collection<ExpenseDoc>('expenses').find({ date: { $gte: from, $lte: to } }, { projection: { date: 1, category: 1, amount: 1 } }).toArray(),
  ])
  const otherByDay = new Map<string, Record<string, number>>()
  for (const e of expenses) {
    if (FOOD_CATEGORIES.has(e.category)) continue
    const m = otherByDay.get(e.date) ?? {}
    m[e.category] = round2((m[e.category] ?? 0) + e.amount)
    otherByDay.set(e.date, m)
  }
  const rMap = new Map(recipes.map((r) => [r._id, r]))

  const days = new Map<string, Record<'lunch' | 'dinner', { standard: Part; custom: Part }>>()
  for (const o of orders) {
    if (!['paid', 'pending', 'partial'].includes(o.payment_status)) continue
    const date = o.created_at.slice(0, 10)
    const meal = o.meal_type as 'lunch' | 'dinner'
    const variant = o.meal_variant === 'custom' ? 'custom' : 'standard'
    const day = days.get(date) ?? { lunch: { standard: emptyPart(), custom: emptyPart() }, dinner: { standard: emptyPart(), custom: emptyPart() } }
    const part = day[meal][variant]
    const q = o.items?.reduce((n, i) => n + (i.quantity || 0), 0) || 1
    part.meals += q
    part.revenue += o.total_amount
    const r = rMap.get(planRecipeId(plan, meal, variant, date) ?? '')
    const snap = r ? costOn(r, date) : undefined
    if (snap && snap.food_cost > 0) part.cost += snap.food_cost * q
    else part.uncosted += q
    days.set(date, day)
  }

  const menuName = (meal: 'lunch' | 'dinner', date: string) => {
    const id = planRecipeId(plan, meal, 'standard', date)
    return id ? (rMap.get(id)?.name ?? null) : null
  }
  const fix = (p: Part) => ({ ...p, revenue: round2(p.revenue), cost: round2(p.cost) })
  const totals = { meals: 0, revenue: 0, cost: 0, uncosted: 0 }
  // Days with only expenses (no orders) still show up.
  for (const d of otherByDay.keys())
    if (!days.has(d)) days.set(d, { lunch: { standard: emptyPart(), custom: emptyPart() }, dinner: { standard: emptyPart(), custom: emptyPart() } })
  const rows = [...days.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, d]) => {
      const meals = (['lunch', 'dinner'] as const).map((meal) => {
        const s = d[meal].standard
        const c = d[meal].custom
        const revenue = s.revenue + c.revenue
        const cost = s.cost + c.cost
        // Profit only over meals that could be costed.
        const costedRevenue = (s.uncosted ? 0 : s.revenue) + (c.uncosted ? 0 : c.revenue)
        return {
          meal,
          menu: menuName(meal, date),
          standard: fix(s),
          custom: fix(c),
          revenue: round2(revenue),
          cost: round2(cost),
          profit: round2(costedRevenue - cost),
          margin: costedRevenue > 0 ? round2(((costedRevenue - cost) / costedRevenue) * 100) : null,
          uncosted: s.uncosted + c.uncosted,
        }
      })
      for (const m of meals) {
        totals.meals += m.standard.meals + m.custom.meals
        totals.revenue += m.revenue
        totals.cost += m.cost
        totals.uncosted += m.uncosted
      }
      const gross = round2(meals.reduce((s, m) => s + m.profit, 0))
      const other = otherByDay.get(date) ?? {}
      const otherTotal = round2(Object.values(other).reduce((s, v) => s + v, 0))
      return {
        date,
        meals,
        revenue: round2(meals.reduce((s, m) => s + m.revenue, 0)),
        food_cost: round2(meals.reduce((s, m) => s + m.cost, 0)),
        profit: gross, // gross profit (after food cost)
        other_expenses: other,
        other_total: otherTotal,
        net_profit: round2(gross - otherTotal),
      }
    })

  const costedRevenue = rows.reduce((s, r) => s + r.meals.reduce((t, m) => t + (m.margin !== null ? m.profit + m.cost : 0), 0), 0)
  return success('Daily costing', {
    days: rows,
    totals: {
      meals: totals.meals,
      revenue: round2(totals.revenue),
      cost: round2(totals.cost),
      profit: round2(rows.reduce((s, r) => s + r.profit, 0)),
      margin: costedRevenue > 0 ? round2((rows.reduce((s, r) => s + r.profit, 0) / costedRevenue) * 100) : null,
      uncosted: totals.uncosted,
      other_expenses: round2(rows.reduce((s, r) => s + r.other_total, 0)),
      net_profit: round2(rows.reduce((s, r) => s + r.net_profit, 0)),
    },
  })
}
