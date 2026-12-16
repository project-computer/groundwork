import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import {
  reducer as clinicReducer,
  CLINIC_TZ_SUFFIX,
  findAppointmentConflict,
  type Action,
  type ReducerPorts,
} from '@groundwork/clinic-core'
import { apptDay, clinicTodayKey, minutesIntoDay, minutesLabel } from '@groundwork/clinic-core/lib/schedule'
import { formatClinicTime } from '@groundwork/clinic-core/lib/format'
import { EmptyState } from '../../components/empty-state'
import { Field } from '../../components/field'
import { Sheet } from '../../components/sheet'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { useMobileStore } from '../../store/mobile-store'
import { searchPatients } from '../patients/search'

export interface BookingFormProps {
  mode: 'book' | 'reschedule'
  /** Reschedule target (required in reschedule mode). */
  appointmentId?: string
  /** Preselected Patient in book mode (e.g. opened from a profile). */
  patientId?: string
  onDone: () => void
  onCancel: () => void
}

const DURATION_OPTIONS = [15, 20, 30, 45, 60]

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^(\d{2}):(\d{2})$/

/** `YYYY-MM-DD` + `HH:MM` → clinic-offset ISO, or null when malformed. */
const slotStartsAt = (date: string, time: string): string | null => {
  const match = TIME_PATTERN.exec(time)
  if (!DATE_PATTERN.test(date) || !match) return null
  if (Number(match[1]) > 23 || Number(match[2]) > 59) return null
  const startsAt = `${date}T${time}:00${CLINIC_TZ_SUFFIX}`
  return Number.isNaN(Date.parse(startsAt)) ? null : startsAt
}

/** HH:MM slice of a stored Appointment timestamp, for the time Field. */
const timeOfDay = (iso: string): string => minutesLabel(minutesIntoDay(iso))

/** Reducer rejection code (ADR-0015) → translated message (web banner parity). */
const rejectionMessage = (code: string, fallback: string): string => {
  const source: Record<string, string> = {
    'patient.not_found': 'That patient no longer exists — the appointment cannot be booked.',
    'appointment.not_found': 'That appointment no longer exists.',
  }
  const message = source[code]
  return message ? translate(message) : fallback
}

/**
 * Book / reschedule an Appointment (W4): the mobile mirror of the desktop
 * booking dialog. Book mode picks the Patient through the shared patient
 * search (R4, incl. full-chip quick-pick), then date/time, a free-text
 * veterinarian, a duration and notes (stored as the Appointment's reason)
 * dispatch `bookAppointment`; reschedule mode starts from the existing
 * Appointment and dispatches `rescheduleAppointment`, keeping its identity.
 *
 * Clashes follow ADR-0013: warn, never block. Submitting onto an occupied
 * slot opens the clash warning sheet instead of saving; "Book anyway"
 * acknowledges that exact slot and saves, "Change time" returns to the
 * form. The acknowledgement is keyed to the exact slot (vet + start +
 * duration) and cleared whenever the slot changes, so it re-arms on a
 * new slot. Works fully offline through the real reducer.
 */
