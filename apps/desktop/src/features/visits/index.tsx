import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { PageHeader } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { newVisit, type Patient, type Visit } from '@/shared/domain/types'
import { Encounter } from './encounter'
import { PatientPicker } from './components/patient-picker'
import { VisitAgenda } from './components/visit-agenda'
import { Button } from '@/shared/ui/button'

/** Visits sort by recency of `openedAt`; every visit stays editable. */
const byRecency = (a: Visit, b: Visit) => Date.parse(b.openedAt) - Date.parse(a.openedAt)

/**
 * Visits (design-plan IA): the clinical encounter is the main task, so the
 * picker stays minimal — the agenda reopens any past visit, and a new one
 * starts by picking the patient.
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

  const patientsById = new Map(data.patients.map((patient) => [patient.id, patient]))
  const appointmentsById = new Map(data.appointments.map((appointment) => [appointment.id, appointment]))

  const open = (row: Visit) => dispatch({ type: 'session', patch: { visitId: row.id } })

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
        description={t`One visit per patient — CC, Hx, PE, Assessment, TX, RX and Plan on a single page.`}
        action={
          <Button data-testid="new-visit" onClick={() => setStarting(true)} disabled={data.patients.length === 0}>
            <AddIcon size={16} aria-hidden /> <Trans>New visit</Trans>
          </Button>
        }
      />
      {data.patients.length === 0 && (
        <p className="form-hint">
          <Trans>Register a patient first — visits always belong to a patient.</Trans>
        </p>
      )}

      <VisitAgenda
        visits={data.visits.toSorted(byRecency)}
        patientsById={patientsById}
        appointmentsById={appointmentsById}
        onOpen={open}
      />

      {starting && <PatientPicker onClose={() => setStarting(false)} onPick={startFor} />}
    </>
  )
}
