import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { PersistencePort, PharmacyState } from '@groundwork/clinic-core'

/**
 * Pharmacy document read store (#90): hydrates the pharmacy document from
 * its persistence port (SQLite `pharmacy_state` on device) and exposes it
 * read-only to the catalog screens. The document arrives via backup
 * restore (mobile-store persists the carried pharmacy document) — pharmacy
 * sync enrollment is separate follow-up work; this provider never writes.
 */

export interface PharmacyCatalogValue {
  document: PharmacyState | null
  hydrated: boolean
  reload: () => Promise<void>
}

const PharmacyCatalogContext = createContext<PharmacyCatalogValue>({
  document: null,
  hydrated: false,
  reload: async () => {},
})

export const usePharmacyCatalog = (): PharmacyCatalogValue => useContext(PharmacyCatalogContext)

export const PharmacyCatalogProvider = ({
  persistence,
  children,
}: {
  persistence?: PersistencePort<PharmacyState>
  children: ReactNode
}) => {
  const [document, setDocument] = useState<PharmacyState | null>(null)
  const [hydrated, setHydrated] = useState(false)

  const reload = useCallback(async () => {
    const loaded = await (persistence ? persistence.load().catch(() => null) : Promise.resolve(null))
    setDocument(loaded)
    setHydrated(true)
  }, [persistence])

  useEffect(() => {
    let alive = true
    void (async () => {
      const loaded = await (persistence ? persistence.load().catch(() => null) : Promise.resolve(null))
      if (!alive) return
      setDocument(loaded)
      setHydrated(true)
    })()
    return () => {
      alive = false
    }
  }, [persistence])

  const value = useMemo<PharmacyCatalogValue>(() => ({ document, hydrated, reload }), [document, hydrated, reload])

  return <PharmacyCatalogContext.Provider value={value}>{children}</PharmacyCatalogContext.Provider>
}
