import type { Trade } from './db'
import { getBusiness } from './store'
import { amount, fmtDate, GRADE_LABELS, kg } from './format'
import { esc, isLatin, PDF_LANGUAGE_ERROR, printHTML } from './export'

type Kind = 'sales' | 'purchases'

function parts(t: Trade, kind: Kind) {
  const biz = getBusiness()
  const sale = kind === 'sales'
  const goods = t.total - t.charges.reduce((a, c) => a + c.sign * c.amount, 0)
  return {
    name: biz.name || 'Beetroot Dealer',
    contact: [biz.address, biz.phone && `Ph: ${biz.phone}`, biz.gstin && `GSTIN: ${biz.gstin}`].filter(Boolean).join('  |  '),
    title: sale ? 'Sales bill' : 'Purchase bill',
    partyLabel: sale ? 'Buyer' : 'Farmer / supplier',
    head: ['Beetroot', 'Bags', 'Weight', 'Less', 'Net', 'Rate (Rs)', 'Amount (Rs)'],
    row: [GRADE_LABELS[t.grade], t.bags ? String(t.bags) : '-', kg(t.grossKg), t.lessKg ? kg(t.lessKg) : '-', kg(t.netKg), `${amount(t.rate)} / ${t.ratePer}`, amount(goods)],
    slip: [t.slipNo && `Weighbridge slip: ${t.slipNo}`, t.loadedKg !== undefined && `Loaded lorry ${kg(t.loadedKg)}, empty lorry ${kg(t.emptyKg || 0)}`].filter(Boolean).join('. '),
    sums: [
      ...t.charges.map((c) => [`${c.sign < 0 ? 'Less: ' : ''}${c.label}`, c.amount]),
      ['Total', t.total],
      [sale ? 'Received' : 'Paid', t.paid],
      ['Balance', t.balance],
    ] as [string, number][],
  }
}

/** One bill as an A5 PDF file. */
export async function billPDF(t: Trade, kind: Kind) {
  const p = parts(t, kind)
  if (![p.name, p.contact, t.partyName, t.notes || '', p.slip, ...t.charges.map((c) => c.label)].every(isLatin)) throw new Error(PDF_LANGUAGE_ERROR)
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'pt', format: 'a5' })
  const w = doc.internal.pageSize.getWidth()
  const h = doc.internal.pageSize.getHeight()
  const L = 28
  const R = w - L
  doc.setFont('helvetica', 'bold').setFontSize(17).setTextColor(39, 44, 51).text(p.name, L, 40, { maxWidth: w - 2 * L })
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(90)
  if (p.contact) doc.text(p.contact, L, 56, { maxWidth: w - 2 * L })
  doc.setDrawColor(39, 44, 51).setLineWidth(1.2).line(L, 76, R, 76)
  doc.setTextColor(30).setFont('helvetica', 'bold').setFontSize(12).text(p.title, L, 96)
  doc.setFont('helvetica', 'normal').setFontSize(9.5)
  doc.text(`No: ${t.billNo}`, R, 96, { align: 'right' })
  doc.text(`Date: ${fmtDate(t.date)}`, R, 110, { align: 'right' })
  if (t.vehicleNo) doc.text(`Vehicle: ${t.vehicleNo}`, R, 124, { align: 'right' })
  doc.setTextColor(90).setFontSize(8.5).text(p.partyLabel, L, 114)
  doc.setTextColor(20).setFont('helvetica', 'bold').setFontSize(11).text(t.partyName, L, 129, { maxWidth: w / 2 })
  autoTable(doc, {
    startY: 156,
    head: [p.head],
    body: [p.row],
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 5, lineColor: [170, 175, 181], textColor: 30 },
    headStyles: { fillColor: [227, 230, 234], textColor: 30 },
    columnStyles: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [i, { halign: 'right' }])),
    didParseCell: (d) => {
      if (d.column.index > 0) d.cell.styles.halign = 'right'
    },
    margin: { left: L, right: L },
  })
  // @ts-expect-error lastAutoTable is added by the plugin
  let y = doc.lastAutoTable.finalY + 22
  for (const [k, v] of p.sums) {
    const strong = k === 'Total' || k === 'Balance'
    doc.setFont('helvetica', strong ? 'bold' : 'normal').setFontSize(strong ? 11 : 10)
    doc.text(k, R - 250, y).text(`Rs ${amount(v)}`, R, y, { align: 'right' })
    y += 17
  }
  if (p.slip) doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(80).text(p.slip, L, (y += 8), { maxWidth: w - 2 * L })
  if (t.notes) doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(80).text(`Note: ${t.notes}`, L, y + 14, { maxWidth: w - 2 * L })
  doc.setFont('helvetica', 'normal').setTextColor(100).setFontSize(8.5).text('Signature', R, h - 34, { align: 'right' })
  doc.save(`${t.billNo}-${t.partyName.replace(/[\\/:*?"<>|]/g, ' ')}.pdf`)
}

/** Prints with the computer's own fonts, so names in Tamil and other languages come out right. */
export function printBill(t: Trade, kind: Kind) {
  const p = parts(t, kind)
  const cells = (tag: string, v: string[]) => v.map((x, i) => `<${tag}${i ? ' class="r"' : ''}>${esc(x)}</${tag}>`).join('')
  printHTML(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(t.billNo)}</title><style>
  @page{size:A5;margin:10mm} body{font:13px system-ui,"Segoe UI","Nirmala UI",sans-serif;color:#18181b;margin:0}
  h1{font-size:21px;margin:0} .m{color:#52525b;font-size:11px} .top{display:flex;justify-content:space-between;border-top:2px solid #272c33;margin-top:8px;padding-top:8px}
  table{width:100%;border-collapse:collapse;margin:14px 0;font-size:11px} td,th{border:1px solid #9aa0a7;padding:5px;text-align:left} th{background:#e3e6ea;-webkit-print-color-adjust:exact;print-color-adjust:exact} .r{text-align:right!important}
  .s{margin-left:auto;width:55%} .s div{display:flex;justify-content:space-between;padding:3px 0;font-weight:600} .sign{margin-top:48px;text-align:right}
  </style></head><body><h1>${esc(p.name)}</h1><div class="m">${esc(p.contact)}</div>
  <div class="top"><div><b>${p.title}</b><div class="m">${p.partyLabel}</div><b>${esc(t.partyName)}</b></div>
  <div class="r">No: ${esc(t.billNo)}<br>Date: ${fmtDate(t.date)}${t.vehicleNo ? `<br>Vehicle: ${esc(t.vehicleNo)}` : ''}</div></div>
  <table><tr>${cells('th', p.head)}</tr><tr>${cells('td', p.row)}</tr></table>
  <div class="s">${p.sums.map(([k, v]) => `<div><span>${esc(k)}</span><span>Rs ${amount(v)}</span></div>`).join('')}</div>
  ${p.slip ? `<p>${esc(p.slip)}</p>` : ''}${t.notes ? `<p>Note: ${esc(t.notes)}</p>` : ''}<div class="sign m">Signature</div></body></html>`)
}
