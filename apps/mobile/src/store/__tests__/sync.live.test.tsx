
import https from 'node:https'
import http from 'node:http'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { Pressable, Text } from 'react-native'
import {
  createEmptyClinicState,
  documentFingerprint,
  type ClinicState,
  type SyncConfig,
  type SyncMeta,
} from '@groundwork/clinic-core'
import { createMemoryPersistence, createMemoryTokenStore, memoryReducerPorts } from '../../platform/memory'
import { mobileTransport } from '../../platform/transport'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../mobile-store'


// jest-expo's fetch shim never reaches a real socket; the live test swaps in
// Node http (the transport only needs status + json()).
const nodeFetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> =>
  new Promise((resolve, reject) => {
    const target = new URL(String(input))
    const lib = target.protocol === 'https:' ? https : http
    const request = lib.request(
      target,
      { method: init?.method ?? 'GET', headers: init?.headers as Record<string, string> | undefined },
      (response) => {
        const chunks: Uint8Array[] = []
        response.on('data', (chunk?: Uint8Array) => { if (chunk) chunks.push(chunk) })
        response.on('end', () => {
          const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
          const bytes = new Uint8Array(total)
          let offset = 0
          for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
          const text = new TextDecoder().decode(bytes)
          resolve({
            status: response.statusCode ?? 0,
            ok: (response.statusCode ?? 0) < 400,
            json: async () => JSON.parse(text === '' ? '{}' : text) as unknown,
            text: async () => text,
          } as Response)
        })
      },
    )
    request.on('error', reject)
    if (init?.body) request.write(String(init.body))
    request.end()
  })
globalThis.fetch = nodeFetch

const url = process.env.SYNC_LIVE_MOBILE_URL
const token = process.env.SYNC_LIVE_MOBILE_TOKEN

/** Live: real mobile store wiring + fetch transport against a throwaway Rust
 * sync server (`make test-sync-e2e-mobile`). Skipped without the env. */
const describeLive = url ? describe : describe.skip

const CONFIG_KEY = 'vetcare:mobile:sync:config:v1'
const TOKEN_KEY = 'vetcare:mobile:sync:token:v1'
const META_KEY = 'vetcare:mobile:sync:meta:v1'

const clinicDoc = (clinicId: string, owners: ClinicState['owners']): ClinicState => {
  const empty = createEmptyClinicState(() => clinicId)
  return {
    ...empty,
    clinic: { ...empty.clinic, id: clinicId, name: 'Live Mobile Clinic', setupComplete: true },
    owners,
    audit: [],
  }
}

const Probe = () => {
  const { store, dispatch, resolveSync, syncNow } = useMobileStore()
  return (
    <>
      <Text testID="probe-status">{store.session.syncStatus}</Text>
      <Text testID="probe-owners">{store.data.owners.map((owner) => owner.name).join(',')}</Text>
      <Pressable
        testID="probe-add-owner"
        onPress={() => dispatch({ type: 'ownerCreate', owner: { id: 'owner-phone-live', name: 'Phone Owner', phone: '0899999999' } })}
      />
      <Pressable testID="probe-sync" onPress={() => void syncNow()} />
      <Pressable testID="probe-keep-mine" onPress={() => void resolveSync('local')} />
      <Pressable testID="probe-use-theirs" onPress={() => void resolveSync('server')} />
    </>
  )
}



const owner = (id: string, name: string): ClinicState['owners'][number] => ({ id, name, phone: '0810000000', version: 1 })

/** Phone provider booted enrolled against the live server for one clinic. */
const bootPhone = async (clinicId: string) => {
  const tokenStore = createMemoryTokenStore()
  await tokenStore.setToken(CONFIG_KEY, JSON.stringify({ url, deviceName: 'Phone', clinicId }))
  await tokenStore.setToken(TOKEN_KEY, token)
  await tokenStore.setToken(META_KEY, JSON.stringify({ deviceId: `dev-phone-${clinicId}`, serverVersion: 0, dirty: false }))
  const config: SyncConfig = { url: url!, token, deviceName: 'Desktop', clinicId }
  const deps: MobileStoreDeps = {
    persistence: createMemoryPersistence<ClinicState>(clinicDoc(clinicId, [])),
    transport: mobileTransport,
    tokenStore,
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => true },
  }
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <Probe />
    </MobileStoreProvider>,
  )
  return { screen, config }
}

