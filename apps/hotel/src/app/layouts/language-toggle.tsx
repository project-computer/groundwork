import { useState } from 'react'
import { useLingui } from '@lingui/react/macro'
import { useLocale } from '@/shared/lib/i18n'

const LOCALE_CYCLE = { en: 'th', th: 'en' } as const

/** Cycles the UI language between English and Thai (EN/TH). */
export const LanguageToggle = () => {
  const { t } = useLingui()
  const { locale, setLocale } = useLocale()
  const [busy, setBusy] = useState(false)
  const next = LOCALE_CYCLE[locale]
  return (
    <button
      type="button"
      className="icon-button lang-button"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        setLocale(next)
        setBusy(false)
      }}
      title={t`Switch language`}
      aria-label={next === 'th' ? t`Switch language to Thai` : t`Switch language to English`}
    >
      <span aria-hidden>{locale === 'th' ? 'TH' : 'EN'}</span>
    </button>
  )
}
