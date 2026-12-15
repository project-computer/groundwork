import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import type { SyncConfig, SyncMeta } from '@clinic-core/sync/transport'
import type { Locale } from '../i18n'

/**
 * Device-local sync bookkeeping in SecureStore (hardware-backed on mobile):
 * server config (including the device token), sync meta, and locale. Values
 * are small JSON blobs, well under SecureStore's 2048-byte item limit. The
 * clinic/pharmacy documents themselves live in SQLite — never here.
 */

const CONFIG_KEY = 'vetcare.mobile.sync.config.v1'
const META_KEY = 'vetcare.mobile.sync.meta.v1'
const LOCALE_KEY = 'vetcare.mobile.locale.v1'

const readJson = async <T>(key: string): Promise<T | null> => {
  try {
    const raw = await SecureStore.getItemAsync(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

const writeJson = async (key: string, value: unknown): Promise<void> => {
  await SecureStore.setItemAsync(key, JSON.stringify(value))
}

export const loadSyncConfig = async (): Promise<SyncConfig | null> => readJson<SyncConfig>(CONFIG_KEY)

export const saveSyncConfig = async (config: SyncConfig | null): Promise<void> => {
  if (config) await writeJson(CONFIG_KEY, config)
  else await SecureStore.deleteItemAsync(CONFIG_KEY)
}

export const loadSyncMeta = async (): Promise<SyncMeta> => {
  const parsed = await readJson<Partial<SyncMeta>>(META_KEY)
  if (parsed && typeof parsed.deviceId === 'string' && parsed.deviceId) {
    return {
      deviceId: parsed.deviceId,
      serverVersion: typeof parsed.serverVersion === 'number' && parsed.serverVersion >= 0 ? parsed.serverVersion : 0,
      dirty: parsed.dirty === true,
    }
  }
  return { deviceId: Crypto.randomUUID(), serverVersion: 0, dirty: false }
}

export const saveSyncMeta = async (meta: SyncMeta): Promise<void> => writeJson(META_KEY, meta)

export const loadLocale = async (): Promise<Locale | null> => {
  const raw = await SecureStore.getItemAsync(LOCALE_KEY).catch(() => null)
  return raw === 'th' || raw === 'en' ? raw : null
}

export const saveLocale = async (locale: Locale): Promise<void> => {
  await SecureStore.setItemAsync(LOCALE_KEY, locale)
}

const PHARMACY_CONFIG_KEY = 'vetcare.mobile.pharmacy.sync.config.v1'
const PHARMACY_META_KEY = 'vetcare.mobile.pharmacy.sync.meta.v1'

export const loadPharmacySyncConfig = async (): Promise<SyncConfig | null> =>
  readJson<SyncConfig>(PHARMACY_CONFIG_KEY)

export const savePharmacySyncConfig = async (config: SyncConfig | null): Promise<void> => {
  if (config) await writeJson(PHARMACY_CONFIG_KEY, config)
  else await SecureStore.deleteItemAsync(PHARMACY_CONFIG_KEY)
}

export const loadPharmacySyncMeta = async (): Promise<SyncMeta> => {
  const parsed = await readJson<Partial<SyncMeta>>(PHARMACY_META_KEY)
  if (parsed && typeof parsed.deviceId === 'string' && parsed.deviceId) {
    return {
      deviceId: parsed.deviceId,
      serverVersion: typeof parsed.serverVersion === 'number' && parsed.serverVersion >= 0 ? parsed.serverVersion : 0,
      dirty: parsed.dirty === true,
    }
  }
  return { deviceId: Crypto.randomUUID(), serverVersion: 0, dirty: false }
}

export const savePharmacySyncMeta = async (meta: SyncMeta): Promise<void> => writeJson(PHARMACY_META_KEY, meta)
