// Patient search lives in @groundwork/clinic-core (lib/patient-search) so
// mobile and desktop share one predicate (Phase 2, ADR-0046). Re-exported
// here so feature-local imports keep working unchanged.
export { searchPatients } from '@groundwork/clinic-core/lib/patient-search'
export type { PatientSearchResult } from '@groundwork/clinic-core/lib/patient-search'
