# Security

Threat model, controls and the security review performed on 2026-12-29. The
deployment topology and secret handling are in
[`DEPLOYMENT.md`](DEPLOYMENT.md); decisions are in ADR-0049 (tenancy/device
auth) and ADR-0050 (cloud topology).

## Scope and trust boundaries

- Every tenant is a **clinic**. A device token belongs to exactly one clinic
  and one enrolled device; there are no user accounts or RBAC by design.
- Clinical data lives in PostgreSQL; attachment bytes live in private R2
  buckets and are reached only through short-lived presigned URLs.
- The API has **no public inbound port**: Cloudflare Tunnel terminates TLS and
  forwards to the private Compose network. PostgreSQL is never published.
- Local-first clients (browser PWA, Expo app) hold their own local copy; a
  stolen device token grants that clinic's clinical data until the device is
  revoked. Revocation is a single `DELETE /v1/devices/{id}` call.

## Controls

### Authentication and tenancy

- Enrolment exchanges a high-entropy clinic enrolment token (32 random bytes,
  hashed SHA-256 at rest) for a device token (32 random bytes, hashed SHA-256
  at rest). The raw enrolment token is shown once by the admin CLI; device
  tokens are never stored in plaintext by the API.
- Every query is scoped by `clinic_id` from the authenticated device; another
  clinic's ids behave as not found (no existence oracle).
- Enrolment is rate-limited per client address and failed authentication is
  rate-limited separately. The key is the transport peer; edge headers
  (`CF-Connecting-IP`, then the first `X-Forwarded-For` address) are honoured
  only when `TRUST_PROXY_HEADERS=true` **and** the peer is loopback or private
  (the cloudflared container), so a caller cannot pick its own bucket. Limiter
  memory is bounded and new keys evict only the oldest window, never the whole
  map.
- Revoked devices get `401`, indistinguishable from an invalid token; the
  clients clear the session and return to the enrolment/reconnect flow.
- Sync deduplication (`processed_mutations`), change-log cursors, and every
  write are clinic-scoped and written in the same transaction as the change.

### API hardening

- Production/staging config refuses dev defaults, requires an explicit CORS
  origin allowlist (wildcards and malformed origins rejected), and requires
  database/R2 credentials from the environment.
- Request body limit is configured (`MAX_BODY_BYTES`, default 2 MiB), and one
  push batch is capped at 200 mutations.
- Input validation bounds identifiers (non-nil UUIDs), text lengths, list
  sizes, diagnoses, vitals, weights, MIME types (explicit allowlist), captions,
  categories and content hashes (64 hex chars). LIKE wildcards in patient
  search are escaped.
- Media presign/confirm verify the patient/visit belong to the clinic, keep
  pending objects invisible until `confirm` HEADs the object and records its
  verified size (1 byte–100 MiB), and return presigned GET URLs only for
  uploaded attachments in the caller's clinic.
