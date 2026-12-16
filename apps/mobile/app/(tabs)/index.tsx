import { Text } from 'react-native'
import { Screen } from '../../src/components/screen'
import { useTheme } from '../../src/components/theme'
import { DayBoard } from '../../src/features/appointments/day-board'
import { translate } from '../../src/lib/i18n'
import { useMobileStore } from '../../src/store/mobile-store'

/** Read-only clinic-day board. */
const TodayScreen = () => {
  const theme = useTheme()
  const { store, syncNow } = useMobileStore()
  const { data } = store

  return (
    <Screen title={translate('Today')} refreshing={store.session.syncStatus === 'syncing'} onRefresh={() => void syncNow()}>
      <Text style={{ color: theme.mutedForeground, fontSize: 14 }}>
        {data.clinic.name || translate('This clinic')}
      </Text>
      <DayBoard data={data} />
    </Screen>
  )
}

export default TodayScreen
