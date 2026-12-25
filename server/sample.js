import { nextBillNo, setSetting } from './db.js'

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const pick = (a) => a[Math.floor(Math.random() * a.length)]
const between = (a, b) => a + Math.random() * (b - a)

/** Made-up demo entries for the last ~4 months so every screen can be tried out. Call inside a transaction. */
export function loadSampleData(db, username) {
  const farmers = ['Murugesan (Farmer)', 'Palanisamy Thottam', 'Selvi Farm', 'Ooty Hill Farmers', 'Karthik (Farmer)']
  const buyers = ['Annai Vegetable Shop', 'Sri Balaji Vegetables', 'City Market Stall 14', 'Hotel Saravana Kitchen', 'Fresh Basket Stores', 'Kumar Retail Vegetables']
  const modes = ['cash', 'cash', 'upi', 'bank', 'cheque']
  const addBank = db.prepare('INSERT INTO bank_accounts (bank_name, holder, account_no, opening_balance, created_at) VALUES (?, ?, ?, ?, ?)')
  const banks = [['State Bank of India', '00000001234', 150000], ['Indian Bank', '00000005678', 80000]].map(([name, no, opening]) => Number(addBank.run(name, 'Sample name', no, opening, Date.now()).lastInsertRowid))
  const bankFor = (mode) => (mode === 'cash' ? null : pick(banks))
  setSetting(db, 'openingCash', 200000)
  const addParty = db.prepare('INSERT INTO parties (type, name, phone, address, created_at) VALUES (?, ?, ?, ?, ?)')
  // 00000 numbers so that a demo call never reaches a real person
  const ids = (type, names) => names.map((n, i) => Number(addParty.run(type, n, `00000 0000${i + 1}`, 'Sample place', Date.now()).lastInsertRowid))
  const sIds = ids('supplier', farmers)
  const cIds = ids('customer', buyers)
  const addTrade = db.prepare(
    `INSERT INTO trades (kind, bill_no, date, party_id, vehicle_no, grade, bags, gross_kg, less_kg, net_kg, rate, rate_per, total, paid, balance, mode, bank_account_id, charges, notes, created_at, created_by)
     VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
  )
  const addPay = db.prepare('INSERT INTO trade_payments (trade_id, date, amount, mode, bank_account_id) VALUES (?, ?, ?, ?, ?)')
  const addExp = db.prepare('INSERT INTO expenses (date, category, paid_to, amount, mode, bank_account_id, notes, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const addStock = db.prepare('INSERT INTO stock_entries (date, kind, kg, reason, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)')
  const now = new Date()
  let stock = 0
  for (let back = 120; back >= 0; back--) {
    const day = new Date(now)
    day.setDate(day.getDate() - back)
    if (day.getDay() === 0 && back) continue
    const date = iso(day)
    const at = day.getTime()
    const price = 20 + 5 * Math.sin(back / 18) // farm price per kg moves slowly
    const trade = (kind, bags, grade) => {
      const gross = Math.round(bags * between(48, 52))
      const less = kind === 'purchases' ? Math.round(gross * between(0.01, 0.03)) : 0
      const net = gross - less
      const factor = { big: 1.05, medium: 1.12, small: 0.85, mixed: 1 }[grade]
      const perKg = Math.round((kind === 'sales' ? price * between(1.28, 1.42) * factor : price) * 2) / 2
      const ratePer = kind === 'sales' && Math.random() < 0.2 ? 'bag' : 'kg'
      const rate = ratePer === 'bag' ? Math.round(perKg * 5) * 10 : perKg
      const charge = Math.random() < 0.3 ? bags * 10 : 0
      const charges = charge ? [{ label: 'Loading charges', amount: charge, sign: kind === 'sales' ? 1 : -1 }] : []
      const total = round2((ratePer === 'bag' ? rate * bags : rate * net) + (kind === 'sales' ? charge : -charge))
      const paid = back > 15 && Math.random() < 0.85 ? total : pick([0, Math.floor(total / 4), Math.floor(total / 2), total, total])
      const mode = pick(modes)
      const bank = bankFor(mode)
      const r = addTrade.run(kind, nextBillNo(db, kind), date, pick(kind === 'sales' ? cIds : sIds), grade, bags, gross, less, net, rate, ratePer, total, paid, round2(total - paid), mode, bank, JSON.stringify(charges), at, username)
      if (paid) addPay.run(Number(r.lastInsertRowid), date, paid, mode, bank)
      stock += kind === 'sales' ? -net : net
    }
    if (stock < 2500) trade('purchases', Math.round(between(40, 80)), 'mixed')
    for (let i = 0; i < 3 && stock > 900; i++) if (Math.random() < 0.75) trade('sales', Math.round(between(5, 17)), pick(['big', 'medium', 'medium', 'small', 'mixed']))
    if (Math.random() < 0.2 && stock > 300) {
      const kg = Math.round(between(10, 60))
      stock -= kg
      addStock.run(date, 'waste', kg, pick(['Rotten', 'Cut while unloading', 'Dried out']), at, username)
    }
    const exp = (cat, to, amt, note) => {
      const mode = pick(modes)
      addExp.run(date, cat, to, Math.round(amt / 10) * 10, mode, bankFor(mode), note, at, username)
    }
    if (Math.random() < 0.45) exp('lorry', pick(['Senthil Transport', 'Mani Load Van']), between(900, 2600), 'Farm to market')
    if (Math.random() < 0.6) exp('labour', pick(['Loading team', 'Washing and sorting team']), between(500, 1500), '')
    if (Math.random() < 0.12) exp('packing', 'Gunny bag shop', between(400, 1200), 'Bags and twine')
    if (Math.random() < 0.25) exp('market', 'Market office', between(100, 400), 'Gate and weighing fee')
    if (Math.random() < 0.06) exp('other', pick(['Phone recharge', 'Tea and snacks']), between(100, 500), '')
  }
  const addCapital = db.prepare('INSERT INTO capital (date, type, person, amount, mode, bank_account_id, notes, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  for (const [back, type, person, amount, bank, note] of [
    [120, 'opening', '', 500000, banks[0], 'Savings'],
    [85, 'credit', 'House rent', 12000, null, ''],
    [60, 'deposit', 'Post office', 100000, banks[0], 'Fixed deposit, 1 year'],
    [40, 'withdraw', 'Home expenses', 25000, null, ''],
    [20, 'add', '', 75000, banks[1], 'Crop loan'],
    [5, 'credit', 'House rent', 12000, null, ''],
  ]) {
    const day = new Date(now)
    day.setDate(day.getDate() - back)
    addCapital.run(iso(day), type, person, amount, bank ? 'bank' : 'cash', bank, note, day.getTime(), username)
  }
}
