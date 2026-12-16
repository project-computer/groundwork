import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { Appointment } from '@groundwork/clinic-core'
import { Sheet } from '../../components/sheet'
import { SwipeRow, type SwipeAction } from '../../components/swipe-row'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { AppointmentRow } from './appointment-row'
import type { AppointmentActionHandlers } from './today-actions'

export type AppointmentActionKind = 'check_in' | 'start_visit' | 'complete' | 'cancel' | 'no_show'

const LEGAL_ACTIONS: Record<string, AppointmentActionKind[]> = {
  booked: ['check_in', 'start_visit', 'no_show', 'cancel'],
  checked_in: ['start_visit', 'no_show', 'cancel'],
  in_consult: ['complete', 'cancel'],
  completed: [],
  cancelled: [],
  no_show: [],
}

/** Mirrors the reducer's transition table (desktop parity): starting a visit
 * is the only path from checked_in to in_consult, never a bare status button. */
export const legalAppointmentActions = (status: string): AppointmentActionKind[] => LEGAL_ACTIONS[status] ?? []

const ACTION_LABELS: Record<AppointmentActionKind, () => string> = {
  check_in: () => translate('Check in'),
  start_visit: () => translate('Start visit'),
  complete: () => translate('Complete'),
  cancel: () => translate('Cancel'),
  no_show: () => translate('No-show'),
}

const PRIMARY_KIND: AppointmentActionKind[] = ['check_in', 'start_visit', 'complete']

export interface ActionableAppointmentRowProps {
  appointment: Appointment
  patientName?: string
  testID?: string
  onPress?: () => void
  handlers: AppointmentActionHandlers
  /** Prefixes every action testID (`appointment-…` in the day list, `queue-…` in the waiting queue). */
  actionTestIdPrefix: string
}

export const ActionableAppointmentRow = ({ appointment, patientName, testID, onPress, handlers, actionTestIdPrefix }: ActionableAppointmentRowProps) => {
  const theme = useTheme()
  const [ending, setEnding] = useState<'cancelled' | 'no_show' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const legal = legalAppointmentActions(appointment.status)
  const id = appointment.id
  const prefix = `${actionTestIdPrefix}-${id}`

  const run = (action: () => string | null): void => {
    setError(action())
  }

  const primaryKind = PRIMARY_KIND.find((kind) => legal.includes(kind))
  const runPrimary = (): void => {
    if (primaryKind === 'check_in') run(() => handlers.onCheckIn(id))
    else if (primaryKind === 'start_visit') run(() => handlers.onStartVisit(id))
    else if (primaryKind === 'complete') run(() => handlers.onComplete(id))
  }

  const swipePrimary: SwipeAction | undefined = primaryKind
    ? {
        label: ACTION_LABELS[primaryKind](),
        backgroundColor: theme.primary,
        foregroundColor: theme.primaryForeground,
        onPress: runPrimary,
      }
    : undefined
  const swipeSecondary: SwipeAction | undefined = legal.includes('cancel')
    ? {
        label: translate('Cancel appointment'),
        backgroundColor: theme.destructive,
        foregroundColor: theme.primaryForeground,
        onPress: () => setEnding('cancelled'),
      }
    : undefined

  const buttonFor = (kind: AppointmentActionKind) => {
    const destructive = kind === 'cancel' || kind === 'no_show'
    const filled = !destructive
    return (
      <Pressable
        key={kind}
        testID={`${prefix}-${kind.replace('_', '-')}`}
        accessibilityRole="button"
        accessibilityLabel={`${ACTION_LABELS[kind]()} ${patientName ?? ''}`.trim()}
        onPress={() => {
          if (kind === 'check_in') run(() => handlers.onCheckIn(id))
          else if (kind === 'start_visit') run(() => handlers.onStartVisit(id))
          else if (kind === 'complete') run(() => handlers.onComplete(id))
          else setEnding(kind === 'cancel' ? 'cancelled' : 'no_show')
        }}
        style={[
          styles.button,
          filled ? { backgroundColor: theme.primary } : { borderColor: theme.inputBorder, borderWidth: 1 },
        ]}
      >
        <Text style={[styles.buttonLabel, { color: filled ? theme.primaryForeground : destructive ? theme.destructive : theme.foreground }]}>
          {ACTION_LABELS[kind]()}
        </Text>
      </Pressable>
    )
  }

  const confirmEnd = (): void => {
    if (!ending) return
    const message = handlers.onEndAppointment(id, ending)
    setEnding(null)
    setError(message)
  }

  return (
    <View style={styles.root}>
      <SwipeRow primary={swipePrimary} secondary={swipeSecondary}>
        <AppointmentRow testID={testID} appointment={appointment} patientName={patientName} onPress={onPress} />
      </SwipeRow>
      {legal.length > 0 ? <View style={styles.actions}>{legal.map(buttonFor)}</View> : null}
      {error ? (
        <Text style={[styles.error, { color: theme.destructive }]} accessibilityRole="alert" testID={`${prefix}-action-error`}>
          {error}
        </Text>
      ) : null}
      <Sheet
        visible={ending !== null}
        onClose={() => setEnding(null)}
        title={ending === 'no_show' ? translate('Mark as no-show?') : translate('Cancel this appointment?')}
      >
        <Text style={[styles.sheetText, { color: theme.mutedForeground }]}>{translate('It leaves today’s queue. The patient’s record stays untouched.')}</Text>
        <View style={styles.actions}>
          <Pressable
            testID={`${prefix}-keep`}
            accessibilityRole="button"
            onPress={() => setEnding(null)}
            style={[styles.button, styles.outlineButton, { borderColor: theme.inputBorder }]}
          >
            <Text style={[styles.buttonLabel, { color: theme.foreground }]}>{translate('Keep appointment')}</Text>
          </Pressable>
          <Pressable
            testID={`${prefix}-confirm-end`}
            accessibilityRole="button"
            accessibilityLabel={ending === 'no_show' ? translate('Mark no-show') : translate('Cancel appointment')}
            onPress={confirmEnd}
            style={[styles.button, { backgroundColor: theme.destructive }]}
          >
            <Text style={[styles.buttonLabel, { color: theme.primaryForeground }]}>
              {ending === 'no_show' ? translate('Mark no-show') : translate('Cancel appointment')}
            </Text>
          </Pressable>
        </View>
      </Sheet>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 44, borderRadius: 10, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  outlineButton: { borderWidth: 1 },
  buttonLabel: { fontSize: 14, fontWeight: '600' },
  error: { fontSize: 14, fontWeight: '600' },
  sheetText: { fontSize: 14, lineHeight: 20 },
})
