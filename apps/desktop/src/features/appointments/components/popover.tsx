import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface AnchorPoint {
  top: number
  left: number
}

export const anchorOf = (el: Element): AnchorPoint => {
  const rect = el.getBoundingClientRect()
  return { top: rect.top, left: rect.left }
}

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
