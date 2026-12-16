import { fireEvent, render, waitFor } from '@testing-library/react-native'
import { Text } from 'react-native'
import { createEmptyClinicState, MAX_DOCUMENT_BYTES, type Attachment, type ClinicState, type PhotoStorePort } from '@groundwork/clinic-core'
import { activateLocale } from '../../../lib/i18n'
import { createMemoryPersistence, createMemoryPhotoStore, createMemoryTokenStore, memoryFingerprintPort, memoryReducerPorts } from '../../../platform/memory'
import { MobileStoreProvider, useMobileStore, type MobileStoreDeps, type PhotoCandidate, type PhotoSourcePort, type PhotoSourceResult } from '../../../store/mobile-store'
import { PatientPhotos } from '../patient-photos'

// Fake source stands in for the device-only Expo adapter.

const seededState = (attachments: Attachment[] = []): ClinicState => ({
  ...createEmptyClinicState(() => 'clinic-1'),
  clinic: { id: 'clinic-1', name: 'Baan Sathorn Animal Clinic', timezone: 'Asia/Bangkok', currency: 'THB', setupComplete: true },
  patients: [
    { id: 'p1', ownerId: 'o1', mrn: 'PT-2026-0001', name: 'Milo', species: 'Dog', breed: '', sex: 'Male', birthDate: '2024-01-01', allergies: [], medicalAlerts: [], version: 1 },
  ],
  attachments,
})

const candidate = (overrides: Partial<PhotoCandidate> = {}): PhotoCandidate => ({
  uri: 'file:///tmp/photo.jpg',
  bytes: new Uint8Array([1, 2, 3]),
  mime: 'image/jpeg',
  width: 1600,
  height: 1200,
  ...overrides,
})

const captured = (value: PhotoCandidate): PhotoSourceResult => ({ status: 'captured', candidate: value })

interface Harness {
  counts: { put: number; delete: number }
  inner: PhotoStorePort
  setCapture: (result: PhotoSourceResult) => void
  setPick: (result: PhotoSourceResult) => void
}

const Probe = () => {
  const { hydrated, store } = useMobileStore()
  const first = store.data.attachments[0]
  return (
    <>
      <Text testID="probe-hydrated">{String(hydrated)}</Text>
      <Text testID="probe-attachments">{String(store.data.attachments.length)}</Text>
      <Text testID="probe-first-key">{first?.storageKey ?? ''}</Text>
      <Text testID="probe-first-hash">{first?.contentHash ?? ''}</Text>
    </>
  )
}

const renderGallery = async (initial: ClinicState, seedStore?: PhotoStorePort) => {
  const inner = seedStore ?? createMemoryPhotoStore()
  const counts = { put: 0, delete: 0 }
  const photoStore: PhotoStorePort = {
    putPhoto: async (bytes, mime) => {
      counts.put += 1
      return inner.putPhoto(bytes, mime)
    },
    loadPhoto: (key) => inner.loadPhoto(key),
    deletePhoto: async (key) => {
      counts.delete += 1
      return inner.deletePhoto(key)
    },
  }
  let captureResult: PhotoSourceResult = captured(candidate())
  let pickResult: PhotoSourceResult = captured(candidate())
  const photoSource: PhotoSourcePort = {
    capturePhoto: async () => captureResult,
    pickPhoto: async () => pickResult,
  }
  const deps: MobileStoreDeps = {
    persistence: createMemoryPersistence<ClinicState>(initial),
    transport: {
      pullDocument: async () => ({ ok: false, reason: 'network' }),
      pushDocument: async () => ({ ok: false, reason: 'network' }),
    },
    tokenStore: createMemoryTokenStore(),
    reducerPorts: memoryReducerPorts,
    reachability: { isOnline: () => false },
    photoStore,
    photoSource,
    fingerprint: memoryFingerprintPort,
  }
  const harness: Harness = {
    counts,
    inner,
    setCapture: (result) => {
      captureResult = result
    },
    setPick: (result) => {
      pickResult = result
    },
  }
  const screen = await render(
    <MobileStoreProvider deps={deps}>
      <Probe />
      <PatientPhotos patientId="p1" />
    </MobileStoreProvider>,
  )
  await waitFor(() => expect(screen.getByTestId('probe-hydrated').props.children).toBe('true'))
  return { screen, harness }
}

