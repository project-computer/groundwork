import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { MagnifierIcon } from '@solar-icons/react/linear/magnifier'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { PageHeader } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatAge, sexLabel, speciesLabel } from '@/shared/lib/format'
import { SPECIES, type Patient, type Species } from '@/shared/domain/types'
import { PatientProfile } from './profile'
import { RegisterDialog } from './register-dialog'
import { Button } from '@/shared/ui/button'
import { Input } from '@/shared/ui/input'

type SpeciesFilter = 'all' | Species
type SortKey = 'name' | 'mrn' | 'age'

/**
 * Patient search and selection (design-plan §6.1): find the right patient by
 * name, MRN, owner name or owner phone, with enough context to avoid
 * picking the wrong one — then open the profile, which is where visits start.
 *
 * One toolbar (search + species + sort) above the table keeps the page light:
 * the list is the task, so nothing competes with it.
 */
export const PatientsView = () => {
  const { data, session, dispatch } = useClinic()
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const [registering, setRegistering] = useState(false)
  const [species, setSpecies] = useState<SpeciesFilter>('all')
  const [sort, setSort] = useState<SortKey>('name')

  const patient = data.patients.find((p) => p.id === session.patientId)
  if (patient) return <PatientProfile patient={patient} onBack={() => dispatch({ type: 'session', patch: { patientId: undefined, profileTab: 'overview' } })} />

  const ownerById = new Map(data.owners.map((owner) => [owner.id, owner]))

  const needle = query.trim().toLowerCase()
  const results = data.patients
    .filter((row) => {
      if (species !== 'all' && row.species !== species) return false
      if (!needle) return true
      const owner = ownerById.get(row.ownerId)
      return (
        row.name.toLowerCase().includes(needle) ||
        row.mrn.toLowerCase().includes(needle) ||
        (owner?.name.toLowerCase().includes(needle) ?? false) ||
        (owner?.phone.toLowerCase().includes(needle) ?? false)
      )
    })
    .toSorted((a, b) => {
      if (sort === 'mrn') return a.mrn.localeCompare(b.mrn)
      if (sort === 'age') return a.birthDate.localeCompare(b.birthDate)
      return a.name.localeCompare(b.name)
    })

  const open = (row: Patient) => dispatch({ type: 'session', patch: { patientId: row.id, profileTab: 'overview' } })

  return (
    <>
      <PageHeader
        title={t`Patients`}
        description={t`Find a patient by name, MRN, owner name or phone — then start a visit from the profile.`}
        action={
          <Button type="button" data-testid="open-register" onClick={() => setRegistering(true)}>
            <AddIcon size={16} /> <Trans>Register patient</Trans>
          </Button>
        }
      />

      <div className="table-toolbar">
        <div className="search-bar toolbar-search">
          <MagnifierIcon size={16} aria-hidden />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t`Search by patient, MRN, owner or phone`}
            aria-label={t`Search patients`}
            data-testid="patient-search"
          />
        </div>
        <select className="input toolbar-select" value={species} onChange={(event) => setSpecies(event.target.value as SpeciesFilter)} aria-label={t`Filter by species`}>
          <option value="all">{t`All species`}</option>
          {SPECIES.map((option) => (
            <option key={option} value={option}>
              {speciesLabel[option]}
            </option>
          ))}
        </select>
        <select className="input toolbar-select" value={sort} onChange={(event) => setSort(event.target.value as SortKey)} aria-label={t`Sort by`}>
          <option value="name">{t`Name`}</option>
          <option value="mrn">MRN</option>
          <option value="age">{t`Age`}</option>
        </select>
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
              <span className="cell-stack">
                <strong>{row.name}</strong>
                <span className="cell-sub">{row.breed || '—'}</span>
              </span>
              <span>{speciesLabel[row.species]}</span>
              <span>{sexLabel[row.sex]}</span>
              <span>{formatAge(row.birthDate) || '—'}</span>
              <span className="cell-stack">
                <span>{owner?.name ?? '—'}</span>
                {owner && <span className="cell-sub mono">{owner.phone}</span>}
              </span>
              <span className="row-actions">
                <span className="row-icon" aria-hidden>
                  <AltArrowRightIcon size={16} />
                </span>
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
