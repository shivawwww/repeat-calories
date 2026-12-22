import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { ExpenseDoc, IngredientDoc } from '@/types/db'

// GET /api/admin/expenses/suggestions — recently bought items (with their last
// category / unit / rate / supplier, to prefill the form) and known suppliers.
export async function GET() {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const db = await getDb()
  const recent = await db
    .collection<ExpenseDoc>('expenses')
    .find({}, { projection: { description: 1, category: 1, unit: 1, rate: 1, supplier: 1, date: 1 } })
    .sort({ date: -1, created_at: -1 })
    .limit(500)
    .toArray()

  const items = new Map<
    string,
    { description: string; category?: string; unit?: string; rate?: number; supplier?: string; last_date?: string; ingredient?: boolean }
  >()
  const suppliers = new Map<string, string>()
  for (const e of recent) {
    const key = e.description.trim().toLowerCase()
    if (key && !items.has(key))
      items.set(key, { description: e.description, category: e.category, unit: e.unit, rate: e.rate, supplier: e.supplier, last_date: e.date })
    const s = e.supplier?.trim()
    if (s && !suppliers.has(s.toLowerCase())) suppliers.set(s.toLowerCase(), s)
  }

  // Inventory ingredients are always offered, so purchases match stock items.
  const ingredients = await db.collection<IngredientDoc>('ingredients').find({}, { projection: { name: 1, unit: 1 } }).toArray()
  for (const i of ingredients) {
    const key = i.name.trim().toLowerCase()
    const hit = items.get(key)
    if (hit) hit.ingredient = true
    else items.set(key, { description: i.name, unit: i.unit, ingredient: true })
  }

  return success('Suggestions fetched', {
    items: [...items.values()].slice(0, 200),
    suppliers: [...suppliers.values()].sort((a, b) => a.localeCompare(b)),
  })
}
