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
| `BIND_ADDR` | `127.0.0.1:8787` | HTTP listen address (loopback by default — no auth yet) |
| `DB_MAX_CONNECTIONS` | `10` | SQLx pool size |
| `CORS_ALLOWED_ORIGINS` | `http://127.0.0.1:1420`, `http://localhost:1420` | Comma-separated browser origins allowed to call the API; blank allows no cross-origin caller |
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

## Security

- **No authentication yet.** The API listens on `127.0.0.1` by default and
  only answers browser calls from `CORS_ALLOWED_ORIGINS`; do not bind it to a
  public interface until authentication and authorization are added.
- Every response carries `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and
  `Cache-Control: no-store` (via `groundwork-api-common`).
- Requests are cut off after 30 seconds; JSON bodies are capped at Axum's
  2 MiB default.
- `POST /v1/media/presign` accepts only the image and audio MIME types the
  clients upload (`image/webp`, `image/jpeg`, `image/png`, `audio/m4a`,
  `audio/mp4`, `audio/x-m4a`, `audio/wav`, `audio/x-wav`, `audio/webm`);
  scriptable types such as `image/svg+xml` are refused.
- Audit the dependency tree with `pnpm audit` and `cargo audit`.
