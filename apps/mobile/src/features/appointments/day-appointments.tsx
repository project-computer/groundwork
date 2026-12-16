import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { clinicTodayKey } from '@groundwork/clinic-core/lib/schedule'
import type { ClinicState } from '@groundwork/clinic-core'
import { DayAppointmentList } from './day-list'
import { DayNav } from './day-nav'

export interface DayAppointmentsProps {
  data: ClinicState
  /** Pins clinic today in tests when set. */
  today?: string
}

/** Read-only; month calendar lands with booking in a later wave. */
export const DayAppointments = ({ data, today: todayProp }: DayAppointmentsProps) => {
  const today = todayProp ?? clinicTodayKey()
  const [selectedDay, setSelectedDay] = useState(today)

  return (
    <View style={styles.root}>
      <DayNav day={selectedDay} today={today} onDayChange={setSelectedDay} />
      <DayAppointmentList data={data} day={selectedDay} today={today} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 12 },
})
