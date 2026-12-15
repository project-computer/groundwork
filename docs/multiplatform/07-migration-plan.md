# 7 — Migration plan

Goal: mobile joins the system without breaking web, desktop, either server,
or any clinic’s existing data. Every phase is independently shippable and
revertible; the servers’ protocol v1 does not change until Phase 5 (attachment
bytes) and then only additively.

## 7.1 Principles

1. **Existing apps are the reference implementation.** Mobile matches their
   semantics (reducer rules, rejection codes, conflict UX meanings, first-join
   rules) — proven by shared `clinic-core` tests, not by copy-paste.
2. **No data migration for existing clinics in Phases 0–4.** Their documents
   already sync; a phone joining is a new *device*, using rules that exist
   today (`runSync` first-time handling).
3. **Protocol compatibility is sacred.** Both servers keep accepting v1
   clients (web, desktop, Tauri Android, PWA, mobile) at every step. Any
   additive change (Phase 5 bytes) must be ignored safely by old clients.
4. **Extraction before addition.** Phase 1 moves code without behavior change;
   if it hurts, revert Phase 1 and mobile waits — product code never pays for
   the refactor twice.

## 7.2 Phase-by-phase migration & rollback

| Phase | What changes for existing users | Data impact | Rollback |
|---|---|---|---|
| 0 Spikes | Nothing (scratch code outside repo) | None | Delete scratch |
| 1 Extraction (`clinic-core`, tokens, workspace) | Nothing user-visible; build plumbing only | None — documents byte-identical | Revert extraction commits; clinic/cloud return to pre-workspace build (dual-maintenance window kept short, single PR series) |
| 2 Read-only mobile | Nothing; phones can now enroll as devices | Server device list gains entries; doc versions: pulls only, plus device `last_seen_at` | Uninstall app; revoke its device token server-side; servers/clients unaffected |
| 3 Clinical writes | Mobile can create/edit clinic doc; conflicts now possible phone↔desktop (same as desktop↔desktop today) | Same documents, same versions; restore-dirty bugfix (T3.5) lands for all clients | Revoke mobile devices; remaining clients sync normally (mobile edits already pushed behave like any device’s edits; unpushed mobile-only edits stay on those phones until backup/export — communicate before rollout) |
| 4 Pharmacy mobile | Same as Phase 3 for pharmacy tenant (separate device registration) | Held drafts on phones are real open Sales in the doc once synced; unsynced drafts never finalized (gate) | As Phase 3, per tenant |
| 5a Pharmacy in backup (T5.2) | Backup files grow; older app versions restore pre-change backups (format compat rules in task) | Backups now cover both docs; old backups still restorable (clinic-only, with explicit notice) | Old binaries ignore new entries safely **only if** inspect verifies unknown-entry handling — tested both directions before ship |
| 5b Photo bytes sync (T5.3) | Attachments’ bytes start moving; storage grows on servers (Worker R2 / Rust disk) | Metadata `storage` transitions `local-*` → `cloud` only post-upload; old clients render `cloud` metadata as missing-bytes (existing honest state) until upgraded | Stop uploads (flag/endpoint disable); bytes already uploaded are inert blobs keyed by hash; metadata stays truthful |
| 6 Release plumbing | Store builds + OTA JS updates; versions per app surface | None | Ship previous binary; OTA channel rollback to previous JS bundle (same runtime only) |
| 7 Re-evaluation | Possible Tauri-Android retirement or sync v2 — separate ADRs + migration designs | TBD by those ADRs; explicitly **not** pre-committed here | N/A until decided |

## 7.3 How a clinic adopts mobile (operational migration)

1. Clinic admin (existing sync settings on desktop/web) registers a device
   for the phone — same device list they already manage. Mobile enrollment
   accepts the admin token once, exchanges it for a device token, discards
   the admin token (web-parity behavior, T2.4).
2. First sync on an empty phone follows today’s rules exactly:
   server empty → phone may create; server has a clinic + phone empty →
   phone **adopts whole**; phone already has a *different* clinic’s data →
   **refusal** with “back up before joining” guidance (S-8). No silent merge,
   no second clinic created beside the server’s.
3. Pharmacy enrolls as its own device/tenant on the same phone (web parity:
   separate config/meta/deviceId today).
