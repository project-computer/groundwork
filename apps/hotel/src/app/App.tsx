import { useEffect } from 'react'
import { ErrorBoundary } from '@/app/error-boundary'
import { ApiProvider, type HotelApiClient } from '@/app/api/api-provider'
import { HotelApp } from '@/app/layouts'
import { LocaleProvider } from '@/shared/lib/i18n'
import { applyTheme, watchSystemTheme } from '@/shared/lib/theme'

export const App = ({ client }: { client?: HotelApiClient }) => {
  useEffect(() => {
    applyTheme()
    return watchSystemTheme()
  }, [])

  return (
    <LocaleProvider>
      <ApiProvider client={client}>
        <ErrorBoundary>
          <HotelApp />
        </ErrorBoundary>
      </ApiProvider>
    </LocaleProvider>
  )
}
