type TauriCore = {
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
}

const tauriCore = (): TauriCore | null => {
  if (typeof window === 'undefined') return null
  const global = window as unknown as { __TAURI__?: { core?: TauriCore } }
  return global.__TAURI__?.core ?? null
}

export const invokeTauri = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
  const core = tauriCore()
  if (!core) throw new Error('Tauri bridge unavailable')
  return core.invoke<T>(command, args)
}
