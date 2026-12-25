import { Search, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { PRESET_LABELS, rangeFor, type DateRange, type RangePreset } from '../lib/format'

export function DateRangePicker({ value, onChange }: { value: DateRange; onChange: (r: DateRange) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className="input w-auto pr-8 font-semibold" value={value.preset} onChange={(e) => onChange(rangeFor(e.target.value as RangePreset, value))} aria-label="Period">
        {(Object.keys(PRESET_LABELS) as RangePreset[]).map((p) => (
          <option key={p} value={p}>
            {PRESET_LABELS[p]}
          </option>
        ))}
      </select>
      {value.preset === 'custom' && (
        <div className="flex items-center gap-2">
          <input type="date" className="input w-auto" value={value.from} max={value.to} onChange={(e) => onChange({ ...value, from: e.target.value })} aria-label="From date" />
          to
          <input type="date" className="input w-auto" value={value.to} min={value.from} onChange={(e) => onChange({ ...value, to: e.target.value })} aria-label="To date" />
        </div>
      )}
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative flex-1 min-w-[200px]">
      <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none" />
      <input className="input pl-9 pr-10" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && (
        <button className="absolute right-0.5 top-0.5 icon-btn" onClick={() => onChange('')} aria-label="Clear search">
          <X size={16} />
        </button>
      )}
    </div>
  )
}

export const Toolbar = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center gap-2 mb-3 no-print">{children}</div>
