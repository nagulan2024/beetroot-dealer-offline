import { useState } from 'react'
import { money, moneyShort } from '../lib/format'

export interface Series {
  key: string
  label: string
  color: string
}

/** Grouped column chart in plain SVG (no chart library). The same numbers are in the Reports tables. */
export function Columns({ data, series, title }: { data: ({ label: string } & Record<string, number | string>)[]; series: Series[]; title: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const top = niceMax(Math.max(1000, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0))))
  // Drawn narrower on phones, so that the words stay readable when it is fitted to the screen.
  const W = window.innerWidth < 640 ? 350 : 640
  const H = 230
  const L = 62
  const T = 8
  const plotH = H - 28 - T
  const slot = (W - L) / Math.max(1, data.length)
  const bar = Math.min(22, (slot * 0.7) / series.length)
  const y = (v: number) => T + plotH - (v / top) * plotH
  return (
    <figure className="relative" onMouseLeave={() => setHover(null)}>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-2">
        <span className="font-semibold text-zinc-900 mr-auto">{title}</span>
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5 text-sm text-zinc-600">
            <span className="size-3 rounded-xs" style={{ background: s.color }} /> {s.label}
          </span>
        ))}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={title}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W} y1={y(top * f)} y2={y(top * f)} stroke="#e4e4e7" />
            <text x={L - 8} y={y(top * f) + 4} textAnchor="end" fontSize="13" fill="#71717a">
              {moneyShort(top * f)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x0 = L + i * slot + (slot - bar * series.length - 2 * (series.length - 1)) / 2
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
              <rect x={L + i * slot} y={T} width={slot} height={plotH + 28} fill={hover === i ? '#f4f4f5' : 'transparent'} />
              {series.map((s, j) => {
                const h = Math.max(0, ((Number(d[s.key]) || 0) / top) * plotH)
                const x = x0 + j * (bar + 2)
                const r = Math.min(2, h, bar / 2)
                const b = T + plotH
                return h > 0 && <path key={s.key} d={`M${x} ${b}V${b - h + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${b}Z`} fill={s.color} />
              })}
              <text x={L + i * slot + slot / 2} y={H - 8} textAnchor="middle" fontSize="13" fill="#52525b">
                {slot < 30 && i % 2 === 0 ? '' : d.label}
              </text>
            </g>
          )
        })}
      </svg>
      {hover !== null && data[hover] && (
        <div className={`absolute top-8 ${hover < data.length / 2 ? 'right-0' : 'left-16'} sheet px-3 py-2 text-sm shadow-lg pointer-events-none`}>
          <b className="text-zinc-900">{data[hover].label}</b>
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-2">
              <span className="size-2.5 rounded-xs" style={{ background: s.color }} />
              {s.label}
              <b className="ml-auto pl-4 tabular-nums">{money(Number(data[hover][s.key]) || 0)}</b>
            </div>
          ))}
        </div>
      )}
    </figure>
  )
}

function niceMax(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  return ([1, 2, 4, 5, 10].find((n) => v / p <= n) || 10) * p
}