- Responses send `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a restrictive
  `Permissions-Policy` and HSTS. Errors hide database/storage internals behind
  stable codes.
- Structured request logs include request id, method and path only (no query
  strings, bodies, tokens or secrets).

### Web and mobile clients

- Both clients enforce HTTPS for enrolment (plain HTTP is allowed only for
  loopback/Android emulator during development) and refuse URLs with embedded
  credentials.
- Mobile stores its device token in the OS keychain/keystore through
  `expo-secure-store`; it is never written to the SQLite media queue.
- Web keeps its device token in browser storage (the PWA has no server-side
  session). This is mitigated by a strict CSP and security headers in
  `apps/web/public/_headers`, which block third-party scripts and framing; XSS
  remains the residual risk for any browser-stored credential.
- The web build has no `dangerouslySetInnerHTML`, `innerHTML` writes or
  `eval`/`new Function` (enforced by Semgrep).
- Finalized visits are locked client-side and server-side; corrections are
  append-only amendments and amendment/visit validation bounds text length.

### Infrastructure and backups

- Compose runs the API as non-root uid 10001 with `read_only`, `cap_drop: ALL`
  and `no-new-privileges`; one-shot migrate/admin/backup services are also
  read-only, capability-dropped and no-new-privileges. No host port is
  published for API or PostgreSQL.
- Secrets live only in root-readable `deploy/env/<env>/*.env` files on the VPS
  and are excluded from Docker build contexts.
- Backups are encrypted client-side with `age` (the VPS holds only the public
  recipient key), uploaded to a per-environment R2 bucket, and retention-pruned.
  Restore takes a plain backup object name or local file and rejects path
  traversal/option-like R2 object names.

## Dependency and code scanning

CI (`.github/workflows/ci.yml`) and local scripts run:

- `pnpm audit --prod --audit-level high` (production dependencies)
- `cargo audit` (RustSec advisories)
- Semgrep (`semgrep.yml` custom rules; `p/secrets` registry ruleset also
  available locally)

Local scan results on 2026-12-29:

- `semgrep scan --config semgrep.yml --error` (including untracked files):
  0 findings across 391 targets; `semgrep scan --config p/secrets`: 0 findings.
- `pnpm audit --prod --audit-level high`: 0 known vulnerabilities.
- `cargo audit`: 0 vulnerabilities; one allowed unmaintained warning for
  `chrono 0.4.46` (RUSTSEC-2026-0543, no fixed upgrade available; pulled in by
  `sqlx` and `ts-rs` and used for date handling). Track for replacement when
  SQLx/ts-rs move off chrono or upstream publishes a maintained fork.

Review (2026-12-29) findings fixed:

- pnpm 12.6.0 had a critical global-store path traversal advisory; pinned and
  upgraded to pnpm 12.31.0 in `packageManager` and CI.
- `node-forge` (<1.6.0) and `minimatch` (10.2.6) transitive advisories from
  Expo's tooling were cleared with workspace overrides to `node-forge@1.6.0`
  and `minimatch@11.0.30`; `pnpm audit --prod` is now clean.
- Hardened API validation, security headers, rate-limit memory bound, media
  metadata/MIME allowlist, push batch limit, search escaping, tools container
  hardening, backup object name validation, and client HTTPS-only enrolment.

Follow-up hardening (2026-12-30):

- `hotel-api` refuses a non-loopback `BIND_ADDR` unless `ALLOW_PUBLIC_BIND=1`
  is set explicitly (it still has no authentication; only run it behind an
  authenticated proxy).
- VetCare rate limits key on the transport peer instead of trusting arbitrary
  client headers, and limiter eviction no longer clears other clients.
- `alerts_text` on `POST /v1/patients` is length-bounded like other fields.
- The web backup reader rejects oversized archives/expanded sizes before
  unzipping; CSP `frame-src` is `'none'` and `object-src` is limited to
  `'self' blob:`.
- CI: Semgrep image pinned by digest, Node pinned to 26.15.1, `cargo audit`
  added to the hotel API job, API-common tests/clippy run, and shared config
  inputs trigger affected JS jobs.

## Residual risks and follow-ups

- **Browser token storage:** moving the web device token to an httpOnly,
  SameSite cookie would require a server session/BFF layer; not present in the
  current static PWA architecture. Keep the CSP in `_headers` when deploying
  to Cloudflare Pages.
- **Rate limiting is in-memory per API container.** That matches the
  single-container-per-environment design; if the API is ever scaled out, move
  counters to PostgreSQL/Redis.
- **No RBAC by design:** any enrolled device in a clinic can read/write that
  clinic's clinical core and revoke another device. The enrolment token must be
  distributed only to trusted staff devices.
- **Server audit/change logs grow indefinitely** in this release; add a
  retention/pruning job before long-term production use.
- **`hotel-api` has no authentication or RBAC yet.** It defaults to loopback
  and refuses a non-loopback bind unless `ALLOW_PUBLIC_BIND=1` is set
  explicitly; only expose it behind an authenticated proxy (for example
  Cloudflare Access) until device auth lands.
- **Presigned uploads are bound to key and content type, not length or
  checksum.** `confirm` rejects objects outside 1-100 MiB, but an enrolled
  device could still upload an oversized object within the URL TTL (storage
  cost abuse). Track declared sizes/checksums in a follow-up.
- **Operator checklist:** restrict R2 CORS to the exact web origin, keep
  `deploy/env` at `chmod 600`, rotate the age identity offline, and verify
  backups with the restore drill in `docs/GO-LIVE.md`.
