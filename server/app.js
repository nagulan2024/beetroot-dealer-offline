import os from 'node:os'
import express from 'express'
import { getSetting, nextBillNo, setSetting, toExpense, toParty, toStock, toTrade, toUser, tx } from './db.js'
import { authenticate, createSession, hashPassword, ownerOnly, verifyPassword } from './auth.js'
import { loadSampleData } from './sample.js'

const APP = 'beetroot-dealer-offline'
const KINDS = ['purchases', 'sales']
const MODES = ['cash', 'bank', 'upi']
const CATEGORIES = ['lorry', 'labour', 'packing', 'market', 'other']
const GRADES = ['mixed', 'big', 'medium', 'small']
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max)
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN)
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
const round3 = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000
const USERNAME = /^[a-z0-9._-]{3,40}$/

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
const bad = (msg) => {
  throw new HttpError(400, msg)
}

export function createApp(db, { dbFile = '' } = {}) {
  const app = express()
  app.use(express.json({ limit: '50mb' }))
  const auth = authenticate(db)
  const q = (sql) => db.prepare(sql)

  /* ---------- setup + login ---------- */
  app.get('/api/status', (_req, res) => {
    const users = q('SELECT COUNT(*) n FROM users').get().n
    res.json({ needsSetup: users === 0, business: getSetting(db, 'business', null) })
  })

  app.post('/api/setup', (req, res) => {
    if (q('SELECT COUNT(*) n FROM users').get().n > 0) throw new HttpError(409, 'Setup is already done')
    const { business, fullName, username, password } = req.body || {}
    if (!str(business)) bad('Business name is required')
    const u = checkNewUser({ fullName, username, password })
    const id = tx(db, () => {
      const r = insertUser({ ...u, role: 'owner' })
      setSetting(db, 'business', { name: str(business, 120), owner: str(fullName, 120) })
      return Number(r.lastInsertRowid)
    })
    res.json({ token: createSession(db, id, false), user: toUser(q('SELECT * FROM users WHERE id = ?').get(id)) })
  })

  app.post('/api/login', (req, res) => {
    const { username, password, remember } = req.body || {}
    const u = q('SELECT * FROM users WHERE username = ?').get(str(username).toLowerCase())
    if (!u || !verifyPassword(String(password || ''), u.salt, u.hash)) throw new HttpError(401, 'Wrong username or password')
    if (!u.active) throw new HttpError(403, 'This account is disabled. Ask the owner to enable it.')
    q('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())
    res.json({ token: createSession(db, u.id, !!remember), user: toUser(u) })
  })

  app.use('/api', auth)

  app.post('/api/logout', (req, res) => {
    q('DELETE FROM sessions WHERE token = ?').run(req.token)
    res.json({ ok: true })
  })
  app.get('/api/me', (req, res) => res.json({ user: req.user }))
  app.post('/api/me/password', (req, res) => {
    const { current, next } = req.body || {}
    const u = q('SELECT * FROM users WHERE id = ?').get(req.user.id)
    if (!verifyPassword(String(current || ''), u.salt, u.hash)) bad('Current password is wrong')
    if (String(next || '').length < 6) bad('New password must be at least 6 characters')
    const { salt, hash } = hashPassword(String(next))
    q('UPDATE users SET salt = ?, hash = ? WHERE id = ?').run(salt, hash, u.id)
    q('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(u.id, req.token)
    res.json({ ok: true })
  })

  /* ---------- all business data in one call ---------- */
  app.get('/api/data', (_req, res) => res.json(allData()))

  function allData() {
    const payments = new Map()
    for (const p of q('SELECT * FROM trade_payments ORDER BY id').all()) {
      if (!payments.has(p.trade_id)) payments.set(p.trade_id, [])
      payments.get(p.trade_id).push({ date: p.date, amount: p.amount, mode: p.mode, note: p.note || undefined })
    }
    const trades = (kind) =>
      q('SELECT t.*, p.name party_name FROM trades t JOIN parties p ON p.id = t.party_id WHERE t.kind = ? ORDER BY t.date DESC, t.created_at DESC, t.id DESC')
        .all(kind)
        .map((t) => toTrade(t, payments.get(t.id) || []))
    return {
      parties: q('SELECT * FROM parties ORDER BY name COLLATE NOCASE').all().map(toParty),
      purchases: trades('purchases'),
      sales: trades('sales'),
      expenses: q('SELECT * FROM expenses ORDER BY date DESC, created_at DESC, id DESC').all().map(toExpense),
      stock: q('SELECT * FROM stock_entries ORDER BY date DESC, created_at DESC, id DESC').all().map(toStock),
    }
  }

  /* ---------- settings ---------- */
  app.get('/api/settings/business', (_req, res) => res.json(getSetting(db, 'business', { name: 'Beetroot Dealer' })))
  app.put('/api/settings/business', ownerOnly, (req, res) => {
    const b = req.body || {}
    if (!str(b.name)) bad('Business name is required')
    const v = { name: str(b.name, 120), owner: str(b.owner, 120), phone: str(b.phone, 40), address: str(b.address, 300), gstin: str(b.gstin, 30).toUpperCase() }
    setSetting(db, 'business', v)
    res.json(v)
  })

  /* ---------- suppliers / customers ---------- */
  const partyInput = (b) => {
    const name = str(b.name, 120)
    if (!name) bad('Name is required')
    const opening = num(b.openingBalance || 0)
    if (Number.isNaN(opening)) bad('Opening balance must be a number')
    return { name, phone: str(b.phone, 40), address: str(b.address, 300), opening_balance: round2(opening), notes: str(b.notes, 1000) }
  }
  const dupParty = (type, name, id = 0) => q('SELECT id FROM parties WHERE type = ? AND name = ? COLLATE NOCASE AND id != ?').get(type, name, id)

  app.post('/api/parties', (req, res) => {
    const type = req.body?.type
    if (!['supplier', 'customer'].includes(type)) bad('Unknown party type')
    const p = partyInput(req.body)
    if (dupParty(type, p.name)) bad(`A ${type} named "${p.name}" already exists`)
    const r = q('INSERT INTO parties (type, name, phone, address, opening_balance, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(type, p.name, p.phone, p.address, p.opening_balance, p.notes, Date.now())
    res.json(toParty(q('SELECT * FROM parties WHERE id = ?').get(r.lastInsertRowid)))
  })

  app.put('/api/parties/:id', (req, res) => {
    const cur = q('SELECT * FROM parties WHERE id = ?').get(Number(req.params.id))
    if (!cur) throw new HttpError(404, 'Not found')
    const p = partyInput(req.body)
    if (dupParty(cur.type, p.name, cur.id)) bad(`A ${cur.type} named "${p.name}" already exists`)
    q('UPDATE parties SET name = ?, phone = ?, address = ?, opening_balance = ?, notes = ? WHERE id = ?').run(p.name, p.phone, p.address, p.opening_balance, p.notes, cur.id)
    res.json(toParty(q('SELECT * FROM parties WHERE id = ?').get(cur.id)))
  })

  app.delete('/api/parties/:id', ownerOnly, (req, res) => {
    const id = Number(req.params.id)
    const used = q('SELECT COUNT(*) n FROM trades WHERE party_id = ?').get(id).n
    if (used) bad(`Cannot delete: this party has ${used} entries`)
    q('DELETE FROM parties WHERE id = ?').run(id)
    res.json({ ok: true })
  })

  /* ---------- purchases / sales ---------- */
  const kindParam = (req) => {
    if (!KINDS.includes(req.params.kind)) throw new HttpError(404, 'Not found')
    return req.params.kind
  }
  const tradeInput = (kind, b) => {
    if (!isDate(b.date)) bad('Date is required')
    const partyName = str(b.partyName, 120)
    if (!partyName) bad(kind === 'sales' ? 'Customer name is required' : 'Supplier name is required')
    const bags = num(b.bags || 0)
    const gross = round3(num(b.grossKg))
    const less = round3(num(b.lessKg || 0))
    const rate = num(b.rate)
    const paid = round2(num(b.paid || 0))
    if (!Number.isInteger(bags) || bags < 0) bad('Bags must be a whole number')
    if (!(gross > 0)) bad('Weight must be more than 0')
    if (!(less >= 0)) bad('Less weight cannot be negative')
    if (less >= gross) bad('Less weight must be smaller than the total weight')
    if (!(rate > 0)) bad('Rate must be more than 0')
    if (!['kg', 'bag', 'ton'].includes(b.ratePer)) bad('Rate must be per kg, bag or ton')
    if (b.ratePer === 'bag' && !bags) bad('Enter the number of bags to use a rate per bag')
    const net = round3(gross - less)
    const total = round2(rate * (b.ratePer === 'bag' ? bags : b.ratePer === 'ton' ? net / 1000 : net))
    if (Number.isNaN(paid) || paid < 0) bad('Amount paid cannot be negative')
    if (paid > total + 0.004) bad('Amount paid cannot be more than the total')
    return {
      date: b.date,
      partyName,
      vehicle_no: str(b.vehicleNo, 30).toUpperCase(),
      grade: GRADES.includes(b.grade) ? b.grade : 'mixed',
      bags,
      gross_kg: gross,
      less_kg: less,
      net_kg: net,
      rate,
      rate_per: b.ratePer,
      total,
      paid,
      balance: round2(total - paid),
      mode: MODES.includes(b.mode) ? b.mode : 'cash',
      notes: str(b.notes, 1000),
    }
  }
  const partyFor = (kind, name) => {
    const type = kind === 'sales' ? 'customer' : 'supplier'
    const found = q('SELECT id FROM parties WHERE type = ? AND name = ? COLLATE NOCASE').get(type, name)
    if (found) return found.id
    return Number(q('INSERT INTO parties (type, name, created_at) VALUES (?, ?, ?)').run(type, name, Date.now()).lastInsertRowid)
  }
  const addPayment = (tradeId, p) => q('INSERT INTO trade_payments (trade_id, date, amount, mode, note) VALUES (?, ?, ?, ?, ?)').run(tradeId, p.date, p.amount, p.mode, p.note || '')
  const oneTrade = (id) => {
    const t = q('SELECT t.*, p.name party_name FROM trades t JOIN parties p ON p.id = t.party_id WHERE t.id = ?').get(id)
    const pays = q('SELECT date, amount, mode, note FROM trade_payments WHERE trade_id = ? ORDER BY id').all(id).map((p) => ({ ...p, note: p.note || undefined }))
    return toTrade(t, pays)
  }

  app.post('/api/trades/:kind', (req, res) => {
    const kind = kindParam(req)
    const t = tradeInput(kind, req.body || {})
    const id = tx(db, () => {
      const partyId = partyFor(kind, t.partyName)
      const billNo = nextBillNo(db, kind)
      const r = q(
        `INSERT INTO trades (kind, bill_no, date, party_id, vehicle_no, grade, bags, gross_kg, less_kg, net_kg, rate, rate_per, total, paid, balance, mode, notes, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(kind, billNo, t.date, partyId, t.vehicle_no, t.grade, t.bags, t.gross_kg, t.less_kg, t.net_kg, t.rate, t.rate_per, t.total, t.paid, t.balance, t.mode, t.notes, Date.now(), req.user.username)
      const id = Number(r.lastInsertRowid)
      if (t.paid > 0) addPayment(id, { date: t.date, amount: t.paid, mode: t.mode })
      return id
    })
    res.json(oneTrade(id))
  })

  app.put('/api/trades/:kind/:id', (req, res) => {
    const kind = kindParam(req)
    const cur = q('SELECT * FROM trades WHERE id = ? AND kind = ?').get(Number(req.params.id), kind)
    if (!cur) throw new HttpError(404, 'Not found')
    const t = tradeInput(kind, req.body || {})
    tx(db, () => {
      const partyId = partyFor(kind, t.partyName)
      q(
        `UPDATE trades SET date = ?, party_id = ?, vehicle_no = ?, grade = ?, bags = ?, gross_kg = ?, less_kg = ?, net_kg = ?, rate = ?, rate_per = ?, total = ?, paid = ?, balance = ?, mode = ?, notes = ?, updated_at = ? WHERE id = ?`,
      ).run(t.date, partyId, t.vehicle_no, t.grade, t.bags, t.gross_kg, t.less_kg, t.net_kg, t.rate, t.rate_per, t.total, t.paid, t.balance, t.mode, t.notes, Date.now(), cur.id)
      // Keep the payment history adding up to the paid amount.
      const pays = q('SELECT * FROM trade_payments WHERE trade_id = ?').all(cur.id)
      if (pays.length === 1 && pays[0].date === cur.date && !pays[0].note) {
        // Only the payment made with the bill itself: correct it together with the bill.
        q('DELETE FROM trade_payments WHERE id = ?').run(pays[0].id)
        if (t.paid > 0) addPayment(cur.id, { date: t.date, amount: t.paid, mode: t.mode })
      } else {
        const diff = round2(t.paid - pays.reduce((a, p) => a + p.amount, 0))
        if (Math.abs(diff) > 0.004) addPayment(cur.id, { date: pays.length ? today() : t.date, amount: diff, mode: t.mode, note: pays.length ? 'Adjusted on edit' : '' })
      }
    })
    res.json(oneTrade(cur.id))
  })

  app.post('/api/trades/:kind/:id/payments', (req, res) => {
    const kind = kindParam(req)
    const cur = q('SELECT * FROM trades WHERE id = ? AND kind = ?').get(Number(req.params.id), kind)
    if (!cur) throw new HttpError(404, 'Not found')
    const b = req.body || {}
    const amount = round2(num(b.amount))
    if (!isDate(b.date)) bad('Date is required')
    if (!(amount > 0)) bad('Enter an amount more than 0')
    if (amount > cur.balance + 0.004) bad('Amount cannot be more than the balance')
    tx(db, () => {
      const paid = round2(cur.paid + amount)
      q('UPDATE trades SET paid = ?, balance = ?, updated_at = ? WHERE id = ?').run(paid, round2(cur.total - paid), Date.now(), cur.id)
      addPayment(cur.id, { date: b.date, amount, mode: MODES.includes(b.mode) ? b.mode : 'cash', note: str(b.note, 300) })
    })
    res.json(oneTrade(cur.id))
  })

  app.delete('/api/trades/:kind/:id', ownerOnly, (req, res) => {
    const kind = kindParam(req)
    q('DELETE FROM trades WHERE id = ? AND kind = ?').run(Number(req.params.id), kind)
    res.json({ ok: true })
  })

  /* ---------- outgoing payments ---------- */
  const expenseInput = (b) => {
    if (!isDate(b.date)) bad('Date is required')
    if (!CATEGORIES.includes(b.category)) bad('Choose the expense type')
    const paidTo = str(b.paidTo, 120)
    if (!paidTo) bad('Enter who was paid')
    const amount = round2(num(b.amount))
    if (!(amount > 0)) bad('Amount must be more than 0')
    return { date: b.date, category: b.category, paid_to: paidTo, amount, mode: MODES.includes(b.mode) ? b.mode : 'cash', vehicle_no: str(b.vehicleNo, 30).toUpperCase(), notes: str(b.notes, 1000) }
  }
  app.post('/api/expenses', (req, res) => {
    const e = expenseInput(req.body || {})
    const r = q('INSERT INTO expenses (date, category, paid_to, amount, mode, vehicle_no, notes, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(e.date, e.category, e.paid_to, e.amount, e.mode, e.vehicle_no, e.notes, Date.now(), req.user.username)
    res.json(toExpense(q('SELECT * FROM expenses WHERE id = ?').get(r.lastInsertRowid)))
  })
  app.put('/api/expenses/:id', (req, res) => {
    const id = Number(req.params.id)
    if (!q('SELECT id FROM expenses WHERE id = ?').get(id)) throw new HttpError(404, 'Not found')
    const e = expenseInput(req.body || {})
    q('UPDATE expenses SET date = ?, category = ?, paid_to = ?, amount = ?, mode = ?, vehicle_no = ?, notes = ? WHERE id = ?').run(e.date, e.category, e.paid_to, e.amount, e.mode, e.vehicle_no, e.notes, id)
    res.json(toExpense(q('SELECT * FROM expenses WHERE id = ?').get(id)))
  })
  app.delete('/api/expenses/:id', ownerOnly, (req, res) => {
    q('DELETE FROM expenses WHERE id = ?').run(Number(req.params.id))
    res.json({ ok: true })
  })

  /* ---------- stock: spoiled or added beetroot ---------- */
  const stockInput = (b) => {
    if (!isDate(b.date)) bad('Date is required')
    if (!['waste', 'add'].includes(b.kind)) bad('Choose spoiled or added stock')
    const kg = round3(num(b.kg))
    if (!(kg > 0)) bad('Weight must be more than 0')
    return { date: b.date, kind: b.kind, kg, reason: str(b.reason, 300) }
  }
  app.post('/api/stock', (req, res) => {
    const s = stockInput(req.body || {})
    const r = q('INSERT INTO stock_entries (date, kind, kg, reason, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)').run(s.date, s.kind, s.kg, s.reason, Date.now(), req.user.username)
    res.json(toStock(q('SELECT * FROM stock_entries WHERE id = ?').get(r.lastInsertRowid)))
  })
  app.put('/api/stock/:id', (req, res) => {
    const id = Number(req.params.id)
    if (!q('SELECT id FROM stock_entries WHERE id = ?').get(id)) throw new HttpError(404, 'Not found')
    const s = stockInput(req.body || {})
    q('UPDATE stock_entries SET date = ?, kind = ?, kg = ?, reason = ? WHERE id = ?').run(s.date, s.kind, s.kg, s.reason, id)
    res.json(toStock(q('SELECT * FROM stock_entries WHERE id = ?').get(id)))
  })
  app.delete('/api/stock/:id', ownerOnly, (req, res) => {
    q('DELETE FROM stock_entries WHERE id = ?').run(Number(req.params.id))
    res.json({ ok: true })
  })

  /* ---------- users (owner) ---------- */
  function checkNewUser({ fullName, username, password }) {
    const u = { fullName: str(fullName, 120), username: str(username, 40).toLowerCase(), password: String(password || '') }
    if (!u.fullName) bad('Full name is required')
    if (!USERNAME.test(u.username)) bad('Username: at least 3 letters or numbers, no spaces')
    if (u.password.length < 6) bad('Password must be at least 6 characters')
    if (q('SELECT id FROM users WHERE username = ?').get(u.username)) bad('That username is already taken')
    return u
  }
  function insertUser(u) {
    const { salt, hash } = hashPassword(u.password)
    return q('INSERT INTO users (username, full_name, role, salt, hash, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)').run(u.username, u.fullName, u.role, salt, hash, Date.now())
  }
  const activeOwners = () => q("SELECT COUNT(*) n FROM users WHERE role = 'owner' AND active = 1").get().n

  app.get('/api/users', ownerOnly, (_req, res) => res.json(q('SELECT * FROM users ORDER BY id').all().map(toUser)))
  app.post('/api/users', ownerOnly, (req, res) => {
    const role = req.body?.role === 'owner' ? 'owner' : 'staff'
    const u = checkNewUser(req.body || {})
    const r = insertUser({ ...u, role })
    res.json(toUser(q('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid)))
  })
  app.put('/api/users/:id', ownerOnly, (req, res) => {
    const u = q('SELECT * FROM users WHERE id = ?').get(Number(req.params.id))
    if (!u) throw new HttpError(404, 'Not found')
    const b = req.body || {}
    if (typeof b.active === 'boolean' && b.active !== !!u.active) {
      if (u.id === req.user.id) bad('You cannot disable your own account')
      if (!b.active && u.role === 'owner' && activeOwners() <= 1) bad('At least one active owner is required')
      q('UPDATE users SET active = ? WHERE id = ?').run(b.active ? 1 : 0, u.id)
      if (!b.active) q('DELETE FROM sessions WHERE user_id = ?').run(u.id)
    }
    if (b.password !== undefined) {
      if (String(b.password).length < 6) bad('Password must be at least 6 characters')
      const { salt, hash } = hashPassword(String(b.password))
      q('UPDATE users SET salt = ?, hash = ? WHERE id = ?').run(salt, hash, u.id)
    }
    res.json(toUser(q('SELECT * FROM users WHERE id = ?').get(u.id)))
  })
  app.delete('/api/users/:id', ownerOnly, (req, res) => {
    const u = q('SELECT * FROM users WHERE id = ?').get(Number(req.params.id))
    if (!u) return res.json({ ok: true })
    if (u.id === req.user.id) bad('You cannot delete your own account')
    if (u.role === 'owner' && u.active && activeOwners() <= 1) bad('At least one active owner is required')
    q('DELETE FROM users WHERE id = ?').run(u.id)
    res.json({ ok: true })
  })

  app.get('/api/server-info', (req, res) => {
    const port = req.socket.localPort
    const urls = Object.values(os.networkInterfaces())
      .flat()
      .filter((i) => i && i.family === 'IPv4' && !i.internal)
      .map((i) => `http://${i.address}:${port}`)
    res.json({ urls, dbFile: req.user.role === 'owner' ? dbFile : '' })
  })

  /* ---------- backup, restore, sample data (owner) ---------- */
  const TABLES = ['users', 'settings', 'parties', 'trades', 'trade_payments', 'expenses', 'stock_entries']
  app.get('/api/meta', ownerOnly, (_req, res) => {
    const n = (sql) => q(sql).get().n
    res.json({
      lastBackup: getSetting(db, 'lastBackup', 0),
      counts: {
        sales: n("SELECT COUNT(*) n FROM trades WHERE kind = 'sales'"),
        purchases: n("SELECT COUNT(*) n FROM trades WHERE kind = 'purchases'"),
        expenses: n('SELECT COUNT(*) n FROM expenses'),
        stock: n('SELECT COUNT(*) n FROM stock_entries'),
        parties: n('SELECT COUNT(*) n FROM parties'),
      },
    })
  })

  app.get('/api/backup', ownerOnly, (_req, res) => {
    setSetting(db, 'lastBackup', Date.now())
    const out = { app: APP, version: 1, format: 'sqlite', exportedAt: new Date().toISOString() }
    for (const t of TABLES) out[t] = q(`SELECT * FROM ${t}`).all()
    res.setHeader('Content-Disposition', `attachment; filename="beetroot-dealer-backup-${today()}.json"`)
    res.json(out)
  })

  app.post('/api/restore', ownerOnly, (req, res) => {
    const data = req.body || {}
    if (data.app !== APP || data.format !== 'sqlite' || !Array.isArray(data.users) || !data.users.length) bad('This file is not a Beetroot Dealer backup')
    tx(db, () => {
      for (const t of [...TABLES].reverse()) q(`DELETE FROM ${t}`).run()
      q('DELETE FROM sessions').run()
      for (const t of TABLES) {
        const known = new Set(q(`PRAGMA table_info(${t})`).all().map((c) => c.name))
        for (const row of data[t] || []) {
          const cols = Object.keys(row)
          if (!cols.length || !cols.every((c) => known.has(c))) bad('This backup file is damaged')
          q(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c]))
        }
      }
    })
    res.json({ ok: true, exportedAt: data.exportedAt })
  })

  app.post('/api/wipe', ownerOnly, (_req, res) => {
    tx(db, () => {
      q('DELETE FROM trade_payments').run()
      q('DELETE FROM trades').run()
      q('DELETE FROM expenses').run()
      q('DELETE FROM stock_entries').run()
      q('DELETE FROM parties').run()
      q("DELETE FROM settings WHERE key LIKE 'counter:%'").run()
    })
    res.json({ ok: true })
  })

  app.post('/api/sample', ownerOnly, (req, res) => {
    if (['parties', 'expenses', 'stock_entries'].some((t) => q(`SELECT COUNT(*) n FROM ${t}`).get().n)) bad('Sample data can only be loaded when there are no entries')
    tx(db, () => loadSampleData(db, req.user.username))
    res.json({ ok: true })
  })

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }))

  // Errors become JSON with a friendly message.
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500)
    if (status >= 500) console.error(err)
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : err.message })
  })

  return app
}

function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
