import { EmptyState } from '../../src/components/empty-state'
import { Screen } from '../../src/components/screen'
import { translate } from '../../src/lib/i18n'

/** Pharmacy placeholder (Phase 2): the pharmacy document joins in Phase 4
 * behind the sync-authority gate — no stock or money actions exist yet. */
const PharmacyScreen = () => (
  <Screen title={translate('Pharmacy')}>
    <EmptyState
      icon="medkit-outline"
      title={translate('Pharmacy arrives in Phase 4')}
      message={translate('Stock and sales join this device after the clinical workflow, with the same settle-only-when-synced rule as the desktop app.')}
    />
  </Screen>
)

export default PharmacyScreen
