import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { backupIfDue } from './backup.js'
import { openDb, toTrade } from './db.js'
import { createApp } from './app.js'
import { createLimiter } from './security.js'
import http from 'node:http'

let server, base, owner, db
const call = async (path, { token, method, body } = {}) => {
  const res = await fetch(base + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, data: await res.json() }
}

before(async () => {
  const app = createApp((db = openDb(':memory:')))
  server = app.listen(0)
  await new Promise((r) => server.once('listening', r))
  base = `http://127.0.0.1:${server.address().port}/api`
})
after(() => {
  server.closeAllConnections()
  server.close()
})

test('first run setup creates the owner and signs in', async () => {
  assert.equal((await call('/status')).data.needsSetup, true)
  const r = await call('/setup', { body: { business: 'Green Vegetables', fullName: 'Ravi', username: 'Ravi', password: 'secret123' } })
  assert.equal(r.status, 200)
  assert.equal(r.data.user.role, 'owner')
  owner = r.data.token
  assert.equal((await call('/setup', { body: { business: 'X', fullName: 'X', username: 'xx1', password: 'secret123' } })).status, 409)
})

test('login checks the password and protects the API', async () => {
  assert.equal((await call('/login', { body: { username: 'ravi', password: 'wrong' } })).status, 401)
  assert.equal((await call('/login', { body: { username: 'ravi', password: 'secret123' } })).status, 200)
  assert.equal((await call('/data')).status, 401)
})

const sale = { date: '2026-12-01', partyName: 'Kumar Vegetables', grade: 'medium', bags: 10, grossKg: 510, lessKg: 10, rate: 30, ratePer: 'kg', paid: 5000 }

test('sale works out net weight, total and balance on the server and creates the buyer', async () => {
  const r = await call('/trades/sales', { token: owner, body: { ...sale, total: 1, netKg: 1 } })
  assert.equal(r.status, 200)
  assert.equal(r.data.billNo, 'S-0001')
  assert.equal(r.data.netKg, 500)
  assert.equal(r.data.total, 15000)
  assert.equal(r.data.balance, 10000)
  const pay = await call(`/trades/sales/${r.data.id}/payments`, { token: owner, body: { date: '2026-12-02', amount: 10000, mode: 'upi' } })
  assert.equal(pay.data.balance, 0)
  assert.equal(pay.data.payments.length, 2)
  assert.equal((await call(`/trades/sales/${r.data.id}/payments`, { token: owner, body: { date: '2026-12-02', amount: 1 } })).status, 400)
  const all = (await call('/data', { token: owner })).data
  assert.equal(all.parties[0].name, 'Kumar Vegetables')
  assert.equal(all.sales[0].partyName, 'Kumar Vegetables')
})

test('rate can be per bag or per ton', async () => {
  const buy = (b) => call('/trades/purchases', { token: owner, body: { ...sale, partyName: 'Selvi Farm', paid: 0, ...b } })
  assert.equal((await buy({ ratePer: 'bag', rate: 1200 })).data.total, 12000)
  assert.equal((await buy({ ratePer: 'ton', rate: 22000 })).data.total, 11000)
  assert.equal((await buy({ ratePer: 'bag', bags: 0 })).status, 400)
})

test('wrong weights and paying more than the total are refused', async () => {
  const buy = (b) => call('/trades/purchases', { token: owner, body: { ...sale, ...b } })
  assert.equal((await buy({ paid: 15001 })).status, 400)
  assert.equal((await buy({ lessKg: 510 })).status, 400)
  assert.equal((await buy({ grossKg: 0 })).status, 400)
  assert.equal((await buy({ bags: 1.5 })).status, 400)
})

test('editing a bill corrects the payment made with it, and keeps later payments', async () => {
  const id = (await call('/trades/purchases', { token: owner, body: { ...sale, partyName: 'Selvi Farm' } })).data.id
  const edit = (b) => call(`/trades/purchases/${id}`, { token: owner, method: 'PUT', body: { ...sale, partyName: 'Selvi Farm', ...b } })
  const one = (await edit({ date: '2026-11-30', paid: 4000 })).data
  assert.deepEqual(one.payments, [{ date: '2026-11-30', amount: 4000, mode: 'cash' }])
  await call(`/trades/purchases/${id}/payments`, { token: owner, body: { date: '2026-12-05', amount: 1000 } })
  const two = (await edit({ date: '2026-11-30', paid: 6000 })).data
  assert.equal(two.payments.length, 3)
  assert.equal(two.payments.reduce((a, p) => a + p.amount, 0), 6000)
  assert.equal(two.balance, 9000)
})

