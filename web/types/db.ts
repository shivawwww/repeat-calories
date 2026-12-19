// MongoDB document shapes — every collection uses a uuid string _id (not ObjectId),
// so these are declared explicitly and passed as generics to db.collection<T>(name).

export interface AddressDoc {
  address_id: string
  label: string
  full_address: string
  area: string
  city: string
  pincode: string
  landmark?: string
  is_default: boolean
  lat?: number
  lng?: number
}

export interface UserDoc {
  _id: string
  name: string
  email: string
  mobile: string
  password_hash: string | null
  auth_provider: 'credentials' | 'google'
  is_active: boolean
  is_admin: boolean
  activation_token: string | null
  activation_token_expires: string | null
  reset_token: string | null
  reset_token_expires: string | null
  fcmTokens: string[]
  addresses: AddressDoc[]
  // Admin-created "walk-in" customer (orders taken over WhatsApp/phone). Cannot log in:
  // password_hash is null, is_active is false, email is a synthetic placeholder.
  is_walkin?: boolean
  walkin_notes?: string
  last_reminder_at?: string
  created_at: string
  updated_at: string
}

export interface NutritionDoc {
  protein_g: number
  carbs_g: number
  fibre_g: number
  calories: number
}

export interface MenuItemDoc {
  _id: string
  name: string
  description: string
  meal_times: string[]
  price: number
  images: string[]
  nutrition: NutritionDoc
  is_available: boolean
  is_featured: boolean
  sort_order?: number
  created_at: string
}

// Compressed image bytes stored directly in Mongo — served back out via
// GET /api/menu/image/[id]. Kept in its own collection (not embedded in
// MenuItemDoc) so listing menu items never has to ship image bytes as JSON.
export interface MenuItemImageDoc {
  _id: string
  mime_type: string
  data: Buffer
  size: number
  created_at: string
}

export interface CartItemDoc {
  menu_item_id: string
  name: string
  price: number
  quantity: number
  image_url: string
}

export interface CartDoc {
  _id: string
  user_id: string
  items: CartItemDoc[]
  total_amount: number
  updated_at: string
}

export interface OrderItemDoc {
  menu_item_id: string
  name: string
  price: number
  quantity: number
  subtotal: number
}

export type MealType = 'lunch' | 'dinner'
export type MealVariant = 'standard' | 'custom'
export type OrderSource = 'online' | 'manual'

// One payment applied to an order. A single customer payment ("receipt") can be
// split across several orders, oldest first — entries share a receipt_id.
export type PaymentMethodKind = 'upi' | 'cash' | 'bank' | 'other' | 'unknown'

export interface PaymentEntryDoc {
  id: string
  receipt_id: string
  amount: number
  method: PaymentMethodKind
  date: string // 'YYYY-MM-DD' the money was received (IST)
  paid_at: string // timestamp the payment was recorded against (IST)
  note?: string
  recorded_at: string
}

export interface OrderDoc {
  _id: string
  order_number: string
  user_id: string
  user_snapshot: { name: string; mobile: string; email: string }
  delivery_address: Omit<AddressDoc, 'is_default'>
  items: OrderItemDoc[]
  subtotal: number
  delivery_charge: number
  total_amount: number
  status: string
  payment_method: 'razorpay' | 'cod' | 'manual'
  payment_status: string
  // Set the moment money actually lands — Razorpay capture, or an admin marking a
  // manual order paid. Drives the dashboard "Today Received" figure.
  paid_at?: string
  // Partial-payment tracking (manual orders). Orders paid before this existed have
  // neither field; treat them as fully paid at paid_at (see lib/payments.ts).
  amount_paid?: number
  payments?: PaymentEntryDoc[]
  // 'online' = placed by a customer through the website; 'manual' = logged by the admin.
  source?: OrderSource
  meal_type?: MealType
  meal_variant?: MealVariant
  razorpay?: {
    razorpay_order_id: string
    razorpay_payment_id?: string
    razorpay_signature?: string
    payment_captured_at?: string
  }
  notes?: string
  created_at: string
  updated_at: string
}

// Standard price per weekday for a meal. 0 means "no standard price that day"
// (e.g. kitchen closed) — the order form won't auto-fill, forcing Custom.
export interface DayPrices {
  sun: number
  mon: number
  tue: number
  wed: number
  thu: number
  fri: number
  sat: number
}

export interface PricingSettingsDoc {
  _id: string
  lunch: DayPrices
  dinner: DayPrices
  updated_at: string
}

