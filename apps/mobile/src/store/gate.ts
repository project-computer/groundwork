export type GateRoute = 'loading' | 'onboarding' | 'app'

export const gateRoute = (hydrated: boolean, clinicName: string): GateRoute => {
  if (!hydrated) return 'loading'
  return clinicName.trim() ? 'app' : 'onboarding'
}
