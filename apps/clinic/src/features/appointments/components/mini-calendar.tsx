import { useState } from 'react'
import { msg } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { AltArrowLeftIcon } from '@solar-icons/react/linear/alt-arrow-left'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { Panel } from '@/shared/ui/patterns/fields'
import { monthGrid, shiftMonth, todayKey } from '@/shared/lib/format'
import { dayLabel, monthLabel } from '@/shared/lib/schedule'

const WEEKDAY_HEADERS = [msg`Mon`, msg`Tue`, msg`Wed`, msg`Thu`, msg`Fri`, msg`Sat`, msg`Sun`]

/**
 * Compact month calendar in the day view's side stack (the Google Calendar
 * mini calendar): browse months with the arrows, click any day to jump the
 * board there. Dots mark days that already have appointments. The parent keys
 * it by the selected month so browsing follows the toolbar date.
 */
export const MiniCalendar = ({
  dayIso,
  daysWithAppointments,
  onSelectDay,
}: {
  dayIso: string
  daysWithAppointments: Set<string>
  onSelectDay: (iso: string) => void
}) => {
  const { t, i18n } = useLingui()
  const [viewIso, setViewIso] = useState(dayIso)
  const today = todayKey()
  const days = monthGrid(viewIso)
  return (
    <Panel
      title={monthLabel(viewIso)}
      action={
        <div className="mini-cal-nav">
          <button type="button" className="icon-button" aria-label={t`Previous month`} onClick={() => setViewIso(shiftMonth(viewIso, -1))}>
            <AltArrowLeftIcon size={15} aria-hidden />
          </button>
          <button type="button" className="icon-button" aria-label={t`Next month`} onClick={() => setViewIso(shiftMonth(viewIso, 1))}>
            <AltArrowRightIcon size={15} aria-hidden />
          </button>
        </div>
      }
    >
      <div className="mini-cal-weekdays" aria-hidden="true">
        {WEEKDAY_HEADERS.map((label) => (
          <span key={label.id}>{i18n._(label)}</span>
        ))}
      </div>
      <div className="mini-cal-grid" role="group" aria-label={t`Jump to a day`}>
        {days.map((iso) => (
          <button
            type="button"
            key={iso}
            className={`mini-day${iso.slice(0, 7) === viewIso.slice(0, 7) ? '' : ' outside'}${iso === today ? ' today' : ''}${iso === dayIso ? ' selected' : ''}`}
            aria-current={iso === today ? 'date' : undefined}
            aria-pressed={iso === dayIso}
            aria-label={dayLabel(iso)}
            onClick={() => onSelectDay(iso)}
          >
            {Number(iso.slice(8))}
            {daysWithAppointments.has(iso) && <span className="mini-dot" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </Panel>
  )
}
