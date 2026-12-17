import { useEffect, useRef } from 'react'
import { reducer as clinicReducer, type Action, type ReducerPorts } from '@groundwork/clinic-core'
import { translate } from '../../lib/i18n'
import { useMobileStore } from '../../store/mobile-store'

export interface AppointmentActionHandlers {
  onCheckIn: (appointmentId: string) => string | null
  onStartVisit: (appointmentId: string) => string | null
  onComplete: (appointmentId: string) => string | null
  onEndAppointment: (appointmentId: string, status: 'cancelled' | 'no_show') => string | null
  onWalkIn: (patientId: string, reason: string) => string | null
}

export interface AppointmentActionsOptions {
  onOpenVisit: (patientId: string, visitId: string) => void
}

const rejectionText = (code: string, fallback: string, patientMissing: () => string): string => {
  if (code === 'appointment.not_found') return translate('That appointment no longer exists.')
  if (code === 'patient.not_found') return patientMissing()
  if (code === 'appointment.invalid_transition') return translate('This appointment cannot move to that status.')
  if (code === 'appointment.not_startable') return translate('Only booked or checked-in appointments can start a visit.')
  return fallback
}

const patientMissingVisit = (): string => translate('That patient no longer exists — the visit cannot start.')
const patientMissingWalkIn = (): string => translate('That patient no longer exists — the walk-in cannot be added.')

export const useAppointmentActions = ({ onOpenVisit }: AppointmentActionsOptions): AppointmentActionHandlers => {
  const { store, dispatch, newId, haptics } = useMobileStore()
  const pendingStart = useRef<string | null>(null)
  const openVisitRef = useRef(onOpenVisit)
  useEffect(() => {
    openVisitRef.current = onOpenVisit
  }, [onOpenVisit])

  useEffect(() => {
    const pending = pendingStart.current
    const visitId = store.session.visitId
    if (!pending || !visitId) return
    const visit = store.data.visits.find((row) => row.id === visitId)
    if (visit?.appointmentId === pending) {
      pendingStart.current = null
      openVisitRef.current(visit.patientId, visit.id)
    }
  }, [store.session.visitId, store.data.visits])

  const run = (action: Action, haptic: 'confirm' | 'destructive', patientMissing: () => string): string | null => {
    const ports: ReducerPorts = { clock: { now: () => new Date() }, id: { newId } }
    const simulated = clinicReducer(store, action, ports)
    const rejection = simulated.session.lastRejection
    if (rejection && rejection !== store.session.lastRejection) {
      return rejectionText(rejection.code, rejection.message, patientMissing)
    }
    dispatch(action)
    if (haptic === 'confirm') haptics.confirm()
    else haptics.destructive()
    return null
  }

  const onCheckIn = (appointmentId: string): string | null =>
    run({ type: 'setAppointmentStatus', id: appointmentId, status: 'checked_in' }, 'confirm', patientMissingVisit)

  const onStartVisit = (appointmentId: string): string | null => {
    const message = run({ type: 'startEncounter', appointmentId }, 'confirm', patientMissingVisit)
    if (!message) pendingStart.current = appointmentId
    return message
  }

  const onComplete = (appointmentId: string): string | null =>
    run({ type: 'setAppointmentStatus', id: appointmentId, status: 'completed' }, 'confirm', patientMissingVisit)

  const onEndAppointment = (appointmentId: string, status: 'cancelled' | 'no_show'): string | null =>
    run({ type: 'setAppointmentStatus', id: appointmentId, status }, 'destructive', patientMissingVisit)

  const onWalkIn = (patientId: string, reason: string): string | null =>
    run({ type: 'walkIn', patientId, reason }, 'confirm', patientMissingWalkIn)

  return { onCheckIn, onStartVisit, onComplete, onEndAppointment, onWalkIn }
}