export type ExpenseCategory =
  | 'groceries'
  | 'chicken'
  | 'gas'
  | 'packaging'
  | 'delivery'
  | 'staff'
  | 'rent'
  | 'other'

export type ExpenseUnit = 'kg' | 'g' | 'L' | 'ml' | 'pcs' | 'pack' | 'dozen' | 'box' | 'bunch'

export interface ExpenseDoc {
  _id: string
  date: string // 'YYYY-MM-DD' IST
  category: ExpenseCategory
  description: string
  amount: number
  notes?: string
  // Purchase detail (optional — older expenses only have description + amount).
  // `description` holds the item name.
  supplier?: string
  quantity?: number
  unit?: ExpenseUnit
  rate?: number // per unit
  // Missing = paid (all expenses before 2026-12 were logged as already paid).
  payment_status?: 'paid' | 'unpaid'
  payment_method?: PaymentMethodKind
  paid_date?: string // 'YYYY-MM-DD' the supplier was paid
  receipt_id?: string // expense_receipts._id
  created_by: string
  created_at: string
  updated_at: string
}

// Photo / PDF of a supplier bill. Admin-only (served by /api/admin/expenses/receipt/[id]).
export interface ExpenseReceiptDoc {
  _id: string
  mime_type: string
  data: Buffer
  size: number
  created_at: string
}

// ---- Recipe costing ----
export type CostUnit = 'kg' | 'g' | 'L' | 'ml' | 'pcs' | 'dozen' | 'pack' | 'box' | 'bunch' | 'serving'

export interface CostHistoryEntry {
  from: string // 'YYYY-MM-DD' this cost applies from (IST)
  cost_per_unit: number
  source: 'manual' | 'purchase'
}

export interface IngredientDoc {
  _id: string
  name: string
  unit: CostUnit // the unit cost_per_unit is priced in
  cost_per_unit: number
  // Expense item names that are this ingredient (for "latest purchase rate").
  aliases: string[]
  cost_history: CostHistoryEntry[]
  // Warn when stock falls to/below this (ingredient units). 0/missing = no alert.
  reorder_level?: number
  created_at: string
  updated_at: string
}

export interface RecipeLineDoc {
  ingredient_id: string
  quantity: number
  unit: CostUnit
}

export interface RecipeCostSnapshot {
  from: string // 'YYYY-MM-DD'
  food_cost: number
  total_cost: number
  selling_price: number
}

export interface RecipeDoc {
  _id: string
  name: string
  menu_item_id?: string
  lines: RecipeLineDoc[]
  packaging_cost: number
  delivery_cost: number
  other_cost: number
  selling_price: number
  notes?: string
  is_active: boolean
  // One entry per day the cost changed — so past orders keep the cost of their day.
  cost_history: RecipeCostSnapshot[]
  created_at: string
  updated_at: string
}

// settings._id = 'meal_plan': which recipe is the Standard lunch / dinner each weekday.
export interface MealPlanSettingsDoc {
  _id: 'meal_plan'
  lunch: Record<'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat', string | null>
  dinner: Record<'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat', string | null>
  // Recipe that custom orders are costed with; missing/null = same as that day's menu.
  lunch_custom?: Record<'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat', string | null>
  dinner_custom?: Record<'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat', string | null>
  updated_at: string
}

// ---- Inventory ----
export type StockMovementType = 'opening' | 'purchase' | 'usage' | 'wastage' | 'adjustment'

// One change to an ingredient's stock. `quantity` is signed and always in the
// ingredient's own unit (+ in, − out). cost_per_unit is frozen at the time so
// food-cost reports don't change when rates change later.
export interface StockMovementDoc {
  _id: string
  ingredient_id: string
  type: StockMovementType
  quantity: number
  date: string // 'YYYY-MM-DD' IST
  cost_per_unit: number
  expense_id?: string // purchase created from an expense
  production_id?: string // usage created by a production record
  note?: string
  created_at: string
}

// A day's cooking: meals made per recipe → ingredients taken out of stock.
export interface ProductionDoc {
  _id: string
  date: string
  meal: 'lunch' | 'dinner' | 'other'
  items: { recipe_id: string; meals: number }[]
  usage: { ingredient_id: string; quantity: number }[] // ingredient units
  note?: string
  created_at: string
  updated_at: string
}

export interface CounterDoc {
  _id: string
  seq: number
}
