# Decisions

Technical decisions that still bind the code, in the order they were made.
This file is the index; each ADR is a separate file.

## Rules

- **Append-only numbering.** A new decision gets the next free number. Never
  reuse, renumber or rewrite an old ADR.
- **Pruned, not renumbered.** The P0 reset (2026-12-07) removed ADRs that
  described retired systems. The gaps in the sequence are intentional. See
  [`../HISTORY.md`](../HISTORY.md) for what was removed.
- **Supersede in place.** If a decision changes, write a new ADR that says it
  supersedes the old one (e.g. 0012 amends 0010).
- Cite decisions as `ADR-NNNN` using the number in this folder.

## Governing ADRs

| # | Decision | Status |
|---|---|---|
| [0001](0001-tauri-local-first.md) | Tauri 2 local-first app | active |
| [0002](0002-single-app-no-packages.md) | Single app, no workspace packages | active |
| [0003](0003-sqlite-via-rust.md) | SQLite in Rust behind Tauri commands | active |
| [0005](0005-money-and-time.md) | Integer minor-unit money, UTC timestamps, UUID ids | active |
| [0007](0007-migrations.md) | Hand-rolled versioned SQL migrations | active |
| [0008](0008-ui-primitives.md) | UI primitives + semantic design tokens | active |
| [0012](0012-clinic-document-persistence.md) | The clinic document is the source of truth | active (amends 0010) |
| [0013](0013-appointment-clash-policy.md) | Appointment clashes warn, explicit override | active |
| [0015](0015-dispatch-rejection-channel.md) | Reducer rejects via `session.lastRejection` | active |
| [0016](0016-owner-as-first-class-entity.md) | Owner is a first-class entity | active |
| [0031](0031-pharmacy-stock-ledger.md) | Pharmacy stock is an append-only batch ledger | active |
| [0032](0032-whole-document-sync.md) | Whole-document sync with explicit conflicts | active |
| [0033](0033-cloud-on-workers.md) | The cloud tier is hosted on Cloudflare Workers | superseded by 0034 |
| [0034](0034-native-platforms-shared-rust-core.md) | Native apps per platform on one shared Rust core; one Rust sync server | active (supersedes 0033; amends 0001/0002) |
| [0035](0035-parallel-monorepo-typed-core-contract.md) | Parallel monorepo: frozen core contract, generated bindings, mirrored shells | active (amends 0034) |
| [0036](0036-tauri-desktop-native-mobile-ui.md) | Tauri desktop (web UI) + native Android/iOS UI on the shared Rust core; native desktop shells frozen | Tauri desktop half active; mobile half superseded by 0046 (amends 0034) |
| [0037](0037-mobile-platform-expo-companion-app.md) | Mobile: Expo app; existing shells stay | active (revived 2026-12-15; amended by 0046 — no longer alongside the native apps, which are frozen) |
| [0038](0038-monorepo-make-no-nx.md) | Monorepo: keep Make + GitHub Actions, no Nx | active (revived 2026-12-15) |
| [0039](0039-shared-packages-clinic-core-design-tokens.md) | Shared packages: extract clinic-core + design-tokens (supersedes 0002) | active (revived 2026-12-15; supersedes 0002) |
| [0040](0040-mobile-navigation-expo-router.md) | Mobile navigation: Expo Router, enrollment gate, tabs | active (revived 2026-12-15; amended by 0046 — onboarding first, sync enrollment moves to Settings) |
| [0041](0041-ui-strategy-native-web-primitives.md) | UI strategy: native RN primitives; web stays Base UI | active (revived 2026-12-15; extends 0008) |
| [0042](0042-local-database-and-synchronization.md) | Local DB & sync: document store joins protocol v1 unchanged | active (revived 2026-12-15) |
| [0043](0043-state-management-reducers.md) | State: reducers + sync session, no new libraries | active (revived 2026-12-15) |
| [0044](0044-native-modules-platform-adapters.md) | Native modules behind platform ports | active (revived 2026-12-15; amended by 0046 — approved modules gain `expo-image-manipulator`; Reanimated/Gesture Handler when swipe actions land; amended by 0047 — `expo-document-picker` for import file picking) |
| [0045](0045-repo-layout-one-folder-per-kind.md) | Repository layout: one top-level folder per kind of thing (`apps/`, `crates/`, `server/`, `contracts/`, `tools/`, `docs/`) | active (amends 0034/0035 — folder paths only) |
| [0046](0046-mobile-to-expo-desktop-stays-tauri.md) | Android + iOS move to Expo on the TS core (`clinic-core`); former native apps frozen then retired; desktop stays Tauri; onboarding first, sync optional in Settings | active (supersedes 0036 mobile half; amends 0037/0040/0044; reaffirms 0041/0042/0043) |
| [0047](0047-document-picker-for-import.md) | `expo-document-picker` approved for the Settings → Import file workflow, behind `DocumentPickerPort` | active (amends 0044) |

## Retired in the P0 reset

Removed because the system they describe no longer exists: 0004 (a
`src/domain/` folder and a sync phase; the surviving principle is
AGENT.md's "invariants live in the reducer"), 0006 (Zod), 0009 (VetDesk
model), 0010 (Go sidecar sync), 0011 (staff PIN auth), 0014
(backup/restore), 0017 (vaccine protocols), 0018 (inventory ledger), 0019
(multi-tenancy), 0020 (sidecar secret), 0021 (scheduled backups), 0022
(weight history), 0023 (normalized REST architecture), 0024 (REST
credentials), 0025 (REST-first writes).

If a topic returns as a validated layer (e.g. staff accounts with the cloud
tier), write a **new** ADR with the next free number (0026+).
