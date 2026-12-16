/**
 * @groundwork/clinic-core — framework-free domain, reducers, sync engine and
 * platform ports shared by the desktop web app and the Expo companion
 * (ADR-0039/0043/0044, multiplatform Phase 1). No React, DOM, Tauri, Expo or
 * Node imports: platform capabilities enter only through ./ports.
 */
export * from './domain/types'
export * from './domain/pharmacy-document'
export * from './domain/pharmacy'
export * from './domain/billing'
export * from './domain/import'
export * from './domain/guards'
export * from './lib/format'
export * from './lib/patient-search'
export * from './lib/schedule'
export * from './ports'
export * from './photos'
export * from './backup'
export * from './store/clinic-reducer'
export * from './store/pharmacy-reducer'
export * from './sync/types'
export * from './sync/engine'
