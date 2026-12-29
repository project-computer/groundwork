# vetcare-api

Rust API for VetCare: Axum + SQLx (PostgreSQL) + S3-compatible object storage.

## Run

```bash
# from the repo root
cargo run -p vetcare-api
```

Environment (all optional, sensible local defaults):

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgres://vetcare:vetcare@localhost:5432/vetcare` | PostgreSQL connection |
| `BIND_ADDR` | `0.0.0.0:8787` | HTTP listen address |
| `DB_MAX_CONNECTIONS` | `10` | SQLx pool size |
| `S3_BUCKET` | `vetcare-media` | Media bucket |
| `S3_REGION` | `us-east-1` | Bucket region |
| `S3_ENDPOINT` | AWS default | Set for Cloudflare R2 or MinIO |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | provider chain | Explicit credentials |
| `S3_PRESIGN_TTL_SECS` | `900` | Presigned PUT lifetime |

Migrations in `migrations/` run automatically on startup.

## Surface

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Liveness + database round-trip |
| `POST` | `/v1/sync/push` | Idempotent outbox mutations, per-mutation results |
| `GET` | `/v1/sync/pull?since=` | Everything changed after the cursor |
| `POST` | `/v1/visits/{id}/finalize` | Draft -> Finalized |
| `POST` | `/v1/visits/{id}/amendments` | Append-only post-finalization amendment |
| `POST` | `/v1/media/presign` | Pending attachment row + presigned PUT URL |
| `POST` | `/v1/media/confirm` | Mark the upload as visible |

TypeScript bindings are generated from the Rust types by `ts-rs`:
`cargo test -p vetcare-api` writes them to `packages/api-client/src/generated/`.

## Errors

Every error response uses the same JSON envelope:

```json
{ "code": "VALIDATION", "message": "invalid request: ..." }
```

This includes malformed or invalid JSON, query and path parameters
(`PARSE`, `UNSUPPORTED_MEDIA_TYPE`, `PAYLOAD_TOO_LARGE`, `VALIDATION`),
conflicts (`VISIT_LOCKED`, `CONFLICT`), and unknown routes or methods
(`NOT_FOUND`, `METHOD_NOT_ALLOWED`). Unexpected database, storage and internal
failures are logged with their details server-side and return a stable message
with `DATABASE`, `STORAGE` or `INTERNAL`.