test('stock entries: anyone adds, only the owner deletes', async () => {
  const s = await call('/stock', { token: owner, body: { date: '2026-12-01', kind: 'waste', kg: 25, reason: 'Rotten' } })
  assert.equal(s.data.kg, 25)
  assert.equal((await call(`/stock/${s.data.id}`, { token: owner, method: 'PUT', body: { date: '2026-12-01', kind: 'waste', kg: 30 } })).data.kg, 30)
  assert.equal((await call('/stock', { token: owner, body: { date: '2026-12-01', kind: 'waste', kg: 0 } })).status, 400)
})

test('staff can add entries but cannot delete, manage users or back up', async () => {
  assert.equal((await call('/users', { token: owner, body: { fullName: 'Staff', username: 'staff1', password: 'green-leaf-5', role: 'staff' } })).status, 200)
  const staff = (await call('/login', { body: { username: 'staff1', password: 'green-leaf-5' } })).data.token
  const e = await call('/expenses', { token: staff, body: { date: '2026-12-01', category: 'lorry', paidTo: 'Mani', amount: 3000 } })
  assert.equal(e.status, 200)
  assert.equal((await call(`/expenses/${e.data.id}`, { token: staff, method: 'DELETE' })).status, 403)
  assert.equal((await call('/stock/1', { token: staff, method: 'DELETE' })).status, 403)
  assert.equal((await call('/users', { token: staff })).status, 403)
  assert.equal((await call('/backup', { token: staff })).status, 403)
  assert.equal((await call(`/expenses/${e.data.id}`, { token: owner, method: 'DELETE' })).status, 200)
})

test('backup and restore round trip', async () => {
  const backup = (await call('/backup', { token: owner })).data
  assert.equal(backup.format, 'sqlite')
  assert.equal((await call('/wipe', { token: owner, body: {} })).status, 400)
  assert.equal((await call('/wipe', { token: owner, body: { password: 'secret123' } })).status, 200)
  assert.equal((await call('/data', { token: owner })).data.sales.length, 0)
  assert.equal((await call('/restore', { token: owner, body: { password: 'wrong', backup } })).status, 400)
  assert.equal((await call('/restore', { token: owner, body: { password: 'secret123', backup } })).status, 200)
  const t = (await call('/login', { body: { username: 'ravi', password: 'secret123' } })).data.token
  const all = (await call('/data', { token: t })).data
  assert.equal(all.sales.length, 1)
  assert.equal(all.sales[0].payments.length, 2)
  assert.equal(all.stock[0].kg, 30)
})

test('a damaged backup changes nothing', async () => {
  const t = (await call('/login', { body: { username: 'ravi', password: 'secret123' } })).data.token
  const backup = (await call('/backup', { token: t })).data
  assert.equal((await call('/restore', { token: t, body: { password: 'secret123', backup: { ...backup, parties: [{ nonsense: 1 }] } } })).status, 400)
  assert.equal((await call('/restore', { token: t, body: { password: 'secret123', backup: { ...backup, app: 'wood-dealer-manager' } } })).status, 400)
  assert.equal((await call('/data', { token: t })).data.sales.length, 1)
})

test('sample data loads into an empty database', async () => {
  const t = (await call('/login', { body: { username: 'ravi', password: 'secret123' } })).data.token
  await call('/wipe', { token: t, body: { password: 'secret123' } })
  assert.equal((await call('/sample', { token: t, body: {} })).status, 200)
  const all = (await call('/data', { token: t })).data
  assert.ok(all.sales.length > 20 && all.purchases.length > 20 && all.expenses.length > 20)
  assert.ok([...all.sales, ...all.purchases].every((t) => t.balance >= 0))
  const kg = (rows, f) => rows.reduce((a, r) => a + f(r), 0)
  assert.ok(kg(all.purchases, (r) => r.netKg) - kg(all.sales, (r) => r.netKg) - kg(all.stock, (r) => r.kg) >= 0)
})

const signIn = async (username, password) => call('/login', { body: { username, password } })

