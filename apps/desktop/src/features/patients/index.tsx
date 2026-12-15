import { useState } from 'react'
import { plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { MagnifierIcon } from '@solar-icons/react/linear/magnifier'
import { PawPrintIcon } from '@solar-icons/react/linear/paw-print'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { EmptyState, PageHeader, SearchField, StatChip, StatChips } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatAge, initials, sexLabel, speciesLabel } from '@/shared/lib/format'
import { SPECIES, type Patient, type Species } from '@/shared/domain/types'
import { PatientProfile } from './profile'
import { RegisterDialog } from './register-dialog'
import { Button } from '@/shared/ui/button'
import { Select } from '@/shared/ui/select'

type SpeciesFilter = 'all' | Species
type SortKey = 'name' | 'mrn' | 'age'

/**
 * Patient search and selection (design-plan §6.1): find the right patient by
 * name, MRN, owner name, owner phone or microchip, with enough context to
 * avoid picking the wrong one — then open the profile, which is where visits
 * start.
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

  // A scanner types the whole chip at once: open the patient immediately.
  const search = (value: string) => {
    setQuery(value)
    const chip = value.trim().toLowerCase()
    const match = chip ? data.patients.find((row) => row.microchip?.toLowerCase() === chip) : undefined
    if (!match) return
    setQuery('')
    dispatch({ type: 'session', patch: { patientId: match.id, profileTab: 'overview' } })
  }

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
        (row.microchip?.toLowerCase().includes(needle) ?? false) ||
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
  const alertCount = data.patients.filter((row) => row.allergies.length > 0 || row.medicalAlerts.length > 0).length
  const filtering = needle.length > 0 || species !== 'all'
  const clearFilters = () => {
    setQuery('')
    setSpecies('all')
  }

  return (
    <>
      <PageHeader
        title={t`Patients`}
        description={t`Find a patient by name, MRN, owner, phone or microchip — then start a visit from the profile.`}
        action={
          <Button type="button" data-testid="open-register" onClick={() => setRegistering(true)}>
            <AddIcon size={16} aria-hidden /> <Trans>Register patient</Trans>
          </Button>
        }
      />

      <StatChips>
        <StatChip value={plural(data.patients.length, { one: '# patient', other: '# patients' })} />
        {filtering && <StatChip value={results.length} label={<Trans>matching</Trans>} />}
        <StatChip value={data.owners.length} label={<Trans>owners</Trans>} />
        <StatChip value={alertCount} label={<Trans>with medical alerts</Trans>} />
      </StatChips>
      {filtering && (
        <p className="sr-only" role="status">
          {plural(results.length, { one: '# patient matches the current filters', other: '# patients match the current filters' })}
        </p>
      )}

      <div className="table-toolbar patients-toolbar">
        <SearchField
          className="toolbar-search"
          name="patient-search"
          value={query}
          onValueChange={search}
          placeholder={t`Search by patient, MRN, owner, phone or microchip`}
          aria-label={t`Search patients`}
          data-testid="patient-search"
        />
        <Select
          name="species-filter"
          className="toolbar-select"
          value={species}
          onValueChange={setSpecies}
          aria-label={t`Filter by species`}
          options={[{ value: 'all', label: t`All species` }, ...SPECIES.map((option) => ({ value: option, label: speciesLabel[option] }))]}
        />
        <Select
          name="patient-sort"
          className="toolbar-select"
          value={sort}
          onValueChange={setSort}
          aria-label={t`Sort by`}
          options={[
            { value: 'name', label: t`Name` },
            { value: 'mrn', label: 'MRN' },
            { value: 'age', label: t`Age` },
          ]}
        />
      </div>

      <DataTable
        className="patients-table"
        columns={[t`MRN`, t`Patient`, t`Species`, t`Sex`, t`Age`, t`Owner`, null]}
        isEmpty={results.length === 0}
        empty={
          data.patients.length === 0 ? (
            <EmptyState
              icon={<PawPrintIcon size={16} />}
              title={<Trans>No patients yet</Trans>}
              hint={<Trans>Register the first patient to begin.</Trans>}
            />
          ) : (
            <EmptyState
              icon={<MagnifierIcon size={16} />}
              title={needle ? <Trans>No patient matches “{query}”</Trans> : <Trans>No patient matches the current filters</Trans>}
              hint={needle ? <Trans>Try a different name, MRN, owner, phone or microchip.</Trans> : <Trans>Choose a different species.</Trans>}
              action={
                <Button variant="outline" size="sm" type="button" onClick={clearFilters} data-testid="clear-filters">
                  <Trans>Clear search and filters</Trans>
                </Button>
              }
            />
          )
        }
      >
        {results.map((row) => {
          const owner = ownerById.get(row.ownerId)
          const alerts = row.allergies.length + row.medicalAlerts.length
          return (
            <TableRow key={row.id} data-testid="patient-row" onActivate={() => open(row)}>
              <span className="mono">{row.mrn}</span>
              <span className="cell-stack">
                <span className="cell-identity">
                  <span className="cell-avatar" aria-hidden="true">
                    {initials(row.name)}
                  </span>
                  <strong>{row.name}</strong>
                </span>
                <span className="cell-sub">{row.breed || '—'}</span>
                {alerts > 0 && (
                  <span className="cell-sub cell-alert">
                    <DangerTriangleIcon size={11} aria-hidden />
                    {plural(alerts, { one: '# alert', other: '# alerts' })}
                  </span>
                )}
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
            </TableRow>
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
