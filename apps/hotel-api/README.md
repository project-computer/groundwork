# groundwork-hotel-api

Rust API for the hotel back office: Axum + SQLx (PostgreSQL). It owns room
types, rooms, guests, bookings (with check-in / check-out) and the hotel
profile. The matching UI is [`apps/hotel`](../hotel).

## Run

```bash
# from the repo root
docker compose -f apps/hotel-api/compose.yml up -d   # local PostgreSQL 18 (user/pass/db: hotel)
cargo run -p groundwork-hotel-api                    # API on :8788, runs migrations
```

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgres://hotel:hotel@localhost:5432/hotel` | PostgreSQL connection |
| `BIND_ADDR` | `127.0.0.1:8788` | HTTP listen address; a non-loopback value is refused unless `ALLOW_PUBLIC_BIND=1` (no auth yet) |
| `ALLOW_PUBLIC_BIND` | unset | Explicit opt-in (`1`/`true`) for a non-loopback `BIND_ADDR`; only behind an authenticated proxy |
| `DB_MAX_CONNECTIONS` | `10` | SQLx pool size |
| `CORS_ALLOWED_ORIGINS` | `http://127.0.0.1:1421`, `http://localhost:1421` | Comma-separated browser origins allowed to call the API; blank allows no cross-origin caller |

Migrations in `migrations/` run automatically on startup and are append-only:
change the schema with a new numbered file, never edit an applied one.

### Windows toolchain note

The crate builds on any stable toolchain. On this machine MSVC Build Tools
were installed without the Windows SDK, so builds use the GNU toolchain with
the mingw `gcc` as linker (the toolchain's bundled linker produced crashing
test binaries):

```powershell
$env:CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER = 'gcc'
cargo +1.101.0-x86_64-pc-windows-gnu test -p groundwork-hotel-api
```

## Surface

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Liveness + database round-trip |
| `GET` / `PUT` | `/v1/settings` | Hotel profile: name, contact, currency, check-in/out times |
| `GET` / `POST` | `/v1/room-types` | List (`?include_archived=true`) / create a room type |
| `GET` / `PUT` | `/v1/room-types/{id}` | Read / update a room type |
| `POST` | `/v1/room-types/{id}/archive` · `/restore` | Retire / bring back a room type |
| `GET` / `POST` | `/v1/rooms` | Room board (`?status=&floor=&room_type_id=&include_archived=`) / create a room |
| `GET` | `/v1/rooms/available?check_in=&check_out=&exclude_booking=` | Rooms free for `[check_in, check_out)` |
| `GET` / `PUT` | `/v1/rooms/{id}` | Read / update a room |
| `POST` | `/v1/rooms/{id}/status` | Set `available` · `cleaning` · `out_of_order` |
| `POST` | `/v1/rooms/{id}/archive` · `/restore` | Retire / bring back a room |
| `GET` / `POST` | `/v1/guests` | List (`?query=`) / create a guest |
| `GET` / `PUT` | `/v1/guests/{id}` | Read / update a guest |
| `GET` / `POST` | `/v1/bookings` | List (`?status=&room_id=&guest_id=&from=&to=`) / create a booking |
| `GET` / `PUT` | `/v1/bookings/{id}` | Read / edit a reserved booking |
| `POST` | `/v1/bookings/{id}/check-in` · `/check-out` · `/cancel` · `/no-show` | Booking lifecycle actions |
| `GET` | `/v1/export` | One JSON file with every hotel record |

## Rules the API enforces

- **Room status.** `available`, `occupied`, `cleaning`, `out_of_order`.
  `occupied` is owned by the booking lifecycle: check-in sets it, check-out
  clears it. `POST /v1/rooms/{id}/status` refuses `occupied` with
  `INVALID_TRANSITION`, and refuses any change while the room is occupied.
- **Booking lifecycle.** `reserved → checked_in → checked_out`, with
  `cancelled` / `no_show` exits from `reserved` only. Only a `reserved`
  booking may be edited.
