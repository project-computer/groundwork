# vetcare-api

Rust API for VetCare: Axum + SQLx (PostgreSQL) + S3-compatible object storage.

## Run

```bash
# from the repo root
cargo run -p vetcare-api
```

In development, migrations in `migrations/` run automatically on startup. In
`staging` and `production` they are skipped; run `vetcare-admin migrate` first.

Environment:

| Variable | Default | Purpose |
|---|---|---|
| `APP_ENV` | `development` | `development`, `staging` or `production` |
| `DATABASE_URL` | local Postgres | Required in staging/production |
| `BIND_ADDR` | `127.0.0.1:8787` | HTTP listen address (loopback by default; staging/production Compose sets `0.0.0.0:8787` inside the container) |
| `DB_MAX_CONNECTIONS` | `10` | SQLx pool size |
| `CORS_ALLOWED_ORIGINS` | `http://127.0.0.1:1420`, `http://localhost:1420` | Comma-separated explicit browser origins; never `*`; blank disables cross-origin callers in development and is rejected in staging/production |
| `MAX_BODY_BYTES` | `2097152` | Request body limit (2 MiB) |
| `S3_BUCKET` | `vetcare-media` | Media bucket; required in staging/production |
| `S3_REGION` | `us-east-1` | Bucket region |
| `S3_ENDPOINT` | AWS default | Set for Cloudflare R2 or MinIO |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | provider chain | Required in staging/production |
| `S3_PRESIGN_TTL_SECS` | `900` | Presigned PUT/GET lifetime |

## Operator CLI

```bash
cargo run --bin vetcare-admin -- migrate
cargo run --bin vetcare-admin -- create-clinic "Clinic name"          # prints enrolment token once
cargo run --bin vetcare-admin -- rotate-enrolment-token <clinic-id>   # prints new token once
cargo run --bin vetcare-admin -- list-devices <clinic-id>
cargo run --bin vetcare-admin -- sweep-pending-media [older-than-hours] # default 24
```

Enrolment tokens and device tokens are 32 random bytes rendered as 64 hex
characters. Only their SHA-256 hashes are stored; raw tokens are shown once.
Devices enrol with `POST /v1/devices/enrol`, then send the returned device
token as `Authorization: Bearer <token>`. Revoking a device
(`DELETE /v1/devices/{id}`) takes effect immediately.

## Surface

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/healthz` | public | Liveness (no dependencies) |
| `GET` | `/readyz` | public | Readiness (database round-trip) |
| `GET` | `/health` | public | Legacy liveness alias with a database round-trip |
| `POST` | `/v1/devices/enrol` | public | Exchange an enrolment token for a device token |
| `GET` | `/v1/devices` | device | List the clinic's devices |
| `DELETE` | `/v1/devices/{id}` | device | Revoke a device (idempotent) |
| `GET` / `POST` | `/v1/patients` | device | Search/list and register patients (with owner) |
| `GET` / `POST` | `/v1/visits` | device | List and create visits |
| `POST` | `/v1/sync/push` | device | Idempotent outbox mutations, per-mutation results |
| `GET` | `/v1/sync/pull?since=` | device | Everything changed after the sequence cursor |
| `POST` | `/v1/visits/{id}/finalize` | device | Draft -> Finalized (locks the visit) |
| `POST` | `/v1/visits/{id}/amendments` | device | Append-only post-finalization amendment |
| `POST` | `/v1/media/presign` | device | Pending attachment row + presigned PUT URL |
| `POST` | `/v1/media/confirm` | device | HEAD-verify the upload and record its size |
| `GET` | `/v1/media/{id}/url` | device | Short-lived presigned GET URL for an uploaded attachment |

All clinical data and queries are scoped to the clinic of the calling device;
another clinic's ids behave as not found. Enrolment and failed auth attempts
are rate-limited per client IP.

TypeScript bindings are generated from the Rust types by `ts-rs`:
`cargo test -p vetcare-api` writes them to `packages/api-client/src/generated/`.

## Tests

```bash
# Unit tests
cargo test -p vetcare-api

# Including PostgreSQL integration tests (never uses DATABASE_URL)
TEST_DATABASE_URL=postgres://vetcare:vetcare@127.0.0.1:55432/vetcare_test \
  cargo test -p vetcare-api --test tenancy
```

`apps/api/tests/tenancy.rs` skips and passes when `TEST_DATABASE_URL` is unset.

## Container deployment

The repo `Dockerfile` builds the API and `vetcare-admin` into one non-root
image (`rust:1.101.0-bookworm` build, Debian slim runtime); `deploy/backup/Dockerfile`
packages the encrypted backup/restore tools.
`deploy/compose.yaml` and `deploy/env/*/*.env.example` are the staging and
production Compose definitions. See
[`docs/DEPLOYMENT.md`](../../docs/DEPLOYMENT.md) for the full runbook:
Cloudflare Tunnel/DNS, R2 buckets, explicit `vetcare-admin migrate` step,
scheduled encrypted backups and restore procedure.

## Errors

Every error response uses the same JSON envelope:

```json
{ "code": "VALIDATION", "message": "invalid request: ..." }
```

This includes malformed or invalid JSON, query and path parameters
(`PARSE`, `UNSUPPORTED_MEDIA_TYPE`, `PAYLOAD_TOO_LARGE`, `VALIDATION`),
authentication and tenancy (`UNAUTHORIZED`, `FORBIDDEN`, `RATE_LIMITED`,
`NOT_FOUND`), conflicts (`VISIT_LOCKED`, `CONFLICT`), and unknown routes or
methods (`NOT_FOUND`, `METHOD_NOT_ALLOWED`). Unexpected database, storage and
internal failures are logged with their details server-side and return a
stable message with `DATABASE`, `STORAGE` or `INTERNAL`.

## Security

- **Device bearer auth, no user accounts yet.** Every `/v1` route except
  `/v1/devices/enrol` requires a clinic-scoped device token; tokens are stored
  as SHA-256 hashes and revocation takes effect immediately. The API listens on
  `127.0.0.1` by default; staging/production Compose binds `0.0.0.0:8787`
  inside the container and is only reachable through Cloudflare Tunnel.
  Per-user RBAC is still out of scope (ADR-0049).
- Every response carries `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=()`,
  `Strict-Transport-Security` and `Cache-Control: no-store` (via
  `groundwork-api-common`), plus `x-request-id` traces.
- Requests are cut off after 30 seconds; request bodies are capped at
  `MAX_BODY_BYTES` (2 MiB default) via Axum's `DefaultBodyLimit`.
- `POST /v1/media/presign` accepts only an explicit MIME allowlist
  (`image/webp`, `image/jpeg`, `image/png`, `image/gif`, `audio/m4a`,
  `audio/mp4`, `audio/x-m4a`, `audio/wav`, `audio/x-wav`, `audio/webm`,
  `application/pdf`, `text/plain`); scriptable types such as `image/svg+xml`
  and parameterised/unknown types are refused.
- Audit the dependency tree with `pnpm audit` and `cargo audit`; CI runs both
  plus Semgrep.
