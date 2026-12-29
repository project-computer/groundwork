import { useCallback, useEffect, useRef, useState } from 'react'

export type QueryResult<T> = {
  data: T | undefined
  error: string | undefined
  loading: boolean
  /** Re-runs the loader (after a mutation, or when the user retries). */
  reload: () => void
}

/** The message for a failed API call; the client throws ApiError with `message`. */
export const errorMessage = (error: unknown): string => {
  if (error instanceof Error && error.message) return error.message
  return 'The request failed.'
}

type QueryState<T> = {
  data: T | undefined
  error: string | undefined
  loading: boolean
}

/**
 * Loads the data a view shows. `key` names what is being fetched (including
 * every filter that changes the answer); when the key changes or `reload()`
 * is called the loader runs again. A response from a superseded request is
 * ignored, so a slow earlier search can never overwrite a newer one.
 */
export const useQuery = <T>(key: string, loader: () => Promise<T>): QueryResult<T> => {
  const loaderRef = useRef(loader)
  // Keep the latest closure without refetching whenever an inline arrow gets
  // a new identity: only `key` and `reload()` decide when to fetch.
  useEffect(() => {
    loaderRef.current = loader
  })

  const [state, setState] = useState<QueryState<T>>({
    data: undefined,
    error: undefined,
    loading: true,
  })
  const [tick, setTick] = useState(0)
  // One value names this fetch: the key plus how many times reload() was hit.
  const requestKey = `${key}:${tick}`

  useEffect(() => {
    let active = true
    const startedFor = requestKey
    loaderRef.current().then(
      (data) => {
        if (active && startedFor === requestKey) {
          setState({ data, error: undefined, loading: false })
        }
      },
      (error: unknown) => {
        if (active && startedFor === requestKey) {
          setState((previous) => ({
            data: previous.data,
            error: errorMessage(error),
            loading: false,
          }))
        }
      },
    )
    return () => {
      active = false
    }
  }, [requestKey])

  const reload = useCallback(() => {
    setState((previous) => ({ ...previous, error: undefined, loading: true }))
    setTick((value) => value + 1)
  }, [])

  return { ...state, reload }
}
