/** Enrollment gate decision (ADR-0040): pure, so the routing rule is
 * unit-testable without a router runtime. Copy throughout the app says
 * “this device” — enrollment provisions a device, it is not a user login. */
export type GateRoute = 'loading' | 'enroll' | 'app'

export const gateRoute = (hydrated: boolean, enrolled: boolean): GateRoute => {
  if (!hydrated) return 'loading'
  return enrolled ? 'app' : 'enroll'
}
