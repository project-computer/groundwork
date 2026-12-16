export interface ClockPort {
  now(): Date
}

export interface IdPort {
  newId(): string
}

export interface ReducerPorts {
  clock: ClockPort
  id: IdPort
}

export const defaultReducerPorts: ReducerPorts = {
  clock: { now: () => new Date() },
  id: { newId: () => crypto.randomUUID() },
}

export interface PersistencePort<T> {
  load(): Promise<T | null>
  save(document: T): Promise<void>
}

export interface PhotoStorePort {
  putPhoto(bytes: Uint8Array, mime: string): Promise<{ storageKey: string; contentHash: string; size: number }>
  loadPhoto(storageKey: string): Promise<Uint8Array | null>
  deletePhoto(storageKey: string): Promise<void>
}

export interface TokenStorePort {
  getToken(key: string): Promise<string | null>
  setToken(key: string, value: string): Promise<void>
  deleteToken(key: string): Promise<void>
}

export interface FingerprintPort {
  fingerprint(document: unknown): string
  sha256Hex(bytes: Uint8Array): Promise<string>
}

export interface NotifierPort {
  scheduleLocal(id: string, title: string, body: string, at: Date): Promise<void>
  cancelLocal(id: string): Promise<void>
}

export interface ReachabilityPort {
  isOnline(): boolean
}
