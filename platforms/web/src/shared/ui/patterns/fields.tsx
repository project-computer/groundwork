import type { ComponentProps, ReactNode } from 'react'
import { useLingui } from '@lingui/react/macro'
import { MagnifierIcon } from '@solar-icons/react/linear/magnifier'
import { CloseCircleIcon } from '@solar-icons/react/linear/close-circle'
import { cn } from '@/shared/lib/utils'
import { Input } from '@/shared/ui/input'

export const Field = ({ label, htmlFor, children, className }: { label: string; htmlFor: string; children: ReactNode; className?: string }) => {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  )
}

interface SearchFieldProps extends Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> {
  value: string
  onValueChange: (value: string) => void
}

/** Search input with a leading icon and a clear affordance. */
export const SearchField = ({ value, onValueChange, className, ...props }: SearchFieldProps) => {
  const { t } = useLingui()
  return (
    <div className={cn('search-bar', className)}>
      <MagnifierIcon size={16} aria-hidden className="search-bar-icon" />
      <Input
        type="search"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        {...props}
      />
      {value && (
        <button type="button" className="search-clear" aria-label={t`Clear search`} onClick={() => onValueChange('')}>
          <CloseCircleIcon size={16} aria-hidden />
        </button>
      )}
    </div>
  )
}

export const Panel = ({ title, description, action, children, className }: { title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string }) => {
  return (
    <section className={cn('flex flex-col rounded-lg border bg-card', className)}>
      <header className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{description}</p>}
        </div>
        {action}
      </header>
      <div className="flex flex-col p-4">{children}</div>
    </section>
  )
}

export type Tone = 'ok' | 'warn' | 'bad' | 'muted' | 'info'

const toneClass: Record<Tone, string> = {
  ok: 'border-primary/30 bg-primary/10 text-primary',
  info: 'border-foreground/10 bg-accent text-accent-foreground',
  warn: 'border-warning/40 bg-warning/20 text-warning-foreground',
  bad: 'border-destructive/30 bg-destructive/10 text-destructive dark:bg-destructive/15',
  muted: 'border-border bg-muted text-foreground',
}

export const Pill = ({ tone, children, dot }: { tone: Tone; children: ReactNode; dot?: boolean }) => {
  return (
    <span className={cn('pill', 'inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap', toneClass[tone])}>
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}

export const PageHeader = ({ title, description, action }: { title: string; description: string; action?: ReactNode }) => {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="text-page-title font-semibold tracking-tight text-balance">{title}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground text-pretty">{description}</p>
      </div>
      {action}
    </div>
  )
}

/** Compact count pills that summarise a list page (visits, patients…). */
export const StatChips = ({ children }: { children: ReactNode }) => <div className="stat-chips">{children}</div>

export const StatChip = ({ value, label }: { value: ReactNode; label?: ReactNode }) => (
  <span className="stat-chip">
    <strong>{value}</strong>
    {label && <span>{label}</span>}
  </span>
)

/**
 * The one empty state for primary content: dashed card, icon, a plain
 * statement and an optional hint or action. Side panels keep the lighter
 * one-line `.empty-state` text.
 */
export const EmptyState = ({ icon, title, hint, action }: { icon?: ReactNode; title: ReactNode; hint?: ReactNode; action?: ReactNode }) => (
  <div className="empty-state-card">
    {icon && (
      <span className="empty-state-icon" aria-hidden="true">
        {icon}
      </span>
    )}
    <strong>{title}</strong>
    {hint && <span className="empty-state-hint">{hint}</span>}
    {action}
  </div>
)
