import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { Modal } from '@/shared/ui/patterns/modal'
import { SearchField } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatDate, initials, speciesLabel } from '@/shared/lib/format'
import { prefersFinePointer } from '@/shared/lib/utils'
import type { Patient, Visit } from '@/shared/domain/types'

const recentVisitDate = (visits: Visit[], patientId: string): string => {
  const last = visits.filter((visit) => visit.patientId === patientId).toSorted((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt))[0]
  return last ? formatDate(last.openedAt) : '—'
}

/**
 * New-visit patient picker: search by patient, MRN, owner or phone, with the
 * owner contact and last visit beside each row so the right patient is
 * obvious. Picking a row starts the encounter.
 */
export const PatientPicker = ({ onClose, onPick }: { onClose: () => void; onPick: (patient: Patient) => void }) => {
  const { data } = useClinic()
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const ownerById = new Map(data.owners.map((owner) => [owner.id, owner]))
  const results = data.patients
    .filter((patient) => {
      if (!needle) return true
      const owner = ownerById.get(patient.ownerId)
      return [patient.name, patient.mrn, owner?.name, owner?.phone].some((value) => value?.toLowerCase().includes(needle))
    })
    .toSorted((a, b) => a.name.localeCompare(b.name))

  return (
    <Modal title={<Trans>New visit</Trans>} subtitle={<Trans>Pick the patient this encounter belongs to.</Trans>} onClose={onClose}>
      <SearchField
        value={query}
        onValueChange={setQuery}
        name="visit-patient-search"
        placeholder={t`Search by patient, MRN, owner or phone`}
        aria-label={t`Search patients`}
        autoFocus={prefersFinePointer()}
      />
      <div className="pick-list" role="list" aria-label={t`Patients`}>
        {results.length === 0 && (
          <p className="empty-state">
            <Trans>No patient matches — register them under Patients first.</Trans>
          </p>
        )}
        {results.map((patient) => {
          const owner = ownerById.get(patient.ownerId)
          return (
            <div key={patient.id} role="listitem">
              <button type="button" className="pick-item" data-testid="pick-row" onClick={() => onPick(patient)}>
                <span className="pick-avatar" aria-hidden="true">
                  {initials(patient.name)}
                </span>
                <span className="pick-main">
                  <span className="pick-title">
                    <strong>{patient.name}</strong>
                    <span className="mono">{patient.mrn}</span>
                  </span>
                  <span className="pick-meta">
                    {speciesLabel[patient.species]}
                    {owner ? ` · ${owner.name}` : ''}
                    {owner?.phone ? ` · ${owner.phone}` : ''}
                  </span>
                </span>
                <span className="pick-last">
                  <span>
                    <Trans>Last visit</Trans>
                  </span>
                  <strong>{recentVisitDate(data.visits, patient.id)}</strong>
                </span>
                <span className="pick-start">
                  <StethoscopeIcon size={14} aria-hidden /> <Trans>Start</Trans>
                </span>
              </button>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
