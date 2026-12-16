import { mobileTransport } from './transport'
import { secureTokenStore } from './secure-store'
import { mobileReducerPorts } from './reducer-ports'
import { netInfoReachability, subscribeReachability } from './reachability'
import { subscribeAppState } from './app-state'
import { createSqlitePersistence, openMobileDb } from './sqlite'
import { rnAppLifecycle } from './app-state'
import { expoDocumentPicker } from './document-picker'
import type { MobileStoreDeps } from '../store/mobile-store'

/** Device composition root: the Expo adapters behind the store's ports
 * (ADR-0044). Tests compose the same deps from memory.ts instead. */
export const createMobileDeps = (): MobileStoreDeps => ({
  persistence: createSqlitePersistence(openMobileDb()),
  transport: mobileTransport,
  tokenStore: secureTokenStore,
  reducerPorts: mobileReducerPorts,
  reachability: netInfoReachability,
  lifecycle: rnAppLifecycle,
  syncTriggers: {
    subscribeForeground: subscribeAppState,
    subscribeOnline: subscribeReachability,
  },
  documentPicker: expoDocumentPicker,
})
