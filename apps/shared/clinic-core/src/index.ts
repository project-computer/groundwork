/**
 * @groundwork/clinic-core — platform-free domain, reducers, sync protocol.
 * Consumed by apps/desktop (via @clinic-core/* path alias) and apps/mobile
 * (Metro watchFolders). No React, DOM, Tauri, React Native, or storage APIs
 * may be imported from this package; platform needs enter via ports
 * (SyncTransport, SyncAdapter) injected by each app's store.
 */
export * from './domain/types'
export * from './domain/pharmacy-document'
export * from './domain/pharmacy'
export * from './domain/billing'
export * from './domain/import'
export * from './lib/format'
export * from './lib/schedule'
export * from './lib/hash'
export * from './sync/transport'
export * from './sync/engine'
export * from './validation/parse'
export * from './reducers/clinic-reducer'
export * from './reducers/pharmacy-reducer'
