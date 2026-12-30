import { useCallback, useEffect, useRef, useState } from 'react'

type SaveResult = (error: string | null) => void

/** The rejection shape shared by the clinic and pharmacy reducers. */
type Rejection = { code: string; message: string; at: string }

/** Outcome of the single reducer pass behind one dispatch. */
export type DispatchVerdict =
  | { accepted: true; rejection?: undefined }
  | { accepted: false; rejection: Rejection }

/** Session patch used while a document save is in flight or finishes. */
export interface SaveStatusPatch {
  saveStatus: 'saving' | 'saved' | 'failed'
  savedAt?: string
  saveError?: string
}

interface PersistentStoreShape {
  data: unknown
  session: { lastRejection?: Rejection }
}

interface PersistentStoreOptions<TStore extends PersistentStoreShape, TAction> {
  reducer: (store: TStore, action: TAction) => TStore
  createInitialStore: () => TStore
  load: () => Promise<TStore['data'] | null>
  save: (data: TStore['data'], onResult?: SaveResult) => void
  parseStaged: (value: unknown) => TStore['data'] | null
  stagingKey: string
  debounceMs: number
  sessionAction: (patch: SaveStatusPatch) => TAction
  hydrateAction: (state: TStore['data'] | null, staged: TStore['data'] | null) => TAction
  onBeforeHydrate?: () => void
  onTrackedAction?: (before: TStore, after: TStore, action: TAction, verdict: DispatchVerdict) => void
  onBeforeSave?: (current: TStore) => void
  onAfterSave?: (current: TStore, dispatch: (action: TAction) => void) => void
}

/**
 * Shared lifecycle for the clinic and pharmacy document stores: one reducer
 * pass per tracked dispatch (returning its verdict), debounced saving, a
 * synchronous page-hide journal for drafts whose debounced save never landed
 * (BUG-18), and hydrate/replay on boot.
 */
export const usePersistentStore = <TStore extends PersistentStoreShape, TAction>(options: PersistentStoreOptions<TStore, TAction>) => {
  const {
    reducer,
    createInitialStore,
    load,
    save,
    parseStaged,
    stagingKey,
    debounceMs,
    sessionAction,
    hydrateAction,
    onBeforeHydrate,
    onTrackedAction,
    onBeforeSave,
    onAfterSave,
  } = options
  // State is committed from a single reducer call rather than useReducer:
  // the reducers generate ids/timestamps, so React must not run them a second
  // time (StrictMode / eager dispatch) or the persisted entity and the staged
  // outbox mutation (or the server copy) would get different ids.
  const [store, setStore] = useState<TStore>(() => createInitialStore())
  const [hydrated, setHydrated] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The latest store for callbacks and the page-hide flush (kept out of effect
  // deps; updated synchronously whenever a reducer result is committed).
  const latest = useRef<TStore>(store)
  // The last document known to be durably saved; the flush journals only
  // when the live document differs from it.
  const lastSaved = useRef<TStore['data'] | null>(null)

  const apply = useCallback(
    (action: TAction, tracked: boolean): DispatchVerdict => {
      const before = latest.current
      const after = reducer(before, action)
      const rejection = after.session.lastRejection
      const verdict: DispatchVerdict =
        rejection !== undefined && rejection !== before.session.lastRejection ? { accepted: false, rejection } : { accepted: true }
      if (after !== before) {
        if (tracked) onTrackedAction?.(before, after, action, verdict)
        latest.current = after
        setStore(after)
      }
      return verdict
    },
    [reducer, onTrackedAction],
  )
  // Internal/store-driven transitions (hydrate, sync pull/apply, session
  // status, attachment state) commit without the tracked side effects.
  const rawDispatch = useCallback((action: TAction) => apply(action, false), [apply])
  // Eagerly tracked dispatch: the next state is computed synchronously so
  // `latest` is current the instant an action lands - a burst typed and
  // immediately closed is already visible to the page-hide flush (BUG-18),
  // and the caller gets the verdict from that same reducer pass.
  const trackedDispatch = useCallback((action: TAction) => apply(action, true), [apply])

  // Restore the persisted document before the first paint of clinic data —
  // the boot screen holds until this resolves (ADR 0012).
  useEffect(() => {
    let alive = true
    void load().then((state) => {
      if (!alive) return
      onBeforeHydrate?.()
      // Replay a page-hide journal whose debounced save never landed (BUG-18).
      let staged: TStore['data'] | null = null
      try {
        const raw = window.localStorage.getItem(stagingKey)
        if (raw) {
          window.localStorage.removeItem(stagingKey)
          staged = parseStaged(JSON.parse(raw) as unknown)
        }
      } catch {
        staged = null
      }
      lastSaved.current = state
      rawDispatch(hydrateAction(state, staged))
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [load, onBeforeHydrate, stagingKey, parseStaged, hydrateAction, rawDispatch])

  // Persist every committed document change (debounced). The session is
  // intentionally not a dependency: save-state updates never re-trigger.
  useEffect(() => {
    if (!hydrated) return
    if (timer.current) clearTimeout(timer.current)
    onBeforeSave?.(latest.current)
    rawDispatch(sessionAction({ saveStatus: 'saving' }))
    timer.current = setTimeout(() => {
      timer.current = null
      // The effect re-runs on every data change, so this is always the latest document.
      save(store.data, (error) => {
        if (error) {
          rawDispatch(sessionAction({ saveStatus: 'failed', saveError: error }))
          return
        }
        lastSaved.current = store.data
        rawDispatch(sessionAction({ saveStatus: 'saved', savedAt: new Date().toISOString(), saveError: undefined }))
        onAfterSave?.(latest.current, rawDispatch)
      })
    }, debounceMs)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [store.data, hydrated, save, sessionAction, debounceMs, onBeforeSave, onAfterSave, rawDispatch])

  // Drafts must be recoverable when the app closes (design-plan §4): a page
  // hide (tab close, window close, navigation) flushes the pending write
  // instead of waiting out the debounce window.
  useEffect(() => {
    const flush = () => {
      const data = latest.current.data
      if (data === lastSaved.current) return
      // Journal synchronously first: an async IndexedDB put started during
      // unload may never run, and saveStatus itself lags a render (BUG-18).
      try {
        window.localStorage.setItem(stagingKey, JSON.stringify(data))
      } catch {
        // Quota/full: fall through to the best-effort async save below.
      }
      save(data, () => {})
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [stagingKey, save])

  return { store, hydrated, dispatch: trackedDispatch, rawDispatch, latest }
}
