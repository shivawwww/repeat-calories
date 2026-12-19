import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { isValidDate } from '@/lib/adminValidation'
import { istDayRange } from '@/lib/datetime'
import { costOn, planRecipeId } from '@/lib/costing'
import { round2 } from '@/lib/payments'
import { MealPlanSettingsDoc, OrderDoc, RecipeDoc } from '@/types/db'

interface Part {
  meals: number
  revenue: number
  cost: number
  uncosted: number // meals with no costed recipe
}
const emptyPart = (): Part => ({ meals: 0, revenue: 0, cost: 0, uncosted: 0 })

// GET /api/admin/costing/daily?from&to — cost and profit per day, per meal.
// Standard meals are costed with the day's menu recipe, custom meals with the
// day's custom recipe (or the menu), at the recipe's cost on that date.
export async function GET(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const sp = new URL(req.url).searchParams
  const from = sp.get('from')
  const to = sp.get('to')
  if (!isValidDate(from) || !isValidDate(to) || from > to) return fail('Pick a valid from / to range', 400)

  const db = await getDb()
  const [orders, recipes, plan] = await Promise.all([
    db
      .collection<OrderDoc>('orders')
      .find(
        { created_at: { $gte: istDayRange(from).start, $lte: istDayRange(to).end }, status: { $ne: 'cancelled' }, meal_type: { $in: ['lunch', 'dinner'] } },
        { projection: { created_at: 1, meal_type: 1, meal_variant: 1, items: 1, total_amount: 1, payment_status: 1 } }
      )
      .toArray(),
    db.collection<RecipeDoc>('recipes').find({}).toArray(),
    db.collection<MealPlanSettingsDoc>('settings').findOne({ _id: 'meal_plan' }),
  ])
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
    if (snap && snap.total_cost > 0) part.cost += snap.total_cost * q
    else part.uncosted += q
    days.set(date, day)
  }

  const menuName = (meal: 'lunch' | 'dinner', date: string) => {
    const id = planRecipeId(plan, meal, 'standard', date)
    return id ? (rMap.get(id)?.name ?? null) : null
  }
  const fix = (p: Part) => ({ ...p, revenue: round2(p.revenue), cost: round2(p.cost) })
  const totals = { meals: 0, revenue: 0, cost: 0, uncosted: 0 }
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
      return { date, meals, profit: round2(meals.reduce((s, m) => s + m.profit, 0)) }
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
    },
  })
}
