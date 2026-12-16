import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { shiftMonth } from '@groundwork/clinic-core/lib/format'
import { dayLabel } from '@groundwork/clinic-core/lib/schedule'
import type { ClinicState } from '@groundwork/clinic-core'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'
import { monthTitle, monthWeeks, weekdayHeaders } from './month'

export interface MonthCalendarProps {
  data: ClinicState
  /** Any day in the month on screen. */
  anchorDay: string
  selectedDay: string
  today: string
  onSelectDay: (day: string) => void
  onMonthChange: (day: string) => void
  onBookAppointment?: (day: string) => void
}

export const MonthCalendar = ({ data, anchorDay, selectedDay, today, onSelectDay, onMonthChange, onBookAppointment }: MonthCalendarProps) => {
  const theme = useTheme()
  const weeks = useMemo(() => monthWeeks(anchorDay, data, today), [anchorDay, data, today])
  const headers = useMemo(() => weekdayHeaders(anchorDay), [anchorDay])

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <Pressable
          testID="month-prev"
          accessibilityRole="button"
          accessibilityLabel={translate('Previous month')}
          onPress={() => onMonthChange(shiftMonth(anchorDay, -1))}
          style={styles.stepper}
        >
          <Ionicons name="chevron-back" size={20} color={theme.foreground} />
        </Pressable>
        <Text testID="month-title" accessibilityRole="header" style={[styles.title, { color: theme.foreground }]}>
          {monthTitle(anchorDay)}
        </Text>
        <Pressable
          testID="month-next"
          accessibilityRole="button"
          accessibilityLabel={translate('Next month')}
          onPress={() => onMonthChange(shiftMonth(anchorDay, 1))}
          style={styles.stepper}
        >
          <Ionicons name="chevron-forward" size={20} color={theme.foreground} />
        </Pressable>
      </View>
      <View style={styles.row}>
        {headers.map((header) => (
          <Text key={header.iso} style={[styles.weekday, { color: theme.mutedForeground }]}>
            {header.label}
          </Text>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]?.iso} style={styles.row}>
          {week.map((cell) => {
            const isSelected = cell.iso === selectedDay
            const dayColor = cell.isToday ? theme.primaryForeground : cell.inMonth ? theme.foreground : theme.mutedForeground
            return (
              <Pressable
                key={cell.iso}
                testID={`month-day-${cell.iso}`}
                accessibilityRole="button"
                accessibilityLabel={cell.count > 0 ? `${dayLabel(cell.iso)} — ${cell.count}` : dayLabel(cell.iso)}
                accessibilityState={{ selected: isSelected }}
                onPress={() => onSelectDay(cell.iso)}
                style={[
                  styles.cell,
                  { borderColor: theme.border },
                  cell.isToday ? { backgroundColor: theme.primary } : undefined,
                  isSelected ? { borderColor: theme.primary, borderWidth: 2 } : undefined,
                ]}
              >
                <Text style={[styles.dayNumber, { color: dayColor }]}>{Number(cell.iso.slice(8))}</Text>
                {cell.count > 0 ? (
                  <Text testID={`month-count-${cell.iso}`} style={[styles.count, { color: dayColor }]}>
                    {cell.count}
                  </Text>
                ) : null}
              </Pressable>
            )
          })}
        </View>
      ))}
      {onBookAppointment ? (
        <Pressable
          testID="month-new-appointment"
          accessibilityRole="button"
          onPress={() => onBookAppointment(selectedDay)}
          style={[styles.bookButton, { backgroundColor: theme.primary }]}
        >
          <Text style={[styles.bookLabel, { color: theme.primaryForeground }]}>{translate('New appointment')}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 4 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepper: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 4 },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '600' },
  cell: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 },
  dayNumber: { fontSize: 14 },
  count: { fontSize: 11, fontWeight: '700' },
  bookButton: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  bookLabel: { fontSize: 16, fontWeight: '600' },
})
