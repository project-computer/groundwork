import * as Crypto from 'expo-crypto'
import type { ReducerPorts } from '@groundwork/clinic-core'

export const mobileReducerPorts: ReducerPorts = {
  clock: { now: () => new Date() },
  id: { newId: () => Crypto.randomUUID() },
}
