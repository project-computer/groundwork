import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { Trans } from '@lingui/react/macro'
import { parsePharmacyState } from '@clinic-core/validation/parse'
import { isExpired, stockLedger } from '@clinic-core/domain/pharmacy'
import { loadDocument } from '../../src/platform/sqlite'
import { Card, Screen, SectionTitle } from '../../src/components/ui'
import { useTheme } from '../../src/theme'
import { todayKey } from '@clinic-core/lib/format'

export default function PharmacyScreen() {
  const theme = useTheme()
  const [loaded, setLoaded] = useState(false)
  const [summary, setSummary] = useState<{ products: number; batches: number; expired: number } | null>(null)

  useEffect(() => {
    const parsed = parsePharmacyState(loadDocument('pharmacy_state'))
    if (parsed) {
      const today = todayKey()
      setSummary({
        products: parsed.products.length,
        batches: parsed.batches.length,
        expired: parsed.batches.filter((b) => isExpired(b.expiryDate, today)).length,
      })
      void stockLedger(parsed.stockMovements)
    }
    setLoaded(true)
  }, [])

  return (
    <Screen>
      <SectionTitle>
        <Trans>Pharmacy</Trans>
      </SectionTitle>
      {!loaded ? null : summary === null ? (
        <Text style={{ color: theme.muted }}>
          <Trans>Pharmacy is not set up on this device yet.</Trans>
        </Text>
      ) : (
        <Card>
          <Text style={{ color: theme.text }}>
            <Trans>Products</Trans>: {summary.products}
          </Text>
          <Text style={{ color: theme.text }}>
            <Trans>Batches</Trans>: {summary.batches}
          </Text>
          <Text style={{ color: theme.muted }}>
            <Trans>Expired batches</Trans>: {summary.expired}
          </Text>
        </Card>
      )}
    </Screen>
  )
}
