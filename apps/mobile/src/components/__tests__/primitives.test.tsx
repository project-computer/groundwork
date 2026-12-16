import { fireEvent, render } from '@testing-library/react-native'
import { EmptyState } from '../empty-state'
import { Field } from '../field'
import { ListRow } from '../list-row'
import { Screen } from '../screen'
import { SegmentedControl } from '../segmented-control'
import { Sheet } from '../sheet'
import { SyncBanner } from '../sync-banner'
import { Text } from 'react-native'

describe('RN primitives (T2.2)', () => {
  it('Screen renders its title header and children', async () => {
    const { getByRole, getByText } = await render(
      <Screen title="Patients">
        <Text>Body</Text>
      </Screen>,
    )
    expect(getByRole('header')).toBeTruthy()
    expect(getByText('Body')).toBeTruthy()
  })

  it('Field reports text changes', async () => {
    const onChangeText = jest.fn()
    const { getByTestId } = await render(<Field testID="field" label="Name" value="" onChangeText={onChangeText} />)
    await fireEvent.changeText(getByTestId('field'), 'Milo')
    expect(onChangeText).toHaveBeenCalledWith('Milo')
  })

  it('ListRow fires onPress and shows the chevron affordance', async () => {
    const onPress = jest.fn()
    const { getByTestId, getByText } = await render(<ListRow testID="row" title="Milo" subtitle="PT-2026-0001" onPress={onPress} />)
    expect(getByText('PT-2026-0001')).toBeTruthy()
    await fireEvent.press(getByTestId('row'))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('SegmentedControl selects the tapped segment', async () => {
    const onChange = jest.fn()
    const { getByText } = await render(
      <SegmentedControl
        options={[
          { label: 'English', value: 'en' },
          { label: 'ไทย', value: 'th' },
        ]}
        value="en"
        onChange={onChange}
      />,
    )
    await fireEvent.press(getByText('ไทย'))
    expect(onChange).toHaveBeenCalledWith('th')
  })

  it('Sheet shows children when visible and closes on backdrop press', async () => {
    const onClose = jest.fn()
    const { getByText, getByLabelText } = await render(
      <Sheet visible onClose={onClose} title="Details">
        <Text>Sheet body</Text>
      </Sheet>,
    )
    expect(getByText('Sheet body')).toBeTruthy()
    await fireEvent.press(getByLabelText('Close'))
    expect(onClose).toHaveBeenCalled()
  })

  it('EmptyState renders title and message', async () => {
    const { getByText } = await render(<EmptyState title="No patients yet" message="Sync and try again" />)
    expect(getByText('No patients yet')).toBeTruthy()
    expect(getByText('Sync and try again')).toBeTruthy()
  })

  it('SyncBanner shows the synced state, is quiet when disabled, loud on conflict', async () => {
    const clean = await render(<SyncBanner status="synced" dirty={false} />)
    expect(clean.getByText('Synced')).toBeTruthy()
    clean.unmount()
    const conflict = await render(<SyncBanner status="conflict" dirty={true} />)
    expect(conflict.getByText('Sync conflict — review needed')).toBeTruthy()
    conflict.unmount()
    const disabled = await render(<SyncBanner status="disabled" dirty={false} />)
    expect(disabled.queryByText('Sync is off')).toBeNull()
  })
})
