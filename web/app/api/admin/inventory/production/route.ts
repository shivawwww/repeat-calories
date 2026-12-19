import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { istDayRange, todayISTDate, weekdayKey } from '@/lib/datetime'
import { isValidDate, parseAmount } from '@/lib/adminValidation'
import { productionUsage } from '@/lib/inventory'
import { saveProduction } from '@/lib/inventoryServer'
import { IngredientDoc, MealPlanSettingsDoc, OrderDoc, ProductionDoc, RecipeDoc } from '@/types/db'

// GET /api/admin/inventory/production?date=YYYY-MM-DD
// What was cooked that day: meal counts from orders, the weekly-menu recipe for
// each meal, and any production already recorded.
export async function GET(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const date = new URL(req.url).searchParams.get('date') ?? todayISTDate()
  if (!isValidDate(date)) return fail('Invalid date', 400)

  const db = await getDb()
  const { start, end } = istDayRange(date)
  const [orders, plan, recipes, ingredients, productions] = await Promise.all([
    db
      .collection<OrderDoc>('orders')
      .find({ created_at: { $gte: start, $lte: end }, status: { $ne: 'cancelled' } }, { projection: { meal_type: 1, meal_variant: 1, items: 1 } })
      .toArray(),
    db.collection<MealPlanSettingsDoc>('settings').findOne({ _id: 'meal_plan' }),
    db.collection<RecipeDoc>('recipes').find({ is_active: true }).sort({ name: 1 }).toArray(),
    db.collection<IngredientDoc>('ingredients').find({}).sort({ name: 1 }).toArray(),
    db.collection<ProductionDoc>('productions').find({ date }).toArray(),
  ])

  const counts = { lunch: { standard: 0, custom: 0 }, dinner: { standard: 0, custom: 0 } }
  for (const o of orders) {
    if (o.meal_type !== 'lunch' && o.meal_type !== 'dinner') continue
    const q = o.items?.reduce((n, i) => n + (i.quantity || 0), 0) || 1
    counts[o.meal_type][o.meal_variant === 'custom' ? 'custom' : 'standard'] += q
  }
  const day = weekdayKey(date)

  return success('Production data', {
    date,
    counts,
    planned: { lunch: plan?.lunch?.[day] ?? null, dinner: plan?.dinner?.[day] ?? null },
    // Custom orders' recipe (null = same as the menu).
    planned_custom: { lunch: plan?.lunch_custom?.[day] ?? null, dinner: plan?.dinner_custom?.[day] ?? null },
    recipes: recipes.map((r) => ({ id: r._id, name: r.name, lines: r.lines })),
    ingredients: ingredients.map((i) => ({ id: i._id, name: i.name, unit: i.unit, cost_per_unit: i.cost_per_unit })),
    productions,
  })
}

// POST /api/admin/inventory/production
// { date, meal: 'lunch'|'dinner'|'other', items: [{recipe_id, meals}], usage?: [{ingredient_id, quantity}], note? }
// usage defaults to recipes × meals. Re-posting the same date + meal replaces it.
export async function POST(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const body = await req.json().catch(() => null)
  const { date, meal, note } = body ?? {}
  if (!isValidDate(date) || date > todayISTDate()) return fail('Pick a date up to today', 400)
  if (!['lunch', 'dinner', 'other'].includes(meal)) return fail('meal must be lunch, dinner or other', 400)
  if (!Array.isArray(body.items)) return fail('items is required', 400)

  const db = await getDb()
  const [recipes, ingredients] = await Promise.all([
    db.collection<RecipeDoc>('recipes').find({}).toArray(),
    db.collection<IngredientDoc>('ingredients').find({}).toArray(),
  ])
  const recipeIds = new Set(recipes.map((r) => r._id))
  const ingIds = new Set(ingredients.map((i) => i._id))

  const items: ProductionDoc['items'] = []
  for (const it of body.items) {
    const meals = Number(it?.meals)
    if (!recipeIds.has(it?.recipe_id)) return fail('Unknown recipe', 400)
    if (!Number.isInteger(meals) || meals < 0 || meals > 2000) return fail('Meals must be a whole number', 400)
    if (meals > 0) items.push({ recipe_id: it.recipe_id, meals })
  }

  let usage: ProductionDoc['usage']
  if (Array.isArray(body.usage)) {
    usage = []
    for (const u of body.usage) {
      const q = parseAmount(u?.quantity)
      if (!ingIds.has(u?.ingredient_id) || q === null) return fail('Invalid ingredient usage', 400)
      if (q > 0) usage.push({ ingredient_id: u.ingredient_id, quantity: q })
    }
  } else {
    usage = productionUsage(items, recipes, ingredients)
  }

  const doc = await saveProduction(db, {
    date,
    meal,
    items,
    usage,
    note: typeof note === 'string' && note.trim() ? note.trim().slice(0, 200) : undefined,
  })
  return success('Production saved', doc, { status: 201 })
}
