// Shared data types. All data lives in the SQLite database on the server (see server/).

export type Role = 'owner' | 'staff'
export type RatePer = 'kg' | 'bag' | 'ton'
export type Grade = 'mixed' | 'big' | 'medium' | 'small'
export type PayMode = 'cash' | 'bank' | 'upi'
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

export interface PaymentEntry {
  date: string
  amount: number
  mode: PayMode
  note?: string
}

/** Shared shape for purchases and sales. `paid` = amount paid (purchase) or received (sale). */
export interface Trade {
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
  mode: PayMode
  notes?: string
  payments: PaymentEntry[]
  createdAt: number
  createdBy: string
  updatedAt?: number
}

export interface Expense {
  id?: number
  date: string
  category: ExpenseCategory
  paidTo: string
  amount: number
  mode: PayMode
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

export interface BusinessProfile {
  name: string
  owner?: string
  phone?: string
  address?: string
  gstin?: string
}
