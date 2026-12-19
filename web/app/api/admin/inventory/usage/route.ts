import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { isValidDate } from '@/lib/adminValidation'
import { usageByDay } from '@/lib/usageServer'

// GET /api/admin/inventory/usage?from&to — per day: meals sold (lunch/dinner)
// and ingredients used. Days with a Production record show what was recorded;
// other days are estimated from orders × the weekly-menu recipe.
export async function GET(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const sp = new URL(req.url).searchParams
  const from = sp.get('from')
  const to = sp.get('to')
  if (!isValidDate(from) || !isValidDate(to) || from > to) return fail('Pick a valid from / to range', 400)

  const db = await getDb()
  return success('Daily usage', await usageByDay(db, from, to))
}
