import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { latestPurchaseRate } from '@/lib/costing'
import { ExpenseDoc, IngredientDoc, MealPlanSettingsDoc, MenuItemDoc, PricingSettingsDoc, RecipeDoc } from '@/types/db'

const NO_DAYS = { sun: null, mon: null, tue: null, wed: null, thu: null, fri: null, sat: null }
const ZERO_DAYS = { sun: 0, mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0 }

// GET /api/admin/costing — everything the Costing page needs in one call.
export async function GET() {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const db = await getDb()
  const [ingredients, recipes, plan, pricing, menu, purchases] = await Promise.all([
    db.collection<IngredientDoc>('ingredients').find({}).sort({ name: 1 }).toArray(),
    db.collection<RecipeDoc>('recipes').find({}).sort({ name: 1 }).toArray(),
    db.collection<MealPlanSettingsDoc>('settings').findOne({ _id: 'meal_plan' }),
    db.collection<PricingSettingsDoc>('settings').findOne({ _id: 'pricing' }),
    db.collection<MenuItemDoc>('menu_items').find({}, { projection: { name: 1, price: 1 } }).sort({ name: 1 }).toArray(),
    db
      .collection<ExpenseDoc>('expenses')
      .find({ quantity: { $gt: 0 } }, { projection: { description: 1, date: 1, quantity: 1, unit: 1, rate: 1, amount: 1 } })
      .sort({ date: -1 })
      .limit(1000)
      .toArray(),
  ])

  return success('Costing fetched', {
    ingredients: ingredients.map((i) => ({ ...i, latest_purchase: latestPurchaseRate(i, purchases) })),
    recipes,
    meal_plan: {
      lunch: plan?.lunch ?? NO_DAYS,
      dinner: plan?.dinner ?? NO_DAYS,
      lunch_custom: plan?.lunch_custom ?? NO_DAYS,
      dinner_custom: plan?.dinner_custom ?? NO_DAYS,
    },
    pricing: { lunch: pricing?.lunch ?? ZERO_DAYS, dinner: pricing?.dinner ?? ZERO_DAYS },
    menu_items: menu.map((m) => ({ id: m._id, name: m.name, price: m.price })),
  })
}
