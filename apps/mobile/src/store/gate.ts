/** First-run gate decision (ADR-0046, amending ADR-0040): pure, so the
 * routing rule is unit-testable without a router runtime. Onboarding
 * comes first — the app is fully usable offline with no server — and
 * sync enrollment is optional afterwards (Settings), never a wall in
 * front of local use. */
export type GateRoute = 'loading' | 'onboarding' | 'app'

export const gateRoute = (hydrated: boolean, clinicName: string): GateRoute => {
  if (!hydrated) return 'loading'
  return clinicName.trim() ? 'app' : 'onboarding'
}