const desktopPush = async (config: SyncConfig, doc: ClinicState, baseVersion: number): Promise<number> => {
  const meta: SyncMeta = { deviceId: 'dev-desktop-live', serverVersion: baseVersion, dirty: true }
  const result = await mobileTransport.pushDocument(config, meta, documentFingerprint(doc), doc)
  if (!result.ok) throw new Error(`desktop push refused: ${result.reason} ${result.reason === 'invalid' ? result.message : ''}`)
  return result.version
}

const serverOwners = async (config: SyncConfig, clinicId: string): Promise<string[]> => {
  const pulled = await mobileTransport.pullDocument(config, clinicId, 0)
  if (!('version' in pulled)) throw new Error('server pull refused')
  return ((pulled.document as ClinicState).owners ?? []).map((entry) => entry.name).toSorted()
}

const ownersOf = (screen: Awaited<ReturnType<typeof bootPhone>>['screen']): string =>
  String(screen.getByTestId('probe-owners').props.children)

describeLive('live mobile sync server', () => {
  jest.setTimeout(30_000)

  it('"Keep this device\'s version" replaces the desktop copy', async () => {
    const clinicId = `clinic-live-keep-${crypto.randomUUID()}`
    const { screen, config } = await bootPhone(clinicId)
    const v1 = clinicDoc(clinicId, [owner('owner-1', 'Nan')])
    expect(await desktopPush(config, v1, 0)).toBe(1)

    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-sync'))
    })
    await waitFor(() => expect(ownersOf(screen)).toContain('Nan'))

    await fireEvent.press(screen.getByTestId('probe-add-owner'))
    const v2 = clinicDoc(clinicId, [owner('owner-1', 'Nan'), owner('owner-2', 'Desktop Owner')])
    expect(await desktopPush(config, v2, 1)).toBe(2)

    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-sync'))
    })
    await waitFor(() => expect(screen.getByTestId('probe-status').props.children).toBe('conflict'))
    expect(ownersOf(screen)).toContain('Phone Owner')
    expect(await serverOwners(config, clinicId)).toEqual(['Desktop Owner', 'Nan'])

    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-keep-mine'))
    })
    await waitFor(() => expect(screen.getByTestId('probe-status').props.children).toBe('synced'))
    expect(await serverOwners(config, clinicId)).toEqual(['Nan', 'Phone Owner'])
    screen.unmount()
  })

  it('"Use the other device\'s version" drops the phone edit', async () => {
    const clinicId = `clinic-live-theirs-${crypto.randomUUID()}`
    const { screen, config } = await bootPhone(clinicId)
    const v1 = clinicDoc(clinicId, [owner('owner-1', 'Nan')])
    expect(await desktopPush(config, v1, 0)).toBe(1)

    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-sync'))
    })
    await waitFor(() => expect(ownersOf(screen)).toContain('Nan'))

    await fireEvent.press(screen.getByTestId('probe-add-owner'))
    const v2 = clinicDoc(clinicId, [owner('owner-1', 'Nan'), owner('owner-2', 'Desktop Owner')])
    expect(await desktopPush(config, v2, 1)).toBe(2)

    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-sync'))
    })
    await waitFor(() => expect(screen.getByTestId('probe-status').props.children).toBe('conflict'))

    await act(async () => {
      await fireEvent.press(screen.getByTestId('probe-use-theirs'))
    })
    await waitFor(() => expect(screen.getByTestId('probe-status').props.children).toBe('synced'))
    expect(ownersOf(screen)).toContain('Desktop Owner')
    expect(ownersOf(screen)).not.toContain('Phone Owner')
    expect(await serverOwners(config, clinicId)).toEqual(['Desktop Owner', 'Nan'])
    screen.unmount()
  })
})
