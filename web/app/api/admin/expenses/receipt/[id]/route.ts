import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'
import { getCurrentAdmin } from '@/lib/auth'
import { ExpenseReceiptDoc } from '@/types/db'

export const runtime = 'nodejs'

// GET /api/admin/expenses/receipt/:id — admin only (bills can carry supplier details).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await getCurrentAdmin()
  if (!admin) return new NextResponse('Unauthorized', { status: 403 })

  const { id } = await params
  const db = await getDb()
  const doc = await db.collection<ExpenseReceiptDoc>('expense_receipts').findOne({ _id: id })
  if (!doc) return new NextResponse('Not found', { status: 404 })

  const bytes = doc.data instanceof Uint8Array ? doc.data : Buffer.from((doc.data as unknown as { buffer: Uint8Array }).buffer)
  return new NextResponse(new Blob([bytes as BlobPart]), {
    headers: {
      'Content-Type': doc.mime_type,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, max-age=86400',
    },
  })
}
