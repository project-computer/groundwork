import * as Crypto from 'expo-crypto'
import type { ReducerPorts } from '@groundwork/clinic-core'

/** Reducer ports on device: wall clock + expo-crypto UUIDs (spike T0.4:
 * SHA-256/UUID API verified against the web's crypto equivalents). */
export const mobileReducerPorts: ReducerPorts = {
  clock: { now: () => new Date() },
  id: { newId: () => Crypto.randomUUID() },
}
