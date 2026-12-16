import { createMemoryTokenStore } from '../../platform/memory'
import { activateLocale, loadLocale, saveLocale, translate } from '../i18n'

const MICROCHIP = 'Search by patient, MRN, owner, phone or microchip'

describe('mobile i18n runtime (T2.6)', () => {
  afterEach(() => {
    activateLocale('en')
  })

  it('resolves the English source string by default', () => {
    activateLocale('en')
    expect(translate(MICROCHIP)).toBe(MICROCHIP)
  })

  it('resolves Thai from the compiled contracts catalog', () => {
    activateLocale('th')
    expect(translate(MICROCHIP)).toContain('ไมโครชิป')
  })

  it('falls back to the English message for strings not yet in the catalog', () => {
    activateLocale('th')
    expect(translate('A string that is not in the catalog yet')).toBe('A string that is not in the catalog yet')
  })

  it('persists the device locale in the token store', async () => {
    const store = createMemoryTokenStore()
    await saveLocale(store, 'th')
    await expect(loadLocale(store)).resolves.toBe('th')
  })
})
