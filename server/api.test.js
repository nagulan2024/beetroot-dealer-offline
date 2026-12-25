import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openDb } from './db.js'
import { createApp } from './app.js'

let server, base, owner
const call = async (path, { token, method, body } = {}) => {
  const res = await fetch(base + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, data: await res.json() }
}

before(async () => {
  const app = createApp(openDb(':memory:'))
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
  assert.equal((await call('/users', { token: owner, body: { fullName: 'Staff', username: 'staff1', password: 'staff123', role: 'staff' } })).status, 200)
  const staff = (await call('/login', { body: { username: 'staff1', password: 'staff123' } })).data.token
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
  await call('/wipe', { token: owner, body: {} })
  assert.equal((await call('/data', { token: owner })).data.sales.length, 0)
  assert.equal((await call('/restore', { token: owner, body: backup })).status, 200)
  const t = (await call('/login', { body: { username: 'ravi', password: 'secret123' } })).data.token
  const all = (await call('/data', { token: t })).data
  assert.equal(all.sales.length, 1)
  assert.equal(all.sales[0].payments.length, 2)
  assert.equal(all.stock[0].kg, 30)
})

test('a damaged backup changes nothing', async () => {
  const t = (await call('/login', { body: { username: 'ravi', password: 'secret123' } })).data.token
  const backup = (await call('/backup', { token: t })).data
  assert.equal((await call('/restore', { token: t, body: { ...backup, parties: [{ nonsense: 1 }] } })).status, 400)
  assert.equal((await call('/restore', { token: t, body: { ...backup, app: 'wood-dealer-manager' } })).status, 400)
  assert.equal((await call('/data', { token: t })).data.sales.length, 1)
})

test('sample data loads into an empty database', async () => {
  const t = (await call('/login', { body: { username: 'ravi', password: 'secret123' } })).data.token
  await call('/wipe', { token: t, body: {} })
  assert.equal((await call('/sample', { token: t, body: {} })).status, 200)
  const all = (await call('/data', { token: t })).data
  assert.ok(all.sales.length > 20 && all.purchases.length > 20 && all.expenses.length > 20)
  assert.ok([...all.sales, ...all.purchases].every((t) => t.balance >= 0))
  const kg = (rows, f) => rows.reduce((a, r) => a + f(r), 0)
  assert.ok(kg(all.purchases, (r) => r.netKg) - kg(all.sales, (r) => r.netKg) - kg(all.stock, (r) => r.kg) >= 0)
})
