import { createRunSync } from '@groundwork/clinic-core/sync/engine'
import { pullDocument, pushDocument } from '@/shared/api/sync'

export const runSync = createRunSync({ pullDocument, pushDocument })

export { documentFingerprint } from '@groundwork/clinic-core/sync/engine'
export type { SyncAdapter, SyncInput, SyncResult } from '@groundwork/clinic-core/sync/engine'
