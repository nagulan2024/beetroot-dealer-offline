import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'

/* ---------- Drawer: slides in from the right, or up from the bottom on phones ---------- */
export function Drawer({ onClose, title, children, footer, form = false }: { onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; /** A form closes only with its buttons, so a stray tap does not lose what was typed. */ form?: boolean }) {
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-stretch justify-end no-print" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="absolute inset-0 bg-beet-950/45" onClick={form ? undefined : onClose} />
      <div className="drawer relative w-full sm:w-[30rem] max-h-[94dvh] sm:max-h-none flex flex-col bg-white rounded-t-xl sm:rounded-none shadow-2xl">
        <div className="flex items-center justify-between gap-4 pl-5 pr-3 h-16 shrink-0 border-b border-zinc-200">
          <h2 className="text-xl font-bold text-zinc-900 truncate">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <div className="px-5 py-5 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="px-5 pt-3 pb-4 border-t border-zinc-200 safe-bottom">{footer}</div>}
      </div>
    </div>
  )
}

/** Cancel + save buttons at the bottom of a form drawer. */
export function FormButtons({ form, onClose, save, busy }: { form: string; onClose: () => void; save: string; busy?: boolean }) {
  return (
    <div className="flex gap-2">
      <button type="button" className="btn btn-line" onClick={onClose}>
        Cancel
      </button>
      <button className="btn btn-main flex-1" form={form} disabled={busy}>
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
  success: <CheckCircle2 size={18} className="text-leaf-200 shrink-0 mt-0.5" />,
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
          <div key={t.id} className="flex items-start gap-2.5 rounded-md bg-beet-950 text-white px-4 py-3 shadow-xl">
            {TOAST_ICON[t.kind]}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
      {dlg && (
        <div className="fixed inset-0 z-[60] grid place-items-center p-4 bg-beet-950/45 no-print" role="alertdialog" aria-modal="true" aria-label={dlg.title} onKeyDown={(e) => e.key === 'Escape' && close(false)}>
          <div className="bg-white rounded-lg w-full max-w-sm p-5 shadow-2xl">
            <h2 className="text-xl font-bold text-zinc-900">{dlg.title}</h2>
            <p className="mt-1.5 text-zinc-600">{dlg.message}</p>
            <div className="mt-5 flex justify-end gap-2">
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
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div>
        <h1 className="text-3xl font-bold text-zinc-900 leading-tight">{title}</h1>
        {note && <p className="text-zinc-600">{note}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
    </div>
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
    <dl className="sheet mb-4 grid grid-cols-2 lg:flex overflow-hidden">
      {items.map((x, i) => (
        <div key={x.label} className={`flex-1 px-4 py-3 border-zinc-200 ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t lg:border-t-0' : ''} ${i ? 'lg:border-l' : ''} ${items.length % 2 && i === items.length - 1 ? 'col-span-2' : ''}`}>
          <dt className="text-sm text-zinc-600">{x.label}</dt>
          <dd className={`text-xl sm:text-2xl font-bold tabular-nums leading-tight ${x.warn ? 'text-red-700' : 'text-zinc-900'}`}>{x.value}</dd>
          {x.note && <dd className="text-sm text-zinc-500">{x.note}</dd>}
        </div>
      ))}
    </dl>
  )
}

const TONES = { beet: 'bg-beet-100 text-beet-800', leaf: 'bg-leaf-50 text-leaf-700', iris: 'bg-iris-50 text-iris-700', red: 'bg-red-50 text-red-800', plain: 'bg-zinc-100 text-zinc-700' } as const
export function Tag({ tone = 'plain', children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={`tag ${TONES[tone]}`}>{children}</span>
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="text-center py-12 px-6">
      <div className="text-lg font-semibold text-zinc-800">{title}</div>
      {text && <p className="text-zinc-500 mt-0.5">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export const Loading = () => <div className="py-20 text-center text-zinc-500">Loading…</div>

export function Choice<T extends string>({ value, onChange, options, label, wide }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; wide?: boolean }) {
  return (
    <div className={`${wide ? 'flex' : 'inline-flex'} rounded-md border border-zinc-300 bg-white overflow-x-auto max-w-full`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={`h-[42px] px-3 text-[15px] font-semibold whitespace-nowrap border-l first:border-l-0 border-zinc-300 -outline-offset-2 ${wide ? 'flex-1' : ''} ${value === o.value ? 'bg-beet-900 text-white' : 'text-zinc-600 hover:bg-zinc-50'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
