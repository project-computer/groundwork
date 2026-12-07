import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { MagnifierIcon } from '@solar-icons/react/linear/magnifier'
import { DataTable } from '@/components/patterns/data-table'
import { PageHeader, Pill } from '@/components/patterns/fields'
import { useClinic } from '@/lib/vet/store'
import { formatAge, speciesLabel } from '@/lib/vet/format'
import type { Owner, Patient } from '@/lib/vet/types'
import { PatientProfile } from './profile'
import { RegisterDialog } from './register-dialog'

/**
 * Patient search and selection (design-plan §6.1): find the right patient by
 * name, MRN, owner name or owner phone, with enough context to avoid
 * picking the wrong one — then open the profile, which is where visits start.
 */
export const PatientsView = () => {
  const { data, session, dispatch } = useClinic()
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const [registering, setRegistering] = useState(false)

  const patient = data.patients.find((p) => p.id === session.patientId)
  if (patient) return <PatientProfile patient={patient} onBack={() => dispatch({ type: 'session', patch: { patientId: undefined, profileTab: 'overview' } })} />

  const ownerById = new Map(data.owners.map((owner) => [owner.id, owner]))

  const needle = query.trim().toLowerCase()
  const results = data.patients
    .filter((row) => {
      if (!needle) return true
      const owner = ownerById.get(row.ownerId)
      return (
        row.name.toLowerCase().includes(needle) ||
        row.mrn.toLowerCase().includes(needle) ||
        (owner?.name.toLowerCase().includes(needle) ?? false) ||
        (owner?.phone.toLowerCase().includes(needle) ?? false)
      )
    })
    .toSorted((a, b) => a.name.localeCompare(b.name))

  const open = (row: Patient) => dispatch({ type: 'session', patch: { patientId: row.id, profileTab: 'overview' } })

  return (
    <>
      <PageHeader
        title={t`Patients`}
        description={t`Find a patient by name, MRN, owner name or phone — then start a visit from the profile.`}
        action={
          <button className="button primary" data-testid="open-register" onClick={() => setRegistering(true)}>
            <AddIcon size={16} /> <Trans>Register patient</Trans>
          </button>
        }
      />
      <div className="search-bar">
        <MagnifierIcon size={16} aria-hidden />
        <input
          className="input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t`Search by patient, MRN, owner or phone`}
          aria-label={t`Search patients`}
          data-testid="patient-search"
        />
      </div>
      <DataTable
        className="patients-table"
        columns={[t`MRN`, t`Patient`, t`Species`, t`Sex`, t`Age`, t`Owner`, null]}
        isEmpty={results.length === 0}
        empty={
          data.patients.length === 0 ? (
            <Trans>No patients yet — register the first patient to begin.</Trans>
          ) : (
            <Trans>No patient matches “{query}”. Register a new patient if this is a first visit.</Trans>
          )
        }
      >
        {results.map((row) => {
          const owner = ownerById.get(row.ownerId)
          return (
            <button key={row.id} type="button" className="table-row" data-testid="patient-row" onClick={() => open(row)}>
              <span className="mono">{row.mrn}</span>
              <strong>{row.name}</strong>
              <span>{speciesLabel[row.species]}</span>
              <span>{row.breed || '—'}</span>
              <span>{formatAge(row.birthDate) || '—'}</span>
              <span>{owner?.name ?? '—'}</span>
              <span className="row-actions">
                <OwnerPill owner={owner} />
              </span>
            </button>
          )
        })}
      </DataTable>
      {registering && (
        <RegisterDialog
          onClose={() => setRegistering(false)}
          onRegistered={(patientId) => {
            setRegistering(false)
            dispatch({ type: 'session', patch: { patientId, profileTab: 'overview' } })
          }}
        />
      )}
    </>
  )
}

const OwnerPill = ({ owner }: { owner: Owner | undefined }) => {
  if (!owner) return null
  return (
    <Pill tone="muted">
      <Trans>{owner.phone}</Trans>
    </Pill>
  )
}
