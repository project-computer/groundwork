import { fireEvent, render, waitFor, within } from '@testing-library/react-native'
import { Text } from 'react-native'
import {
  createEmptyClinicState,
  inspectBackupContainer,
  packBackupContainer,
  type Attachment,
  type ClinicState,
  type PhotoStorePort,
} from '@groundwork/clinic-core'
import SettingsScreen from '../(tabs)/settings'
import {
  createMemoryBackupFiles,
  createMemoryPersistence,
  createMemoryPhotoStore,
  createMemoryTokenStore,
  memoryFingerprintPort,
  memoryReducerPorts,
} from '../../src/platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps } from '../../src/store/mobile-store'

const PHOTO_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
const APP_VERSION = '0.6.4'
// 20:00 UTC is 03:00 the next day at +07:00: the clinic day is 2026-12-08, not the UTC day.
const CLOCK_ISO = '2026-12-07T20:00:00.000Z'
const TODAY_FILE = 'snapshot-2026-12-08.zip'

const StoreProbe = () => {
  const { hydrated, store } = useMobileStore()
  return (
    <Text testID="store-probe">
      {`${hydrated}:${store.data.clinic.name}:${store.session.syncDirty ?? false}:${store.data.audit[0]?.action ?? ''}:${store.data.patients.length}`}
    </Text>
  )
}

const clinicWith = (name: string): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name, timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
})

const attachment: Attachment = {
  id: 'att-1',
  patientId: 'p-1',
  kind: 'photo',
  caption: 'wound',
  mime: 'image/jpeg',
  bytes: PHOTO_BYTES.length,
  storage: 'local-file',
  storageKey: 'att-1.jpg',
  contentHash: 'aa',
  createdAt: '2026-12-07T09:00:00.000Z',
}

const desktopState = (): ClinicState => ({
  ...clinicWith('Desktop Clinic'),
  owners: [{ id: 'o-1', name: 'Nadia', phone: '081', version: 1 }],
  patients: [
    {
      id: 'p-1',
      ownerId: 'o-1',
      mrn: 'PT-2026-0001',
      name: 'Milo',
      species: 'Cat',
      breed: 'Domestic',
      sex: 'Male',
      birthDate: '2024-01-01',
      allergies: [],
      medicalAlerts: [],
      version: 1,
    },
  ],
  attachments: [attachment],
})

const packDesktop = async (): Promise<Uint8Array> => {
  const packed = await packBackupContainer(memoryFingerprintPort, {
    state: desktopState(),
    appVersion: APP_VERSION,
    createdAt: '2026-12-07T09:00:00.000Z',
    photos: { loadPhotoBytes: async (att) => (att.id === 'att-1' ? PHOTO_BYTES : null) },
  })
  return packed.archive
}

const tamperPhotoPayload = (archive: Uint8Array): Uint8Array => {
  const tampered = archive.slice()
  const at = tampered.findIndex((byte, index) => index + PHOTO_BYTES.length <= tampered.length && PHOTO_BYTES.every((want, offset) => tampered[index + offset] === want))
  if (at < 0) throw new Error('photo payload not found in archive')
  tampered[at] ^= 0xff
  return tampered
}

type RenderOptions = {
  initial: ClinicState | null
  photoStore?: PhotoStorePort
  seed?: (backupFiles: ReturnType<typeof createMemoryBackupFiles>) => void
  failSnapshotWrite?: boolean
}

const renderSnapshots = async (options: RenderOptions) => {
  const persistence = createMemoryPersistence<ClinicState>(options.initial)
  const memoryBackupFiles = createMemoryBackupFiles()
  options.seed?.(memoryBackupFiles)
  const backupFiles = options.failSnapshotWrite
    ? {
        ...memoryBackupFiles,
        writeSnapshotFile: async () => {
          throw new Error('disk unavailable')
        },
      }
    : memoryBackupFiles
  const photoStore = options.photoStore ?? createMemoryPhotoStore()
  const deps: MobileStoreDeps = {
    persistence,
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore: createMemoryTokenStore(),
    reducerPorts: { ...memoryReducerPorts, clock: { now: () => new Date(CLOCK_ISO) } },
    reachability: { isOnline: () => false },
    photoStore,
    fingerprint: memoryFingerprintPort,
    backupFiles,
    appVersion: APP_VERSION,
  }
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <StoreProbe />
      <SettingsScreen />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/))
  return { screen, persistence, backupFiles: memoryBackupFiles, photoStore }
}