describe('PatientPhotos gallery (issue #112)', () => {
  afterEach(() => {
    activateLocale('en')
  })

  it('renders the On-this-device label, empty state and both add actions', async () => {
    const { screen } = await renderGallery(seededState())
    expect(screen.getByTestId('photo-device-label').props.children).toBe('On this device')
    expect(screen.getByText('Photos stay on this device. They are not uploaded or synced.')).toBeTruthy()
    expect(screen.getByText('No photos yet')).toBeTruthy()
    expect(screen.getByTestId('photo-capture').props.accessibilityState).toMatchObject({ disabled: false })
    expect(screen.getByTestId('photo-pick').props.accessibilityState).toMatchObject({ disabled: false })
    expect(screen.getByTestId('probe-attachments').props.children).toBe('0')
  })

  it('picking a photo stores the bytes, hashes them and lists the tile offline', async () => {
    const { screen, harness } = await renderGallery(seededState())
    const bytes = new Uint8Array([4, 5, 6])
    harness.setPick(captured(candidate({ bytes })))
    await fireEvent.press(screen.getByTestId('photo-pick'))
    await waitFor(() => expect(screen.getByTestId('probe-attachments').props.children).toBe('1'))
    expect(harness.counts.put).toBe(1)
    expect(screen.queryByText('No photos yet')).toBeNull()
    expect(screen.getAllByTestId(/photo-tile-/)).toHaveLength(1)
    const key = String(screen.getByTestId('probe-first-key').props.children)
    const hash = String(screen.getByTestId('probe-first-hash').props.children)
    expect(hash).toBe(await memoryFingerprintPort.sha256Hex(bytes))
    expect(await harness.inner.loadPhoto(key)).toEqual(bytes)
  })

  it('capturing a photo stores and lists it the same way', async () => {
    const { screen, harness } = await renderGallery(seededState())
    harness.setCapture(captured(candidate({ bytes: new Uint8Array([7, 7]) })))
    await fireEvent.press(screen.getByTestId('photo-capture'))
    await waitFor(() => expect(screen.getByTestId('probe-attachments').props.children).toBe('1'))
    expect(harness.counts.put).toBe(1)
    expect(screen.queryByTestId('photo-error')).toBeNull()
  })

  it('refuses the same photo twice with the duplicate message and writes nothing new', async () => {
    const { screen, harness } = await renderGallery(seededState())
    const bytes = new Uint8Array([1, 1, 1])
    harness.setPick(captured(candidate({ bytes })))
    await fireEvent.press(screen.getByTestId('photo-pick'))
    await waitFor(() => expect(screen.getByTestId('probe-attachments').props.children).toBe('1'))
    await fireEvent.press(screen.getByTestId('photo-pick'))
    await waitFor(() => expect(screen.getByTestId('photo-error').props.children).toBe('This exact photo is already attached to this patient.'))
    expect(harness.counts.put).toBe(1)
    expect(screen.getByTestId('probe-attachments').props.children).toBe('1')
    expect(screen.getAllByTestId(/photo-tile-/)).toHaveLength(1)
  })

  it('refuses an oversized photo and writes nothing', async () => {
    const { screen, harness } = await renderGallery(seededState())
    harness.setPick(captured(candidate({ bytes: new Uint8Array(MAX_DOCUMENT_BYTES + 1) })))
    await fireEvent.press(screen.getByTestId('photo-pick'))
    await waitFor(() => expect(screen.getByTestId('photo-error').props.children).toBe('File is larger than 5 MB — compress it or attach a photo instead.'))
    expect(harness.counts.put).toBe(0)
    expect(screen.getByTestId('probe-attachments').props.children).toBe('0')
    expect(screen.queryByTestId(/photo-tile-/)).toBeNull()
  })

  it('refuses an invalid (non-image) file and writes nothing', async () => {
    const { screen, harness } = await renderGallery(seededState())
    harness.setPick(captured(candidate({ mime: 'application/pdf' })))
    await fireEvent.press(screen.getByTestId('photo-pick'))
    await waitFor(() => expect(screen.getByTestId('photo-error').props.children).toBe('That file is not a supported photo.'))
    expect(harness.counts.put).toBe(0)
    expect(screen.getByTestId('probe-attachments').props.children).toBe('0')
  })

  it('camera permission denied explains itself and picking still works (degrades)', async () => {
    const { screen, harness } = await renderGallery(seededState())
    harness.setCapture({ status: 'denied', source: 'camera' })
    await fireEvent.press(screen.getByTestId('photo-capture'))
    await waitFor(() =>
      expect(screen.getByTestId('photo-error').props.children).toBe(
        'Camera permission denied. Allow camera access in Settings, or choose a photo from your library instead.',
      ),
    )
    expect(harness.counts.put).toBe(0)
    harness.setPick(captured(candidate({ bytes: new Uint8Array([2, 2]) })))
    await fireEvent.press(screen.getByTestId('photo-pick'))
    await waitFor(() => expect(screen.getByTestId('probe-attachments').props.children).toBe('1'))
    expect(screen.queryByTestId('photo-error')).toBeNull()
  })

  it('library permission denied explains itself', async () => {
    const { screen, harness } = await renderGallery(seededState())
    harness.setPick({ status: 'denied', source: 'library' })
    await fireEvent.press(screen.getByTestId('photo-pick'))
    await waitFor(() =>
      expect(screen.getByTestId('photo-error').props.children).toBe('Photo library permission denied. Allow photo access in Settings to attach a photo.'),
    )
    expect(harness.counts.put).toBe(0)
  })

  it('a cancelled picker is silent: no error, no write', async () => {
    const { screen, harness } = await renderGallery(seededState())
    harness.setPick({ status: 'cancelled' })
    await fireEvent.press(screen.getByTestId('photo-pick'))
    await waitFor(() => expect(screen.queryByTestId('photo-busy')).toBeNull())
    expect(screen.queryByTestId('photo-error')).toBeNull()
    expect(harness.counts.put).toBe(0)
  })

  it('opens the viewer and removes the photo (row + bytes) after confirm', async () => {
    const inner = createMemoryPhotoStore()
    const bytes = new Uint8Array([3, 1, 4])
    const stored = await inner.putPhoto(bytes, 'image/jpeg')
    const existing: Attachment = {
      id: 'att-seed',
      patientId: 'p1',
      kind: 'photo',
      caption: '',
      mime: 'image/jpeg',
      bytes: stored.size,
      storage: 'local-file',
      storageKey: stored.storageKey,
      contentHash: stored.contentHash,
      createdAt: '2026-12-16T00:00:00Z',
    }
    const { screen, harness } = await renderGallery(seededState([existing]), inner)
    await fireEvent.press(screen.getByTestId('photo-tile-att-seed'))
    expect(screen.getByTestId('photo-viewer-meta').props.children.join('')).toContain('On this device')
    await fireEvent.press(screen.getByTestId('photo-remove'))
    expect(screen.getByText('Remove this photo from this device? This cannot be undone.')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('photo-remove-confirm'))
    await waitFor(() => expect(screen.getByTestId('probe-attachments').props.children).toBe('0'))
    expect(screen.queryByTestId('photo-tile-att-seed')).toBeNull()
    expect(harness.counts.delete).toBe(1)
    expect(await harness.inner.loadPhoto(stored.storageKey)).toBeNull()
  })

  it('renders the gallery labels in Thai', async () => {
    activateLocale('th')
    const { screen } = await renderGallery(seededState())
    expect(screen.getByTestId('photo-device-label').props.children).toBe('บนอุปกรณ์นี้')
    expect(screen.getByText('ถ่ายรูป')).toBeTruthy()
    expect(screen.getByText('ยังไม่มีรูปภาพ')).toBeTruthy()
  })
})