4. Revoking a lost phone is the existing server action; phone enters revoked
   state, keeps local records readable, refuses finalizing (S-9). Wiping
   local data on the phone is a separate explicit user action (Settings →
   device), never automatic.

## 7.4 Versioning & compatibility matrix (target policy)

| Surface | Version source after Phase 1 | Compatibility rule |
|---|---|---|
| Web/desktop (`tauri.conf.json` + Cargo) | Existing pair, released by `v*` tag (release.yml) | — |
| `apps/cloud`, `apps/sync-server` | Independent `0.1.0` today; protocol versioned by contract (v1), not semver | Must accept all v1 clients; live e2e gates every change |
| `apps/mobile` | EAS build numbers + `runtimeVersion` (Expo SDK-pinned); marketing version follows workspace release train | OTA only within same runtime; sync-contract changes ship server+all clients in one coordinated release (Phase 5/7 checklist) |
| `packages/clinic-core` | Workspace semver (private) | Breaking reducer/doc changes require fixture/version handling per repo rules (backfill in `parseClinicState` style) |

The hand-skewed versions noted in `01` §1.2 (package.json 0.0.0 vs Tauri
0.3.0 vs changelog 0.3.1) are **not** fixed by this plan except for mobile’s
own source (T6.3) — a repo-wide version-source decision is recorded as a
Phase-1 review question, not smuggled into the extraction.

## 7.5 CI/CD migration (Make stays; jobs grow)

- Keep `.github/workflows/ci.yml` path-filter model. Add filters:
  `mobile` = `apps/mobile/**`, `packages/**`, `fixtures/**`;
  `core` changes trigger **both** web and mobile test jobs (shared-kernel
  discipline). Docs-only pushes still run nothing.
- New Make targets mirror CI exactly (repo rule): `install` gains workspace
  install at Phase 1 (root), `lint-mobile`, `typecheck` extended to core +
  mobile, `test-mobile`, `test-sync-e2e-mobile` (Phase 3), `build-mobile`
  wrappers around EAS local builds for maintainers.
- EAS credentials/secrets live in EAS/GitHub secrets, never in repo;
  store-build jobs run on tags/manual dispatch only (like `release.yml`),
  per-push CI runs typecheck/lint/Jest/RNTL + live-sync harness against
  dev servers (no device farm dependency for merge safety).
- Nx is not introduced at any phase (ADR-0038). If a future JS-package count
  makes Make unwieldy, that is a new ADR with measured pain, not momentum.

## 7.6 Risks to existing functionality & mitigations

| Risk | Where | Mitigation in this plan |
|---|---|---|
| Extraction breaks a subtle reducer/effect coupling | Phase 1 | Suites-first (T1.1 before moves); zero-behavior-change gate G1; revertible |
| Mobile conflict UX trains staff into overwrites | Phase 3 | Identical semantics/copy review (T3.5); collection-count summary parity with web banner |
| Phone offline edits collide MRN/sale numbers | Phases 3–4 | Inherited whole-doc conflict (visible, never silent); gate prevents money finalizing unsynced |
| Photo storage balloons on phones/servers | Phase 5 | Downscale parity, hash dedupe (upload no-op), budgets in 06 |
| Three mobile surfaces diverge | Phases 2–6 | Tauri Android frozen for new mobile-only features; Phase-7 retirement gate with usage data |
| Worker deploy still blocked (placeholder D1 id) | Phase 2 hosted testing | Ops task `make cloud-init` + secret set, listed as Phase-2 entry condition for hosted (vs local dev-server) verification |
| Doc drift compounds | All phases | T1.4 fixes known drift with the extraction; living docs updated per phase (repo discipline) |

## 7.7 Definition of done for the whole migration

- A clinic’s phone, desktop, and browser share one patient’s day
  (book → check-in → encounter → photo → settle draft) through one sync
  contract on either server, offline-first, with conflicts surfaced and
  money/stock never finalized unsynced.
- `make ci` (extended) green; 06 gates (§6.4) evidenced; ADRs 0037–0044
  filed as accepted with any amendments; this folder’s status banners updated
  to reference the filed ADR numbers.
- Phase-7 questions (Tauri Android fate, record-sync v2, push, accounts)
  answered by measurement or explicitly deferred with owners/dates — not
  left as vibes.