describe('mobile daily snapshots (#114)', () => {
  it('creates today\'s Snapshot at startup, bucketed by clinic day', async () => {
    const { backupFiles } = await renderSnapshots({ initial: clinicWith('Phone Clinic') })

    await waitFor(() => expect(backupFiles.snapshotFiles()).toEqual([TODAY_FILE]))
    const archive = await backupFiles.readSnapshotFile(TODAY_FILE)
    if (!archive) throw new Error('expected the startup snapshot')
    const manifest = inspectBackupContainer(archive, APP_VERSION)
    expect(manifest.clinic.name).toBe('Phone Clinic')
    expect(manifest.createdAt).toBe(CLOCK_ISO)
  })

  it('leaves an existing Snapshot for today untouched (once per clinic day)', async () => {
    const seeded = new Uint8Array([9, 9, 9])
    const { backupFiles } = await renderSnapshots({
      initial: clinicWith('Phone Clinic'),
      seed: (files) => files.seedSnapshot(TODAY_FILE, seeded),
    })

    await waitFor(() => expect(backupFiles.snapshotFiles()).toEqual([TODAY_FILE]))
    await expect(backupFiles.readSnapshotFile(TODAY_FILE)).resolves.toEqual(seeded)
  })

  it('rotates to the last seven at startup', async () => {
    const { backupFiles } = await renderSnapshots({
      initial: clinicWith('Phone Clinic'),
      seed: (files) => {
        for (let day = 1; day <= 7; day += 1) files.seedSnapshot(`snapshot-2026-12-0${day}.zip`, new Uint8Array([day]))
      },
    })

    await waitFor(() => expect(backupFiles.snapshotFiles()).toHaveLength(7))
    expect(backupFiles.snapshotFiles()).not.toContain('snapshot-2026-12-01.zip')
    expect(backupFiles.snapshotFiles()).toContain('snapshot-2026-12-02.zip')
    expect(backupFiles.snapshotFiles()).toContain(TODAY_FILE)
  })

  it('takes no Snapshot and lists none when nothing is saved yet', async () => {
    const { screen, backupFiles } = await renderSnapshots({ initial: null })

    await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toMatch(/^true:/))
    expect(backupFiles.snapshotFiles()).toEqual([])
    expect(screen.queryByTestId('settings-snapshots')).toBeNull()
  })

  it('a failed Snapshot write never blocks startup', async () => {
    const { screen, backupFiles } = await renderSnapshots({ initial: clinicWith('Phone Clinic'), failSnapshotWrite: true })

    expect(screen.getByTestId('store-probe').props.children).toBe('true:Phone Clinic:false::0')
    expect(screen.getByTestId('settings-backup-create')).toBeTruthy()
    expect(backupFiles.snapshotFiles()).toEqual([])
  })

  it('lists Snapshots and restores one through inspect, confirm and photo restore', async () => {
    const archive = await packDesktop()
    const { screen, persistence, photoStore } = await renderSnapshots({
      initial: clinicWith('Phone Clinic'),
      seed: (files) => files.seedSnapshot('snapshot-2026-12-07.zip', archive),
    })

    const section = await screen.findByTestId('settings-snapshots')
    expect(within(section).getByText(/Daily snapshots/)).toBeTruthy()
    expect(within(section).getAllByText(/1 patients/).length).toBeGreaterThan(0)

    await fireEvent.press(screen.getByTestId('settings-snapshot-restore-snapshot-2026-12-07.zip'))
    const preview = await screen.findByTestId('settings-backup-preview')
    expect(within(preview).getByText(/Desktop Clinic/)).toBeTruthy()
    expect(screen.getByTestId('store-probe').props.children).toBe('true:Phone Clinic:false::0')

    await fireEvent.press(screen.getByTestId('settings-backup-confirm'))

    await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toBe('true:Desktop Clinic:true:data.restore:1'))
    await waitFor(() => expect(persistence.snapshot()?.clinic.name).toBe('Desktop Clinic'), { timeout: 3000 })
    expect(screen.getByTestId('settings-backup-notice').props.children).toContain('Records restored')

    const restored = persistence.snapshot()?.attachments[0]
    if (!restored?.storageKey) throw new Error('expected a restored attachment storage key')
    await expect(photoStore.loadPhoto(restored.storageKey)).resolves.toEqual(PHOTO_BYTES)
  })

  it('refuses a tampered Snapshot on confirm and leaves the current data untouched', async () => {
    const tampered = tamperPhotoPayload(await packDesktop())
    const { screen, persistence } = await renderSnapshots({
      initial: clinicWith('Phone Clinic'),
      seed: (files) => files.seedSnapshot('snapshot-2026-12-07.zip', tampered),
    })

    await fireEvent.press(await screen.findByTestId('settings-snapshot-restore-snapshot-2026-12-07.zip'))
    await screen.findByTestId('settings-backup-preview')
    await fireEvent.press(screen.getByTestId('settings-backup-confirm'))

    await waitFor(() => expect(screen.getByTestId('settings-backup-notice').props.children).toContain('integrity check'))
    expect(screen.getByTestId('store-probe').props.children).toBe('true:Phone Clinic:false::0')
    expect(persistence.snapshot()?.clinic.name).toBe('Phone Clinic')
  })
})
