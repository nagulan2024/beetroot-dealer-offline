import os from 'node:os'
import express from 'express'
import { getSetting, logActivity, nextBillNo, setSetting, toBankAccount, toCapital, toExpense, toParty, toPayment, toStock, toTrade, toUser, tx } from './db.js'
import { authenticate, createSession, hashPassword, needsNewHash, ownerOnly, verifyPassword } from './auth.js'
import { createLimiter, isMainComputer, knownHost, safeHeaders } from './security.js'
import { APP, backupStatus, buildBackup, checkFolder, runBackup, SCHEDULES, TABLES } from './backup.js'
import { loadSampleData } from './sample.js'

const KINDS = ['purchases', 'sales']
const MODES = ['cash', 'bank', 'upi', 'cheque']
const CATEGORIES = ['lorry', 'labour', 'packing', 'market', 'other']
const CAPITAL = { opening: 'opening capital', add: 'capital added', credit: 'credit', deposit: 'deposit', withdraw: 'capital taken out' }
const MAX_PHOTO = 1_500_000 // letters in the photo's data URL, about 1 MB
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
  const auth = authenticate(db)
  const q = (sql) => db.prepare(sql)
  const log = (req, text) => logActivity(db, req.user?.username || '-', text)
  const rs = (n) => `Rs ${n.toLocaleString('en-IN')}`

  /* ---------- protection for every request (see security.js) ---------- */
  app.disable('x-powered-by')
  app.use(safeHeaders, knownHost)
  app.use('/api', (req, _res, next) => {
    if (!isMainComputer(req) && !getSetting(db, 'phones', false)) throw new HttpError(403, 'Phones are turned off. The owner can turn them on in Settings on the main computer.')
    next()
  })
  const smallJson = express.json({ limit: '200kb' })
  app.use((req, res, next) => (req.path === '/api/restore' || req.path.endsWith('/photo') ? next() : smallJson(req, res, next)))

  const perLogin = createLimiter({ max: 5 })
  const perDevice = createLimiter({ max: 20 })
  /** Checks a password with a limit on wrong tries, for each login on each device and for the device as a whole. */
  async function passwordOk(req, username, password, user) {
    const device = req.socket.remoteAddress
    const key = `${device} ${username}`
    const wait = Math.max(perLogin.take(key), perDevice.take(device))
    if (wait) throw new HttpError(429, `Too many wrong passwords. Try again in ${wait} ${wait === 1 ? 'minute' : 'minutes'}.`)
    const ok = await verifyPassword(String(password ?? '').slice(0, 200), user)
    if (ok) {
      perLogin.clear(key)
      perDevice.clear(device)
    }
    return ok
  }
  /** For steps that cannot be undone, the owner types their password again. */
  async function confirmOwner(req, password) {
    const u = q('SELECT * FROM users WHERE id = ?').get(req.user.id)
    if (!(await passwordOk(req, u.username, password, u))) bad('Your password is wrong')
  }
  const goodPassword = (password, username) => {
    const p = String(password ?? '')
    if (p.length < 8 || p.length > 200) bad('Password must be at least 8 characters')
    if (p.toLowerCase().includes(username) || /^(.)\1+$/.test(p) || ['12345678', '123456789', '1234567890', 'password', 'password1', 'qwertyui'].includes(p.toLowerCase())) bad('This password is too easy to guess')
    return p
  }

  /* ---------- setup + login ---------- */
  app.get('/api/status', (_req, res) => {
    const users = q('SELECT COUNT(*) n FROM users').get().n
    res.json({ needsSetup: users === 0, business: getSetting(db, 'business', null) })
  })

  app.post('/api/setup', async (req, res) => {
    if (!isMainComputer(req)) throw new HttpError(403, 'Do the first setup on the main computer')
    if (q('SELECT COUNT(*) n FROM users').get().n > 0) throw new HttpError(409, 'Setup is already done')
    const { business, fullName, username, password } = req.body || {}
    if (!str(business)) bad('Business name is required')
    const u = checkNewUser({ fullName, username, password })
    const hashed = await hashPassword(u.password)
    const id = tx(db, () => {
      if (q('SELECT COUNT(*) n FROM users').get().n > 0) throw new HttpError(409, 'Setup is already done')
      const r = insertUser({ ...u, ...hashed, role: 'owner' })
      setSetting(db, 'business', { name: str(business, 120), owner: str(fullName, 120) })
      return Number(r.lastInsertRowid)
    })
    res.json({ token: createSession(db, id, false), user: toUser(q('SELECT * FROM users WHERE id = ?').get(id)) })
  })

  app.post('/api/login', async (req, res) => {
    const { password, remember } = req.body || {}
    const username = str(req.body?.username, 40).toLowerCase()
    const u = q('SELECT * FROM users WHERE username = ?').get(username)
    if (!(await passwordOk(req, username, password, u))) {
      if (u) logActivity(db, u.username, `Wrong password from ${isMainComputer(req) ? 'the main computer' : req.socket.remoteAddress}`)
      throw new HttpError(401, 'Wrong username or password')
    }
    if (!u.active) throw new HttpError(403, 'This login is turned off. Ask the owner.')
    if (needsNewHash(u)) {
      const n = await hashPassword(String(password))
      q('UPDATE users SET salt = ?, hash = ? WHERE id = ?').run(n.salt, n.hash, u.id)
    }
    q('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())
    logActivity(db, u.username, `Signed in from ${isMainComputer(req) ? 'the main computer' : req.socket.remoteAddress}`)
    res.json({ token: createSession(db, u.id, !!remember), user: toUser(u) })
  })

  app.use('/api', auth)

  app.post('/api/logout', (req, res) => {
    q('DELETE FROM sessions WHERE token = ?').run(req.session)
    res.json({ ok: true })
  })
  app.get('/api/me', (req, res) => res.json({ user: req.user }))
  app.post('/api/me/password', async (req, res) => {
    const { current, next } = req.body || {}
    const u = q('SELECT * FROM users WHERE id = ?').get(req.user.id)
    if (!(await passwordOk(req, u.username, current, u))) bad('Current password is wrong')
    const { salt, hash } = await hashPassword(goodPassword(next, u.username))
    q('UPDATE users SET salt = ?, hash = ? WHERE id = ?').run(salt, hash, u.id)
    q('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(u.id, req.session)
    log(req, 'Changed own password')
    res.json({ ok: true })
  })

  /* ---------- all business data in one call ---------- */
  app.get('/api/data', (req, res) => res.json(allData(req.user.role === 'owner')))

  const TRADES = 'SELECT t.*, p.name party_name, EXISTS (SELECT 1 FROM trade_photos f WHERE f.trade_id = t.id) has_photo FROM trades t JOIN parties p ON p.id = t.party_id'

  /** Staff do not get the owner's own money, opening balances or full bank details. */
  function allData(isOwner) {
    const payments = new Map()
    for (const p of q('SELECT * FROM trade_payments ORDER BY id').all()) {
      if (!payments.has(p.trade_id)) payments.set(p.trade_id, [])
      payments.get(p.trade_id).push(toPayment(p))
    }
    const trades = (kind) =>
      q(`${TRADES} WHERE t.kind = ? ORDER BY t.date DESC, t.created_at DESC, t.id DESC`)
        .all(kind)
        .map((t) => toTrade(t, payments.get(t.id) || []))
    return {
      parties: q('SELECT * FROM parties ORDER BY name COLLATE NOCASE').all().map(toParty),
      purchases: trades('purchases'),
      sales: trades('sales'),
      expenses: q('SELECT * FROM expenses ORDER BY date DESC, created_at DESC, id DESC').all().map(toExpense),
      stock: q('SELECT * FROM stock_entries ORDER BY date DESC, created_at DESC, id DESC').all().map(toStock),
      bankAccounts: q('SELECT * FROM bank_accounts ORDER BY id').all().map((a) => toBankAccount(a, isOwner)),
      capital: isOwner ? q('SELECT * FROM capital ORDER BY date DESC, created_at DESC, id DESC').all().map(toCapital) : [],
      openingCash: isOwner ? getSetting(db, 'openingCash', 0) : 0,
      defaultCharges: getSetting(db, 'defaultCharges', { sales: [], purchases: [] }),
    }
  }

  /* ---------- settings ---------- */
  app.get('/api/settings/business', (_req, res) => res.json(getSetting(db, 'business', { name: 'Beetroot Dealer' })))
  app.put('/api/settings/business', ownerOnly, (req, res) => {
    const b = req.body || {}
    if (!str(b.name)) bad('Business name is required')
    const v = { name: str(b.name, 120), owner: str(b.owner, 120), phone: str(b.phone, 40), address: str(b.address, 300), gstin: str(b.gstin, 30).toUpperCase() }
    setSetting(db, 'business', v)
    log(req, 'Changed business details')
    res.json(v)
  })
  app.put('/api/settings/opening-cash', ownerOnly, (req, res) => {
    const amount = round2(num(req.body?.amount))
    if (Number.isNaN(amount)) bad('Enter the amount')
    setSetting(db, 'openingCash', amount)
    log(req, `Set opening cash to ${rs(amount)}`)
    res.json({ amount })
  })
  // Charge lines that every new bill starts with.
  app.put('/api/settings/charges', ownerOnly, (req, res) => {
    const list = (v) => {
      if (!Array.isArray(v) || v.length > 10) bad('At most 10 usual charges')
      return v.map((c) => ({ label: str(c?.label, 40), amount: Math.max(0, round2(num(c?.amount || 0)) || 0), sign: c?.sign === -1 ? -1 : 1 })).filter((c) => c.label)
    }
    setSetting(db, 'defaultCharges', { sales: list(req.body?.sales), purchases: list(req.body?.purchases) })
    log(req, 'Changed the usual bill charges')
    res.json({ ok: true })
  })
  app.put('/api/settings/phones', ownerOnly, (req, res) => {
    const on = req.body?.on === true
    setSetting(db, 'phones', on)
    log(req, on ? 'Turned phones on' : 'Turned phones off')
    res.json({ on })
  })
  app.get('/api/activity', ownerOnly, (_req, res) => res.json(q('SELECT id, at, username, text FROM activity ORDER BY id DESC LIMIT 200').all()))

  /* ---------- bank accounts and how money was paid ---------- */
  /** Payment mode and, for bank, UPI and cheque, which of the dealer's accounts. */
  const payInput = (b) => {
    const mode = MODES.includes(b.mode) ? b.mode : 'cash'
    if (mode === 'cash' || !b.bankAccountId) return { mode, bank_account_id: null }
    const id = Number(b.bankAccountId)
    if (!q('SELECT id FROM bank_accounts WHERE id = ?').get(id)) bad('That bank account was deleted. Select another one.')
    return { mode, bank_account_id: id }
  }
  const accountInput = (b) => {
    const a = { bank_name: str(b.bankName, 80), holder: str(b.holder, 120), account_no: str(b.accountNo, 30).replace(/\s/g, ''), ifsc: str(b.ifsc, 11).toUpperCase(), branch: str(b.branch, 80), upi_id: str(b.upiId, 80), opening_balance: round2(num(b.openingBalance || 0)), active: b.active === false ? 0 : 1 }
    if (!a.bank_name) bad('Bank name is required')
    if (Number.isNaN(a.opening_balance)) bad('Opening balance must be a number')
    return a
  }
  app.post('/api/bank-accounts', ownerOnly, (req, res) => {
    const a = accountInput(req.body || {})
    const r = q('INSERT INTO bank_accounts (bank_name, holder, account_no, ifsc, branch, upi_id, opening_balance, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...Object.values(a), Date.now())
    log(req, `Added bank account ${a.bank_name} ${a.account_no.slice(-4)}`)
    res.json({ id: Number(r.lastInsertRowid) })
  })
  app.put('/api/bank-accounts/:id', ownerOnly, (req, res) => {
    const id = Number(req.params.id)
    if (!q('SELECT id FROM bank_accounts WHERE id = ?').get(id)) throw new HttpError(404, 'Not found')
    const a = accountInput(req.body || {})
    q('UPDATE bank_accounts SET bank_name = ?, holder = ?, account_no = ?, ifsc = ?, branch = ?, upi_id = ?, opening_balance = ?, active = ? WHERE id = ?').run(...Object.values(a), id)
    log(req, `Changed bank account ${a.bank_name} ${a.account_no.slice(-4)}`)
    res.json({ id })
  })
  app.delete('/api/bank-accounts/:id', ownerOnly, (req, res) => {
    const id = Number(req.params.id)
    const used = ['trades', 'trade_payments', 'expenses', 'capital'].some((t) => q(`SELECT 1 FROM ${t} WHERE bank_account_id = ? LIMIT 1`).get(id))
    if (used) bad('This account has entries, so it cannot be deleted. Untick "In use" to hide it.')
    const a = q('SELECT * FROM bank_accounts WHERE id = ?').get(id)
    q('DELETE FROM bank_accounts WHERE id = ?').run(id)
    if (a) log(req, `Deleted bank account ${a.bank_name} ${a.account_no.slice(-4)}`)
    res.json({ ok: true })
  })

  /* ---------- Cash & Capital: the owner's own money ---------- */
  const capitalInput = (b) => {
    if (!isDate(b.date)) bad('Date is required')
    if (!Object.hasOwn(CAPITAL, b.type)) bad('Select the type')
    const amount = round2(num(b.amount))
    if (!(amount > 0)) bad('Amount must be more than 0')
    const person = str(b.person, 120)
    if (!person && ['credit', 'deposit'].includes(b.type)) bad('Enter the name')
    return { date: b.date, type: b.type, person, amount, ...payInput(b), notes: str(b.notes, 1000) }
  }
  app.post('/api/capital', ownerOnly, (req, res) => {
    const c = capitalInput(req.body || {})
    const r = q('INSERT INTO capital (date, type, person, amount, mode, bank_account_id, notes, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...Object.values(c), Date.now(), req.user.username)
    log(req, `Added ${CAPITAL[c.type]} ${rs(c.amount)}`)
    res.json({ id: Number(r.lastInsertRowid) })
  })
  app.put('/api/capital/:id', ownerOnly, (req, res) => {
    const cur = q('SELECT * FROM capital WHERE id = ?').get(Number(req.params.id))
    if (!cur) throw new HttpError(404, 'Not found')
    const c = capitalInput(req.body || {})
    q('UPDATE capital SET date = ?, type = ?, person = ?, amount = ?, mode = ?, bank_account_id = ?, notes = ? WHERE id = ?').run(...Object.values(c), cur.id)
    log(req, `Changed ${CAPITAL[cur.type]}: ${rs(cur.amount)} to ${rs(c.amount)}`)
    res.json({ id: cur.id })
  })
  app.delete('/api/capital/:id', ownerOnly, (req, res) => {
    const c = q('SELECT * FROM capital WHERE id = ?').get(Number(req.params.id))
    if (c) {
      q('DELETE FROM capital WHERE id = ?').run(c.id)
      log(req, `Deleted ${CAPITAL[c.type]} ${rs(c.amount)}`)
    }
    res.json({ ok: true })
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
    log(req, `Added ${type === 'supplier' ? 'farmer' : 'buyer'} ${p.name}`)
    res.json(toParty(q('SELECT * FROM parties WHERE id = ?').get(r.lastInsertRowid)))
  })

  app.put('/api/parties/:id', (req, res) => {
    const cur = q('SELECT * FROM parties WHERE id = ?').get(Number(req.params.id))
    if (!cur) throw new HttpError(404, 'Not found')
    const p = partyInput(req.body)
    if (dupParty(cur.type, p.name, cur.id)) bad(`A ${cur.type} named "${p.name}" already exists`)
    q('UPDATE parties SET name = ?, phone = ?, address = ?, opening_balance = ?, notes = ? WHERE id = ?').run(p.name, p.phone, p.address, p.opening_balance, p.notes, cur.id)
    log(req, `Changed details of ${p.name}${p.opening_balance !== cur.opening_balance ? `, old balance ${rs(cur.opening_balance)} to ${rs(p.opening_balance)}` : ''}`)
    res.json(toParty(q('SELECT * FROM parties WHERE id = ?').get(cur.id)))
  })

  app.delete('/api/parties/:id', ownerOnly, (req, res) => {
    const id = Number(req.params.id)
    const used = q('SELECT COUNT(*) n FROM trades WHERE party_id = ?').get(id).n
    if (used) bad(`Cannot delete: this party has ${used} entries`)
    const p = q('SELECT name FROM parties WHERE id = ?').get(id)
    q('DELETE FROM parties WHERE id = ?').run(id)
    if (p) log(req, `Deleted ${p.name}`)
    res.json({ ok: true })
  })

  /** One payment from a buyer (or to a farmer) that settles their pending bills, oldest first. */
  app.post('/api/parties/:id/pay', (req, res) => {
    const party = q('SELECT * FROM parties WHERE id = ?').get(Number(req.params.id))
    if (!party) throw new HttpError(404, 'Not found')
    const b = req.body || {}
    const amount = round2(num(b.amount))
    if (!isDate(b.date)) bad('Date is required')
    if (!(amount > 0)) bad('Enter an amount more than 0')
    const pay = payInput(b)
    tx(db, () => {
      const bills = q('SELECT * FROM trades WHERE party_id = ? AND balance > 0 ORDER BY date, id').all(party.id)
      const pending = round2(bills.reduce((a, t) => a + t.balance, 0))
      if (amount > pending) bad(`Only ${rs(pending)} is pending on bills`)
      let left = amount
      for (const t of bills) {
        if (left <= 0) break
        const part = Math.min(left, t.balance)
        const paid = round2(t.paid + part)
        q('UPDATE trades SET paid = ?, balance = ?, updated_at = ? WHERE id = ?').run(paid, round2(t.total - paid), Date.now(), t.id)
        addPayment(t.id, { date: b.date, amount: part, ...pay, note: str(b.note, 300) })
        left = round2(left - part)
      }
      log(req, party.type === 'customer' ? `Received ${rs(amount)} from ${party.name}` : `Paid ${rs(amount)} to ${party.name}`)
    })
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
    const w = weighbridge(b)
    const gross = w.loaded_kg === null ? round3(num(b.grossKg)) : round3(w.loaded_kg - w.empty_kg)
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
    const charges = chargesInput(b.charges)
    const total = round2(charges.reduce((a, c) => a + c.sign * c.amount, 0) + rate * (b.ratePer === 'bag' ? bags : b.ratePer === 'ton' ? net / 1000 : net))
    if (!(total > 0)) bad('The bill total must be more than 0. Check the charges.')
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
      ...payInput(b),
      notes: str(b.notes, 1000),
      ...w,
      slip_no: str(b.slipNo, 40),
      charges: JSON.stringify(charges),
    }
  }
  /** Weight from a weighbridge: loaded lorry - empty lorry, both in kg. Both empty means it was not used. */
  const weighbridge = (b) => {
    const none = (v) => v === undefined || v === null || v === ''
    if (none(b.loadedKg) && none(b.emptyKg)) return { loaded_kg: null, empty_kg: null }
    const loaded = round3(num(b.loadedKg))
    const empty = none(b.emptyKg) ? NaN : round3(num(b.emptyKg))
    if (!(loaded > 0)) bad('Enter the loaded lorry weight')
    if (!(empty >= 0)) bad('Enter the empty lorry weight')
    if (loaded <= empty) bad('The loaded lorry must weigh more than the empty lorry')
    return { loaded_kg: loaded, empty_kg: empty }
  }
  /** Extra lines on a bill: each adds to it (sign 1) or is taken off (sign -1). Lines without an amount are dropped. */
  const chargesInput = (v = []) => {
    if (!Array.isArray(v) || v.length > 20) bad('A bill can have at most 20 charges')
    return v
      .map((c) => ({ label: str(c?.label, 40), amount: round2(num(c?.amount || 0)), sign: c?.sign === -1 ? -1 : 1 }))
      .filter((c) => {
        if (!(c.amount >= 0)) bad('A charge cannot be less than 0')
        if (c.amount && !c.label) bad('Enter a name for each charge')
        return c.amount > 0
      })
  }
  const partyFor = (kind, name) => {
    const type = kind === 'sales' ? 'customer' : 'supplier'
    const found = q('SELECT id FROM parties WHERE type = ? AND name = ? COLLATE NOCASE').get(type, name)
    if (found) return found.id
    return Number(q('INSERT INTO parties (type, name, created_at) VALUES (?, ?, ?)').run(type, name, Date.now()).lastInsertRowid)
  }
  const addPayment = (tradeId, p) => q('INSERT INTO trade_payments (trade_id, date, amount, mode, bank_account_id, note) VALUES (?, ?, ?, ?, ?, ?)').run(tradeId, p.date, p.amount, p.mode, p.bank_account_id ?? null, p.note || '')
  const oneTrade = (id) => {
    const t = q(`${TRADES} WHERE t.id = ?`).get(id)
    const pays = q('SELECT * FROM trade_payments WHERE trade_id = ? ORDER BY id').all(id).map(toPayment)
    return toTrade(t, pays)
  }

  app.post('/api/trades/:kind', (req, res) => {
    const kind = kindParam(req)
    const t = tradeInput(kind, req.body || {})
    const id = tx(db, () => {
      const partyId = partyFor(kind, t.partyName)
      const billNo = nextBillNo(db, kind)
      const r = q(
        `INSERT INTO trades (kind, bill_no, date, party_id, vehicle_no, grade, bags, gross_kg, less_kg, net_kg, rate, rate_per, total, paid, balance, mode, bank_account_id, notes, loaded_kg, empty_kg, slip_no, charges, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(kind, billNo, t.date, partyId, t.vehicle_no, t.grade, t.bags, t.gross_kg, t.less_kg, t.net_kg, t.rate, t.rate_per, t.total, t.paid, t.balance, t.mode, t.bank_account_id, t.notes, t.loaded_kg, t.empty_kg, t.slip_no, t.charges, Date.now(), req.user.username)
      const id = Number(r.lastInsertRowid)
      if (t.paid > 0) addPayment(id, { date: t.date, amount: t.paid, mode: t.mode, bank_account_id: t.bank_account_id })
      log(req, `Added bill ${billNo}, ${t.partyName}, ${rs(t.total)}`)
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
        `UPDATE trades SET date = ?, party_id = ?, vehicle_no = ?, grade = ?, bags = ?, gross_kg = ?, less_kg = ?, net_kg = ?, rate = ?, rate_per = ?, total = ?, paid = ?, balance = ?, mode = ?, bank_account_id = ?, notes = ?, loaded_kg = ?, empty_kg = ?, slip_no = ?, charges = ?, updated_at = ? WHERE id = ?`,
      ).run(t.date, partyId, t.vehicle_no, t.grade, t.bags, t.gross_kg, t.less_kg, t.net_kg, t.rate, t.rate_per, t.total, t.paid, t.balance, t.mode, t.bank_account_id, t.notes, t.loaded_kg, t.empty_kg, t.slip_no, t.charges, Date.now(), cur.id)
      // Keep the payment history adding up to the paid amount.
      const pays = q('SELECT * FROM trade_payments WHERE trade_id = ?').all(cur.id)
      if (pays.length === 1 && pays[0].date === cur.date && !pays[0].note) {
        // Only the payment made with the bill itself: correct it together with the bill.
        q('DELETE FROM trade_payments WHERE id = ?').run(pays[0].id)
        if (t.paid > 0) addPayment(cur.id, { date: t.date, amount: t.paid, mode: t.mode, bank_account_id: t.bank_account_id })
      } else {
        const diff = round2(t.paid - pays.reduce((a, p) => a + p.amount, 0))
        if (Math.abs(diff) > 0.004) addPayment(cur.id, { date: pays.length ? today() : t.date, amount: diff, mode: t.mode, bank_account_id: t.bank_account_id, note: pays.length ? 'Adjusted on edit' : '' })
      }
      const what = [t.total !== cur.total && `total ${rs(cur.total)} to ${rs(t.total)}`, t.paid !== cur.paid && `paid ${rs(cur.paid)} to ${rs(t.paid)}`, t.date !== cur.date && `date ${cur.date} to ${t.date}`].filter(Boolean)
      log(req, `Changed bill ${cur.bill_no}, ${t.partyName}${what.length ? `: ${what.join(', ')}` : ''}`)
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
    const pay = payInput(b)
    tx(db, () => {
      const paid = round2(cur.paid + amount)
      q('UPDATE trades SET paid = ?, balance = ?, updated_at = ? WHERE id = ?').run(paid, round2(cur.total - paid), Date.now(), cur.id)
      addPayment(cur.id, { date: b.date, amount, ...pay, note: str(b.note, 300) })
      log(req, `${kind === 'sales' ? 'Received' : 'Paid'} ${rs(amount)} on bill ${cur.bill_no}`)
    })
    res.json(oneTrade(cur.id))
  })

  /* The weighbridge slip photo is sent and read on its own, so that lists stay fast. */
  const billFor = (req) => {
    const t = q('SELECT id, bill_no FROM trades WHERE id = ? AND kind = ?').get(Number(req.params.id), kindParam(req))
    if (!t) throw new HttpError(404, 'Not found')
    return t
  }
  app.get('/api/trades/:kind/:id/photo', (req, res) => {
    const row = q('SELECT data FROM trade_photos WHERE trade_id = ?').get(billFor(req).id)
    if (!row) throw new HttpError(404, 'No slip photo')
    res.json({ photo: row.data })
  })
  app.put('/api/trades/:kind/:id/photo', express.json({ limit: '2mb' }), (req, res) => {
    const t = billFor(req)
    const photo = req.body?.photo
    if (photo && (typeof photo !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo))) bad('The slip photo must be a picture')
    if (photo?.length > MAX_PHOTO) bad('The slip photo is too big')
    tx(db, () => {
      q('DELETE FROM trade_photos WHERE trade_id = ?').run(t.id)
      if (photo) q('INSERT INTO trade_photos (trade_id, data) VALUES (?, ?)').run(t.id, photo)
      log(req, `${photo ? 'Saved' : 'Removed'} the slip photo of bill ${t.bill_no}`)
    })
    res.json({ ok: true })
  })

  app.delete('/api/trades/:kind/:id', ownerOnly, (req, res) => {
    const kind = kindParam(req)
    const t = q('SELECT t.*, p.name FROM trades t JOIN parties p ON p.id = t.party_id WHERE t.id = ? AND t.kind = ?').get(Number(req.params.id), kind)
    if (t) {
      q('DELETE FROM trades WHERE id = ?').run(t.id)
      log(req, `Deleted bill ${t.bill_no}, ${t.name}, ${rs(t.total)}`)
    }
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
    return { date: b.date, category: b.category, paid_to: paidTo, amount, ...payInput(b), vehicle_no: str(b.vehicleNo, 30).toUpperCase(), notes: str(b.notes, 1000) }
  }
  app.post('/api/expenses', (req, res) => {
    const e = expenseInput(req.body || {})
    const r = q('INSERT INTO expenses (date, category, paid_to, amount, mode, bank_account_id, vehicle_no, notes, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(e.date, e.category, e.paid_to, e.amount, e.mode, e.bank_account_id, e.vehicle_no, e.notes, Date.now(), req.user.username)
    log(req, `Added expense ${rs(e.amount)}, ${e.paid_to}`)
    res.json(toExpense(q('SELECT * FROM expenses WHERE id = ?').get(r.lastInsertRowid)))
  })
  app.put('/api/expenses/:id', (req, res) => {
    const id = Number(req.params.id)
    const cur = q('SELECT * FROM expenses WHERE id = ?').get(id)
    if (!cur) throw new HttpError(404, 'Not found')
    const e = expenseInput(req.body || {})
    q('UPDATE expenses SET date = ?, category = ?, paid_to = ?, amount = ?, mode = ?, bank_account_id = ?, vehicle_no = ?, notes = ? WHERE id = ?').run(e.date, e.category, e.paid_to, e.amount, e.mode, e.bank_account_id, e.vehicle_no, e.notes, id)
    log(req, `Changed expense of ${cur.paid_to}: ${rs(cur.amount)} to ${rs(e.amount)}`)
    res.json(toExpense(q('SELECT * FROM expenses WHERE id = ?').get(id)))
  })
  app.delete('/api/expenses/:id', ownerOnly, (req, res) => {
    const e = q('SELECT * FROM expenses WHERE id = ?').get(Number(req.params.id))
    if (e) {
      q('DELETE FROM expenses WHERE id = ?').run(e.id)
      log(req, `Deleted expense ${rs(e.amount)}, ${e.paid_to}`)
    }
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
    log(req, `${s.kind === 'waste' ? 'Spoiled' : 'Added stock'} ${s.kg} kg`)
    res.json(toStock(q('SELECT * FROM stock_entries WHERE id = ?').get(r.lastInsertRowid)))
  })
  app.put('/api/stock/:id', (req, res) => {
    const id = Number(req.params.id)
    const cur = q('SELECT * FROM stock_entries WHERE id = ?').get(id)
    if (!cur) throw new HttpError(404, 'Not found')
    const s = stockInput(req.body || {})
    q('UPDATE stock_entries SET date = ?, kind = ?, kg = ?, reason = ? WHERE id = ?').run(s.date, s.kind, s.kg, s.reason, id)
    log(req, `Changed stock entry: ${cur.kg} kg to ${s.kg} kg`)
    res.json(toStock(q('SELECT * FROM stock_entries WHERE id = ?').get(id)))
  })
  app.delete('/api/stock/:id', ownerOnly, (req, res) => {
    const s = q('SELECT * FROM stock_entries WHERE id = ?').get(Number(req.params.id))
    if (s) {
      q('DELETE FROM stock_entries WHERE id = ?').run(s.id)
      log(req, `Deleted stock entry of ${s.kg} kg`)
    }
    res.json({ ok: true })
  })

  /* ---------- users (owner) ---------- */
  function checkNewUser({ fullName, username, password }) {
    const u = { fullName: str(fullName, 120), username: str(username, 40).toLowerCase(), password: String(password || '') }
    if (!u.fullName) bad('Full name is required')
    if (!USERNAME.test(u.username)) bad('Username: at least 3 letters or numbers, no spaces')
    goodPassword(u.password, u.username)
    if (q('SELECT id FROM users WHERE username = ?').get(u.username)) bad('That username is already taken')
    return u
  }
  function insertUser(u) {
    return q('INSERT INTO users (username, full_name, role, salt, hash, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)').run(u.username, u.fullName, u.role, u.salt, u.hash, Date.now())
  }
  const activeOwners = () => q("SELECT COUNT(*) n FROM users WHERE role = 'owner' AND active = 1").get().n

  app.get('/api/users', ownerOnly, (_req, res) => res.json(q('SELECT * FROM users ORDER BY id').all().map(toUser)))
  app.post('/api/users', ownerOnly, async (req, res) => {
    const role = req.body?.role === 'owner' ? 'owner' : 'staff'
    const u = checkNewUser(req.body || {})
    const r = insertUser({ ...u, ...(await hashPassword(u.password)), role })
    log(req, `Added login ${u.username} (${role})`)
    res.json(toUser(q('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid)))
  })
  app.put('/api/users/:id', ownerOnly, async (req, res) => {
    const u = q('SELECT * FROM users WHERE id = ?').get(Number(req.params.id))
    if (!u) throw new HttpError(404, 'Not found')
    const b = req.body || {}
    if (typeof b.active === 'boolean' && b.active !== !!u.active) {
      if (u.id === req.user.id) bad('You cannot disable your own account')
      if (!b.active && u.role === 'owner' && activeOwners() <= 1) bad('At least one active owner is required')
      q('UPDATE users SET active = ? WHERE id = ?').run(b.active ? 1 : 0, u.id)
      if (!b.active) q('DELETE FROM sessions WHERE user_id = ?').run(u.id)
      log(req, `Turned login ${u.username} ${b.active ? 'on' : 'off'}`)
    }
    if (b.password !== undefined) {
      const { salt, hash } = await hashPassword(goodPassword(b.password, u.username))
      q('UPDATE users SET salt = ?, hash = ? WHERE id = ?').run(salt, hash, u.id)
      // Whoever was signed in with the old password must sign in again.
      q('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(u.id, req.session)
      log(req, `Set a new password for ${u.username}`)
    }
    res.json(toUser(q('SELECT * FROM users WHERE id = ?').get(u.id)))
  })
  app.delete('/api/users/:id', ownerOnly, (req, res) => {
    const u = q('SELECT * FROM users WHERE id = ?').get(Number(req.params.id))
    if (!u) return res.json({ ok: true })
    if (u.id === req.user.id) bad('You cannot delete your own account')
    if (u.role === 'owner' && u.active && activeOwners() <= 1) bad('At least one active owner is required')
    q('DELETE FROM users WHERE id = ?').run(u.id)
    log(req, `Deleted login ${u.username}`)
    res.json({ ok: true })
  })

  app.get('/api/server-info', (req, res) => {
    const port = req.socket.localPort
    const urls = Object.values(os.networkInterfaces())
      .flat()
      .filter((i) => i && i.family === 'IPv4' && !i.internal)
      .map((i) => `http://${i.address}:${port}`)
    res.json({ phones: getSetting(db, 'phones', false), urls, dbFile: req.user.role === 'owner' ? dbFile : '' })
  })

  /* ---------- backup, restore, sample data (owner) ---------- */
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

  app.get('/api/backup', ownerOnly, (req, res) => {
    log(req, 'Downloaded a backup')
    setSetting(db, 'lastBackup', Date.now())
    res.setHeader('Content-Disposition', `attachment; filename="beetroot-dealer-backup-${today()}.json"`)
    res.json(buildBackup(db))
  })

  app.get('/api/auto-backup', ownerOnly, (_req, res) => res.json(backupStatus(db, dbFile)))
  // This writes files on the main computer, so it can be set up only there.
  const mainOnly = (req, _res, next) => next(isMainComputer(req) ? undefined : new HttpError(403, 'Do this on the main computer'))
  app.put('/api/auto-backup', ownerOnly, mainOnly, (req, res) => {
    const { every, keep } = req.body || {}
    const folder = str(req.body?.folder, 300)
    if (!Object.hasOwn(SCHEDULES, every)) bad('Select how often')
    if (!Number.isInteger(keep) || keep < 1 || keep > 100) bad('Keep between 1 and 100 backups')
    if (every !== 'off') tryFolder(() => checkFolder(folder))
    setSetting(db, 'autoBackup', { every, folder, keep })
    log(req, `Set automatic backup to ${every}`)
    res.json(backupStatus(db, dbFile))
  })
  app.post('/api/auto-backup/run', ownerOnly, mainOnly, (req, res) => {
    tryFolder(() => runBackup(db, dbFile, req.user.username))
    res.json(backupStatus(db, dbFile))
  })
  const tryFolder = (fn) => {
    try {
      fn()
    } catch (e) {
      bad(e.message)
    }
  }

  app.post('/api/restore', ownerOnly, express.json({ limit: '300mb' }), async (req, res) => {
    const data = req.body?.backup || {}
    if (data.app !== APP || data.format !== 'sqlite' || !Array.isArray(data.users) || !data.users.length) bad('This file is not a Beetroot Dealer backup')
    if (!data.users.some((u) => u?.role === 'owner' && u.active)) bad('This backup has no owner login')
    await confirmOwner(req, req.body.password)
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
      log(req, 'Loaded a backup')
    })
    res.json({ ok: true, exportedAt: data.exportedAt })
  })

  app.post('/api/wipe', ownerOnly, async (req, res) => {
    await confirmOwner(req, req.body?.password)
    tx(db, () => {
      q('DELETE FROM trade_payments').run()
      q('DELETE FROM trades').run()
      q('DELETE FROM expenses').run()
      q('DELETE FROM stock_entries').run()
      q('DELETE FROM capital').run()
      q('DELETE FROM bank_accounts').run()
      q('DELETE FROM parties').run()
      q("DELETE FROM settings WHERE key LIKE 'counter:%' OR key = 'openingCash'").run()
      log(req, 'Deleted all entries')
    })
    res.json({ ok: true })
  })

  app.post('/api/sample', ownerOnly, (req, res) => {
    if (['parties', 'expenses', 'stock_entries', 'capital', 'bank_accounts'].some((t) => q(`SELECT COUNT(*) n FROM ${t}`).get().n)) bad('Sample data can only be loaded when there are no entries')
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
