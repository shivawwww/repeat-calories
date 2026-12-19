import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST, WEEKDAY_KEYS } from '@/lib/datetime'
import { MealPlanSettingsDoc, RecipeDoc } from '@/types/db'

// PATCH /api/admin/costing/meal-plan { lunch, dinner, lunch_custom?, dinner_custom? } — each {sun..sat: recipeId|null}
// Which recipe is the "Standard" lunch / dinner on each weekday.
export async function PATCH(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const body = await req.json().catch(() => null)
  const db = await getDb()
  const ids = new Set((await db.collection<RecipeDoc>('recipes').find({ is_active: true }, { projection: { _id: 1 } }).toArray()).map((r) => r._id))

  const out = {} as Required<Pick<MealPlanSettingsDoc, 'lunch' | 'dinner' | 'lunch_custom' | 'dinner_custom'>>
  for (const meal of ['lunch', 'dinner', 'lunch_custom', 'dinner_custom'] as const) {
    const src = body?.[meal] ?? (meal.endsWith('_custom') ? {} : undefined)
    if (typeof src !== 'object' || src === null) return fail(`${meal} is required`, 400)
    out[meal] = {} as MealPlanSettingsDoc['lunch']
    for (const d of WEEKDAY_KEYS) {
      const v = src[d] ?? null
      if (v !== null && !ids.has(v)) return fail(`Unknown recipe for ${meal} on ${d}`, 400)
      out[meal][d] = v
    }
  }

  await db
    .collection<MealPlanSettingsDoc>('settings')
    .updateOne({ _id: 'meal_plan' }, { $set: { ...out, updated_at: nowIST() } }, { upsert: true })
  return success('Weekly menu saved', out)
}
