import { useCallback } from 'react'
import { useFocusEffect, useRouter } from 'expo-router'
import { todayKey } from '@groundwork/clinic-core'
import { EmptyState } from '../../../src/components/empty-state'
import { Screen } from '../../../src/components/screen'
import { ProductList } from '../../../src/features/pharmacy/product-list'
import { translate } from '../../../src/lib/i18n'
import { usePharmacyCatalog } from '../../../src/store/pharmacy-store'

const PharmacyIndexScreen = () => {
  const router = useRouter()
  const { document, hydrated, reload } = usePharmacyCatalog()

  // Reload on focus so a backup restore in Settings shows up here.
  useFocusEffect(
    useCallback(() => {
      void reload()
    }, [reload]),
  )

  if (!hydrated) return null
  if (!document) {
    return (
      <Screen title={translate('Pharmacy')}>
        <EmptyState
          icon="medkit-outline"
          title={translate('Pharmacy is not set up on this device yet.')}
          message={translate('Products you stock will appear here.')}
        />
      </Screen>
    )
  }

  return (
    <Screen title={translate('Pharmacy')} scroll={false}>
      <ProductList document={document} today={todayKey()} onOpenProduct={(id) => router.push(`/(tabs)/pharmacy/${id}`)} />
    </Screen>
  )
}

export default PharmacyIndexScreen
