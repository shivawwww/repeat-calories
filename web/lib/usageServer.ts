import { Db } from 'mongodb'
import { istDayRange } from '@/lib/datetime'
import { planRecipeId } from '@/lib/costing'
import { productionUsage, round3, stockLevels } from '@/lib/inventory'
import { allMovements } from '@/lib/inventoryServer'
import { IngredientDoc, MealPlanSettingsDoc, OrderDoc, ProductionDoc, RecipeDoc } from '@/types/db'

type Meal = 'lunch' | 'dinner' | 'other'
export interface MealUsage {
  meal: Meal
  meals: number
  recipe_id: string | null
  recipe_name: string | null
  items: { recipe_id: string; meals: number }[] // what a Production record would contain
  status: 'recorded' | 'estimated' | 'no_recipe' | 'none'
  usage: Record<string, number> // ingredient_id → qty (ingredient unit)
}

const addDay = (d: string) => {
  const x = new Date(d + 'T00:00:00Z')
  x.setUTCDate(x.getUTCDate() + 1)
  return x.toISOString().slice(0, 10)
}
const toMap = (list: { ingredient_id: string; quantity: number }[]) =>
  Object.fromEntries(list.map((u) => [u.ingredient_id, u.quantity]))

// Meals sold and ingredients used per day for [from, to]. Recorded production
// wins; otherwise lunch/dinner are estimated from that day's orders × the
// weekly-menu recipe (Standard + Custom meals).
export async function usageByDay(db: Db, from: string, to: string) {
  const [orders, plan, recipes, ingredients, productions, movs] = await Promise.all([
    db
      .collection<OrderDoc>('orders')
      .find(
        { created_at: { $gte: istDayRange(from).start, $lte: istDayRange(to).end }, status: { $ne: 'cancelled' } },
        { projection: { created_at: 1, meal_type: 1, meal_variant: 1, items: 1 } }
      )
      .toArray(),
    db.collection<MealPlanSettingsDoc>('settings').findOne({ _id: 'meal_plan' }),
    db.collection<RecipeDoc>('recipes').find({}).toArray(),
    db.collection<IngredientDoc>('ingredients').find({}).sort({ name: 1 }).toArray(),
    db.collection<ProductionDoc>('productions').find({ date: { $gte: from, $lte: to } }).toArray(),
    allMovements(db),
  ])
  const recipeMap = new Map(recipes.map((r) => [r._id, r]))
  // `${date}|${meal}` → meals sold per recipe (Standard → day's menu, Custom → day's custom recipe)
  const sold = new Map<string, { total: number; byRecipe: Map<string, number>; uncosted: number }>()
  for (const o of orders) {
    if (o.meal_type !== 'lunch' && o.meal_type !== 'dinner') continue
    const date = o.created_at.slice(0, 10)
    const k = `${date}|${o.meal_type}`
    const q = o.items?.reduce((n, i) => n + (i.quantity || 0), 0) || 1
    const e = sold.get(k) ?? { total: 0, byRecipe: new Map(), uncosted: 0 }
    e.total += q
    const rid = planRecipeId(plan, o.meal_type, o.meal_variant, date)
    if (rid && recipeMap.has(rid)) e.byRecipe.set(rid, (e.byRecipe.get(rid) ?? 0) + q)
    else e.uncosted += q
    sold.set(k, e)
  }
  const prodMap = new Map(productions.map((p) => [`${p.date}|${p.meal}`, p]))

  const days: { date: string; total_meals: number; meals: MealUsage[]; usage: Record<string, number> }[] = []
  const totals: Record<string, number> = {}
  for (let d = from; d <= to; d = addDay(d)) {
    const meals: MealUsage[] = []
    for (const meal of ['lunch', 'dinner', 'other'] as Meal[]) {
      const prod = prodMap.get(`${d}|${meal}`)
      const s = sold.get(`${d}|${meal}`)
      const soldN = s?.total ?? 0
      if (prod) {
        const r = prod.items[0] ? recipeMap.get(prod.items[0].recipe_id) : undefined
        meals.push({
          meal,
          meals: prod.items.reduce((n, i) => n + i.meals, 0),
          recipe_id: r?._id ?? null,
          recipe_name: prod.items.length > 1 ? `${prod.items.length} recipes` : (r?.name ?? null),
          items: prod.items,
          status: 'recorded',
          usage: toMap(prod.usage),
        })
        continue
      }
      if (meal === 'other') continue
      const menuId = planRecipeId(plan, meal, 'standard', d)
      const menu = menuId ? recipeMap.get(menuId) : undefined
      if (!s || soldN === 0) {
        meals.push({ meal, meals: 0, recipe_id: menu?._id ?? null, recipe_name: menu?.name ?? null, items: [], status: 'none', usage: {} })
      } else if (s.byRecipe.size === 0) {
        meals.push({ meal, meals: soldN, recipe_id: null, recipe_name: null, items: [], status: 'no_recipe', usage: {} })
      } else {
        const items = [...s.byRecipe.entries()].map(([recipe_id, meals]) => ({ recipe_id, meals }))
        meals.push({
          meal,
          meals: soldN,
          recipe_id: menu?._id ?? items[0].recipe_id,
          recipe_name: items.length > 1 ? `${menu?.name ?? 'Menu'} + custom` : (recipeMap.get(items[0].recipe_id)?.name ?? null),
          items,
          // Some meals had no recipe to cost with — still estimate the rest.
          status: s.uncosted > 0 && items.length === 0 ? 'no_recipe' : 'estimated',
          usage: toMap(productionUsage(items, recipes, ingredients)),
        })
      }
    }
    const usage: Record<string, number> = {}
    for (const m of meals) for (const [k, q] of Object.entries(m.usage)) usage[k] = round3((usage[k] ?? 0) + q)
    for (const [k, q] of Object.entries(usage)) totals[k] = round3((totals[k] ?? 0) + q)
    days.push({ date: d, total_meals: meals.reduce((n, m) => n + m.meals, 0), meals, usage })
  }

  const opening = new Set(movs.filter((m) => m.type === 'opening').map((m) => m.ingredient_id))
  const stock = stockLevels(movs)
  return {
    ingredients: ingredients.map((i) => ({
      id: i._id,
      name: i.name,
      unit: i.unit,
      tracked: opening.has(i._id),
      stock: stock.get(i._id) ?? 0,
    })),
    days: days.reverse(), // newest first
    totals,
  }
}
