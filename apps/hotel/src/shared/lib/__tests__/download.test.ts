import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadBlob } from '../download'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.querySelectorAll('a').forEach((anchor) => anchor.remove())
})

describe('downloadBlob', () => {
  it('clicks a temporary anchor and revokes the object URL on the next task', () => {
    vi.useFakeTimers()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.getAttribute('href')).toBe('blob:test')
      expect(this.download).toBe('hotel-export.json')
      expect(document.body.contains(this)).toBe(true)
    })
    const blob = new Blob(['{}'], { type: 'application/json' })

    expect(downloadBlob('hotel-export.json', blob)).toBe('hotel-export.json')
    expect(create).toHaveBeenCalledWith(blob)
    expect(click).toHaveBeenCalledTimes(1)
    expect(document.querySelector('a')).toBeNull()
    expect(revoke).not.toHaveBeenCalled()

    vi.runAllTimers()
    expect(revoke).toHaveBeenCalledWith('blob:test')
  })
})
