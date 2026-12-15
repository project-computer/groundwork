import * as Notifications from 'expo-notifications'

/**
 * Local appointment reminders (Phase 6): scheduled on-device for the next
 * appointments, 1 hour ahead. Permission is only requested from an explicit
 * Settings action; scheduling silently no-ops without it. Remote push needs
 * a server registry (APNs/FCM) and is a later decision — local triggers are
 * the v1 guarantee, and they survive the app being closed.
 */

export interface ReminderAppointment {
  id: string
  startsAt: string
  patientName: string
  reason: string
}

export const ensureNotificationPermission = async (): Promise<boolean> => {
  const current = await Notifications.getPermissionsAsync().catch(() => null)
  if (current?.granted) return true
  const requested = await Notifications.requestPermissionsAsync().catch(() => null)
  return requested?.granted === true
}

export const scheduleAppointmentReminders = async (appointments: readonly ReminderAppointment[]): Promise<void> => {
  try {
    const permission = await Notifications.getPermissionsAsync()
    if (!permission.granted) return
    await Notifications.cancelAllScheduledNotificationsAsync()
    const now = Date.now()
    const upcoming = appointments
      .map((a) => ({ ...a, at: Date.parse(a.startsAt) - 3_600_000 }))
      .filter((a) => Number.isFinite(a.at) && a.at > now + 30_000)
      .sort((a, b) => a.at - b.at)
      .slice(0, 5)
    for (const appointment of upcoming) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'VetCare appointment reminder',
          body: `${appointment.patientName} — ${appointment.reason}`,
          data: { appointmentId: appointment.id },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(appointment.at) },
      })
    }
  } catch {
    // Reminders are a convenience; local work never depends on them.
  }
}
