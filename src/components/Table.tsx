import type { ReactNode } from 'react'

export interface Column<T> {
  key: string
  header: string
  cell: (row: T) => ReactNode
  align?: 'right'
  /** Where this column goes in the two-line row shown on phones. */
  phone?: 'title' | 'value' | 'line' | 'note'
}

interface Props<T> {
  columns: Column<T>[]
  rows: T[]
  rowKey: (r: T) => string | number
  onRowClick?: (r: T) => void
  actions?: (r: T) => ReactNode
  footer?: Record<string, ReactNode>
  empty?: ReactNode
}

/** Ruled ledger table on computers, compact two-line rows on phones. */
export function Table<T>({ columns, rows, rowKey, onRowClick, actions, footer, empty }: Props<T>) {
  if (!rows.length) return <>{empty}</>
  const at = (p: Column<T>['phone']) => columns.filter((c) => c.phone === p)
  return (
    <>
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={`th ${c.align ? 'text-right' : ''}`}>
                  {c.header}
                </th>
              ))}
              {actions && <th className="th w-0" aria-label="Actions" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200">
            {rows.map((r) => (
              <tr key={rowKey(r)} className={`hover:bg-beet-50/60 ${onRowClick ? 'cursor-pointer' : ''}`} onClick={() => onRowClick?.(r)}>
                {columns.map((c) => (
                  <td key={c.key} className={`td ${c.align ? 'num' : ''}`}>
                    {c.cell(r)}
                  </td>
                ))}
                {actions && (
                  <td className="td py-0.5" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end items-center">{actions(r)}</div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          {footer && (
            <tfoot>
              <tr className="border-t-2 border-zinc-800">
                {columns.map((c) => (
                  <td key={c.key} className={`td font-bold text-zinc-900 ${c.align ? 'num' : ''}`}>
                    {footer[c.key]}
                  </td>
                ))}
                {actions && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <ul className="md:hidden divide-y divide-zinc-200">
        {rows.map((r) => (
          <li key={rowKey(r)} className="px-4 py-3" onClick={() => onRowClick?.(r)}>
            <div className="flex items-baseline justify-between gap-3">
              <div className="font-semibold text-zinc-900 min-w-0 truncate">{at('title').map((c) => <span key={c.key}>{c.cell(r)}</span>)}</div>
              <div className="font-bold text-zinc-900 tabular-nums shrink-0">{at('value').map((c) => <span key={c.key}>{c.cell(r)}</span>)}</div>
            </div>
            <div className="text-sm text-zinc-600 flex flex-wrap gap-x-3 tabular-nums">{at('line').map((c) => <span key={c.key}>{c.cell(r)}</span>)}</div>
            <dl className="text-sm text-zinc-600 flex flex-wrap gap-x-4 tabular-nums">
              {at('note').map((c) => (
                <div key={c.key} className="flex gap-1">
                  <dt>{c.header}</dt>
                  <dd className="font-semibold text-zinc-800">{c.cell(r)}</dd>
                </div>
              ))}
            </dl>
            {actions && (
              <div className="flex justify-end items-center -mr-2 -mb-1" onClick={(e) => e.stopPropagation()}>
                {actions(r)}
              </div>
            )}
          </li>
        ))}
        {footer && (
          <li className="px-4 py-3 border-t-2 border-zinc-800 grid grid-cols-2 gap-x-4 gap-y-1">
            {columns
              .filter((c) => c.align && footer[c.key] !== undefined)
              .map((c) => (
                <div key={c.key} className="flex justify-between gap-2 tabular-nums">
                  <span className="text-sm text-zinc-600">{c.header}</span>
                  <b>{footer[c.key]}</b>
                </div>
              ))}
          </li>
        )}
      </ul>
    </>
  )
}
