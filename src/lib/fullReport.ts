import type { Trade } from './db'
import { capitalLines, cashLines, groupByPeriod, outstanding, stockKg, sum, totalsFor, type AllData } from './data'
import { CAPITAL_LABELS, CATEGORY_LABELS, fmtMonth, inRange, paidBy, rangeLabel, type DateRange } from './format'
import { exportWorkbook, type ExportSpec } from './export'

/** Everything of one period in a single Excel file, one sheet for each list. For the owner. */
export function fullReport(d: AllData, range: DateRange) {
  const t = totalsFor(d, range)
  const subtitle = rangeLabel(range)
  const by = (p: Parameters<typeof paidBy>[0]) => paidBy(p, d.bankAccounts)
  const sheet = <T,>(title: string, rows: T[], columns: ExportSpec<T>['columns'], totals?: ExportSpec<T>['totals'], sub = subtitle): ExportSpec<T> => ({ title, subtitle: sub, filename: '', rows, columns, totals })
  const bills = (title: string, who: string, paid: string, all: Trade[]) => {
    const rows = all.filter((r) => inRange(r.date, range))
    return sheet<Trade>(
      title,
      rows,
      [
        { header: 'Date', value: (r) => r.date, type: 'date' },
        { header: 'Bill', value: (r) => r.billNo },
        { header: who, value: (r) => r.partyName },
        { header: 'Vehicle', value: (r) => r.vehicleNo || '' },
        { header: 'Net kg', value: (r) => r.netKg, type: 'number' },
        { header: 'Rate', value: (r) => r.rate, type: 'money' },
        { header: 'Per', value: (r) => r.ratePer },
        { header: 'Charges', value: (r) => r.charges.reduce((a, c) => a + c.sign * c.amount, 0), type: 'money' },
        { header: 'Total', value: (r) => r.total, type: 'money' },
        { header: paid, value: (r) => r.paid, type: 'money' },
        { header: 'Pending', value: (r) => r.balance, type: 'money' },
      ],
      { Date: 'Total', 'Net kg': sum(rows, (r) => r.netKg), Total: sum(rows, (r) => r.total), [paid]: sum(rows, (r) => r.paid), Pending: sum(rows, (r) => r.balance) },
    )
  }
  const balances = (title: string, type: 'customer' | 'supplier') => {
    const rows = outstanding(d, type)
    return sheet(
      title,
      rows,
      [
        { header: 'Name', value: (r) => r.party.name },
        { header: 'Phone', value: (r) => r.party.phone || '' },
        { header: 'Old balance', value: (r) => r.opening, type: 'money' },
        { header: 'Bills', value: (r) => r.billed, type: 'money' },
        { header: type === 'customer' ? 'Received' : 'Paid', value: (r) => r.paid, type: 'money' },
        { header: 'Balance', value: (r) => r.balance, type: 'money' },
      ],
      { Name: 'Total', Balance: sum(rows, (r) => r.balance) },
      'Balance now',
    )
  }
  const cash = cashLines(d).filter((l) => inRange(l.date, range))
  const expenses = d.expenses.filter((e) => inRange(e.date, range))
  const summary: [string, number][] = [
    ['Sales', t.sales],
    ['Purchases', t.purchases],
    ['Expenses', t.expenses],
    ['Profit', t.profit],
    ['Money received', t.received],
    ['Money paid to farmers', t.paid],
    ['Sold kg', t.soldKg],
    ['Bought kg', t.boughtKg],
    ['Spoiled kg', t.wasteKg],
    ['Stock now kg', stockKg(d)],
  ]
  return exportWorkbook(
    [
      sheet('Summary', summary, [{ header: 'Details', value: (r) => r[0] }, { header: 'Figure', value: (r) => r[1], type: 'money' }]),
      sheet(
        'Monthly accounts',
        groupByPeriod(d, range, 'month'),
        [
          { header: 'Month', value: (r) => fmtMonth(r.key) },
          { header: 'Purchases', value: (r) => r.purchases, type: 'money' },
          { header: 'Sales', value: (r) => r.sales, type: 'money' },
          { header: 'Expenses', value: (r) => r.expenses, type: 'money' },
          { header: 'Profit', value: (r) => r.profit, type: 'money' },
        ],
        { Month: 'Total', Purchases: t.purchases, Sales: t.sales, Expenses: t.expenses, Profit: t.profit },
      ),
      bills('Purchases', 'Farmer', 'Paid', d.purchases),
      bills('Sales', 'Buyer', 'Received', d.sales),
      sheet(
        'Cash book',
        cash,
        [
          { header: 'Date', value: (r) => r.date, type: 'date' },
          { header: 'Type', value: (r) => r.type },
          { header: 'Name', value: (r) => r.name },
          { header: 'Details', value: (r) => r.detail },
          { header: 'Paid by', value: (r) => by(r.by) },
          { header: 'Money in', value: (r) => r.in, type: 'money' },
          { header: 'Money out', value: (r) => r.out, type: 'money' },
        ],
        { Date: 'Total', 'Money in': sum(cash, (r) => r.in), 'Money out': sum(cash, (r) => r.out) },
      ),
      sheet(
        'Expenses',
        expenses,
        [
          { header: 'Date', value: (r) => r.date, type: 'date' },
          { header: 'Type', value: (r) => CATEGORY_LABELS[r.category] },
          { header: 'Paid to', value: (r) => r.paidTo },
          { header: 'Paid by', value: by },
          { header: 'Note', value: (r) => r.notes || '' },
          { header: 'Amount', value: (r) => r.amount, type: 'money' },
        ],
        { Date: 'Total', Amount: t.expenses },
      ),
      sheet('Stock entries', d.stock.filter((s) => inRange(s.date, range)), [
        { header: 'Date', value: (r) => r.date, type: 'date' },
        { header: 'Type', value: (r) => (r.kind === 'waste' ? 'Spoiled' : 'Added') },
        { header: 'Reason', value: (r) => r.reason || '' },
        { header: 'Weight kg', value: (r) => r.kg, type: 'number' },
      ]),
      balances('Buyers', 'customer'),
      balances('Farmers', 'supplier'),
      sheet('Cash and Capital', capitalLines(d).filter((c) => inRange(c.date, range)), [
        { header: 'Date', value: (r) => r.date, type: 'date' },
        { header: 'Type', value: (r) => CAPITAL_LABELS[r.type] },
        { header: 'Name', value: (r) => r.person },
        { header: 'Paid by', value: by },
        { header: 'Note', value: (r) => r.notes },
        { header: 'In or out', value: (r) => r.signed, type: 'money' },
        { header: 'Balance', value: (r) => r.balance, type: 'money' },
      ]),
    ],
    `full-report-${range.from || 'all'}`,
  )
}
