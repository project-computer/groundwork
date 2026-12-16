import Constants from 'expo-constants'
import { mobileTransport } from './transport'
import { secureTokenStore } from './secure-store'
import { mobileReducerPorts } from './reducer-ports'
import { netInfoReachability, subscribeReachability } from './reachability'
import { subscribeAppState } from './app-state'
import { createSqlitePersistence, createSqlitePharmacyPersistence, openMobileDb } from './sqlite'
import { rnAppLifecycle } from './app-state'
import { expoDocumentPicker } from './document-picker'
import { expoPhotoStore } from './files'
import { mobileFingerprintPort } from './sha256'
import { expoBackupFiles } from './backup-files'
import { expoPhotoSource } from './camera'
import { expoHaptics } from './haptics'
import type { MobileStoreDeps } from '../store/mobile-store'
import type { PharmacyStoreDeps } from '../store/pharmacy-store'

const syncTriggers = {
  subscribeForeground: subscribeAppState,
  subscribeOnline: subscribeReachability,
}

/** Both documents' deps over ONE database handle (migration v2 opens the
 * pharmacy table beside the clinic one; see sqlite.ts). */
export const createMobileComposition = (): { clinicDeps: MobileStoreDeps; pharmacyDeps: PharmacyStoreDeps } => {
  const db = openMobileDb()
  return {
    clinicDeps: {
      persistence: createSqlitePersistence(db),
      transport: mobileTransport,
      tokenStore: secureTokenStore,
      reducerPorts: mobileReducerPorts,
      reachability: netInfoReachability,
      lifecycle: rnAppLifecycle,
      photoStore: expoPhotoStore,
      photoSource: expoPhotoSource,
      fingerprint: mobileFingerprintPort,
      syncTriggers,
      documentPicker: expoDocumentPicker,
      haptics: expoHaptics,
      backupFiles: expoBackupFiles,
      // app.json `version`, on the product release train so desktop backups aren't refused as newer.
      appVersion: Constants.expoConfig?.version ?? '0.0.0',
    },
    pharmacyDeps: {
      persistence: createSqlitePharmacyPersistence(db),
      transport: mobileTransport,
      tokenStore: secureTokenStore,
      reducerPorts: mobileReducerPorts,
      reachability: netInfoReachability,
      lifecycle: rnAppLifecycle,
      syncTriggers,
    },
  }
}

/** Device composition root: the Expo adapters behind the store's ports
 * (ADR-0044). Tests compose the same deps from memory.ts instead. */
export const createMobileDeps = (): MobileStoreDeps => createMobileComposition().clinicDeps
