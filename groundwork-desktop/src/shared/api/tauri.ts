/**
 * Tauri command bridge (ADR-0036): the desktop shell exposes the Rust
 * storage engine as commands (`state_load_command`, `photo_save_command`,
 * … in `src-tauri`). The shell is built with `withGlobalTauri`, so the
 * bridge is the injected `window.__TAURI__.core.invoke` — no
 * `@tauri-apps/api` dependency, and the browser build never touches
 * this module's Tauri path (the persistence adapters branch on
 * `isTauriRuntime()` first).
 */

type TauriCore = {
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
}

const tauriCore = (): TauriCore | null => {
  if (typeof window === 'undefined') return null
  const global = window as unknown as { __TAURI__?: { core?: TauriCore } }
  return global.__TAURI__?.core ?? null
}

/** Calls a Tauri command in the desktop shell; throws when not in one. */
export const invokeTauri = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
  const core = tauriCore()
  if (!core) throw new Error('Tauri bridge unavailable')
  return core.invoke<T>(command, args)
}
