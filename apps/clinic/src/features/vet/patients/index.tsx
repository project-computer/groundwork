import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AddIcon } from '@solar-icons/react/linear/add'
import { MagnifierIcon } from '@solar-icons/react/linear/magnifier'
import { CalendarClock, ChevronRight, PawPrint, RotateCcw, Stethoscope, Users } from 'lucide-react'
import { DataTable } from '@/components/patterns/data-table'
import { PageHeader } from '@/components/patterns/fields'
import { useClinic } from '@/lib/vet/store'
import { formatAge, sexLabel, speciesLabel, todayKey } from '@/lib/vet/format'
import type { Patient } from '@/lib/vet/types'
import { PatientProfile } from './profile'
import { RegisterDialog } from './register-dialog'

type SpeciesTab = 'all' | 'dog' | 'cat' | 'other'
type SortKey = 'name' | 'mrn' | 'age'

/**
 * Patient search and selection (design-plan §6.1): find the right patient by
 * name, MRN, owner name or owner phone, with enough context to avoid
 * picking the wrong one — then open the profile, which is where visits start.
 *
 * Layout follows the approved table reference: tabs + primary action, a KPI
 * band, a right-aligned toolbar, then a grouped two-tier header over the rows.
 */
export const PatientsView = () => {
  const { data, session, dispatch } = useClinic()
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const [registering, setRegistering] = useState(false)
  const [tab, setTab] = useState<SpeciesTab>('all')
  const [sort, setSort] = useState<SortKey>('name')

  const patient = data.patients.find((p) => p.id === session.patientId)
  if (patient) return <PatientProfile patient={patient} onBack={() => dispatch({ type: 'session', patch: { patientId: undefined, profileTab: 'overview' } })} />

  const ownerById = new Map(data.owners.map((owner) => [owner.id, owner]))

  const inTab = (row: Patient) => {
    if (tab === 'all') return true
    if (tab === 'dog') return row.species === 'Dog'
    if (tab === 'cat') return row.species === 'Cat'
    return row.species !== 'Dog' && row.species !== 'Cat'
  }

  const needle = query.trim().toLowerCase()
  const results = data.patients
    .filter((row) => {
      if (!inTab(row)) return false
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

  const today = todayKey()
  const followUps = data.visits.filter((visit) => visit.plan.followUpDate && visit.plan.followUpDate >= today).length

  const counts = {
    all: data.patients.length,
    dog: data.patients.filter((row) => row.species === 'Dog').length,
    cat: data.patients.filter((row) => row.species === 'Cat').length,
    other: data.patients.filter((row) => row.species !== 'Dog' && row.species !== 'Cat').length,
  }

  const reset = () => {
    setQuery('')
    setTab('all')
    setSort('name')
  }

  return (
    <>
      <PageHeader title={t`Patients`} description={t`Find a patient by name, MRN, owner name or phone — then start a visit from the profile.`} />

      <div className="section-bar">
        <div className="list-tabs" role="group" aria-label={t`Filter by species`}>
          {(
            [
              ['all', t`All`, counts.all],
              ['dog', t`Dogs`, counts.dog],
              ['cat', t`Cats`, counts.cat],
              ['other', t`Other animals`, counts.other],
            ] as const
          ).map(([key, label, count]) => (
            <button key={key} type="button" className="list-tab" aria-pressed={tab === key} onClick={() => setTab(key)}>
              {label} <span className="list-tab-count">{count}</span>
            </button>
          ))}
        </div>
        <button type="button" className="button primary" data-testid="open-register" onClick={() => setRegistering(true)}>
          <AddIcon size={16} /> <Trans>Register patient</Trans>
        </button>
      </div>

      <div className="kpi-grid">
        <KpiCard tone="green" icon={<PawPrint size={19} />} label={t`Patients`} value={data.patients.length} pill={t`Registered`} />
        <KpiCard tone="blue" icon={<Users size={19} />} label={t`Owners`} value={data.owners.length} pill={t`Households`} />
        <KpiCard tone="violet" icon={<Stethoscope size={19} />} label={t`Visits recorded`} value={data.visits.length} pill={t`All time`} />
        <KpiCard tone="amber" icon={<CalendarClock size={19} />} label={t`Follow-ups due`} value={followUps} pill={t`Upcoming`} />
      </div>

      <div className="table-toolbar">
        <div className="search-bar toolbar-search">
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
        <select className="input toolbar-select" value={sort} onChange={(event) => setSort(event.target.value as SortKey)} aria-label={t`Sort by`}>
          <option value="name">{t`Name`}</option>
          <option value="mrn">MRN</option>
          <option value="age">{t`Age`}</option>
        </select>
        <button type="button" className="button secondary toolbar-reset" onClick={reset} aria-label={t`Reset filters`} title={t`Reset filters`}>
          <RotateCcw size={15} />
        </button>
      </div>

      <DataTable
        className="patients-table"
        groups={[
          { label: t`Patient record`, span: 5 },
          { label: t`Owner`, span: 1 },
          { label: null, span: 1 },
        ]}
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
                  <ChevronRight size={16} />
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

type KpiTone = 'green' | 'blue' | 'violet' | 'amber'

const KpiCard = ({ tone, icon, label, value, pill }: { tone: KpiTone; icon: React.ReactNode; label: string; value: number; pill: string }) => (
  <div className="kpi-card">
    <span className={`kpi-icon is-${tone}`} aria-hidden>
      {icon}
    </span>
    <span className="kpi-body">
      <span className="kpi-label">{label}</span>
      <span className="kpi-line">
        <span className="kpi-value">{value}</span>
        <span className="kpi-pill">{pill}</span>
      </span>
    </span>
  </div>
)
