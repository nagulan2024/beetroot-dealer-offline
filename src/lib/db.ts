// Shared data types. All data lives in the SQLite database on the server (see server/).

export type Role = 'owner' | 'staff'
export type RatePer = 'kg' | 'bag' | 'ton'
export type Grade = 'mixed' | 'big' | 'medium' | 'small'
export type PayMode = 'cash' | 'bank' | 'upi' | 'cheque'
export type PartyType = 'supplier' | 'customer'
export type ExpenseCategory = 'lorry' | 'labour' | 'packing' | 'market' | 'other'

export interface User {
  id?: number
  username: string
  fullName: string
  role: Role
  active: boolean
  createdAt: number
}

export interface Party {
  id?: number
  type: PartyType
  name: string
  phone?: string
  address?: string
  openingBalance: number
  notes?: string
  createdAt: number
}

/** How money was paid. Bank, UPI and cheque can name one of the dealer's bank accounts. */
export interface PaidBy {
  mode: PayMode
  bankAccountId?: number
}

export interface PaymentEntry extends PaidBy {
  date: string
  amount: number
  note?: string
}

/** An extra line on a bill: added to the total (1) or taken off it (-1). */
export interface Charge {
  label: string
  amount: number
  sign: 1 | -1
}

/** Shared shape for purchases and sales. `paid` = amount paid (purchase) or received (sale). */
export interface Trade extends PaidBy {
  id?: number
  billNo: string
  date: string // yyyy-mm-dd
  partyId: number
  partyName: string
  vehicleNo?: string
  grade: Grade
  bags: number
  grossKg: number
  /** Soil, leaves and damaged pieces taken off the weight. */
  lessKg: number
  netKg: number
  rate: number
  ratePer: RatePer
  total: number
  paid: number
  balance: number
  charges: Charge[]
  /** Weighbridge: grossKg = loadedKg - emptyKg. */
  loadedKg?: number
  emptyKg?: number
  slipNo?: string
  hasPhoto?: boolean
  notes?: string
  payments: PaymentEntry[]
  createdAt: number
  createdBy: string
  updatedAt?: number
}

export interface Expense extends PaidBy {
  id?: number
  date: string
  category: ExpenseCategory
  paidTo: string
  amount: number
  vehicleNo?: string
  notes?: string
  createdAt: number
  createdBy: string
}

/** Beetroot that left stock without a sale (waste) or came in without a purchase (add). */
export interface StockEntry {
  id?: number
  date: string
  kind: 'waste' | 'add'
  kg: number
  reason?: string
  createdAt: number
  createdBy: string
}

/** One of the dealer's own accounts. Staff get only the bank name and the last 4 digits. */
export interface BankAccount {
  id: number
  bankName: string
  last4: string
  active: boolean
  holder?: string
  accountNo?: string
  ifsc?: string
  branch?: string
  upiId?: string
  openingBalance?: number
}

export type CapitalType = 'opening' | 'add' | 'credit' | 'deposit' | 'withdraw'

/** The owner's own money, kept apart from the business. */
export interface CapitalEntry extends PaidBy {
  id: number
  date: string
  type: CapitalType
  person: string
  amount: number
  notes: string
  createdAt: number
  createdBy: string
}

export interface BusinessProfile {
  name: string
  owner?: string
  phone?: string
  address?: string
  gstin?: string
}