- **Check-in** needs a `reserved` booking and an `available` room; the booking
  becomes `checked_in` and the room `occupied` in one transaction.
- **Check-out** needs a `checked_in` booking; the booking becomes
  `checked_out` and the room moves to `cleaning` (an `out_of_order` room stays
  out of order).
- **No double booking.** An overlapping `reserved` or `checked_in` stay on
  the same room is refused with `ROOM_UNAVAILABLE`; the room row is locked
  `FOR UPDATE` while checking. Back-to-back stays (check-out day = next
  check-in day) are allowed. A partial unique index allows at most one
  `checked_in` booking per room.
- **Stay sanity.** `check_out_date > check_in_date`; party size must be at
  least one and no more than the room type's capacity; rates are never
  negative.
- **Archiving** is the only delete. A room cannot be archived while occupied
  or while it has active (`reserved` / `checked_in`) bookings; a room type
  cannot be archived while it has active rooms. Names and room numbers are
  unique among active records.
- **Money** is integer minor units (satang for THB); every supported currency
  has two decimals.
- **Idempotent creates.** `POST /v1/room-types`, `/v1/rooms`, `/v1/guests` and
  `/v1/bookings` accept an optional client-generated `id`; retrying with the
  same id returns the record it created.
- **One hotel per database.** Settings are a seeded singleton row. There is
  no authentication or role model yet.

## Security

- **No authentication yet.** The API listens on `127.0.0.1` by default and
  only answers browser calls from `CORS_ALLOWED_ORIGINS`; a non-loopback
  `BIND_ADDR` is refused at startup unless `ALLOW_PUBLIC_BIND=1` is set
  explicitly. Do not set it until authentication and authorization are added
  and an authenticated proxy (for example Cloudflare Access) sits in front.
- Every response carries `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and
  `Cache-Control: no-store` (via `groundwork-api-common`).
- Requests are cut off after 30 seconds; JSON bodies are capped at Axum's
  2 MiB default.
- The local `compose.yml` database binds PostgreSQL to `127.0.0.1` and uses
  throwaway development credentials.
- Audit the dependency tree with `pnpm audit` and `cargo audit`.

## Errors

Every error response uses the same JSON envelope as `vetcare-api`:

```json
{ "code": "ROOM_UNAVAILABLE", "message": "room unavailable: room 101 already has a booking for these dates" }
```

| Code | HTTP | When |
|---|---|---|
| `VALIDATION` | 422 | Missing/invalid field, over capacity, guest without contact, bad dates |
| `DUPLICATE` | 409 | Active room number or room type name already exists |
| `ROOM_UNAVAILABLE` | 409 | Overlapping booking on the room |
| `INVALID_TRANSITION` | 409 | Action not allowed from the current status (e.g. check-in twice, manual `occupied`) |
| `CONFLICT` | 409 | Archive refused, editing an archived room, booking an out-of-order room |
| `NOT_FOUND` | 404 | Unknown id or route |
| `PARSE` / `UNSUPPORTED_MEDIA_TYPE` / `PAYLOAD_TOO_LARGE` | 400 / 415 / 413 | Malformed request |
| `DATABASE` / `INTERNAL` | 500 | Logged server-side; details never sent to clients |

## Tests

```bash
cargo test -p groundwork-hotel-api
```

- Unit tests live in-module: validators, the transition table, error mapping,
  request extractors. `cargo test` also regenerates the TypeScript bindings
  into `packages/hotel-api-client/src/generated/` via `ts-rs` — never
  hand-edit those files.
- `tests/http.rs` drives the whole flow through the HTTP router against a
  real PostgreSQL and **requires** `TEST_DATABASE_URL` pointing at a
  disposable database (it truncates the hotel tables). It fails loudly when
  the variable is missing.

```bash
# one-time, against the compose container
docker exec hotel-api-postgres-1 psql -U hotel -d hotel -c 'CREATE DATABASE hotel_test'
# run
TEST_DATABASE_URL=postgres://hotel:hotel@localhost:5432/hotel_test cargo test -p groundwork-hotel-api
```
