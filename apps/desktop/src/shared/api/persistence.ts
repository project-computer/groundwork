import { isTauriRuntime } from '@/shared/lib/platform'
import { parseClinicState } from '@groundwork/clinic-core/domain/guards'
import { createEmptyClinicState, type ClinicState } from '@/shared/domain/types'
import { withStore } from './idb'
import { invokeTauri } from './tauri'

export { isClinicState, parseClinicState } from '@groundwork/clinic-core/domain/guards'

export const initialDocument = createEmptyClinicState

const IDB_NAME = 'vetcare-document'
const IDB_STORE = 'document'
const IDB_KEY = 'state'
const LEGACY_STORAGE_KEY = 'vetcare:state:v1'

const readLocalDocument = (): unknown => {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY)
    return raw === null ? null : JSON.parse(raw)
  } catch {
    return null
  }
}

const loadWebDocument = async (): Promise<unknown> => {
  try {
    const stored = await withStore<unknown>(IDB_NAME, IDB_STORE, 'readonly', (store) => store.get(IDB_KEY))
    if (stored !== undefined) return stored
  } catch {
    return readLocalDocument()
  }
  const legacy = readLocalDocument()
  if (legacy !== null) {
    try {
      await withStore(IDB_NAME, IDB_STORE, 'readwrite', (store) => store.put(legacy, IDB_KEY))
      window.localStorage.removeItem(LEGACY_STORAGE_KEY)
    } catch {}
  }
  return legacy
}

export const loadState = async (): Promise<ClinicState | null> => {
  try {
    if (isTauriRuntime()) {
      return parseClinicState(await invokeTauri<unknown>('state_load_command'))
    }
    return parseClinicState(await loadWebDocument())
  } catch {
    return null
  }
}

export type SaveResult = (error: string | null) => void

const saveWebDocument = async (data: ClinicState): Promise<void> => {
  try {
    await withStore(IDB_NAME, IDB_STORE, 'readwrite', (store) => store.put(data, IDB_KEY))
  } catch (idbError) {
    try {
      window.localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(data))
    } catch {
      throw idbError
    }
  }
}

const saveDocument = async (data: ClinicState): Promise<void> => {
  if (isTauriRuntime()) {
    await invokeTauri<void>('state_save_command', { state: data })
    return
  }
  await saveWebDocument(data)
}

export const saveState = (data: ClinicState, onResult?: SaveResult): void => {
  void saveDocument(data)
    .then(() => onResult?.(null))
    .catch((error: unknown) => onResult?.(error instanceof Error ? error.message : String(error)))
}
