import { useState } from 'react'
import { msg, plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { CloseIcon } from '@solar-icons/react/linear/close'
import { Panel } from '@/shared/ui/patterns/fields'
import { formatClinicTime, monthGrid, todayKey } from '@/shared/lib/format'
import { dayLabel, monthLabel } from '@/shared/lib/schedule'
import type { Appointment, Patient } from '@/shared/domain/types'
import { anchorOf, Popover, type AnchorPoint } from './popover'

const WEEKDAY_HEADERS = [msg`Mon`, msg`Tue`, msg`Wed`, msg`Thu`, msg`Fri`, msg`Sat`, msg`Sun`]
/** Event chips shown per day before collapsing into "+N more". */
const CHIPS_PER_DAY = 2

/**
 * Month calendar: a Google-Calendar-style month where each day lists its
 * appointment chips. Chips open the appointment popover, "+N more" opens the
 * rest of the day in a popover, and the day number opens the day view.
 */
export const MonthCalendar = ({
  dayIso,
  byDay,
  patients,
  onSelectDay,
  onAppointmentSelect,
}: {
  dayIso: string
  byDay: Map<string, Appointment[]>
  patients: Patient[]
  onSelectDay: (iso: string) => void
  onAppointmentSelect: (appointment: Appointment, anchor: AnchorPoint) => void
}) => {
  const { t, i18n } = useLingui()
  const [more, setMore] = useState<{ iso: string; anchor: AnchorPoint } | null>(null)
  const today = todayKey()
  const days = monthGrid(dayIso)
  const weeks = Array.from({ length: 6 }, (_, index) => days.slice(index * 7, index * 7 + 7))
  const patientName = (a: Appointment) => patients.find((p) => p.id === a.patientId)?.name

  const chip = (a: Appointment) => (
    <button
      key={a.id}
      type="button"
      className={`month-event status-${a.status}`}
      onClick={(event) => {
        setMore(null)
        onAppointmentSelect(a, anchorOf(event.currentTarget))
      }}
      title={`${patientName(a) ?? t`Unknown`} · ${a.reason}`}
    >
      <span>{formatClinicTime(a.startsAt)}</span> {patientName(a)}
    </button>
  )

  return (
    <Panel title={monthLabel(dayIso)} description={t`Appointments per day — select a day to open it`}>
      <div className="month-grid" role="grid" aria-label={t`${monthLabel(dayIso)} calendar`}>
        <div className="month-row" role="row">
          {WEEKDAY_HEADERS.map((label) => (
            <div className="month-head" role="columnheader" key={label.id}>
              {i18n._(label)}
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div className="month-row" role="row" key={week[0]}>
            {week.map((iso) => {
              const list = (byDay.get(iso) ?? []).toSorted((a, b) => a.startsAt.localeCompare(b.startsAt))
              const remaining = list.length - CHIPS_PER_DAY
              const inMonth = iso.slice(0, 7) === dayIso.slice(0, 7)
              return (
                <div role="gridcell" className={`month-cell ${iso === today ? 'today' : ''} ${inMonth ? '' : 'outside'}`} key={iso}>
                  <button
                    type="button"
                    className="month-day"
                    onClick={() => onSelectDay(iso)}
                    aria-current={iso === today ? 'date' : undefined}
                    aria-label={t`${dayLabel(iso)} — ${plural(list.length, { one: '# appointment', other: '# appointments' })}`}
                  >
                    {Number(iso.slice(8))}
                  </button>
                  <div className="month-events">
                    {list.slice(0, CHIPS_PER_DAY).map((a) => chip(a))}
                    {remaining > 0 && (
                      <button
                        type="button"
                        className="month-more"
                        aria-label={t`More appointments on ${dayLabel(iso)}`}
                        onClick={(event) => setMore({ iso, anchor: anchorOf(event.currentTarget) })}
                      >
                        <Trans>+{remaining} more</Trans>
                      </button>
                    )}
                  </div>
                  {/* Narrow screens cannot fit chip text; the day button
                      already announces the count, this keeps it visible. */}
                  {list.length > 0 && (
                    <span className="month-count" aria-hidden="true">
                      {list.length}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      {more && (
        <Popover anchor={more.anchor} label={dayLabel(more.iso)} onClose={() => setMore(null)} className="month-more-pop">
          <header className="cal-popover-head">
            <strong>{dayLabel(more.iso)}</strong>
            <button type="button" className="icon-button" onClick={() => setMore(null)} aria-label={t`Close day list`}>
              <CloseIcon size={15} aria-hidden />
            </button>
          </header>
          <div className="month-more-list">{(byDay.get(more.iso) ?? []).map((a) => chip(a))}</div>
        </Popover>
      )}
    </Panel>
  )
}
