import type { ReactNode } from 'react'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { ShieldWarningIcon } from '@solar-icons/react/linear/shield-warning'

type AlertBannerTone = 'warning' | 'destructive'

const toneClass: Record<AlertBannerTone, { border: string; background: string; icon: string }> = {
  warning: { border: 'border-warning/50', background: 'bg-warning/10', icon: 'text-warning' },
  destructive: { border: 'border-destructive/50', background: 'bg-destructive/10', icon: 'text-destructive' },
}

export interface AlertBannerProps {
  tone: AlertBannerTone
  /** Bold headline line shown above `children`; omit for a single-line message. */
  title?: ReactNode
  /** Extra classes on the alert root, e.g. `mt-3 mx-6` in the app shell. */
  className?: string
  onDismiss: () => void
  dismissLabel: string
  children: ReactNode
}

/**
 * Dismissible alert shared by the clinic shell, the pharmacy workspace and
 * save/rejection warnings: tone icon on the left, message in the middle,
 * close button pinned right.
 */
export const AlertBanner = ({ tone, title, className, onDismiss, dismissLabel, children }: AlertBannerProps) => {
  const classes = toneClass[tone]
  const rootClass = ['flex items-start gap-2.5', className, `px-3.5 py-2.5 border ${classes.border} rounded-xl ${classes.background} text-foreground`]
    .filter(Boolean)
    .join(' ')
  return (
    <div className={rootClass} role="alert">
      <span className={`inline-flex mt-0.5 ${classes.icon}`}>
        {tone === 'warning' ? <ShieldWarningIcon size={16} aria-hidden /> : <DangerTriangleIcon size={16} aria-hidden />}
      </span>
      {title ? (
        <div>
          <strong className="block text-[13px] font-bold">{title}</strong>
          <span className="text-xs text-muted-foreground">{children}</span>
        </div>
      ) : (
        <span className="text-[13px]">{children}</span>
      )}
      <button type="button" className="icon-button ml-auto" onClick={onDismiss} aria-label={dismissLabel}>
        <CloseIcon size={15} aria-hidden />
      </button>
    </div>
  )
}
