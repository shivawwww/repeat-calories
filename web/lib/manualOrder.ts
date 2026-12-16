import { Db } from 'mongodb'
import { v4 as uuidv4 } from 'uuid'
import { generateOrderNumber, OrderNumberKind } from '@/lib/orderNumber'
import { istDateAtNoon, nowIST } from '@/lib/datetime'
import { MealType, MealVariant, OrderDoc, PaymentMethodKind, UserDoc } from '@/types/db'

const MEAL_TITLE: Record<MealType, string> = { lunch: 'Lunch', dinner: 'Dinner' }
const VARIANT_LABEL: Record<MealVariant, string> = { standard: 'Standard', custom: 'Custom' }

export function mealLabel(meal: MealType, variant: MealVariant): string {
  return `${MEAL_TITLE[meal]} — ${VARIANT_LABEL[variant]}`
}

export interface ManualOrderInput {
  user: Pick<UserDoc, '_id' | 'name' | 'mobile' | 'email' | 'addresses'>
  date: string // 'YYYY-MM-DD'
  meal_type: MealType
  meal_variant: MealVariant
  amount: number // unit price
  quantity?: number // defaults to 1
  paid: boolean
  // How it was paid when `paid` (defaults to 'unknown', e.g. historical imports).
  payment_method?: PaymentMethodKind
  notes?: string
  numberKind?: Extract<OrderNumberKind, 'manual' | 'legacy'>
}

// One hand-logged order (walk-in or historical import). Mirrors the shape the
// Razorpay flow writes so the admin Orders views render it unchanged.
export async function buildManualOrder(db: Db, input: ManualOrderInput): Promise<OrderDoc> {
  const { user } = input
  const addr = user.addresses?.find((a) => a.is_default) ?? user.addresses?.[0]
  const now = nowIST()
  const name = mealLabel(input.meal_type, input.meal_variant)
  const qty = input.quantity && input.quantity > 0 ? Math.floor(input.quantity) : 1
  const total = input.amount * qty
  const paidAt = istDateAtNoon(input.date)

  return {
    _id: uuidv4(),
    order_number: await generateOrderNumber(db, input.numberKind ?? 'manual'),
    user_id: user._id,
    user_snapshot: { name: user.name, mobile: user.mobile, email: user.email ?? '' },
    delivery_address: {
      address_id: addr?.address_id ?? '',
      label: addr?.label ?? '',
      full_address: addr?.full_address ?? '',
      area: addr?.area ?? '',
      city: addr?.city ?? 'Coimbatore',
      pincode: addr?.pincode ?? '',
      landmark: addr?.landmark,
      lat: addr?.lat,
      lng: addr?.lng,
    },
    items: [{ menu_item_id: '', name, price: input.amount, quantity: qty, subtotal: total }],
    subtotal: total,
    delivery_charge: 0,
    total_amount: total,
    status: 'confirmed',
    payment_method: 'manual',
    payment_status: input.paid ? 'paid' : 'pending',
    paid_at: input.paid ? paidAt : undefined,
    amount_paid: input.paid ? total : 0,
    payments: input.paid
      ? [
          {
            id: uuidv4(),
            receipt_id: uuidv4(),
            amount: total,
            method: input.payment_method ?? 'unknown',
            date: input.date,
            paid_at: paidAt,
            recorded_at: now,
          },
        ]
      : [],
    source: 'manual',
    meal_type: input.meal_type,
    meal_variant: input.meal_variant,
    notes: input.notes,
    created_at: istDateAtNoon(input.date),
    updated_at: now,
  }
}
