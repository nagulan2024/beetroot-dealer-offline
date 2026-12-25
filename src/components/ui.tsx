import { createContext, useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'

/* ---------- Dialog: a window in the middle on computers, a full-width sheet on phones ---------- */

/** What Enter can move to. A row of choices counts once, at its pressed button. The bill date is passed over because it is already today. */
function stops(box: HTMLElement) {
  return [...box.querySelectorAll<HTMLElement>('input:not([data-skip]), select, textarea, [role=group]')].map((el) => (el.matches('[role=group]') ? el.querySelector<HTMLElement>('[aria-pressed=true]') || el.querySelector<HTMLElement>('button')! : el))
}

/** Enter goes to the next field, as in other accounts software, and after the last field to the save button. */
function enterMoves(e: ReactKeyboardEvent<HTMLElement>) {
  const el = e.target as HTMLElement
  const box = e.currentTarget
  const group = el.closest('[role=group]')
  if (e.key !== 'Enter' || e.nativeEvent.isComposing || !(group || el.matches('input, select'))) return
  const move = () => {
    const save = box.querySelector<HTMLElement>('[data-save]')
    const list = stops(box)
    if (list.length === 1) return save?.click()
    const next = list.find((x) => el.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING && !group?.contains(x)) || save
    next?.focus()
    if (next instanceof HTMLInputElement) next.select()
  }
  if (group) return void setTimeout(move) // the choice can add or remove fields first
  e.preventDefault()
  move()
}

export function Drawer({ onClose, title, children, footer, form = false, wide = false }: { onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; /** A form closes only with its buttons, so a stray tap does not lose what was typed. */ form?: boolean; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !form && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose, form])
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-start justify-center sm:p-4 sm:pt-[8vh] no-print" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="absolute inset-0 bg-black/40" onClick={form ? undefined : onClose} />
      <div className={`relative w-full ${wide ? 'sm:max-w-[42rem]' : 'sm:max-w-[30rem]'} max-h-[94dvh] sm:max-h-[86vh] flex flex-col bg-white border border-ink shadow-xl`} onKeyDown={form ? enterMoves : undefined}>
        <div className="flex items-center justify-between gap-4 pl-4 pr-1 min-h-11 md:min-h-10 shrink-0 bg-ink text-white">
          <h2 className="text-lg font-semibold truncate">{title}</h2>
          <button className="icon-btn text-zinc-300 hover:bg-white/15 hover:text-white" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="p-4 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="bg-zinc-100 border-t border-zinc-300 safe-bottom"><div className="px-4 py-3">{footer}</div></div>}
      </div>
    </div>
  )
}

/** Save and cancel at the bottom of a form. */
export function FormButtons({ form, onClose, save, busy }: { form: string; onClose: () => void; save: string; busy?: boolean }) {
  return (
    <div className="flex justify-end gap-2">
      <button type="button" className="btn btn-line min-w-24" onClick={onClose}>
        Cancel
      </button>
      <button data-save className="btn btn-main min-w-24 max-sm:flex-1" form={form} disabled={busy}>
        {busy ? 'Saving…' : save}
      </button>
    </div>
  )
}

/* ---------- Toasts + confirm ---------- */
type Toast = { id: number; kind: 'success' | 'error' | 'info'; text: string }
interface ConfirmOpts {
  title: string
  message: ReactNode
  confirmText: string
}
const UiCtx = createContext<{
  toast: (text: string, kind?: Toast['kind']) => void
  confirm: (o: ConfirmOpts) => Promise<boolean>
}>(null as never)
export const useUi = () => useContext(UiCtx)

