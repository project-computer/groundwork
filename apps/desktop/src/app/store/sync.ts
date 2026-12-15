import { createRunSync } from '@groundwork/clinic-core/sync/engine'
import { pullDocument, pushDocument } from '@/shared/api/sync'

/**
 * Web binding of the shared sync engine (Phase 1 extraction, ADR-0039):
 * the generic cycle now lives in @groundwork/clinic-core/sync/engine and
 * this module binds it to the web fetch transport, so every existing
 * `runSync(...)` call site is unchanged. Mobile binds the same engine to
 * its Expo transport in Phase 2.
 */
export const runSync = createRunSync({ pullDocument, pushDocument })

export { documentFingerprint } from '@groundwork/clinic-core/sync/engine'
export type { SyncAdapter, SyncInput, SyncResult } from '@groundwork/clinic-core/sync/engine'
