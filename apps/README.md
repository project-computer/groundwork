# apps/ — the VetCare applications

| Folder | App | Stack | Persistence |
|---|---|---|---|
| `web/` | VetCare clinic UI (restored pre-migration app) | React + Vite + Tailwind | IndexedDB / localStorage via `src/shared/api/` |
| `mobile/` | Mobile companion (capture, QR handoff, uploads) | Expo + React Native + Expo Router | expo-sqlite + expo-file-system |
| `api/` | Clinic API (sync, visits, media) | Rust: Axum + SQLx + S3 | PostgreSQL + S3-compatible object storage |

Shared TypeScript lives in [`../packages/`](../packages): `domain`,
`sync-engine` and `api-client` (wire types generated from the Rust API).
