# 0049: Multi-clinic tenancy and per-device authentication

**Date:** 2026-12-29 · **Status:** active

## Context

ADR-0046 gave VetCare a single Rust API over PostgreSQL plus local-first
clients, but the API is still a single-clinic prototype: no request identifies
a clinic, every caller can read and write every record, media paths trust
client-supplied ids, and the only secret is the database URL. Production
hosting exposes the API to the internet through Cloudflare, so tenancy and
authentication must exist before any clinic data is stored there.

The product has no user accounts or roles. A clinic is operated on shared
machines (front desk, treatment room) and a few companion devices; asking every
staff member to manage a login would add RBAC and account recovery to a launch
scope that does not need them.

## Decision

Make the Clinic the tenant boundary and authenticate devices, not people.

- Every operational row the API stores carries `clinic_id`; `clinics` becomes a
  real table. A request's clinic id comes only from its authenticated device;
  no client-supplied clinic id is accepted.
- Each Clinic has one high-entropy **enrolment token**, created and rotated by
  the operator CLI and never stored in the repo. A device exchanges the
  enrolment token for a **device token** over `POST /v1/devices/enrol`,
  choosing a device name. Enrolment is rate-limited and can be disabled by
  rotating the token.
- A device token is 32 random bytes returned once at enrolment. The server
  stores only its SHA-256 hash, plus clinic id, device id, name, `enrolled_at`,
  `last_seen_at` and `revoked_at`.
- Every `/v1/*` request except health probes and enrolment is authenticated by
  `Authorization: Bearer <device-token>`. Middleware resolves token -> active
  (non-revoked) device -> clinic and rejects anything else with
  `401 UNAUTHORIZED` in the stable JSON error envelope. All reads, writes, sync
  pull cursors, media paths and idempotency keys are filtered by that clinic
  id; ids belonging to another clinic behave as not found.
- A clinic's devices are managed through `GET /v1/devices` and
  `DELETE /v1/devices/{id}` (revoke, effective on the next request).
- Audit and change-log rows record the acting device id; no human user
  attribution is claimed.
- This re-opens the multi-tenancy topic retired as ADR-0019 under the
  device-token model instead of staff accounts and PINs.

## Supersedes

- None. Extends ADR-0046. Re-opens the multi-tenancy topic retired with
  ADR-0019 (and its staff-PIN auth, ADR-0011) without restoring that model.

## Consequences

- The API can serve many clinics from one database; isolation is enforced in
  every query and covered by PostgreSQL integration tests (`tests/tenancy.rs`).
- Staff accounts, roles, per-user attribution and password recovery stay out of
  scope; a shared clinic device is the unit of trust. A lost device is revoked,
  not logged out.
- Adding a device is an online, operator-assisted step; local offline use of
  the clinic app does not depend on auth.
- Rotating an enrolment token does not revoke already enrolled devices;
  revoking each device does.
- Client apps store the device token in platform secure storage and handle
  `401` by returning to the "reconnect device" state.
