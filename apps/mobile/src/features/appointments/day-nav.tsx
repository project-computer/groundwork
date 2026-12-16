import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { shiftDays } from '@groundwork/clinic-core/lib/format'
import { dayLabel } from '@groundwork/clinic-core/lib/schedule'
import { useTheme } from '../../components/theme'
import { translate } from '../../lib/i18n'

export interface DayNavProps {
  day: string
  today: string
  onDayChange: (day: string) => void
}
export const DayNav = ({ day, today, onDayChange }: DayNavProps) => {
  const theme = useTheme()
  return (
    <View style={styles.root}>
      <Pressable
        testID="day-prev"
        accessibilityRole="button"
        accessibilityLabel={translate('Previous day')}
        onPress={() => onDayChange(shiftDays(day, -1))}
        style={styles.stepper}
      >
        <Ionicons name="chevron-back" size={20} color={theme.foreground} />
      </Pressable>
      <Pressable
        testID="day-today"
        accessibilityRole="button"
        accessibilityLabel={translate('Today')}
        onPress={() => onDayChange(today)}
        style={[styles.todayButton, { borderColor: theme.border, backgroundColor: theme.card }]}
      >
        <Text style={[styles.todayLabel, { color: theme.foreground }]}>{translate('Today')}</Text>
      </Pressable>
      <Text testID="day-label" accessibilityRole="header" style={[styles.label, { color: theme.foreground }]}>
        {dayLabel(day)}
      </Text>
      <Pressable
        testID="day-next"
        accessibilityRole="button"
        accessibilityLabel={translate('Next day')}
        onPress={() => onDayChange(shiftDays(day, 1))}
        style={styles.stepper}
      >
        <Ionicons name="chevron-forward" size={20} color={theme.foreground} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepper: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  todayButton: { minHeight: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  todayLabel: { fontSize: 14, fontWeight: '600' },
  label: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '700' },
})
