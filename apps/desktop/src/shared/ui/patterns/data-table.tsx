import { Children, cloneElement, isValidElement, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/shared/lib/utils'

export interface DataTableProps {
  className?: string
  columns: Array<ReactNode | null>
  isEmpty?: boolean
  empty?: ReactNode
  emptyClassName?: string
  children: ReactNode
}

export const DataTable = ({ className, columns, isEmpty = false, empty, emptyClassName, children }: DataTableProps) => (
  <div className={cn('records-table', className)}>
    <div role="table">
      <div className="table-head" role="row">
        {columns.map((label, index) => (
          // oxlint-disable-next-line no-array-index-key
          <span role="columnheader" key={index}>{label}</span>
        ))}
      </div>
      {children}
    </div>
    {isEmpty && empty !== undefined && <div className={cn('empty-state', emptyClassName)}>{empty}</div>}
  </div>
)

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
