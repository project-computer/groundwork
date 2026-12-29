# apps/ — the applications

| Folder | App | Stack | Persistence |
|---|---|---|---|
| `web/` | VetCare clinic UI (restored pre-migration app) | React + Vite + Tailwind | IndexedDB / localStorage via `src/shared/api/` |
| `mobile/` | VetCare mobile companion (capture, QR handoff, uploads) | Expo + React Native + Expo Router | expo-sqlite + expo-file-system |
| `api/` | VetCare clinic API (sync, visits, media) | Rust: Axum + SQLx + S3 | PostgreSQL + S3-compatible object storage |
| `hotel/` | Hotel back office (room board, guests, bookings, settings) | React + Vite + Tailwind + Lingui (EN/TH) | PostgreSQL through `hotel-api` |
| `hotel-api/` | Hotel API (rooms, room types, guests, bookings) | Rust: Axum + SQLx | PostgreSQL (`compose.yml` for local dev) |

Shared TypeScript lives in [`../packages/`](../packages): `domain`,
`sync-engine`, `api-client` for VetCare and `hotel-api-client` for the hotel
back office (wire types generated from the Rust APIs). Shared design tokens
and fonts live in [`shared/`](shared/) (`@vetcare/design-tokens`).

The hotel back office is the second app on the foundation — see
[ADR-0047](../docs/decisions/0047-hotel-back-office-on-groundwork.md) and
[`hotel/CONTEXT.md`](hotel/CONTEXT.md).
