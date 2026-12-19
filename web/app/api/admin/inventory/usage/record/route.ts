import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { isValidDate } from '@/lib/adminValidation'
import { todayISTDate } from '@/lib/datetime'
import { saveProduction } from '@/lib/inventoryServer'
import { usageByDay } from '@/lib/usageServer'

// POST /api/admin/inventory/usage/record { from, to }
// Turns every estimated lunch/dinner in the range (up to today) into a
// Production record, so those ingredients come out of stock. Days already
// recorded are left as they are.
export async function POST(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const body = await req.json().catch(() => null)
  const from = body?.from
  const to = body?.to && body.to < todayISTDate() ? body.to : todayISTDate()
  if (!isValidDate(from) || !isValidDate(to) || from > to) return fail('Pick a valid from / to range', 400)

  const db = await getDb()
  const data = await usageByDay(db, from, to)
  let saved = 0
  for (const d of data.days) {
    for (const m of d.meals) {
      if (m.status !== 'estimated' || m.items.length === 0) continue
      await saveProduction(db, {
        date: d.date,
        meal: m.meal,
        items: m.items,
        usage: Object.entries(m.usage).map(([ingredient_id, quantity]) => ({ ingredient_id, quantity })),
        note: 'Recorded from orders',
      })
      saved++
    }
  }
  return success(saved ? `Recorded ${saved} meal service${saved > 1 ? 's' : ''} — stock updated` : 'Nothing left to record', { saved })
}
