import { gateRoute } from '../gate'

describe('first-run gate (ADR-0046)', () => {
  it('waits for hydration whatever the clinic name', () => {
    expect(gateRoute(false, '')).toBe('loading')
    expect(gateRoute(false, 'Baan Sathorn Animal Clinic')).toBe('loading')
  })

  it('sends a nameless clinic to onboarding, a named one to the app', () => {
    expect(gateRoute(true, '')).toBe('onboarding')
    expect(gateRoute(true, '   ')).toBe('onboarding')
    expect(gateRoute(true, 'Baan Sathorn Animal Clinic')).toBe('app')
  })
})
