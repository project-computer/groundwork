import { gateRoute } from '../gate'

describe('enrollment gate (ADR-0040)', () => {
  it('waits for hydration', () => {
    expect(gateRoute(false, false)).toBe('loading')
    expect(gateRoute(false, true)).toBe('loading')
  })

  it('sends unenrolled devices to enrollment, enrolled to the app', () => {
    expect(gateRoute(true, false)).toBe('enroll')
    expect(gateRoute(true, true)).toBe('app')
  })
})
