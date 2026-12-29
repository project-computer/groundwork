import { useEffect, useId, useRef, type ReactNode } from 'react'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { useLingui } from '@lingui/react/macro'
import { cn } from '@/shared/lib/utils'

/**
 * The one dialog shell: backdrop, Escape handling, heading, close button and
 * accessible name. Focus enters the dialog on open, Tab wraps inside it, and
 * focus returns to the opener on close. Nested dialogs stack so only the top
 * one handles Tab and Escape.
 */
export interface ModalProps {
  /** Accessible name; falls back to `title` when that is a string. */
  label?: string
  title?: ReactNode
  subtitle?: ReactNode
  onClose: () => void
  /** Wider layout for editing surfaces. */
  wide?: boolean
  className?: string
  closeLabel?: string
  closeOnEscape?: boolean
  children: ReactNode
}

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

const dialogStack: HTMLDivElement[] = []

export const Modal = ({
  label,
  title,
  subtitle,
  onClose,
  wide,
  className,
  closeLabel,
  closeOnEscape = true,
  children,
}: ModalProps) => {
  const { t } = useLingui()
  const boxRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const subtitleId = useId()

  useEffect(() => {
    const box = boxRef.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!box) return
    dialogStack.push(box)
    box.focus()
    return () => {
      dialogStack.splice(dialogStack.indexOf(box), 1)
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const box = boxRef.current
      if (!box || dialogStack[dialogStack.length - 1] !== box) return
      const focusable = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (focusable.length === 0) {
        event.preventDefault()
        box.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      const inside = active instanceof Node && box.contains(active)
      const wraps = event.shiftKey
        ? !inside || active === box || active === first
        : !inside || active === box || active === last
      if (wraps) {
        event.preventDefault()
        ;(event.shiftKey ? last : first)?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!closeOnEscape) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeOnEscape, onClose])

  const accessibleName = label ?? (typeof title === 'string' ? title : undefined)

  return (
    <div
      className="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={boxRef}
        className={cn('modal', wide && 'modal-wide', className)}
        role="dialog"
        aria-modal="true"
        aria-label={accessibleName}
        aria-labelledby={accessibleName === undefined ? titleId : undefined}
        aria-describedby={subtitle !== undefined ? subtitleId : undefined}
        tabIndex={-1}
      >
        {title !== undefined && (
          <div className="form-heading">
            <div>
              <strong id={titleId}>{title}</strong>
              {subtitle !== undefined && <span id={subtitleId}>{subtitle}</span>}
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label={closeLabel ?? t`Close dialog`}
            >
              <CloseIcon size={17} aria-hidden />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  )
}
