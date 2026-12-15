import { expect, jest, test } from '@jest/globals'
import { fireEvent, render } from '@testing-library/react-native'
import { I18nProvider } from '@lingui/react'
import type { Patient } from '@clinic-core/domain/types'
import { i18n } from '../../../i18n'
import { PatientRow } from '../PatientRow'

const patient: Patient = {
  id: 'p-1',
  ownerId: 'o-1',
  mrn: 'PT-2026-0001',
  name: 'Moo Daeng',
  species: 'Dog',
  breed: 'Thai Ridgeback',
  sex: 'Male',
  birthDate: '2021-03-12',
  microchip: '900123000456789',
  allergies: [],
  medicalAlerts: [],
  version: 1,
}

test('renders identity, MRN and microchip; press fires', async () => {
  i18n.activate('en')
  const onPress = jest.fn()
  const { getByText } = await render(
    <I18nProvider i18n={i18n}>
      <PatientRow patient={patient} owner={{ id: 'o-1', name: 'Kanya', phone: '0810000000', version: 1 }} onPress={onPress} />
    </I18nProvider>,
  )
  expect(getByText('Moo Daeng')).toBeTruthy()
  expect(getByText(/PT-2026-0001/)).toBeTruthy()
  expect(getByText(/900123000456789/)).toBeTruthy()
  await fireEvent.press(getByText('Moo Daeng'))
  expect(onPress).toHaveBeenCalledTimes(1)
})
