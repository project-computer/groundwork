import { useState } from 'react'
import { SegmentedControl } from '../../../src/components/segmented-control'
import { Screen } from '../../../src/components/screen'
import { Compliance } from '../../../src/features/pharmacy/compliance'
import { Reports } from '../../../src/features/pharmacy/reports'
import { translate } from '../../../src/lib/i18n'
import { shareTextFile } from '../../../src/platform/compliance-export'
import { usePharmacyStore } from '../../../src/store/pharmacy-store'

const ReportsScreen = () => {
  const [tab, setTab] = useState<'reports' | 'compliance'>('reports')
  const { store, dispatch } = usePharmacyStore()
  return (
    <Screen title={translate('Reports')}>
      <SegmentedControl<'reports' | 'compliance'>
        testID="reports-tab"
        options={[
          { label: translate('Reports'), value: 'reports' },
          { label: translate('Compliance'), value: 'compliance' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'reports' ? (
        <Reports data={store.data} />
      ) : (
        <Compliance data={store.data} onDispatch={dispatch} onExport={(fileName, content) => void shareTextFile(fileName, content)} />
      )}
    </Screen>
  )
}

export default ReportsScreen
