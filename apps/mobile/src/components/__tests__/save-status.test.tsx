import { fireEvent, render } from '@testing-library/react-native'
import { SaveStatus } from '../save-status'
import { SAVE_ERROR_STORAGE_FULL } from '../../store/mobile-store'

describe('SaveStatus indicator (R-2)', () => {
  it('is quiet while idle', async () => {
    const { queryByTestId } = await render(<SaveStatus status="idle" />)
    expect(queryByTestId('save-status')).toBeNull()
  })

  it('shows Saving… while a save is pending', async () => {
    const { getByTestId, getByText } = await render(<SaveStatus status="saving" />)
    expect(getByTestId('save-status')).toBeTruthy()
    expect(getByText('Saving…')).toBeTruthy()
  })

  it('shows Saved once the document is durably stored', async () => {
    const { getByText } = await render(<SaveStatus status="saved" />)
    expect(getByText('Saved')).toBeTruthy()
  })

  it('shows a failed save with its error and retries on demand', async () => {
    const onRetry = jest.fn()
    const { getByTestId, getByText } = await render(<SaveStatus status="failed" saveError="disk went away" onRetry={onRetry} />)
    expect(getByText(/Save failed — disk went away/)).toBeTruthy()
    await fireEvent.press(getByTestId('save-retry'))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('explains a low-storage failure (storage.full, R-10) instead of a raw code', async () => {
    const { getByText, queryByTestId } = await render(<SaveStatus status="failed" saveError={SAVE_ERROR_STORAGE_FULL} />)
    expect(getByText(/Not enough storage on this device/)).toBeTruthy()
    expect(queryByTestId('save-retry')).toBeNull()
  })
})
