import { NextRequest } from 'next/server'
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST, todayISTDate } from '@/lib/datetime'
import { parseIngredient } from '@/lib/costingInput'
import { IngredientDoc } from '@/types/db'
import { resyncAllPurchases } from '@/lib/inventoryServer'

// POST /api/admin/costing/ingredients { name, unit, cost_per_unit, aliases? }
export async function POST(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const body = await req.json().catch(() => null)
  const parsed = parseIngredient(body ?? {}, false)
  if ('error' in parsed) return fail(parsed.error!, 400)
  const v = parsed.value

  const db = await getDb()
  const col = db.collection<IngredientDoc>('ingredients')
  const dup = await col.findOne({ name: { $regex: `^${v.name!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } })
  if (dup) return fail(`"${dup.name}" already exists`, 400)

  const now = nowIST()
  const doc: IngredientDoc = {
    _id: uuidv4(),
    name: v.name!,
    unit: v.unit!,
    cost_per_unit: v.cost_per_unit!,
    aliases: v.aliases ?? [],
    cost_history: v.cost_per_unit! > 0 ? [{ from: todayISTDate(), cost_per_unit: v.cost_per_unit!, source: 'manual' }] : [],
    created_at: now,
    updated_at: now,
  }
  await col.insertOne(doc)
  await resyncAllPurchases(db) // past purchases of this item now count as stock
  return success('Ingredient added', doc, { status: 201 })
}
