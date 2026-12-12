import { Children, cloneElement, isValidElement, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/shared/lib/utils'

/**
 * The shared table shell (2026-10-29 refactor, phase 4). Six surfaces repeated
 * the same wrapper/header/empty-state markup, with the column layout carried by
 * per-table CSS classes. This centralises the markup and leaves the row cells
 * (which differ per surface) to the caller.
 *
 * `className` carries the layout hooks — e.g. `patients-table` — because the
 * grid templates live in the stylesheets next to the rest of the table styles.
 *
 * Semantics: the shell is an ARIA table with a header row of columnheaders.
 * Rows that open a record use `TableRow`, which is a focusable ARIA row and
 * tags its children as cells, so a screen reader keeps the column context that
 * the grid only shows visually.
 */
export interface DataTableProps {
  className?: string
  /** Header cells, positionally matched to the row cells. `null` = blank. */
  columns: Array<ReactNode | null>
  /** True when there is nothing to list; renders `empty` instead of a message. */
  isEmpty?: boolean
  empty?: ReactNode
  /** Extra classes for the empty message (some surfaces tweak its span). */
  emptyClassName?: string
  children: ReactNode
}

export const DataTable = ({ className, columns, isEmpty = false, empty, emptyClassName, children }: DataTableProps) => (
  <div className={cn('records-table', className)}>
    <div role="table">
      <div className="table-head" role="row">
        {columns.map((label, index) => (
          // Columns are positional by construction: the grid template follows order.
          // oxlint-disable-next-line no-array-index-key
          <span role="columnheader" key={index}>{label}</span>
        ))}
      </div>
      {children}
    </div>
    {isEmpty && empty !== undefined && <div className={cn('empty-state', emptyClassName)}>{empty}</div>}
  </div>
)

/** A row that opens a record: focusable, Enter/Space activate, children are cells. */
export const TableRow = ({
  onActivate,
  className,
  children,
  ...props
}: { onActivate: () => void; children: ReactNode } & Omit<HTMLAttributes<HTMLDivElement>, 'onClick' | 'role' | 'tabIndex'>) => (
  <div
    role="row"
    tabIndex={0}
    className={cn('table-row table-row-action', className)}
    onClick={onActivate}
    onKeyDown={(event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return
      event.preventDefault()
      onActivate()
    }}
    {...props}
  >
    {Children.map(children, (child) => (isValidElement<{ role?: string }>(child) ? cloneElement(child, { role: 'cell' }) : child))}
  </div>
)
