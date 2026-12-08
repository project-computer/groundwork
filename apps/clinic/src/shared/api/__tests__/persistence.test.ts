import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import 'fake-indexeddb/auto'

// The desktop path reads the SQLite document through this command.
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
import { invoke } from '@tauri-apps/api/core'
import { isClinicState, loadState, parseClinicState, saveState } from '../persistence'
import { CLINIC_STATE_COLLECTIONS, createEmptyClinicState, type ClinicState } from '@/shared/domain/types'

/** fixtures/clinic-document.json is the canonical document the Rust guard is
 * pinned to as well; read it directly — it lives outside the Vite root. */
const fixtureDocument = (): ClinicState =>
  JSON.parse(readFileSync(resolve(process.cwd(), '../../fixtures/clinic-document.json'), 'utf-8'))

const mockInvoke = vi.mocked(invoke)

/** Marks the window as running inside the Tauri shell for adapter selection. */
const useTauriShell = () => {
  ;(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {}
}

const document = (overrides: Partial<ClinicState> = {}): ClinicState => ({
  ...createEmptyClinicState(),
  clinic: { ...createEmptyClinicState().clinic, name: 'Baan Sathorn', setupComplete: true },
  ...overrides,
})

beforeEach(async () => {
  window.localStorage.clear()
  mockInvoke.mockReset()
  vi.mocked(window.__TAURI_INTERNALS__ = undefined)
  await new Promise<void>((done) => {
    const request = indexedDB.deleteDatabase('vetcare-document')
    request.addEventListener('success', () => done())
    request.addEventListener('error', () => done())
    request.addEventListener('blocked', () => done())
  })
})

describe('isClinicState / parseClinicState', () => {
  it('accepts the fixture-shaped document and rejects broken ones', () => {
    expect(isClinicState(parseClinicState(fixtureDocument()))).toBe(true)
    expect(isClinicState({ clinic: {} })).toBe(false)
    expect(isClinicState(null)).toBe(false)
    expect(parseClinicState('nope')).toBeNull()
    expect(parseClinicState([])).toBeNull()
  })

  it('rejects a document whose collection is not an array', () => {
    const broken = document() as unknown as Record<string, unknown>
    broken.visits = 'corrupt'
    expect(parseClinicState(broken)).toBeNull()
  })

  it('backfills collections missing from legacy documents', () => {
    const legacy = { clinic: { id: 'c', name: 'Old', timezone: 'UTC', currency: 'THB' }, owners: [], patients: [] }
    const parsed = parseClinicState(legacy)
    expect(parsed).not.toBeNull()
    for (const key of CLINIC_STATE_COLLECTIONS) expect(parsed![key]).toEqual([])
  })

  it('CLINIC_STATE_COLLECTIONS and the fixture agree exactly', () => {
    // The fixture is the single source: the Rust guards derive their list from
    // it, so this test keeps the TS list honest in both directions — a
    // collection added here without the fixture (or there without here) fails.
    const fixture = fixtureDocument() as Record<string, unknown>
    const keys = Object.entries(fixture)
      .filter(([, value]) => Array.isArray(value))
      .map(([key]) => key)
      .toSorted()
    expect(keys).toEqual([...CLINIC_STATE_COLLECTIONS].toSorted())
  })

  it('backfills legacy patients and normalizes legacy visits', () => {
    const legacy = {
      clinic: { id: 'c', name: 'Old', timezone: 'UTC', currency: 'THB' },
      owners: [],
      patients: [{ id: 'p-1', ownerId: 'x', name: 'Moo', species: 'Dog', breed: '', sex: 'Male', birthDate: '' }],
      visits: [{ id: 'v-1', patientId: 'p-1', status: 'draft', openedAt: '2026-01-01T00:00:00Z', version: 1 }],
    }
    const parsed = parseClinicState(legacy)!
    expect(parsed.patients[0].mrn).toMatch(/^PT-\d{4}-\d{4}$/)
    expect(parsed.patients[0].allergies).toEqual([])
    expect(parsed.visits[0].pe).toBeDefined()
    expect(parsed.visits[0].rx.items).toEqual([])
  })
})

describe('loadState (web adapter)', () => {
  it('round-trips the document through IndexedDB', async () => {
    saveState(document())
    const loaded = await loadState()
    expect(loaded?.clinic.name).toBe('Baan Sathorn')
  })

  it('returns null when nothing is stored', async () => {
    expect(await loadState()).toBeNull()
  })

  it('returns null on corrupt JSON', async () => {
    await new Promise<void>((done) => {
      const open = indexedDB.open('vetcare-document', 1)
      open.addEventListener('upgradeneeded', () => open.result.createObjectStore('document'))
      open.addEventListener('success', () => {
        const tx = open.result.transaction('document', 'readwrite')
        tx.objectStore('document').put('{not json', 'state')
        tx.addEventListener('complete', () => {
          open.result.close()
          done()
        })
        tx.addEventListener('error', () => console.error(tx.error))
      })
    })
    expect(await loadState()).toBeNull()
  })

  it('migrates a document from the old localStorage build', async () => {
    window.localStorage.setItem('vetcare:state:v1', JSON.stringify(document()))
    const loaded = await loadState()
    expect(loaded?.clinic.name).toBe('Baan Sathorn')
    expect(window.localStorage.getItem('vetcare:state:v1')).toBeNull()
    // The migrated copy is what the next load reads.
    expect((await loadState())?.clinic.name).toBe('Baan Sathorn')
  })
})

describe('saveState/loadState (desktop adapter)', () => {
  it('loads through the state_load_command', async () => {
    useTauriShell()
    mockInvoke.mockResolvedValueOnce(document())
    const loaded = await loadState()
    expect(mockInvoke).toHaveBeenCalledWith('state_load_command')
    expect(loaded?.clinic.name).toBe('Baan Sathorn')
  })

  it('reports save failures from the command', async () => {
    useTauriShell()
    mockInvoke.mockRejectedValueOnce(new Error('disk full'))
    const onResult = vi.fn()
    saveState(document(), onResult)
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith('disk full'))
  })

  it('reports save success with null', async () => {
    useTauriShell()
    mockInvoke.mockResolvedValueOnce(undefined)
    const onResult = vi.fn()
    saveState(document(), onResult)
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(null))
    expect(mockInvoke).toHaveBeenCalledWith('state_save_command', { state: expect.objectContaining({ clinic: expect.anything() }) })
  })
})

describe('saveState (web adapter)', () => {
  it('reports when every browser store refuses the write', async () => {
    vi.stubGlobal('indexedDB', undefined)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    const onResult = vi.fn()
    saveState(document(), onResult)
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(expect.any(String)))
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('reports success with null', async () => {
    const onResult = vi.fn()
    saveState(document(), onResult)
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(null))
  })
})
