import { useEffect, useRef, useState } from 'react'
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react'
import { exportExcel, exportPDF, printTable, type ExportSpec } from '../lib/export'
import { useUi } from './ui'

const ITEM = 'w-full flex items-center gap-2.5 px-3 h-11 md:h-9 hover:bg-zinc-100 text-left'

export function ExportMenu<T>({ spec }: { spec: () => ExportSpec<T> }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { toast } = useUi()
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  const run = async (fn: (s: ExportSpec<T>) => Promise<void>, msg?: string) => {
    setOpen(false)
    const s = spec()
    if (!s.rows.length) return toast('Nothing to export here', 'info')
    setBusy(true)
    try {
      await fn(s)
      if (msg) toast(msg)
    } catch (e) {
      console.error(e)
      toast((e as Error).message || 'Export failed. Please try again.', 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="relative" ref={ref}>
      <button className="btn btn-line" onClick={() => setOpen((o) => !o)} disabled={busy} aria-expanded={open}>
        <Download size={17} /> {busy ? 'Preparing…' : 'Export'}
      </button>
      {open && (
        <div className="absolute right-0 mt-1 w-48 sheet py-1 shadow-lg z-30">
          <button className={ITEM} onClick={() => run(exportPDF, 'PDF downloaded')}>
            <FileText size={17} /> PDF
          </button>
          <button className={ITEM} onClick={() => run(exportExcel, 'Excel file downloaded')}>
            <FileSpreadsheet size={17} /> Excel
          </button>
          <button className={ITEM} onClick={() => run(printTable)}>
            <Printer size={17} /> Print
          </button>
        </div>
      )}
    </div>
  )
}
