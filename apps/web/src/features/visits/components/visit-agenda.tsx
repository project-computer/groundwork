import { useMemo, useState } from 'react'
import { plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { EmptyState, SearchField } from '@/shared/ui/patterns/fields'
import { formatDate, formatTime, initials, shiftDays, todayKey } from '@/shared/lib/format'
import { weekDays } from '@/shared/lib/schedule'
import type { Appointment, Patient, Visit } from '@/shared/domain/types'

type Period = 'all' | 'today' | 'week' | 'followup'

/** Local calendar day of a timestamp, matching the todayKey convention. */
const dayOf = (iso: string): string => todayKey(new Date(iso))

/**
 * Visit history as a Google-Calendar-style agenda: search plus a period
 * filter above day groups ("Today", "Yesterday", then plain dates), each row
 * carrying the patient, the chief complaint and the vet from the linked
 * appointment. Rows open the encounter.
 */
export const VisitAgenda = ({
  visits,
  patientsById,
  appointmentsById,
  onOpen,
}: {
  visits: Visit[]
  patientsById: Map<string, Patient>
  appointmentsById: Map<string, Appointment>
  onOpen: (visit: Visit) => void
}) => {
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const [period, setPeriod] = useState<Period>('all')
  const today = todayKey()
  const needle = query.trim().toLowerCase()

  const groups = useMemo(() => {
    const week = new Set(weekDays(today))
    const byDay = new Map<string, Visit[]>()
    for (const visit of visits) {
      const day = dayOf(visit.openedAt)
      const inPeriod =
        period === 'all' ||
        (period === 'today' && day === today) ||
        (period === 'week' && week.has(day)) ||
        (period === 'followup' && Boolean(visit.plan.followUpDate && visit.plan.followUpDate >= today))
      if (!inPeriod) continue
      const patient = patientsById.get(visit.patientId)
      if (
        needle &&
        ![patient?.name, patient?.mrn, visit.cc, visit.hx, visit.plan.text].some((value) => value?.toLowerCase().includes(needle))
      ) {
        continue
      }
      const list = byDay.get(day) ?? []
      list.push(visit)
      byDay.set(day, list)
    }
    return [...byDay.entries()].map(([day, list]) => ({
      day,
      list: list.toSorted((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt)),
    }))
  }, [visits, patientsById, needle, period, today])

  const dayHeading = (day: string) => {
    const label = new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
    })
    if (day === today) return <><Trans>Today</Trans> · {label}</>
    if (day === shiftDays(today, -1)) return <><Trans>Yesterday</Trans> · {label}</>
    return label
  }

  const periods: [Period, string][] = [
    ['all', t`All`],
    ['today', t`Today`],
    ['week', t`This week`],
    ['followup', t`Follow-ups`],
  ]

  return (
    <>
      <div className="table-toolbar visit-toolbar">
        <SearchField
          className="toolbar-search"
          name="visit-search"
          value={query}
          onValueChange={setQuery}
          placeholder={t`Search by patient, MRN or complaint`}
          aria-label={t`Search visits`}
          data-testid="visit-search"
        />
        <div className="seg" role="group" aria-label={t`Visit period`}>
          {periods.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={period === id} className={period === id ? 'active' : ''} onClick={() => setPeriod(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          icon={<StethoscopeIcon size={16} />}
          title={needle || period !== 'all' ? <Trans>No visit matches these filters</Trans> : <Trans>No visits yet</Trans>}
          hint={
            needle || period !== 'all' ? (
              <Trans>Try another patient, MRN, complaint or period.</Trans>
            ) : (
              <Trans>Start one from a patient profile or the New visit button.</Trans>
            )
          }
        />
      ) : (
        <div className="visit-agenda">
          {groups.map(({ day, list }) => (
            <section className="visit-day-group" key={day} aria-label={day}>
              <header className="visit-day-head">
                <h3>{dayHeading(day)}</h3>
                <span>{plural(list.length, { one: '# visit', other: '# visits' })}</span>
              </header>
              {list.map((visit) => {
                const patient = patientsById.get(visit.patientId)
                const vet = appointmentsById.get(visit.appointmentId ?? '')?.vetName
                return (
                  <button type="button" key={visit.id} className="visit-agenda-row" data-testid="visit-row" onClick={() => onOpen(visit)}>
                    <time className="visit-agenda-time" dateTime={visit.openedAt}>
                      {formatTime(visit.openedAt)}
                    </time>
                    <span className="visit-avatar" aria-hidden="true">
                      {patient ? initials(patient.name) : '?'}
                    </span>
                    <span className="visit-agenda-main">
                      <span className="visit-agenda-title">
                        <strong>{patient?.name ?? t`Unknown`}</strong>
                        {patient && <span className="mono">{patient.mrn}</span>}
                        {vet && <span className="visit-agenda-vet">{vet}</span>}
                        {visit.status === 'finalized' && (
                          <span className="visit-agenda-vet">
                            <Trans>Finalized</Trans>
                          </span>
                        )}
                      </span>
                      <span className="visit-agenda-cc">{visit.cc || <Trans>No chief complaint recorded</Trans>}</span>
                    </span>
                    {visit.plan.followUpDate && (
                      <span className="visit-agenda-followup">
                        <Trans>Follow-up</Trans> {formatDate(visit.plan.followUpDate)}
                      </span>
                    )}
                    <AltArrowRightIcon size={15} aria-hidden className="row-chevron" />
                  </button>
                )
              })}
            </section>
          ))}
        </div>
      )}
    </>
  )
}