const TOAST_ICON = {
  success: <CheckCircle2 size={18} className="text-ok-200 shrink-0 mt-0.5" />,
  error: <AlertTriangle size={18} className="text-red-300 shrink-0 mt-0.5" />,
  info: <Info size={18} className="text-zinc-300 shrink-0 mt-0.5" />,
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [dlg, setDlg] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null)
  const idRef = useRef(0)
  const toast = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = ++idRef.current
    setToasts((t) => [...t.slice(-1), { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3200)
  }, [])
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setDlg({ ...o, resolve })), [])
  const close = (v: boolean) => {
    dlg?.resolve(v)
    setDlg(null)
  }
  return (
    <UiCtx.Provider value={{ toast, confirm }}>
      {children}
      <div className="fixed z-[70] bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 flex flex-col gap-2 w-[min(92vw,400px)] no-print" role="status">
        {toasts.map((t) => (
          <div key={t.id} className="flex items-start gap-2 rounded-md bg-ink text-white px-3 py-2 shadow-lg">
            {TOAST_ICON[t.kind]}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      {dlg && (
        <div className="fixed inset-0 z-[60] grid place-items-center p-4 bg-black/40 no-print" role="alertdialog" aria-modal="true" aria-label={dlg.title} onKeyDown={(e) => e.key === 'Escape' && close(false)}>
          <div className="bg-white border border-ink w-full max-w-md p-4 shadow-xl">
            <h2 className="text-lg font-bold text-zinc-900">{dlg.title}</h2>
            <p className="mt-1.5 text-zinc-600">{dlg.message}</p>
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn btn-line" onClick={() => close(false)} autoFocus>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={() => close(true)}>
                {dlg.confirmText}
              </button>
            </div>
          </div>
        </div>
      )}
    </UiCtx.Provider>
  )
}

/* ---------- Page pieces ---------- */
export function PageHead({ title, note, actions }: { title: string; note?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3 md:min-h-[34px]">
      <div className="flex flex-wrap items-baseline gap-x-3 mr-auto">
        <h1 className="text-2xl font-semibold text-zinc-900 leading-tight">{title}</h1>
        {note && <p className="text-zinc-600">{note}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
    </div>
  )
}

/** A box with a grey title bar. */
export function Panel({ title, right, children, className = '' }: { title: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`sheet min-w-0 ${className}`}>
      <div className="bar">
        <h2>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}

/** Name on the left, figure on the right. */
export function Lines({ rows }: { rows: { label: ReactNode; value: ReactNode; warn?: boolean; strong?: boolean; to?: string }[] }) {
  return (
    <dl className="divide-y divide-zinc-200">
      {rows.map((r, i) => (
        <div key={i} className={`flex justify-between gap-4 px-3 py-1.5 ${r.strong ? 'font-semibold text-zinc-900' : ''}`}>
          <dt>{r.to ? <Link to={r.to} className="text-accent-700 hover:underline">{r.label}</Link> : r.label}</dt>
          <dd className={`text-right tabular-nums ${r.warn ? 'text-red-700' : ''}`}>{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Field({ label, children, hint, className = '' }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-sm text-zinc-500 mt-1">{hint}</span>}
    </label>
  )
}

/** A row of figures in one ruled strip. */
export function Figures({ items }: { items: { label: string; value: ReactNode; note?: ReactNode; warn?: boolean }[] }) {
  return (
    <dl className="sheet mb-3 grid grid-cols-2 lg:flex overflow-hidden">
      {items.map((x, i) => (
        <div key={x.label} className={`flex-1 px-3 py-2 border-zinc-200 ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t lg:border-t-0' : ''} ${i ? 'lg:border-l' : ''} ${items.length % 2 && i === items.length - 1 ? 'col-span-2' : ''}`}>
          <dt className="text-sm text-zinc-600">{x.label}</dt>
          <dd className={`text-xl font-semibold tabular-nums leading-tight ${x.warn ? 'text-red-700' : 'text-zinc-900'}`}>{x.value}</dd>
          {x.note && <dd className="text-sm text-zinc-500">{x.note}</dd>}
        </div>
      ))}
    </dl>
  )
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="text-center py-10 px-4">
      <div className="font-semibold text-zinc-800">{title}</div>
      {text && <p className="text-zinc-600">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export const Loading = () => <div className="py-20 text-center text-zinc-500">Loading…</div>

export function Choice<T extends string>({ value, onChange, options, label, wide }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; wide?: boolean }) {
  return (
    <div className={`${wide ? 'flex' : 'inline-flex'} rounded-md border border-zinc-400 bg-white overflow-x-auto max-w-full`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={`h-[42px] md:h-8 px-3 font-semibold whitespace-nowrap border-l first:border-l-0 border-zinc-300 -outline-offset-2 ${wide ? 'flex-1' : ''} ${value === o.value ? 'bg-accent-700 text-white' : 'text-zinc-700 hover:bg-zinc-100'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
