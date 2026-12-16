import { fireEvent, render, waitFor, within } from '@testing-library/react-native'
import { Text } from 'react-native'
import {
  createEmptyClinicState,
  createEmptyPharmacyState,
  inspectBackupContainer,
  packBackupContainer,
  type Attachment,
  type ClinicState,
  type PharmacyState,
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

const StoreProbe = () => {
  const { hydrated, store } = useMobileStore()
  return (
    <Text testID="store-probe">
      {`${hydrated}:${store.data.clinic.name}:${store.session.syncDirty ?? false}:${store.data.audit[0]?.action ?? ''}:${store.data.patients.length}`}
    </Text>
  )
}

const attachmentWith = (storageKey: string, contentHash = 'aa'): Attachment => ({
  id: 'att-1',
  patientId: 'p-1',
  kind: 'photo',
  caption: 'wound',
  mime: 'image/jpeg',
  bytes: PHOTO_BYTES.length,
  storage: 'local-file',
  storageKey,
  contentHash,
  createdAt: '2026-12-07T09:00:00.000Z',
})

const clinicWith = (name: string, storageKey: string, contentHash?: string): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name, timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  attachments: [attachmentWith(storageKey, contentHash)],
})

const desktopState = (): ClinicState => ({
  ...clinicWith('Desktop Clinic', 'att-1.jpg'),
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
})

// The container the desktop writes (same clinic-core pack its shim calls).
const packDesktop = async (state: ClinicState, options?: { pharmacy?: PharmacyState; photoBytes?: Uint8Array | null }): Promise<Uint8Array> => {
  const packed = await packBackupContainer(memoryFingerprintPort, {
    state,
    pharmacy: options?.pharmacy ?? null,
    appVersion: APP_VERSION,
    createdAt: '2026-12-10T09:00:00.000Z',
    photos: { loadPhotoBytes: async (att) => (att.id === 'att-1' ? (options?.photoBytes === undefined ? PHOTO_BYTES : options.photoBytes) : null) },
  })
  return packed.archive
}

const pharmacyState = (): PharmacyState => ({
  ...createEmptyPharmacyState(),
  pharmacy: { ...createEmptyPharmacyState().pharmacy, id: 'ph-1', name: 'Desktop Pharmacy', setupComplete: true },
})

const tamperPhotoPayload = (archive: Uint8Array): Uint8Array => {
  const tampered = archive.slice()
  const at = tampered.findIndex((byte, index) => index + PHOTO_BYTES.length <= tampered.length && PHOTO_BYTES.every((want, offset) => tampered[index + offset] === want))
  if (at < 0) throw new Error('photo payload not found in archive')
  tampered[at] ^= 0xff
  return tampered
}

