import { useState } from 'react'
import { Trans, useLingui } from '@lingui/react/macro'
import { AltArrowRightIcon } from '@solar-icons/react/linear/alt-arrow-right'
import { ArrowLeftIcon } from '@solar-icons/react/linear/arrow-left'
import { ClipboardListIcon } from '@solar-icons/react/linear/clipboard-list'
import { DangerTriangleIcon } from '@solar-icons/react/linear/danger-triangle'
import { PenIcon } from '@solar-icons/react/linear/pen'
import { StethoscopeIcon } from '@solar-icons/react/linear/stethoscope'
import { DataTable, TableRow } from '@/shared/ui/patterns/data-table'
import { EmptyState, Panel, Pill } from '@/shared/ui/patterns/fields'
import { useClinic } from '@/app/store/store'
import { formatAge, formatDate, initials, speciesLabel, sexLabel } from '@/shared/lib/format'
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

  // One separator and one fallback rule for every field: absent optional
  // values are omitted instead of leaving a dangling '·'.
  const summary = [
    patient.breed,
    sexLabel[patient.sex],
    formatAge(patient.birthDate) || t`age unknown`,
    patient.weightKg ? `${patient.weightKg} kg` : '',
    patient.microchip ? `${t`Microchip`} ${patient.microchip}` : '',
  ]
    .filter(Boolean)
    .join(' · ')

  const setTab = (profileTab: ProfileTab) => dispatch({ type: 'session', patch: { profileTab } })

  const startVisit = () => {
    const visit = newVisit(crypto.randomUUID(), patient.id, new Date().toISOString())
    dispatch({ type: 'visitStart', visit })
    dispatch({ type: 'session', patch: { view: 'visits', visitId: visit.id } })
  }

  const openVisit = (visit: Visit) => dispatch({ type: 'session', patch: { view: 'visits', visitId: visit.id } })

  return (
    <>
      <Button variant="ghost" type="button" onClick={onBack} data-testid="profile-back" className="profile-back">
        <ArrowLeftIcon size={15} aria-hidden /> <Trans>All patients</Trans>
      </Button>
      <div className="profile-card">
        <div className="profile-card-main">
          <div className="profile-identity">
            <span className="profile-avatar" aria-hidden="true">
              {initials(patient.name)}
            </span>
            <h1 className="profile-name" data-testid="profile-name">
              {patient.name}
            </h1>
            <span className="mono">{patient.mrn}</span>
            <Pill tone="info">{speciesLabel[patient.species]}</Pill>
          </div>
          <span className="profile-subline">{summary}</span>
          {(patient.allergies.length > 0 || patient.medicalAlerts.length > 0) && (
            <div className="alert-strip" role="note">
              {patient.medicalAlerts.length > 0 && (
                <span className="alert-strip-item is-bad">
                  <DangerTriangleIcon size={13} aria-hidden /> <Trans>Medical alerts:</Trans> {patient.medicalAlerts.join(' · ')}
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

      <div className="segmented profile-tabs" role="group" aria-label={t`Profile sections`}>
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
          <Panel title={t`Owner`}>
            {owner ? (
              <div className="owner-block">
                <strong>{owner.name}</strong>
                <a href={`tel:${owner.phone.replace(/[^\d+]/g, '')}`}>{owner.phone}</a>
                {owner.email && <a href={`mailto:${owner.email}`}>{owner.email}</a>}
                {owner.address && <span>{owner.address}</span>}
              </div>
            ) : (
              <p className="form-hint">
                <Trans>The owner record is missing.</Trans>
              </p>
            )}
          </Panel>
          <Panel
            title={t`Recent visits`}
            action={
              visits.length > 3 ? (
                <Button variant="ghost" size="xs" type="button" onClick={() => setTab('history')}>
                  <Trans>View all</Trans>
                  <AltArrowRightIcon size={13} aria-hidden />
                </Button>
              ) : undefined
            }
          >
            {visits.length === 0 ? (
              <EmptyState
                icon={<StethoscopeIcon size={16} />}
                title={<Trans>No visits yet</Trans>}
                hint={<Trans>This profile is where the first one starts.</Trans>}
              />
            ) : (
              <div className="visit-list">
                {visits.slice(0, 3).map((visit) => (
                  <button key={visit.id} type="button" className="row-link visit-row" onClick={() => openVisit(visit)}>
                    <span className="visit-row-main">
                      <strong>
                        <time dateTime={visit.openedAt}>{formatDate(visit.openedAt)}</time>
                      </strong>
                      <span>{visit.cc || <Trans>(no chief complaint recorded)</Trans>}</span>
                    </span>
                    {visit.plan.followUpDate && (
                      <Pill tone="info">
                        <Trans>follow-up</Trans> {formatDate(visit.plan.followUpDate)}
                      </Pill>
                    )}
                    <AltArrowRightIcon size={14} aria-hidden className="row-chevron" />
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === 'history' && (
        <DataTable
          className="visits-table history-table"
          columns={[t`Date`, t`Chief complaint`, t`Assessment`, t`RX`, t`Follow-up`, null]}
          isEmpty={visits.length === 0}
          empty={<EmptyState icon={<ClipboardListIcon size={16} />} title={<Trans>No visits yet</Trans>} hint={<Trans>Start a visit from the profile header.</Trans>} />}
        >
          {visits.map((visit) => (
            <TableRow key={visit.id} data-testid="history-row" onActivate={() => openVisit(visit)}>
              <strong>{formatDate(visit.openedAt)}</strong>
              <span>{visit.cc || '—'}</span>
              <span>{visit.assessment.diagnoses.map((d) => d.description).join(', ') || visit.assessment.notes || '—'}</span>
              <span>{visit.rx.items.length}</span>
              <span>{visit.plan.followUpDate ? formatDate(visit.plan.followUpDate) : '—'}</span>
              <span className="row-actions" aria-hidden>
                ›
              </span>
            </TableRow>
          ))}
        </DataTable>
      )}

      {tab === 'files' && <FilesPanel patient={patient} visits={visits} />}

      {editing && <EditPatientDialog patient={patient} onClose={() => setEditing(false)} />}
    </>
  )
}