test('one payment settles the oldest pending bills first', async () => {
  const t = (await signIn('ravi', 'secret123')).data.token
  const buy = (date) => call('/trades/sales', { token: t, body: { ...sale, date, partyName: 'Many Bills', paid: 0 } })
  const newer = (await buy('2026-12-10')).data
  await buy('2026-12-05')
  const pay = (amount) => call(`/parties/${newer.partyId}/pay`, { token: t, body: { date: '2026-12-11', amount, mode: 'upi' } })
  assert.equal((await pay(30001)).status, 400)
  assert.equal((await pay(20000)).status, 200)
  const bills = (await call('/data', { token: t })).data.sales.filter((x) => x.partyId === newer.partyId)
  assert.deepEqual(bills.map((x) => [x.date, x.balance]), [['2026-12-10', 10000], ['2026-12-05', 0]])
})

test('security: passwords and sessions are never stored as they are', async () => {
  const token = (await signIn('ravi', 'secret123')).data.token
  const all = JSON.stringify([db.prepare('SELECT * FROM users').all(), db.prepare('SELECT * FROM sessions').all()])
  assert.ok(!all.includes('secret123') && !all.includes(token))
})

test('security: a hash from version 1.0 still works and is made stronger at sign-in', async () => {
  const { pbkdf2Sync } = await import('node:crypto')
  const salt = 'ab'.repeat(16)
  db.prepare("INSERT INTO users (username, full_name, role, salt, hash, created_at) VALUES ('olduser', 'Old', 'staff', ?, ?, 0)").run(salt, pbkdf2Sync('oldpass1', Buffer.from(salt, 'hex'), 150000, 32, 'sha256').toString('hex'))
  assert.equal((await signIn('olduser', 'oldpass1')).status, 200)
  assert.match(db.prepare("SELECT hash FROM users WHERE username = 'olduser'").get().hash, /^600000\$/)
  assert.equal((await signIn('olduser', 'oldpass1')).status, 200)
})

test('security: easy passwords are refused', async () => {
  const t = (await signIn('ravi', 'secret123')).data.token
  for (const password of ['short', '12345678', 'aaaaaaaa', 'helper99x']) assert.equal((await call('/users', { token: t, body: { fullName: 'H', username: 'helper', password } })).status, 400, password)
})

test('security: a new password signs the person out everywhere', async () => {
  const t = (await signIn('ravi', 'secret123')).data.token
  const old = (await signIn('olduser', 'oldpass1')).data.token
  const id = (await call('/users', { token: t })).data.find((u) => u.username === 'olduser').id
  assert.equal((await call(`/users/${id}`, { token: t, method: 'PUT', body: { password: 'fresh-beet-7' } })).status, 200)
  assert.equal((await call('/me', { token: old })).status, 401)
})

test('security: wrong passwords lock the login, even many at once', async () => {
  const codes = (await Promise.all(Array.from({ length: 12 }, () => signIn('olduser', 'guess')))).map((r) => r.status)
  assert.equal(codes.filter((c) => c === 401).length, 5)
  assert.equal(codes.filter((c) => c === 429).length, 7)
  assert.equal((await signIn('olduser', 'fresh-beet-7')).status, 429)
  assert.equal((await signIn('ravi', 'secret123')).status, 200)
  let now = 0
  const l = createLimiter({ max: 2, lockMs: 60_000, now: () => now })
  assert.deepEqual([l.take('a'), l.take('a'), l.take('a')], [0, 0, 1])
  now = 60_001
  assert.equal(l.take('a'), 0)
})

test('security: activity shows who did what, to the owner only', async () => {
  const t = (await signIn('ravi', 'secret123')).data.token
  const list = (await call('/activity', { token: t })).data
  assert.ok(list.some((x) => x.username === 'ravi' && x.text.startsWith('Received Rs 20,000')))
  assert.ok(list.some((x) => x.username === 'olduser' && x.text.startsWith('Wrong password')))
  await call('/users', { token: t, body: { fullName: 'S', username: 'staff2', password: 'green-leaf-5', role: 'staff' } })
  const s = (await signIn('staff2', 'green-leaf-5')).data.token
  for (const [path, method, body] of [['/activity'], ['/settings/phones', 'PUT', { on: true }], ['/wipe', 'POST', { password: 'green-leaf-5' }], ['/restore', 'POST', {}], ['/sample', 'POST', {}]]) assert.equal((await call(path, { token: s, method, body })).status, 403, path)
})

