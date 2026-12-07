import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Viewport point a popover hangs from (usually the pressed slot or block). */
export interface AnchorPoint {
  top: number
  left: number
}

/** Viewport anchor of an element, for opening a popover beside it. */
export const anchorOf = (el: Element): AnchorPoint => {
  const rect = el.getBoundingClientRect()
  return { top: rect.top, left: rect.left }
}

/**
 * Anchored popover shell for the calendar gestures (quick create, appointment
 * details): rendered in a portal near the anchor, clamped to the viewport,
 * closing on outside press and Escape. Content owns its own fields and actions.
 */
export const Popover = ({
  anchor,
  label,
  onClose,
  className,
  children,
}: {
  anchor: AnchorPoint
  label: string
  onClose: () => void
  className?: string
  children: ReactNode
}) => {
  const ref = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)

  // Measure first, then clamp: the popover flips above the anchor when there
  // is no room below it.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const margin = 8
    setPosition({
      top: Math.max(margin, Math.min(anchor.top, window.innerHeight - rect.height - margin)),
      left: Math.max(margin, Math.min(anchor.left, window.innerWidth - rect.width - margin)),
    })
  }, [anchor])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose])

  // Focus enters the popover (unless a field already claimed it, e.g. quick
  // create's autofocused reason input) and returns to the opener on close.
  useEffect(() => {
    const el = ref.current
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (el && !el.contains(document.activeElement)) el.focus()
    return () => {
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [])

  return createPortal(
    <div
      ref={ref}
      className={`cal-popover${className ? ` ${className}` : ''}`}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      style={{
        top: position?.top ?? anchor.top,
        left: position?.left ?? anchor.left,
        visibility: position ? 'visible' : 'hidden',
      }}
    >
      {children}
    </div>,
    document.body,
  )
}
