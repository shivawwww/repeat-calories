import sharp from 'sharp'
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '@/lib/db'
import { nowIST } from '@/lib/datetime'
import { ExpenseReceiptDoc } from '@/types/db'

// Supplier bills: photos are shrunk to a readable WebP; PDFs are stored as-is.
// Kept small so the Atlas free tier (512MB) holds thousands of them.
const MAX_DIMENSION = 1600
const MAX_IMAGE_BYTES = 600_000
const MAX_PDF_BYTES = 1_500_000

export const receiptUrl = (id: string) => `/api/admin/expenses/receipt/${id}`

export async function saveReceipt(raw: Buffer, mime: string): Promise<{ id: string; url: string; size: number }> {
  let data: Buffer
  let mime_type: string
  if (mime === 'application/pdf') {
    if (raw.length > MAX_PDF_BYTES) throw new Error('PDF must be under 1.5MB — take a photo instead')
    if (raw.subarray(0, 5).toString() !== '%PDF-') throw new Error('Not a valid PDF')
    data = raw
    mime_type = mime
  } else if (mime.startsWith('image/')) {
    data = await sharp(raw)
      .rotate()
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 68 })
      .toBuffer()
    if (data.length > MAX_IMAGE_BYTES) {
      data = await sharp(data).resize({ width: 1100, height: 1100, fit: 'inside' }).webp({ quality: 55 }).toBuffer()
    }
    if (data.length > MAX_IMAGE_BYTES) throw new Error('Photo is too large even after compression')
    mime_type = 'image/webp'
  } else {
    throw new Error('Upload a photo or a PDF')
  }

  const doc: ExpenseReceiptDoc = { _id: uuidv4(), mime_type, data, size: data.length, created_at: nowIST() }
  const db = await getDb()
  await db.collection<ExpenseReceiptDoc>('expense_receipts').insertOne(doc)
  return { id: doc._id, url: receiptUrl(doc._id), size: doc.size }
}

export async function deleteReceipt(id: string | undefined): Promise<void> {
  if (!id) return
  const db = await getDb()
  await db.collection<ExpenseReceiptDoc>('expense_receipts').deleteOne({ _id: id })
}
