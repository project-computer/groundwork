# VetCare Sync Server

Authoritative document sync for VetCare devices. The whole clinic document is
the sync unit, so every collection (patients, visits, pharmacy stock, audit)
travels together and no two devices can silently merge stock quantities.

## Protocol (v1)

- `POST /v1/sync/push` `{ clinicId, deviceId, deviceName?, baseVersion, requestId, document }`
  - `baseVersion` is the last server version the device saw (`0` for first upload).
  - Stale `baseVersion` → `409 version_conflict` with the current version; the
    client must pull and resolve, never auto-merge.
  - Retrying the same `requestId` is idempotent only when it is the same
    device resending the same document: the server scopes the idempotency
    key to `(deviceId, requestId, payload hash)` of the last accepted push.
    Reusing a `requestId` from another device, or for a different document,
    is refused with `409 request_id_conflict` — never silently treated as
    stored. Resend the original push to retry it, or mint a new
    `requestId` for a new document.
  - A revoked device gets `403 device_revoked`.
- `GET /v1/sync/pull?clinicId=…&since=…` → `{ clinicId, version, document, updatedAt }`
  (`document` is null when nothing changed). Without `clinicId` the server
  answers the only clinic it holds, an empty result, or `409 clinic_ambiguous`
  — it never guesses between clinics.
- `GET /v1/sync/devices?clinicId=…` → registered devices.
- `POST /v1/sync/devices` `{ clinicId, deviceId, name? }` → provisions a device
  and returns its token once (administrator only).
- `POST /v1/sync/devices/:deviceId/revoke` `{ clinicId }`.
- `GET /health`.

Every push keeps the previous document in `revisions`, so the server can always
trace who changed what and when. Retention is bounded: `SYNC_REVISION_KEEP`
sets how many revisions are kept per clinic (see below), pruned on each
accepted push.

## Run

SQLite is the embedded default:

```bash
SYNC_DB=./sync.db SYNC_TOKEN=admin-token cargo run
```

The push body is capped (the clinic document is the whole sync unit and grows
monotonically, so the cap must grow with it): `SYNC_MAX_BODY_BYTES` sets it,
defaulting to 64 MiB — far above axum's 2 MiB request default, which an
established clinic's audit log and stock ledger would eventually cross.

Revision retention: `SYNC_REVISION_KEEP` sets how many revisions are kept
per clinic, defaulting to `50`. On each accepted push the server deletes
every revision older than the newest N for that clinic (the current
version is the newest, so it is always kept). `0` disables pruning and
keeps every revision forever — expect storage to grow by roughly one full
document per push in that mode. Pruning is not retroactive beyond pushes:
lowering the value takes effect on the next accepted push for each clinic.

PostgreSQL is the shared deployment store:

```bash
SYNC_DATABASE_URL=postgres://user:password@localhost/vetcare cargo run
```

`SYNC_ADDR` sets the listen address (default `127.0.0.1:8787`).

## Authentication

`SYNC_TOKEN` is the administrator token. When it is unset, the server is open
(local development only). Devices authenticate with their own token instead of
sharing the administrator's:

1. Register the device (the clinic app shows this device's id under
   Settings → Synchronization):

   ```bash
   curl -s -X POST http://127.0.0.1:8787/v1/sync/devices \
     -H 'Authorization: Bearer admin-token' \
     -H 'Content-Type: application/json' \
     -d '{"clinicId":"…","deviceId":"…","name":"Front desk"}'
   # → {"deviceId":"…","name":"Front desk","token":"vt_…"}
   ```

2. Enter the token in the clinic app's sync settings. It is shown once; the
   server stores only its SHA-256 hash.

3. A device token stays inside its clinic: it can push only as its own device,
   pull only its clinic, and manage only that clinic's devices. Revoking a
   device stops its token immediately; registering the device again rotates
   the token.

## Test

```bash
cargo test
# The PostgreSQL store tests skip unless a disposable database is given:
TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/sync_test cargo test
```

Storage is SQLite or PostgreSQL behind the same HTTP contract; the schema is
deliberately small so the two implementations stay interchangeable.
