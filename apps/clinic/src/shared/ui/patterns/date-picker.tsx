import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { msg } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { AltArrowLeftIcon } from '@solar-icons/react/linear/alt-arrow-left'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { CalendarIcon } from '@solar-icons/react/linear/calendar'
import { formatDate, monthGrid, shiftMonth, todayKey } from '@/shared/lib/format'

const WEEKDAY_HEADERS = [msg`Mon`, msg`Tue`, msg`Wed`, msg`Thu`, msg`Fri`, msg`Sat`, msg`Sun`]
const CHOOSE_DATE = msg`Choose a date`
const PREVIOUS_MONTH = msg`Previous month`
const NEXT_MONTH = msg`Next month`
const TODAY = msg`Today`
const CLEAR = msg`Clear`

const monthLabel = (iso: string) =>
  new Date(`${iso.slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

const clinicDate = (iso: string) => formatDate(`${iso}T12:00:00+07:00`)

const ARROW_DAYS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }

export interface DatePickerProps {
  /** Passes through to the trigger button so `<Field htmlFor>` and tests can reach it. */
  id?: string
  /** Selected date as YYYY-MM-DD. */
  value: string
  onChange: (iso: string) => void
  disabled?: boolean
  /** Accessible name for the trigger button. */
  label?: string
  /** Extra class on the root, e.g. `date-picker-inline` for toolbar use. */
  className?: string
  /** When given, the calendar footer offers a Clear action for the selected date. */
  onClear?: () => void
}

/**
 * Clinic-styled date picker: trigger button plus a Monday-start month grid.
 * Grid math comes from the shared `monthGrid` helper, the same one the
 * appointments month view uses, so the two surfaces cannot drift apart.
 */
export const DatePicker = ({ id, value, onChange, disabled, label, className, onClear }: DatePickerProps) => {
  const { i18n } = useLingui()
  const [open, setOpen] = useState(false)
  const [viewIso, setViewIso] = useState(value || todayKey())
  const [popStyle, setPopStyle] = useState<{ top: number; left: number } | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)

  const POP_HEIGHT = 330
  const POP_WIDTH = 252

  // Reopen on the month that holds the selected date, not the last one browsed.
  const toggleOpen = () => {
    if (!open) {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (rect) {
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - POP_WIDTH - 8))
        const below = rect.bottom + 6 + POP_HEIGHT <= window.innerHeight
        setPopStyle({ top: below ? rect.bottom + 6 : Math.max(8, rect.top - POP_HEIGHT - 6), left })
      }
      setViewIso(value || todayKey())
    }
    setOpen(!open)
  }

  // Close on outside press, scroll, or Escape; return focus to the trigger.
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      const target = e.target as Node
      if (!rootRef.current?.contains(target) && !popRef.current?.contains(target)) setOpen(false)
    }
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onScroll = () => setOpen(false)
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  const days = useMemo(() => monthGrid(viewIso), [viewIso])
  const weeks = useMemo(() => Array.from({ length: 6 }, (_, index) => days.slice(index * 7, index * 7 + 7)), [days])
  const focusIso = days.includes(value) ? value : (days.find((iso) => iso.slice(0, 7) === viewIso.slice(0, 7)) ?? days[0])
  const today = todayKey()

  // Focus lands on the selected day so arrow-key navigation starts there.
  useEffect(() => {
    if (!open) return
    const grid = gridRef.current
    if (!grid) return
    grid.querySelector<HTMLButtonElement>(`[data-iso="${focusIso}"]`)?.focus()
  }, [open, focusIso])

  const choose = (iso: string) => {
    onChange(iso)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const onGridKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!gridRef.current) return
    const cells = [...gridRef.current.querySelectorAll<HTMLButtonElement>('button')]
    const activeIndex = cells.indexOf(document.activeElement as HTMLButtonElement)
    if (activeIndex === -1) return
    const delta = ARROW_DAYS[e.key]
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? cells.length - 1 : delta === undefined ? activeIndex : activeIndex + delta
    if (next === activeIndex) return
    e.preventDefault()
    cells[Math.min(cells.length - 1, Math.max(0, next))]?.focus()
  }

  return (
    <div className={`date-picker${className ? ` ${className}` : ''}`} ref={rootRef}>
      <button
        id={id}
        type="button"
        ref={triggerRef}
        className="date-picker-trigger"
        data-value={value}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        onClick={toggleOpen}
      >
        <CalendarIcon size={14} aria-hidden />
        <span>{value ? clinicDate(value) : '—'}</span>
      </button>
      {open &&
        createPortal(
          <div
            className="date-picker-pop"
            role="dialog"
            ref={popRef}
            style={popStyle ?? undefined}
            aria-label={`${i18n._(CHOOSE_DATE)} — ${monthLabel(viewIso)}`}
          >
            <div className="date-picker-head">
              <button type="button" className="icon-button" aria-label={i18n._(PREVIOUS_MONTH)} onClick={() => setViewIso(shiftMonth(viewIso, -1))}>
                <AltArrowLeftIcon size={15} aria-hidden />
              </button>
              <strong>{monthLabel(viewIso)}</strong>
              <button type="button" className="icon-button" aria-label={i18n._(NEXT_MONTH)} onClick={() => setViewIso(shiftMonth(viewIso, 1))}>
                <AltArrowRightIcon size={15} aria-hidden />
              </button>
            </div>
            <div className="date-picker-weekdays" aria-hidden="true">
              {WEEKDAY_HEADERS.map((day) => (
                <span key={day.id}>{i18n._(day)}</span>
              ))}
            </div>
            <div className="date-picker-grid" role="grid" aria-label={monthLabel(viewIso)} ref={gridRef} onKeyDown={onGridKeyDown}>
              {weeks.map((week) => (
                <div role="row" className="date-picker-week" key={week[0]}>
                  {week.map((iso) => (
                    <button
                      type="button"
                      role="gridcell"
                      key={iso}
                      tabIndex={iso === focusIso ? 0 : -1}
                      data-iso={iso}
                      data-selected={iso === value || undefined}
                      data-today={iso === today || undefined}
                      data-outside={iso.slice(0, 7) === viewIso.slice(0, 7) ? undefined : ''}
                      aria-selected={iso === value}
                      aria-current={iso === today ? 'date' : undefined}
                      aria-label={clinicDate(iso)}
                      onClick={() => choose(iso)}
                    >
                      {Number(iso.slice(8))}
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="date-picker-foot">
              {onClear && value && (
                <button
                  type="button"
                  className="text-button date-picker-clear"
                  onClick={() => {
                    onClear()
                    setOpen(false)
                    triggerRef.current?.focus()
                  }}
                >
                  {i18n._(CLEAR)}
                </button>
              )}
              <button type="button" className="text-button" onClick={() => choose(today)}>
                {i18n._(TODAY)}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
