import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { ArrowLeftIcon } from '@solar-icons/react/linear/arrow-left'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { PenIcon } from '@solar-icons/react/linear/pen'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { DataTable } from '@/shared/ui/patterns/data-table'
import { Pill } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatAge, formatDate, speciesLabel, sexLabel } from '@/shared/lib/format'
import { newVisit, type Patient, type Visit } from '@/shared/domain/types'
import { EditPatientDialog } from './register-dialog'
import { FilesPanel } from '@/shared/ui/patterns/files-panel'
import { Button } from '@/shared/ui/button'

type ProfileTab = 'overview' | 'history' | 'files'

/**
 * Patient profile (design-plan §6.2): identity, owner, recent visits and
 * alerts give context before starting a visit; the full history and the
 * document/photo library are one tab away. Primary action: Start visit.
 */
export const PatientProfile = ({ patient, onBack }: { patient: Patient; onBack: () => void }) => {
  const { data, session, dispatch } = useClinic()
  const { t } = useLingui()
  const [editing, setEditing] = useState(false)
  const owner = data.owners.find((o) => o.id === patient.ownerId)
  const visits = data.visits.filter((visit) => visit.patientId === patient.id).toSorted((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt))
  const tab: ProfileTab = session.profileTab ?? 'overview'

  const setTab = (profileTab: ProfileTab) => dispatch({ type: 'session', patch: { profileTab } })

  const startVisit = () => {
    const visit = newVisit(crypto.randomUUID(), patient.id, new Date().toISOString())
    dispatch({ type: 'visitStart', visit })
    dispatch({ type: 'session', patch: { view: 'visits', visitId: visit.id } })
  }

  const openVisit = (visit: Visit) => dispatch({ type: 'session', patch: { view: 'visits', visitId: visit.id } })

  return (
    <>
      <Button variant="ghost" type="button" onClick={onBack} data-testid="profile-back">
        <ArrowLeftIcon size={15} aria-hidden /> <Trans>All patients</Trans>
      </Button>
      <div className="profile-card">
        <div className="profile-card-main">
          <div className="profile-identity">
            <h1 className="profile-name" data-testid="profile-name">
              {patient.name}
            </h1>
            <span className="mono">{patient.mrn}</span>
            <Pill tone="info">{speciesLabel[patient.species]}</Pill>
            {patient.medicalAlerts.length > 0 && (
              <Pill tone="bad" dot>
                <DangerTriangleIcon size={12} aria-hidden /> <Trans>alert</Trans>
              </Pill>
            )}
          </div>
          <span className="profile-subline">
            {patient.breed || '—'} · {sexLabel[patient.sex]} · {formatAge(patient.birthDate) || t`age unknown`}
            {patient.weightKg ? ` · ${patient.weightKg} kg` : ''}
            {patient.microchip ? ` · ${t`chip`} ${patient.microchip}` : ''}
          </span>
          {(patient.allergies.length > 0 || patient.medicalAlerts.length > 0) && (
            <div className="alert-strip" role="note">
              {patient.medicalAlerts.length > 0 && (
                <span className="alert-strip-item is-bad">
                  <DangerTriangleIcon size={13} aria-hidden /> {patient.medicalAlerts.join(' · ')}
                </span>
              )}
              {patient.allergies.length > 0 && (
                <span className="alert-strip-item is-warn">
                  <Trans>Allergies:</Trans> {patient.allergies.join(' · ')}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="profile-card-actions">
          <Button variant="outline" type="button" onClick={() => setEditing(true)}>
            <PenIcon size={15} aria-hidden /> <Trans>Edit</Trans>
          </Button>
          <Button type="button" data-testid="start-visit" onClick={startVisit}>
            <StethoscopeIcon size={15} aria-hidden /> <Trans>Start visit</Trans>
          </Button>
        </div>
      </div>

      <div className="segmented" role="group" aria-label={t`Profile sections`}>
        {(
          [
            ['overview', t`Overview`],
            ['history', t`Visit history`],
            ['files', t`Documents & photos`],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} className={tab === id ? 'active' : ''} data-testid={`tab-${id}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="profile-grid">
          <section className="panel">
            <h2>
              <Trans>Owner</Trans>
            </h2>
            {owner ? (
              <div className="status-stack">
                <div className="status-line">
                  <div>
                    <strong>{owner.name}</strong>
                    <span>{owner.phone}</span>
                  </div>
                </div>
                {(owner.email || owner.address) && (
                  <div className="status-line">
                    <div>
                      <span>{[owner.email, owner.address].filter(Boolean).join(' · ')}</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="form-hint">
                <Trans>The owner record is missing.</Trans>
              </p>
            )}
          </section>
          <section className="panel">
            <h2>
              <Trans>Recent visits</Trans>
            </h2>
            {visits.length === 0 ? (
              <p className="form-hint">
                <Trans>No visits yet — this profile is where the first one starts.</Trans>
              </p>
            ) : (
              <div className="status-stack">
                {visits.slice(0, 3).map((visit) => (
                  <button key={visit.id} type="button" className="status-line row-link" onClick={() => openVisit(visit)}>
                    <div>
                      <strong>{formatDate(visit.openedAt)}</strong>
                      <span>{visit.cc || <Trans>(no chief complaint recorded)</Trans>}</span>
                    </div>
                    {visit.plan.followUpDate && (
                      <Pill tone="info">
                        <Trans>follow-up</Trans> {formatDate(visit.plan.followUpDate)}
                      </Pill>
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'history' && (
        <DataTable
          className="visits-table"
          columns={[t`Date`, t`Chief complaint`, t`Assessment`, t`RX`, t`Follow-up`, null]}
          isEmpty={visits.length === 0}
          empty={<Trans>No visits yet.</Trans>}
        >
          {visits.map((visit) => (
            <button key={visit.id} type="button" className="table-row" data-testid="history-row" onClick={() => openVisit(visit)}>
              <strong>{formatDate(visit.openedAt)}</strong>
              <span>{visit.cc || '—'}</span>
              <span>{visit.assessment.diagnoses.map((d) => d.description).join(', ') || visit.assessment.notes || '—'}</span>
              <span>{visit.rx.items.length}</span>
              <span>{visit.plan.followUpDate ? formatDate(visit.plan.followUpDate) : '—'}</span>
              <span className="row-actions" aria-hidden>
                ›
              </span>
            </button>
          ))}
        </DataTable>
      )}

      {tab === 'files' && <FilesPanel patient={patient} visits={visits} />}

      {editing && <EditPatientDialog patient={patient} onClose={() => setEditing(false)} />}
    </>
  )
}
