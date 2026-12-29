import { Children, cloneElement, isValidElement, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/shared/lib/utils'

/**
 * The shared table shell: one card holds the header and every row, so records
 * read as a single list. The column layout comes from the `className` hook
 * (e.g. `bookings-table`), whose grid template lives in the stylesheet.
 */
export interface DataTableProps {
  className?: string
  /** Header cells, positionally matched to the row cells. `null` = blank. */
  columns: Array<ReactNode | null>
  isEmpty?: boolean
  empty?: ReactNode
  emptyClassName?: string
  children: ReactNode
}

export const DataTable = ({
  className,
  columns,
  isEmpty = false,
  empty,
  emptyClassName,
  children,
}: DataTableProps) => (
  <div className={cn('records-table', className)}>
    <div role="table">
      <div className="table-head" role="row">
        {columns.map((label, index) => (
          // Columns are positional by construction: the grid template follows order.
          // oxlint-disable-next-line no-array-index-key
          <span role="columnheader" key={index}>
            {label}
          </span>
        ))}
      </div>
      {children}
    </div>
    {isEmpty && empty !== undefined && (
      <div className={cn('empty-state', emptyClassName)}>{empty}</div>
    )}
  </div>
)

/** A row that opens a record: focusable, Enter/Space activate, children are cells. */
export const TableRow = ({
  onActivate,
  className,
  children,
  ...props
}: { onActivate: () => void; children: ReactNode } & Omit<
  HTMLAttributes<HTMLDivElement>,
  'onClick' | 'role' | 'tabIndex'
>) => (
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
    {Children.map(children, (child) =>
      isValidElement<{ role?: string }>(child) ? cloneElement(child, { role: 'cell' }) : child,
    )}
  </div>
)