test('security: other websites and big requests are refused, headers are set', async () => {
  const res = await fetch(base + '/status')
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/)
  assert.equal(res.headers.get('x-powered-by'), null)
  const { port } = server.address()
  const code = await new Promise((done) => http.get({ port, host: '127.0.0.1', path: '/api/status', headers: { host: 'evil.example' } }, (r) => done(r.resume().statusCode)))
  assert.equal(code, 403)
  assert.equal((await call('/login', { body: { username: 'x', password: 'y'.repeat(300_000) } })).status, 413)
})

test('security: phones are refused until the owner turns them on, and can never do the first setup', async () => {
  const lan = Object.values((await import('node:os')).networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)
  if (!lan) return
  const phone = (path, body) => fetch(`http://${lan.address}:${server.address().port}/api${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await phone('/status')).status, 403)
  const t = (await signIn('ravi', 'secret123')).data.token
  await call('/settings/phones', { token: t, method: 'PUT', body: { on: true } })
  assert.equal((await phone('/status')).status, 200)
  assert.equal((await phone('/setup', { business: 'X' })).status, 403)
})

test('bank accounts: payments name one, staff see only the last 4 digits, used accounts stay', async () => {
  owner = (await signIn('ravi', 'secret123')).data.token
  const acc = (await call('/bank-accounts', { token: owner, body: { bankName: 'Indian Bank', accountNo: '1234 5678 9012', ifsc: 'idib000x001', openingBalance: 500 } })).data.id
  const spare = (await call('/bank-accounts', { token: owner, body: { bankName: 'Spare' } })).data.id
  const bill = (await call('/trades/sales', { token: owner, body: { ...sale, mode: 'cheque', bankAccountId: acc } })).data
  assert.equal(bill.payments[0].mode, 'cheque')
  assert.equal(bill.payments[0].bankAccountId, acc)
  assert.equal((await call('/trades/sales', { token: owner, body: { ...sale, mode: 'bank', bankAccountId: 999 } })).status, 400)
  assert.equal((await call('/trades/sales', { token: owner, body: { ...sale, mode: 'cash', bankAccountId: acc } })).data.bankAccountId, undefined)
  assert.equal((await call(`/bank-accounts/${acc}`, { token: owner, method: 'DELETE' })).status, 400)
  assert.equal((await call(`/bank-accounts/${spare}`, { token: owner, method: 'DELETE' })).status, 200)

  await call('/users', { token: owner, body: { fullName: 'Bank Staff', username: 'counter', password: 'green-leaf-7' } })
  const staff = (await call('/login', { body: { username: 'counter', password: 'green-leaf-7' } })).data.token
  await call('/capital', { token: owner, body: { date: '2026-12-01', type: 'opening', amount: 1000, mode: 'cash' } })
  const text = JSON.stringify((await call('/data', { token: staff })).data)
  assert.ok(text.includes('"last4":"9012"') && !text.includes('123456789012') && !text.includes('IDIB'))
  const mine = (await call('/data', { token: staff })).data
  assert.deepEqual(mine.capital, [])
  for (const [path, method] of [['/capital', 'POST'], ['/bank-accounts', 'POST'], ['/settings/charges', 'PUT'], ['/settings/opening-cash', 'PUT'], ['/auto-backup', 'GET'], ['/auto-backup/run', 'POST']]) {
    assert.equal((await call(path, { token: staff, method, body: method === 'GET' ? undefined : {} })).status, 403, path)
  }
})

test('bill charges add to or reduce the total', async () => {
  const charges = [{ label: 'Loading', amount: 300, sign: 1 }, { label: 'Commission', amount: 100, sign: -1 }, { label: 'Empty line', amount: 0, sign: 1 }]
  const r = await call('/trades/sales', { token: owner, body: { ...sale, charges } })
  assert.equal(r.data.total, 15200)
  assert.equal(r.data.charges.length, 2)
  assert.equal((await call('/trades/sales', { token: owner, body: { ...sale, paid: 0, charges: [{ label: 'x', amount: 99999, sign: -1 }] } })).status, 400)
  assert.equal((await call('/trades/sales', { token: owner, body: { ...sale, charges: [{ label: '', amount: 5, sign: 1 }] } })).status, 400)
})

test('weighbridge: loaded lorry minus empty lorry is the weight, with a slip photo', async () => {
  const body = { ...sale, loadedKg: 4200, emptyKg: 2200, lessKg: 100, slipNo: 'W-7' }
  const r = (await call('/trades/purchases', { token: owner, body })).data
  assert.equal(r.grossKg, 2000)
  assert.equal(r.netKg, 1900)
  assert.equal(r.total, 57000)
  assert.equal((await call('/trades/purchases', { token: owner, body: { ...body, emptyKg: 4200 } })).status, 400)
  assert.equal((await call('/trades/purchases', { token: owner, body: { ...body, emptyKg: '' } })).status, 400)
  const path = `/trades/purchases/${r.id}/photo`
  assert.equal((await call(path, { token: owner, method: 'PUT', body: { photo: 'data:text/html;base64,AAAA' } })).status, 400)
  assert.equal((await call(path, { token: owner, method: 'PUT', body: { photo: `data:image/jpeg;base64,${'A'.repeat(300_000)}` } })).status, 200)
  assert.ok((await call(path, { token: owner })).data.photo.startsWith('data:image/jpeg'))
  assert.equal((await call(path)).status, 401)
  assert.equal((await call('/data', { token: owner })).data.purchases.find((t) => t.id === r.id).hasPhoto, true)
  await call(path, { token: owner, method: 'PUT', body: { photo: null } })
  assert.equal((await call(path, { token: owner })).status, 404)
})

test('automatic backup saves on schedule, keeps the newest, and can be loaded back', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'beetroot-'))
  assert.equal((await call('/auto-backup', { token: owner, method: 'PUT', body: { every: 'daily', folder: 'not-full', keep: 2 } })).status, 400)
  const on = await call('/auto-backup', { token: owner, method: 'PUT', body: { every: 'daily', folder, keep: 2 } })
  assert.equal(on.status, 200)
  fs.writeFileSync(path.join(folder, 'my-own-file.json'), '{}')
  for (const old of ['2020-01-01_000000', '2020-01-02_000000']) fs.writeFileSync(path.join(folder, `beetroot-auto-backup-${old}.json`), '{}')
  assert.equal(backupIfDue(db, ''), true)
  assert.equal(backupIfDue(db, ''), false)
  assert.equal(backupIfDue(db, '', Date.now() + 25 * 60 * 60 * 1000), true)
  const files = fs.readdirSync(folder)
  assert.ok(files.includes('my-own-file.json'))
  const auto = files.filter((f) => f.startsWith('beetroot-auto')).sort()
  assert.ok(auto.length <= 2 && !auto.includes('beetroot-auto-backup-2020-01-01_000000.json'))
  const backup = JSON.parse(fs.readFileSync(path.join(folder, auto.at(-1)), 'utf8'))
  const before = (await call('/data', { token: owner })).data
  assert.equal((await call('/restore', { token: owner, body: { password: 'secret123', backup } })).status, 200)
  owner = (await call('/login', { body: { username: 'ravi', password: 'secret123' } })).data.token
  assert.deepEqual((await call('/data', { token: owner })).data, before)
  fs.rmSync(folder, { recursive: true })
})

test('a data file from version 1.2 opens and gets the new columns', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'beetroot-')), 'old.db')
  const old = openDb(file)
  for (const c of ['loaded_kg', 'empty_kg', 'slip_no', 'charges', 'bank_account_id']) old.exec(`ALTER TABLE trades DROP COLUMN ${c}`)
  old.exec('ALTER TABLE expenses DROP COLUMN bank_account_id; ALTER TABLE trade_payments DROP COLUMN bank_account_id; DROP TABLE capital; DROP TABLE bank_accounts')
  old.exec("INSERT INTO parties (type, name, created_at) VALUES ('customer', 'Old buyer', 1)")
  old.exec("INSERT INTO trades (kind, bill_no, date, party_id, gross_kg, net_kg, rate, rate_per, total, balance, created_at) VALUES ('sales', 'S-0001', '2026-12-01', 1, 10, 10, 5, 'kg', 50, 50, 1)")
  old.close()
  const again = openDb(file)
  const t = toTrade(again.prepare('SELECT * FROM trades').get())
  assert.deepEqual(t.charges, [])
  assert.equal(t.total, 50)
  again.close()
  fs.rmSync(path.dirname(file), { recursive: true })
})