export const BookingForm = ({ mode, appointmentId, patientId: initialPatientId, onDone, onCancel }: BookingFormProps) => {
  const theme = useTheme()
  const { store, dispatch, newId } = useMobileStore()
  const data = store.data
  const target = mode === 'reschedule' ? data.appointments.find((appointment) => appointment.id === appointmentId) : undefined

  const [selectedPatientId, setSelectedPatientId] = useState<string>(initialPatientId ?? target?.patientId ?? '')
  const [query, setQuery] = useState('')
  const [date, setDate] = useState(target ? apptDay(target.startsAt) : clinicTodayKey())
  const [time, setTime] = useState(target ? timeOfDay(target.startsAt) : '')
  const [durationMin, setDurationMin] = useState(target?.durationMin ?? 30)
  const [vetName, setVetName] = useState(target?.vetName ?? '')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [clashVisible, setClashVisible] = useState(false)
  // Acknowledgement for one exact slot; any slot edit clears it (re-arm).
  const [acknowledgedSlotKey, setAcknowledgedSlotKey] = useState<string | null>(null)

  const startsAt = slotStartsAt(date, time)
  const slotKey = startsAt ? `${vetName.trim()}|${startsAt}|${durationMin}` : ''
  const conflict = startsAt
    ? findAppointmentConflict(data.appointments, { vetName: vetName.trim(), startsAt, durationMin }, target?.id)
    : undefined
  const selectedPatient = data.patients.find((patient) => patient.id === selectedPatientId)
  const searchResults = useMemo(() => (query.trim() ? searchPatients(data, query).results : []), [data, query])
  const durationOptions = useMemo(
    () => [...new Set([...DURATION_OPTIONS, durationMin])].toSorted((a, b) => a - b),
    [durationMin],
  )

  if (mode === 'reschedule' && !target) {
    return (
      <View style={styles.root}>
        <EmptyState
          icon="calendar-outline"
          title={translate('Appointment not found')}
          message={translate('This appointment is not on this device yet. Sync and try again.')}
        />
      </View>
    )
  }

  const onQuery = (value: string): void => {
    setQuery(value)
    const { quickOpenId } = searchPatients(data, value)
    if (quickOpenId) {
      setSelectedPatientId(quickOpenId)
      setQuery('')
    }
  }

  const pickPatient = (id: string): void => {
    setSelectedPatientId(id)
    setQuery('')
  }

  // Every slot edit clears the clash acknowledgement: it only ever applied
  // to the exact slot that clashed (ADR-0013 re-arm).
  const editDate = (value: string): void => {
    setDate(value)
    setAcknowledgedSlotKey(null)
  }
  const editTime = (value: string): void => {
    setTime(value)
    setAcknowledgedSlotKey(null)
  }
  const editDuration = (value: number): void => {
    setDurationMin(value)
    setAcknowledgedSlotKey(null)
  }
  const editVetName = (value: string): void => {
    setVetName(value)
    setAcknowledgedSlotKey(null)
  }

  const submit = (overrideSlotKey?: string): void => {
    if (mode === 'book' && !selectedPatientId) {
      setError(translate('Choose a patient, a date and a time.'))
      return
    }
    if (!date || !time) {
      setError(translate('Choose a patient, a date and a time.'))
      return
    }
    if (!startsAt) {
      setError(translate('Give the appointment a valid date and time.'))
      return
    }
    // A clash is only saved once the user has explicitly acknowledged this
    // exact slot; otherwise the warning sheet opens and nothing is saved.
    if (conflict && overrideSlotKey !== slotKey && acknowledgedSlotKey !== slotKey) {
      setError(null)
      setClashVisible(true)
      return
    }
    const action: Action =
      mode === 'book'
        ? {
            type: 'bookAppointment',
            appointment: {
              patientId: selectedPatientId,
              startsAt,
              durationMin,
              reason: notes.trim() || 'Consultation',
              vetName: vetName.trim(),
            },
          }
        : { type: 'rescheduleAppointment', id: target?.id as string, startsAt, durationMin }
    // Verdict-only simulation (ids/clock discarded): the real dispatch below
    // still runs through the store, so form and reducer can never disagree.
    const simulationPorts: ReducerPorts = { clock: { now: () => new Date() }, id: { newId } }
    const simulated = clinicReducer(store, action, simulationPorts)
    const rejection = simulated.session.lastRejection
    if (rejection && rejection !== store.session.lastRejection) {
      setError(rejectionMessage(rejection.code, rejection.message))
      return
    }
    setError(null)
    dispatch(action)
    onDone()
  }

  const bookAnyway = (): void => {
    setAcknowledgedSlotKey(slotKey)
    setClashVisible(false)
    submit(slotKey)
  }

  const changeTime = (): void => {
    setAcknowledgedSlotKey(null)
    setClashVisible(false)
  }

  const ownerNameOf = (patientId: string): string => data.owners.find((owner) => owner.id === data.patients.find((patient) => patient.id === patientId)?.ownerId)?.name ?? ''

  return (
    <View style={styles.root}>
      <Text style={[styles.subtitle, { color: theme.mutedForeground }]}>
        {mode === 'book' ? translate('Appointments are saved to the local clinic database.') : translate('The appointment keeps its details — only the time changes.')}
      </Text>

      {mode === 'book' ? (
        <>
          <Field
            label={translate('Patient')}
            value={query}
            onChangeText={onQuery}
            placeholder={translate('Search by patient, MRN, owner, phone or microchip')}
            testID="booking-patient-search"
          />
          {selectedPatient ? (
            <Text style={[styles.selected, { color: theme.foreground }]} testID="booking-selected-patient">
              {selectedPatient.name} • {selectedPatient.mrn}
              {ownerNameOf(selectedPatient.id) ? ` • ${ownerNameOf(selectedPatient.id)}` : ''}
            </Text>
          ) : null}
          {query.trim() ? (
            searchResults.length === 0 ? (
              <Text style={[styles.hint, { color: theme.mutedForeground }]}>{translate('No matches')}</Text>
            ) : (
              searchResults.map((patient) => (
                <Pressable
                  key={patient.id}
                  testID={`booking-patient-option-${patient.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: patient.id === selectedPatientId }}
                  onPress={() => pickPatient(patient.id)}
                  style={[
                    styles.patientOption,
                    {
                      borderColor: patient.id === selectedPatientId ? theme.primary : theme.border,
                      backgroundColor: patient.id === selectedPatientId ? theme.accent : theme.card,
                    },
                  ]}
                >
                  <Text style={[styles.patientName, { color: theme.foreground }]}>{patient.name}</Text>
                  <Text style={[styles.patientMeta, { color: theme.mutedForeground }]}>
                    {[patient.mrn, ownerNameOf(patient.id)].filter(Boolean).join(' • ')}
                  </Text>
                </Pressable>
              ))
            )
          ) : null}
        </>
      ) : (
        <Text style={[styles.selected, { color: theme.foreground }]} testID="booking-selected-patient">
          {selectedPatient ? `${selectedPatient.name} • ${selectedPatient.mrn}` : translate('Patient')}
        </Text>
      )}

      <Field label={translate('Date')} value={date} onChangeText={editDate} placeholder="YYYY-MM-DD" testID="booking-date" />
      <Field label={translate('Time')} value={time} onChangeText={editTime} placeholder="HH:MM" testID="booking-time" />

      <View style={styles.root}>
        <Text style={[styles.fieldLabel, { color: theme.mutedForeground }]}>{translate('Duration')}</Text>
        <View style={styles.chips}>
          {durationOptions.map((option) => {
            const selected = option === durationMin
            return (
              <Pressable
                key={option}
                testID={`booking-duration-${option}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => editDuration(option)}
                style={[
                  styles.chip,
                  { borderColor: selected ? theme.primary : theme.inputBorder, backgroundColor: selected ? theme.primary : theme.card },
                ]}
              >
                <Text style={[styles.chipLabel, { color: selected ? theme.primaryForeground : theme.foreground }]}>
                  {option} {translate('min')}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </View>

      {mode === 'book' ? (
        <Field
          label={translate('Veterinarian (optional)')}
          value={vetName}
          onChangeText={editVetName}
          placeholder={translate('e.g. Dr. Pim Chaiyasit')}
          testID="booking-vet"
        />
      ) : (
        <Text style={[styles.detail, { color: theme.foreground }]}>
          <Text style={{ color: theme.mutedForeground }}>{translate('Veterinarian')}: </Text>
          {target?.vetName || translate('Unassigned')}
        </Text>
      )}

      {mode === 'book' ? (
        <Field label={translate('Notes')} value={notes} onChangeText={setNotes} placeholder={translate('e.g. Annual vaccination…')} testID="booking-notes" />
      ) : null}

      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID="booking-error">
          {error}
        </Text>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          testID="booking-cancel"
          accessibilityRole="button"
          onPress={onCancel}
          style={[styles.button, styles.outlineButton, { borderColor: theme.inputBorder }]}
        >
          <Text style={[styles.buttonLabel, { color: theme.foreground }]}>{translate('Cancel')}</Text>
        </Pressable>
        <Pressable
          testID="booking-submit"
          accessibilityRole="button"
          onPress={() => submit()}
          style={[styles.button, { backgroundColor: theme.primary }]}
        >
          <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>
            {mode === 'book' ? translate('Book appointment') : translate('Save new time')}
          </Text>
        </Pressable>
      </View>

      <Sheet visible={clashVisible} onClose={changeTime} title={translate('That time is already booked')}>
        {conflict ? (
          <>
            <Text style={[styles.clashText, { color: theme.foreground }]} testID="clash-warning">
              {conflict.vetName || translate('This veterinarian')} {translate('is already booked at')} {formatClinicTime(conflict.startsAt)}
            </Text>
            <Text style={[styles.hint, { color: theme.mutedForeground }]}>
              {data.patients.find((patient) => patient.id === conflict.patientId)?.name ?? translate('Another patient')} • {conflict.reason} • {conflict.durationMin}{' '}
              {translate('min')}
            </Text>
          </>
        ) : null}
        <View style={styles.actions}>
          <Pressable
            testID="clash-change-time"
            accessibilityRole="button"
            onPress={changeTime}
            style={[styles.button, styles.outlineButton, { borderColor: theme.inputBorder }]}
          >
            <Text style={[styles.buttonLabel, { color: theme.foreground }]}>{translate('Change time')}</Text>
          </Pressable>
          <Pressable
            testID="clash-book-anyway"
            accessibilityRole="button"
            onPress={bookAnyway}
            style={[styles.button, { backgroundColor: theme.primary }]}
          >
            <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>
              {mode === 'book' ? translate('Book anyway') : translate('Reschedule anyway')}
            </Text>
          </Pressable>
        </View>
      </Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  subtitle: { fontSize: 14, lineHeight: 20 },
  selected: { fontSize: 16, fontWeight: '600' },
  detail: { fontSize: 15 },
  fieldLabel: { fontSize: 13, fontWeight: '600' },
  hint: { fontSize: 14 },
  patientOption: { minHeight: 56, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, gap: 2, justifyContent: 'center' },
  patientName: { fontSize: 16, fontWeight: '600' },
  patientMeta: { fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  chip: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  chipLabel: { fontSize: 14, fontWeight: '600' },
  error: { fontSize: 14, fontWeight: '600' },
  clashText: { fontSize: 16, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 12 },
  button: { flex: 1, minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  outlineButton: { borderWidth: 1 },
  buttonLabel: { fontSize: 16, fontWeight: '600' },
})
