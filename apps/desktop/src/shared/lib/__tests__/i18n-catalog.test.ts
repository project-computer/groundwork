import { i18n } from '@lingui/core'
import { beforeEach, expect, it } from 'vitest'
import { initI18n } from '../i18n'

describe('initI18n with the English source locale', () => {
  beforeEach(() => {
    window.localStorage.setItem('vet.locale', 'en')
  })

  it('resolves compiled message ids to English strings', async () => {
    await initI18n()
    expect(i18n.locale).toBe('en')
    expect(i18n._('9k9saT')).toBe('Clinic workspace')
  })

  it('switching th -> en restores English strings', async () => {
    window.localStorage.setItem('vet.locale', 'th')
    await initI18n()
    window.localStorage.setItem('vet.locale', 'en')
    await initI18n()
    expect(i18n._('9k9saT')).toBe('Clinic workspace')
  })
})
