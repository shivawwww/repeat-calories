import { NextRequest } from 'next/server'
import { getCurrentAdmin } from '@/lib/auth'
import { success, fail } from '@/lib/apiResponse'
import { saveReceipt } from '@/lib/expenseReceipts'

export const runtime = 'nodejs'

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

// POST /api/admin/expenses/receipt (multipart, field "file") — photo or PDF of a
// supplier bill. Returns { id, url }; attach it to an expense via receipt_id.
export async function POST(req: NextRequest) {
  const admin = await getCurrentAdmin()
  if (!admin) return fail('Unauthorized', 403)

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!file || !(file instanceof Blob)) return fail('file is required', 400)
  if (file.size > MAX_UPLOAD_BYTES) return fail('File must be under 10MB', 400)

  try {
    const saved = await saveReceipt(Buffer.from(await file.arrayBuffer()), file.type)
    return success('Receipt uploaded', saved, { status: 201 })
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'Could not process file', 400)
  }
}
