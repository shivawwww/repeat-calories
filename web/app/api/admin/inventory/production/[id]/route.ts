import { NextRequest } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { deleteProduction } from '@/lib/inventoryServer'

// DELETE /api/admin/inventory/production/:id — remove a production record and
// put its ingredients back into stock.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const { id } = await params
  const db = await getDb()
  if (!(await deleteProduction(db, id))) return fail('Production record not found', 404)
  return success('Production removed', { id })
}
