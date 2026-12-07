import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { MagnifierIcon } from '@solar-icons/react/linear/magnifier'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { Modal } from '@/shared/ui/patterns/modal'
import { PageHeader } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatDate } from '@/shared/lib/format'
import { newVisit, type Patient, type Visit } from '@/shared/domain/types'
import { Encounter } from './encounter'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'

/** Draft and finalized visits alike sort by recency of `openedAt`. */
const byRecency = (a: Visit, b: Visit) => Date.parse(b.openedAt) - Date.parse(a.openedAt)

/**
 * Visits (design-plan IA): the clinical encounter is the main task, so the
 * picker stays minimal — reopen a visit or start a new one by picking the
 * patient. Every visit stays editable.
 */
export const VisitsView = () => {
  const { data, session, dispatch } = useClinic()

  const visit = data.visits.find((v) => v.id === session.visitId)
  const patient = visit ? data.patients.find((p) => p.id === visit.patientId) : undefined
  if (visit && patient) {
    return (
      <Encounter
        visit={visit}
        patient={patient}
        onBackToProfile={() => dispatch({ type: 'session', patch: { view: 'patients', patientId: patient.id, visitId: undefined } })}
        onCloseVisit={() => dispatch({ type: 'session', patch: { visitId: undefined } })}
      />
    )
  }
  // A visit whose patient record is gone falls back to the picker — an
  // encounter is never rendered without its patient context.

  return <VisitPicker />
}

const VisitPicker = () => {
  const { data, dispatch } = useClinic()
  const { t } = useLingui()
  const [starting, setStarting] = useState(false)

  const patientById = new Map(data.patients.map((patient) => [patient.id, patient]))
  const visits = data.visits.toSorted(byRecency)

  const open = (visit: Visit) => dispatch({ type: 'session', patch: { visitId: visit.id } })

  const startFor = (patient: Patient) => {
    const visit = newVisit(crypto.randomUUID(), patient.id, new Date().toISOString())
    dispatch({ type: 'visitStart', visit })
    dispatch({ type: 'session', patch: { visitId: visit.id } })
    setStarting(false)
  }

  return (
    <>
      <PageHeader
        title={t`Visits`}
        description={t`One encounter per visit — CC, Hx, PE, Assessment, TX, RX and Plan on a single page.`}
        action={
          <Button data-testid="new-visit" onClick={() => setStarting(true)} disabled={data.patients.length === 0}>
            <AddIcon size={16} /> <Trans>New visit</Trans>
          </Button>
        }
      />
      {data.patients.length === 0 && (
        <p className="form-hint">
          <Trans>Register a patient first — visits always belong to a patient.</Trans>
        </p>
      )}

      <h2 className="list-heading">
        <Trans>All visits</Trans>
      </h2>
      <DataTable
        className="visits-table"
        columns={[t`Patient`, t`Date`, t`Chief complaint`, t`Follow-up`, null]}
        isEmpty={visits.length === 0}
        empty={<Trans>No visits yet — start one from a patient profile or the New visit button.</Trans>}
      >
        {visits.map((visit) => (
          <button key={visit.id} type="button" className="table-row" data-testid="visit-row" onClick={() => open(visit)}>
            <strong>{patientById.get(visit.patientId)?.name ?? '—'}</strong>
            <span>{formatDate(visit.openedAt)}</span>
            <span>{visit.cc || '—'}</span>
            <span>{visit.plan.followUpDate ? formatDate(visit.plan.followUpDate) : '—'}</span>
            <span className="row-actions" aria-hidden>
              ›
            </span>
          </button>
        ))}
      </DataTable>

      {starting && <PatientPicker onClose={() => setStarting(false)} onPick={startFor} />}
    </>
  )
}

const PatientPicker = ({ onClose, onPick }: { onClose: () => void; onPick: (patient: Patient) => void }) => {
  const { data } = useClinic()
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const results = data.patients
    .filter((patient) => !needle || patient.name.toLowerCase().includes(needle) || patient.mrn.toLowerCase().includes(needle))
    .toSorted((a, b) => a.name.localeCompare(b.name))

  return (
    <Modal title={<Trans>New visit</Trans>} subtitle={<Trans>Pick the patient this encounter belongs to.</Trans>} onClose={onClose}>
      <div className="search-bar">
        <MagnifierIcon size={16} aria-hidden />
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t`Search patients`} aria-label={t`Search patients`} autoFocus />
      </div>
      <DataTable
        className="pick-table"
        columns={[t`Patient`, t`MRN`, t`Last visit`, null]}
        isEmpty={results.length === 0}
        empty={<Trans>No patient matches — register them under Patients first.</Trans>}
      >
        {results.map((patient) => (
          <div key={patient.id} className="table-row" data-testid="pick-row">
            <strong>{patient.name}</strong>
            <span className="mono">{patient.mrn}</span>
            <span>{recentVisitDate(data.visits, patient.id)}</span>
            <span className="row-actions">
              <Button type="button" onClick={() => onPick(patient)}>
                <StethoscopeIcon size={14} /> <Trans>Start</Trans>
              </Button>
            </span>
          </div>
        ))}
      </DataTable>
    </Modal>
  )
}

const recentVisitDate = (visits: Visit[], patientId: string): string => {
  const last = visits.filter((visit) => visit.patientId === patientId).toSorted(byRecency)[0]
  return last ? formatDate(last.openedAt) : '—'
}