const renderBackup = async (initial: ClinicState, photoStore: PhotoStorePort) => {
  const persistence = createMemoryPersistence<ClinicState>(initial)
  const backupFiles = createMemoryBackupFiles()
  const deps: MobileStoreDeps = {
    persistence,
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore: createMemoryTokenStore(),
    reducerPorts: memoryReducerPorts,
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
  return { screen, persistence, backupFiles }
}

const seededPhotoStore = async (): Promise<{ photoStore: PhotoStorePort; storageKey: string; contentHash: string }> => {
  const photoStore = createMemoryPhotoStore()
  const stored = await photoStore.putPhoto(PHOTO_BYTES, 'image/jpeg')
  return { photoStore, storageKey: stored.storageKey, contentHash: stored.contentHash }
}

describe('mobile Settings backup create + restore (#113)', () => {
  it('backs up now: packs the live document and photos, then shares the file', async () => {
    const { photoStore, storageKey, contentHash } = await seededPhotoStore()
    const { screen, backupFiles } = await renderBackup(clinicWith('Phone Clinic', storageKey, contentHash), photoStore)

    await fireEvent.press(screen.getByTestId('settings-backup-create'))

    await waitFor(() => expect(screen.getByTestId('settings-backup-notice').props.children).toContain('Backup saved:'))
    expect(backupFiles.shares()).toBe(1)
    const archive = backupFiles.snapshot()
    if (!archive) throw new Error('expected a shared archive')
    const manifest = inspectBackupContainer(archive, APP_VERSION)
    expect(manifest.clinic.name).toBe('Phone Clinic')
    expect(manifest.entries.map((entry) => entry.name)).toEqual(['photos/att-1.jpg'])
    expect(manifest.missing).toEqual([])
  })

  it('restores a desktop backup: manifest preview, confirm, reducer restore marks dirty and persists', async () => {
    const { photoStore, storageKey, contentHash } = await seededPhotoStore()
    const { screen, persistence, backupFiles } = await renderBackup(clinicWith('Phone Clinic', storageKey, contentHash), photoStore)
    backupFiles.setPicked(await packDesktop(desktopState()))

    await fireEvent.press(screen.getByTestId('settings-backup-restore'))
    const preview = await screen.findByTestId('settings-backup-preview')
    expect(within(preview).getByText(/Desktop Clinic/)).toBeTruthy()
    expect(within(preview).getByText(/1 patients/)).toBeTruthy()
    expect(screen.getByTestId('store-probe').props.children).toBe('true:Phone Clinic:false::0')

    await fireEvent.press(screen.getByTestId('settings-backup-confirm'))

    await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toBe('true:Desktop Clinic:true:data.restore:1'))
    await waitFor(() => expect(persistence.snapshot()?.clinic.name).toBe('Desktop Clinic'), { timeout: 3000 })
    expect(screen.getByTestId('settings-backup-notice').props.children).toContain('Records restored')
    expect(screen.queryByTestId('settings-backup-preview')).toBeNull()

    const restored = persistence.snapshot()?.attachments[0]
    if (!restored?.storageKey) throw new Error('expected a restored attachment storage key')
    expect(restored.storageKey).not.toBe('att-1.jpg')
    await expect(photoStore.loadPhoto(restored.storageKey)).resolves.toEqual(PHOTO_BYTES)
  })

  it('refuses a tampered backup on confirm and leaves the current data untouched', async () => {
    const { photoStore, storageKey, contentHash } = await seededPhotoStore()
    const { screen, persistence, backupFiles } = await renderBackup(clinicWith('Phone Clinic', storageKey, contentHash), photoStore)
    backupFiles.setPicked(tamperPhotoPayload(await packDesktop(desktopState())))

    await fireEvent.press(screen.getByTestId('settings-backup-restore'))
    await screen.findByTestId('settings-backup-preview')
    await fireEvent.press(screen.getByTestId('settings-backup-confirm'))

    await waitFor(() => expect(screen.getByTestId('settings-backup-notice').props.children).toContain('integrity check'))
    expect(screen.getByTestId('store-probe').props.children).toBe('true:Phone Clinic:false::0')
    expect(persistence.snapshot()?.clinic.name).toBe('Phone Clinic')
  })

  it('refuses a truncated backup at preview and leaves the current data untouched', async () => {
    const { photoStore, storageKey, contentHash } = await seededPhotoStore()
    const { screen, persistence, backupFiles } = await renderBackup(clinicWith('Phone Clinic', storageKey, contentHash), photoStore)
    const archive = await packDesktop(desktopState())
    backupFiles.setPicked(archive.slice(0, Math.floor(archive.length / 2)))

    await fireEvent.press(screen.getByTestId('settings-backup-restore'))

    await waitFor(() => expect(screen.getByTestId('settings-backup-notice').props.children).toContain('not a readable backup'))
    expect(screen.queryByTestId('settings-backup-preview')).toBeNull()
    expect(screen.getByTestId('store-probe').props.children).toBe('true:Phone Clinic:false::0')
    expect(persistence.snapshot()?.clinic.name).toBe('Phone Clinic')
  })

  it('cancelling the preview restores nothing', async () => {
    const { photoStore, storageKey, contentHash } = await seededPhotoStore()
    const { screen, persistence, backupFiles } = await renderBackup(clinicWith('Phone Clinic', storageKey, contentHash), photoStore)
    backupFiles.setPicked(await packDesktop(desktopState()))

    await fireEvent.press(screen.getByTestId('settings-backup-restore'))
    await screen.findByTestId('settings-backup-preview')
    await fireEvent.press(screen.getByTestId('settings-backup-cancel'))

    await waitFor(() => expect(screen.queryByTestId('settings-backup-preview')).toBeNull())
    expect(screen.getByTestId('store-probe').props.children).toBe('true:Phone Clinic:false::0')
    expect(persistence.snapshot()?.clinic.name).toBe('Phone Clinic')
  })

  it('warns in the preview about pharmacy records and photos already missing', async () => {
    const { photoStore, storageKey, contentHash } = await seededPhotoStore()
    const { screen, backupFiles } = await renderBackup(clinicWith('Phone Clinic', storageKey, contentHash), photoStore)
    backupFiles.setPicked(await packDesktop(desktopState(), { pharmacy: pharmacyState(), photoBytes: null }))

    await fireEvent.press(screen.getByTestId('settings-backup-restore'))

    const preview = await screen.findByTestId('settings-backup-preview')
    expect(within(preview).getByText(/also has pharmacy records/)).toBeTruthy()
    expect(within(preview).getByText(/1 photo files were already missing/)).toBeTruthy()

    await fireEvent.press(screen.getByTestId('settings-backup-confirm'))
    await waitFor(() => expect(screen.getByTestId('settings-backup-notice').props.children).toContain('also restored its pharmacy records'))
    await waitFor(() => expect(screen.getByTestId('store-probe').props.children).toBe('true:Desktop Clinic:true:data.restore:1'))
  })
})
