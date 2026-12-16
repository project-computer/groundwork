import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { Appointment, ClinicState, Patient, Visit } from '@groundwork/clinic-core'
import { formatClinicDate, formatClinicTime, initials } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { ListRow } from '../../components/list-row'
import { SegmentedControl } from '../../components/segmented-control'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { PatientPhotos } from './patient-photos'

export interface PatientProfileProps {
  data: ClinicState
  patientId: string
  /** Opens the read-only Visit view (stack push from the route, ADR-0040). */
  onOpenVisit?: (visitId: string) => void
  /** Opens the Patient editor (W3); omitted renders Edit disabled. */
  onEdit?: () => void
  /** Starts a new Visit and opens its encounter; omitted renders Start visit disabled. */
  onStartVisit?: () => void
  // Unset keeps the read-only slice (Add photo disabled).
  withPhotoGallery?: boolean
}

type ProfileSegment = 'overview' | 'history' | 'photos'

/** The next upcoming Appointment: the earliest booked one still ahead, or a
 * checked-in/in-consult one already under way today (its time has passed). */
const nextAppointment = (data: ClinicState, patientId: string): Appointment | undefined => {
  const now = Date.now()
  return data.appointments
    .filter((appointment) => appointment.patientId === patientId && appointment.status !== 'completed' && appointment.status !== 'cancelled' && appointment.status !== 'no_show')
    .filter((appointment) => appointment.status !== 'booked' || Date.parse(appointment.startsAt) >= now)
    .toSorted((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0]
}

const visitSubtitle = (visit: Visit): string =>
  visit.cc || visit.assessment.diagnoses.map((diagnosis) => diagnosis.description).filter(Boolean).join(', ') || translate('(no chief complaint recorded)')

interface DisabledActionProps {
  label: string
  testID: string
}

/** Disabled until its write issue lands. */
const DisabledAction = ({ label, testID }: DisabledActionProps) => {
  const theme = useTheme()
  return (
    <Pressable
      testID={testID}
      disabled
      accessibilityRole="button"
      accessibilityState={{ disabled: true }}
      accessibilityHint={translate('Coming in a later issue')}
      style={[styles.action, { backgroundColor: theme.muted, borderColor: theme.border }]}
    >
      <Text style={[styles.actionLabel, { color: theme.mutedForeground }]}>{label}</Text>
    </Pressable>
  )
}

/** Overview / Visit history segments, plus Photos when wired. */
export const PatientProfile = ({ data, patientId, onOpenVisit, onEdit, onStartVisit, withPhotoGallery }: PatientProfileProps) => {
  const theme = useTheme()
  const [segment, setSegment] = useState<ProfileSegment>('overview')
  const patient: Patient | undefined = data.patients.find((row) => row.id === patientId)
  if (!patient) {
    return (
      <View style={styles.root}>
        <EmptyState icon="person-outline" title={translate('Patient not found')} message={translate('This patient is not on this device yet. Sync and try again.')} />
      </View>
    )
  }
  const owner = data.owners.find((row) => row.id === patient.ownerId)
  const visits = data.visits.filter((visit) => visit.patientId === patient.id).toSorted((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt))
  const upcoming = nextAppointment(data, patient.id)

  const detail = (label: string, value?: string): ReactNode =>
    value ? (
      <Text key={label} style={[styles.detail, { color: theme.foreground }]}>
        <Text style={{ color: theme.mutedForeground }}>{label}: </Text>
        {value}
      </Text>
    ) : null

  const sectionTitle = (title: string): ReactNode => (
    <Text style={[styles.section, { color: theme.foreground }]} accessibilityRole="header">
      {title}
    </Text>
  )

  const visitRow = (visit: Visit): ReactNode => (
    <ListRow
      key={visit.id}
      testID={`visit-row-${visit.id}`}
      title={formatClinicDate(visit.openedAt)}
      subtitle={visitSubtitle(visit)}
      trailing={
        visit.plan.followUpDate ? (
          <Text style={[styles.followUp, { color: theme.primary }]} testID={`visit-follow-up-${visit.id}`}>
            {translate('Follow-up')}: {formatClinicDate(visit.plan.followUpDate)}
          </Text>
        ) : undefined
      }
      onPress={onOpenVisit ? () => onOpenVisit(visit.id) : undefined}
    />
  )

  const summary = [patient.breed, patient.sex, patient.weightKg ? `${patient.weightKg} kg` : undefined].filter(Boolean).join(' · ')

  return (
    <View style={styles.root}>
      <View style={styles.identity}>
        <View style={[styles.photoPlaceholder, { backgroundColor: theme.muted, borderColor: theme.border }]} testID="patient-photo-placeholder">
          <Text style={[styles.initials, { color: theme.mutedForeground }]}>{initials(patient.name)}</Text>
        </View>
        <View style={styles.identityText}>
          <Text style={[styles.name, { color: theme.foreground }]} accessibilityRole="header">
            {patient.name}
          </Text>
          <Text style={[styles.detail, { color: theme.mutedForeground }]}>
            {patient.mrn} • {patient.species}
          </Text>
          {summary ? <Text style={[styles.detail, { color: theme.mutedForeground }]}>{summary}</Text> : null}
        </View>
      </View>

      <View style={styles.actions}>
        {onEdit ? (
          <Pressable
            testID="profile-edit"
            accessibilityRole="button"
            accessibilityLabel={translate('Edit patient')}
            onPress={onEdit}
            style={[styles.action, { opacity: 1, backgroundColor: theme.card, borderColor: theme.inputBorder }]}
          >
            <Text style={[styles.actionLabel, { color: theme.foreground }]}>{translate('Edit')}</Text>
          </Pressable>
        ) : (
          <DisabledAction label={translate('Edit')} testID="profile-edit" />
        )}
        {onStartVisit ? (
          <Pressable
            testID="profile-start-visit"
            accessibilityRole="button"
            accessibilityLabel={translate('Start visit')}
            onPress={onStartVisit}
            style={[styles.action, { backgroundColor: theme.primary, borderColor: theme.primary }]}
          >
            <Text style={[styles.actionLabel, { color: theme.primaryForeground }]}>{translate('Start visit')}</Text>
          </Pressable>
        ) : (
          <DisabledAction label={translate('Start visit')} testID="profile-start-visit" />
        )}
        {withPhotoGallery ? (
          <Pressable
            testID="profile-add-photo"
            accessibilityRole="button"
            onPress={() => setSegment('photos')}
            style={[styles.action, { backgroundColor: theme.primary, borderColor: theme.primary }]}
          >
            <Text style={[styles.actionLabel, { color: theme.primaryForeground }]}>{translate('Add photo')}</Text>
          </Pressable>
        ) : (
          <DisabledAction label={translate('Add photo')} testID="profile-add-photo" />
        )}
      </View>
      {!onEdit || !onStartVisit || !withPhotoGallery ? (
        <Text style={[styles.hint, { color: theme.mutedForeground }]} testID="profile-actions-hint">
          {translate('Coming in a later issue')}
        </Text>
      ) : null}

      <SegmentedControl
        testID="patient-profile-segments"
        value={segment}
        onChange={setSegment}
        options={[
          { label: translate('Overview'), value: 'overview' },
          { label: translate('Visit history'), value: 'history' },
          ...(withPhotoGallery ? [{ label: translate('Photos'), value: 'photos' as const }] : []),
        ]}
      />

      {segment === 'overview' ? (
        <View style={styles.root}>
          {sectionTitle(translate('Patient details'))}
          {detail(translate('MRN'), patient.mrn)}
          {detail(translate('Species'), patient.species)}
          {detail(translate('Breed'), patient.breed || undefined)}
          {detail(translate('Sex'), patient.sex)}
          {detail(translate('Birth date'), patient.birthDate ? formatClinicDate(patient.birthDate) : undefined)}
          {detail(translate('Weight (kg)'), patient.weightKg)}
          {detail(translate('Microchip'), patient.microchip)}
          {detail(translate('Allergies'), patient.allergies.length > 0 ? patient.allergies.join(', ') : translate('None'))}
          {detail(translate('Medical alerts'), patient.medicalAlerts.length > 0 ? patient.medicalAlerts.join(', ') : translate('None'))}

          {sectionTitle(translate('Owner'))}
          {owner ? (
            <View style={styles.root}>
              <Text style={[styles.detailStrong, { color: theme.foreground }]}>{owner.name}</Text>
              {detail(translate('Phone'), owner.phone || undefined)}
              {detail(translate('Email'), owner.email)}
              {detail(translate('Address'), owner.address)}
            </View>
          ) : (
            <Text style={[styles.detail, { color: theme.mutedForeground }]}>{translate('The owner record is missing.')}</Text>
          )}

          {sectionTitle(translate('Next appointment'))}
          {upcoming ? (
            <View style={styles.root}>
              {detail(translate('Date'), `${formatClinicDate(upcoming.startsAt)} • ${formatClinicTime(upcoming.startsAt)}`)}
              {detail(translate('Reason'), upcoming.reason || undefined)}
              {detail(translate('Veterinarian'), upcoming.vetName || undefined)}
              {detail(translate('Status'), upcoming.status.replace(/_/g, ' '))}
            </View>
          ) : (
            <Text style={[styles.detail, { color: theme.mutedForeground }]}>{translate('No upcoming appointment')}</Text>
          )}

          {sectionTitle(translate('Recent visits'))}
          {visits.length === 0 ? (
            <EmptyState icon="medkit-outline" title={translate('No visits yet')} />
          ) : (
            <View style={styles.root}>
              {visits.slice(0, 3).map(visitRow)}
              {visits.length > 3 ? (
                <Pressable testID="profile-view-all-visits" accessibilityRole="button" onPress={() => setSegment('history')} style={styles.viewAll}>
                  <Text style={[styles.viewAllLabel, { color: theme.primary }]}>{translate('View all')}</Text>
                </Pressable>
              ) : null}
            </View>
          )}
        </View>
      ) : segment === 'photos' && withPhotoGallery ? (
        <PatientPhotos patientId={patient.id} />
      ) : (
        <View style={styles.root}>
          {sectionTitle(translate('Visit history'))}
          {visits.length === 0 ? (
            <EmptyState icon="medkit-outline" title={translate('No visits yet')} />
          ) : (
            <View style={styles.root}>{visits.map(visitRow)}</View>
          )}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  identity: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  identityText: { flex: 1, gap: 2 },
  photoPlaceholder: { width: 64, height: 64, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 20, fontWeight: '700' },
  name: { fontSize: 22, fontWeight: '700' },
  detail: { fontSize: 15 },
  detailStrong: { fontSize: 15, fontWeight: '600' },
  section: { fontSize: 17, fontWeight: '600', marginTop: 12 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  action: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', opacity: 0.6 },
  actionLabel: { fontSize: 14, fontWeight: '600' },
  hint: { fontSize: 13 },
  followUp: { fontSize: 12, fontWeight: '600' },
  viewAll: { minHeight: 44, justifyContent: 'center' },
  viewAllLabel: { fontSize: 15, fontWeight: '600' },
})
