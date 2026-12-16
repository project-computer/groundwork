import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { clinicTodayKey } from '@groundwork/clinic-core/lib/schedule'
import type { ClinicState } from '@groundwork/clinic-core'
import { DayAppointmentList } from './day-list'
import { DayNav } from './day-nav'
import { MonthCalendar } from './month-calendar'
import type { AppointmentActionHandlers } from './today-actions'

export interface DayAppointmentsProps {
  data: ClinicState
  /** Pins clinic today in tests when set. */
  today?: string
  onOpenAppointment?: (id: string) => void
  onBookAppointment?: (day: string) => void
  actionHandlers?: AppointmentActionHandlers
}

export const DayAppointments = ({ data, today: todayProp, onOpenAppointment, onBookAppointment, actionHandlers }: DayAppointmentsProps) => {
  const today = todayProp ?? clinicTodayKey()
  const [selectedDay, setSelectedDay] = useState(today)
  const [anchorDay, setAnchorDay] = useState(today)

  const selectDay = (day: string): void => {
    setSelectedDay(day)
    setAnchorDay(day)
  }

  return (
    <View style={styles.root}>
      <MonthCalendar
        data={data}
        anchorDay={anchorDay}
        selectedDay={selectedDay}
        today={today}
        onSelectDay={selectDay}
        onMonthChange={setAnchorDay}
        onBookAppointment={onBookAppointment}
      />
      <DayNav day={selectedDay} today={today} onDayChange={selectDay} />
      <DayAppointmentList data={data} day={selectedDay} today={today} onOpenAppointment={onOpenAppointment} actionHandlers={actionHandlers} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
})
