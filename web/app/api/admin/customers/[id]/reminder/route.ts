import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { nowIST } from '@/lib/datetime'
import { UserDoc } from '@/types/db'

// POST /api/admin/customers/:id/reminder — note that a WhatsApp payment reminder
// was just opened for this customer (the message itself is sent by the admin).
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const now = nowIST()
  const db = await getDb()
  const res = await db.collection<UserDoc>('users').updateOne({ _id: id }, { $set: { last_reminder_at: now } })
  if (res.matchedCount === 0) return fail('Customer not found', 404)
  return success('Reminder noted', { id, last_reminder_at: now })
}
