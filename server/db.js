// SQLite database (Node's built-in node:sqlite, no native install needed).
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  if (file !== ':memory:') {
    // Only this computer user may read the business data (no effect on Windows, which uses the folder's own rules).
    fs.chmodSync(file, 0o600)
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner','staff')),
      salt TEXT NOT NULL,
      hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      remember INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS parties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK (type IN ('supplier','customer')),
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      opening_balance REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      UNIQUE (type, name COLLATE NOCASE)
    );

    -- purchases and sales share one shape; kind says which.
    -- net_kg = gross_kg - less_kg (soil, leaves, damaged). All weights are kept in kg.
    CREATE TABLE IF NOT EXISTS trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK (kind IN ('purchases','sales')),
      bill_no TEXT NOT NULL,
      date TEXT NOT NULL,
      party_id INTEGER NOT NULL REFERENCES parties(id),
      vehicle_no TEXT NOT NULL DEFAULT '',
      grade TEXT NOT NULL DEFAULT 'mixed' CHECK (grade IN ('mixed','big','medium','small')),
      bags INTEGER NOT NULL DEFAULT 0,
      gross_kg REAL NOT NULL,
      less_kg REAL NOT NULL DEFAULT 0,
      net_kg REAL NOT NULL,
      rate REAL NOT NULL,
      rate_per TEXT NOT NULL CHECK (rate_per IN ('kg','bag','ton')),
      total REAL NOT NULL,
      paid REAL NOT NULL DEFAULT 0,
      balance REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'cash',
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      updated_at INTEGER,
      UNIQUE (kind, bill_no)
    );
    CREATE INDEX IF NOT EXISTS trades_kind_date ON trades(kind, date);
    CREATE INDEX IF NOT EXISTS trades_party ON trades(party_id);

    CREATE TABLE IF NOT EXISTS trade_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trade_id INTEGER NOT NULL REFERENCES trades(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      amount REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'cash',
      note TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS trade_payments_trade ON trade_payments(trade_id);

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('lorry','labour','packing','market','other')),
      paid_to TEXT NOT NULL,
      amount REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'cash',
      vehicle_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      created_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS expenses_date ON expenses(date);

    -- stock changes that are not a purchase or a sale: spoiled beetroot goes out, opening or extra stock comes in
    CREATE TABLE IF NOT EXISTS stock_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('waste','add')),
      kg REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      created_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS stock_entries_date ON stock_entries(date);

    -- the dealer's own bank accounts; bank, UPI and cheque payments can name one
    CREATE TABLE IF NOT EXISTS bank_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_name TEXT NOT NULL,
      holder TEXT NOT NULL DEFAULT '',
      account_no TEXT NOT NULL DEFAULT '',
      ifsc TEXT NOT NULL DEFAULT '',
      branch TEXT NOT NULL DEFAULT '',
      upi_id TEXT NOT NULL DEFAULT '',
      opening_balance REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    -- the owner's own money, kept apart from the business.
    -- opening, add and credit raise the capital balance; deposit and withdraw lower it
    CREATE TABLE IF NOT EXISTS capital (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('opening','add','credit','deposit','withdraw')),
      person TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'cash',
      bank_account_id INTEGER,
      notes TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      created_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS capital_date ON capital(date);

    -- weighbridge slip photos, kept apart so the main data stays small
    CREATE TABLE IF NOT EXISTS trade_photos (
      trade_id INTEGER PRIMARY KEY REFERENCES trades(id) ON DELETE CASCADE,
      data TEXT NOT NULL
    );

    -- who did what, for the owner to check
    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at INTEGER NOT NULL,
      username TEXT NOT NULL,
      text TEXT NOT NULL
    );
  `)
  // Columns added in version 1.3: add them to data files from older versions.
  addColumns(db, 'trades', {
    // weighbridge: loaded lorry - empty lorry = gross_kg
    loaded_kg: 'REAL',
    empty_kg: 'REAL',
    slip_no: "TEXT NOT NULL DEFAULT ''",
    // extra lines on the bill, a JSON list of { label, amount, sign }; sign is 1 or -1
    charges: "TEXT NOT NULL DEFAULT '[]'",
    bank_account_id: 'INTEGER',
  })
  for (const t of ['trade_payments', 'expenses']) addColumns(db, t, { bank_account_id: 'INTEGER' })
  return db
}

function addColumns(db, table, cols) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name))
  for (const [name, type] of Object.entries(cols)) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
}

/** Runs fn inside a transaction; rolls back on error. */
export function tx(db, fn) {
  db.exec('BEGIN')
  try {
    const r = fn()
    db.exec('COMMIT')
    return r
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

/** Writes one line in the activity list and keeps the newest 5,000. */
export function logActivity(db, username, text) {
  const id = Number(db.prepare('INSERT INTO activity (at, username, text) VALUES (?, ?, ?)').run(Date.now(), username, text).lastInsertRowid)
  db.prepare('DELETE FROM activity WHERE id <= ?').run(id - 5000)
}

export function getSetting(db, key, fallback) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
  return row ? JSON.parse(row.value) : fallback
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value))
}

export function nextBillNo(db, kind) {
  const key = `counter:${kind}`
  const n = (getSetting(db, key, 0) || 0) + 1
  setSetting(db, key, n)
  return `${kind === 'sales' ? 'S' : 'B'}-${String(n).padStart(4, '0')}`
}

/* Row mappers: database columns (snake_case) to the API's shape (camelCase). */
export const toUser = (u) => u && { id: u.id, username: u.username, fullName: u.full_name, role: u.role, active: !!u.active, createdAt: u.created_at }
export const toParty = (p) => ({ id: p.id, type: p.type, name: p.name, phone: p.phone, address: p.address, openingBalance: p.opening_balance, notes: p.notes, createdAt: p.created_at })
export const toExpense = (e) => ({ id: e.id, date: e.date, category: e.category, paidTo: e.paid_to, amount: e.amount, mode: e.mode, bankAccountId: e.bank_account_id ?? undefined, vehicleNo: e.vehicle_no, notes: e.notes, createdAt: e.created_at, createdBy: e.created_by })
export const toStock = (s) => ({ id: s.id, date: s.date, kind: s.kind, kg: s.kg, reason: s.reason, createdAt: s.created_at, createdBy: s.created_by })
export const toPayment = (p) => ({ date: p.date, amount: p.amount, mode: p.mode, bankAccountId: p.bank_account_id ?? undefined, note: p.note || undefined })
export const toCapital = (c) => ({ id: c.id, date: c.date, type: c.type, person: c.person, amount: c.amount, mode: c.mode, bankAccountId: c.bank_account_id ?? undefined, notes: c.notes, createdAt: c.created_at, createdBy: c.created_by })
/** Staff only need to recognise an account, so they get its name and last 4 digits. */
export const toBankAccount = (a, full) => ({
  id: a.id,
  bankName: a.bank_name,
  last4: a.account_no.slice(-4),
  active: !!a.active,
  ...(full && { holder: a.holder, accountNo: a.account_no, ifsc: a.ifsc, branch: a.branch, upiId: a.upi_id, openingBalance: a.opening_balance }),
})
export const toTrade = (t, payments = []) => ({
  id: t.id,
  billNo: t.bill_no,
  date: t.date,
  partyId: t.party_id,
  partyName: t.party_name,
  vehicleNo: t.vehicle_no,
  grade: t.grade,
  bags: t.bags,
  grossKg: t.gross_kg,
  lessKg: t.less_kg,
  netKg: t.net_kg,
  rate: t.rate,
  ratePer: t.rate_per,
  total: t.total,
  paid: t.paid,
  balance: t.balance,
  mode: t.mode,
  bankAccountId: t.bank_account_id ?? undefined,
  loadedKg: t.loaded_kg ?? undefined,
  emptyKg: t.empty_kg ?? undefined,
  slipNo: t.slip_no || undefined,
  hasPhoto: !!t.has_photo,
  charges: JSON.parse(t.charges),
  notes: t.notes,
  payments,
  createdAt: t.created_at,
  createdBy: t.created_by,
  updatedAt: t.updated_at ?? undefined,
})
