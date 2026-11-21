# Reliability gap report — the external hardening plan vs this repo

- Date: 2026-11-21
- Baseline: `20e3b58` (audit executed on Linux; toolchains Go 1.27.4, Rust
  1.99.0, Node 26/pnpm 12)
- Input: the external "VetCare — Repository-Level Engineering & Reliability
  Plan" (§1–§13: ownership rules, target structure, reliability audit,
  workflow hardening, five-suite testing architecture, failure injection,
  backup/restore, CI/CD, backlog E0–E8, release gates, 14-day sprint)
- Method: four parallel code audits (Go sidecar, Rust Tauri shell, React
  store/persistence, CI/docs/server) with file:line evidence, plus a fresh
  test-run baseline — not a restatement of existing docs.
- Relationship to other docs: this report does not replace
  [`RELEASE-READINESS.md`](../RELEASE-READINESS.md) (release gaps) or
  [`docs/issues/`](../issues/) (the active backlog). It verifies what the
  code actually does against the plan's checklist, separates *decided
  architecture* from *genuine gaps*, and files the new findings.

## 0. Verdict in one paragraph

The repo already implements most of the plan's intent under different,
deliberately chosen mechanisms (ADR-0012 document model, ADR-0015 reducer
invariants, pinned-fixture contracts). The plan was previously adjudicated
on 2026-11-06 (`docs/plans/2026-11-06-offline-mvp-plan-reconciliation.md`),
and since then the repo has moved *toward* the plan via ADR-0023 → 0024 →
0025 (normalized REST backend becoming authoritative, sliced cutover under
way). What the plan asks for that genuinely does not exist yet is
concentrated in five places: **process-level reliability of the sidecar**
(no watchdog, no restart, SIGKILL exit), **crash/restart verification**
(no test at any layer reopens a database after a process boundary; E2E is
web/localStorage only), **write-path durability** (no flush-on-close, no
save retry, a lost-update race on the document store), **restore
verification** (no integrity/schema check before swap; no REST restore
route), and **Windows/release verification** (no Windows CI, unsigned
bundles, installer verification still manual). Everything else the plan
requests is either already true, tracked in an existing issue, or a
deliberate deviation recorded in an ADR.

## 1. Baseline test results (this audit, commit `20e3b58`)

| Suite | Command | Result |
| --- | --- | --- |
| Go sidecar | `cd apps/sidecar && go test -race ./...` | **pass** (api, db, logging, store, sync; `cmd/`, `migrations/` have no test files) |
| Go server | `cd server && go test -race ./...` | **pass** (handlers, middleware, models, offlineapi/api incl. `visit_e2e_test.go`, clinicimport, logging, service, utils) |
| TS typecheck | `pnpm -C apps/clinic typecheck` | **pass** |
| TS unit | `vitest --project unit` | **207 tests / 21 files pass** |
| TS component | `vitest --project browser component.test` | **79 tests / 27 files pass** |
| TS screenshot | (local-only, font-pinned) | 8 tests / 4 files — not CI gates (issue 0018 note) |
| Playwright pages | `make test-pages` | 6 tests / 2 specs — dev-server + localStorage only |
| Rust | `cargo test` (CI runs it; not executed in this audit) | 9 integration tests (`tests/clinic_state.rs`) + lib unit tests (secret, announcement, service specs) |

Zero-test packages in `server/`: `offlineapi/auth`, `offlineapi/db`,
`offlineapi/migrations`, `cmd/vetcare`, `cmd/import-clinic-state`,
`cmd/api`, `repository`, `config`, `notifications`.

## 2. Plan §1–§2 (ownership, structure) — conformance and decided deviations

The plan's ownership table is **mostly already true**, enforced by lint and
pinned fixtures rather than by the plan's proposed layout:

| Plan rule | Status | Evidence |
| --- | --- | --- |
| Business/financial rules in Go | **Decided deviation → converging** | Invariants live in the TS reducer by design (ADR-0012/0015). The normalized REST backend (ADR-0023) enforces roles/schemas server-side for cut-over features; slices 2–5 of issue 0020 extend this. Satang math: TS `format.invoiceTotals` + reducer; REST mirrors for its slice. |
| API contracts = shared contracts | **Exceeds plan** | `fixtures/clinic-document.json` and `fixtures/sync-entities.json` pin the shape; conformance tests in TS + Go + Rust fail CI if any one language drifts. |
| DB schema/migrations owned by Go | **Split, verified symmetric** | Two runners (Go discovers `*.sql`, Rust hardcodes a list); shared 0001/0002/0003/0005 byte-identical (diff-verified in this audit); 0004 sidecar-only; the Rust skip of version 4 is intentional. |
| Process lifecycle owned by Rust | True | `src-tauri/src/lib.rs` spawns both binaries; gaps in §4/R-1 below. |
| Monorepo `services/` + `packages/` layout | **Rejected** (ADR-0002) | Re-adjudicated 2026-11-06; `features/vet/<view>/` is lint-enforced instead. |

Security requirements from §1 (loopback-only bind, random port, per-launch
secret, no token in URLs, size limits) are **implemented and tested**:
`127.0.0.1` bind + `VET_PORT=0` (`apps/sidecar/cmd/clinic-core/main.go:67–71`),
constant-time `X-VetCare-Loopback-Secret` check, fail-closed on empty secret
(`internal/api/server.go:70–84`), 64 MiB body cap, secret matrix tests
(`server_test.go`), Rust generates ~244-bit secret per launch
(`lib.rs:81–83`). Residual hardening items are in §5 (R-12).

## 3. Plan §3 audit checklist — answers with evidence

| Area | Answer | Evidence |
| --- | --- | --- |
| Domain rules centralized? | In the TS reducer, deliberately (ADR-0012/0015), with server enforcement arriving per REST slice | `store.tsx` reducer; `rejection-banner.tsx`; ADR-0015 |
| API contracts consistent? | Yes — three-language pinned-fixture conformance; REST uses `{error:{code,message}}` envelopes | `clinic-state.test.ts`, `registry_test.go`, `rest.test.ts` |
| Writes transactional? | In-memory commit is atomic (record + audit + outbox in one reducer transition); durable write is a single-statement UPSERT under WAL — but see R-2 (no flush-on-close/retry) and R-5 (sync cursor + document saved as two non-transactional statements) | `store.tsx:184–213,1268–1280`; `store.go:88–92`; `engine.go:153–176` |
| Migrations safe? | Per-migration transactions with rollback; **no checksum/dirty-flag**; non-`NNNN_`-prefixed files silently skipped; no interrupted-migration tests | `db.go:37–119`; `db.rs:24–59` |
| Frontend data loss on navigation? | No navigation-loss risk (single-shell, commit-on-submit), but **no `beforeunload` guard and no save retry** — a failed save leaves data memory-only until close; desktop quit immediately after a commit can lose the final write | grep: zero `beforeunload`/`storage` listeners; `persistence.ts:269–299`; R-2 |
| Sidecar starts/stops reliably? | Start: yes (announcement + 10 s wait). **Stop: SIGKILL on Drop, no graceful path; death mid-session is undetectable (no watchdog/restart)** | `lib.rs:30–39,189–226`; R-1 |
| Backup restorable? | Envelope + preview + fail-closed pre-restore snapshot (ADR-0014/0021) — strong; **no integrity/schema verification step** and no REST restore route | `backup.ts:81–120,192–214`; `settings/index.tsx:129–158`; P1-11, R-4 |
| E2E verifies persisted data? | Only at web/localStorage level (`clinic-shell.spec.ts:47–77` reload test). **No E2E through the packaged app, sidecar, or a process restart** | P1-12 / issue 0018; R-3 |
| Installations can upgrade? | Migration runners are idempotent and gap-tolerant (Rust applies by membership); **no upgrade-path test from a real prior install; installer verification is manual** | `db.rs:36–39`; P0-5; R-13 |
| Local API protected? | Yes — loopback + per-launch constant-time secret, tested fail-closed; caveats: CORS reflects any `Origin`, `OPTIONS` bypasses the secret check, no read/write/idle server timeouts (low risk on loopback) | `server.go:62–94`; R-12 |

## 4. Plan §4 workflows — invariants and their tests

**A — Owner/patient registration.** MRN, microchip/name/phone search,
owner as first-class entity (ADR-0016), REST-first creation with
client-minted id and server-MRN projection (ADR-0025 slice 1, shipped).
Tests: `persistence.test.ts` (registration degradation + convergence),
`rest.test.ts`, component tests for registration. *Not verified anywhere:
double-submit producing exactly one record through the REST path* — the
client-minted id makes this idempotent *if* the server upserts; no test
pins it. → fold into issue 0020 slice-1 acceptance or R-10.

**B — Consultation.** Encounter statuses are `open | closed` (no
draft/in_progress ladder — decided shape); every clinical mutation is
gated to open encounters (`updateEncounter`, `store.tsx:215–217`); notes
are append-only with mandatory amend reason + `amends` linkage; **no
reopen path**; closed visits render read-only. Audit events cover every
committed mutation (`audit.test.ts`: exactly one per commit, none for
refusals, append-only). Gaps: vitals overwrite silently and diagnoses
cannot be corrected (already tracked as P1-8); **`setAppointmentStatus`
accepts any status → any status — the transition matrix lives only in the
UI** (`store.tsx:596–604`), exactly what plan §4 warns against → R-8.

**C — Prescription.** Stock-floor invariant in the reducer
(`stock.shortage`, catalog items only; free-text exempt — deliberate),
FEFO dispensing on encounter close, lot ledger + cached quantity updated
in one transition. Tests: `close-encounter.test.ts`,
`prescription-stock` component test. Catalog-unlink historical
stability is inherited from the document model (prescriptions snapshot
their own fields); no explicit test pins it → fold into R-3's inventory.

**D — Invoice/payment.** Strongest invariant coverage in the repo, and it
matches the plan's formula: `recordPayment` refuses non-posted
(`payment.not_posted`), non-positive (`payment.invalid_amount`),
overpayment against computed balance (`payment.overpayment`), and
computes the posted→paid flip from the ledger; `refundPayment` enforces
headroom (`refund.exceeds_headroom`), requires a reason, refuses
refund-of-refund, and reopens `paid → posted` when the ledger drops below
total; `voidInvoice` refuses while net payments > 0
(`payment.void_has_payments`) — corrections are audited reversals, never
deletions, exactly as plan §4 requires. Tests: `store.test.ts` (23
characterisation tests), `format.test.ts` (`invoiceTotals`), billing
component tests (refund/void/receipt). Remaining: sequence-backed invoice
numbering (P2-19) and crash-during-transaction verification (R-3).

## 5. Plan §5 testing architecture — what each suite proves

| Plan layer | Repo equivalent | Proves today | Missing |
| --- | --- | --- | --- |
| 1. Go unit | sidecar + server `*_test.go` (33 sidecar test fns) | validation, merge, outbox, HTTP matrix, backups, migrations order | restart persistence, concurrency, WAL, interruption (→ R-3) |
| 2. SQLite integration | Go `:memory:` tests; Rust `clinic_state.rs` (file-backed) | schema, constraints, atomic truncated-write rejection (`TestSaveRejectsTruncatedDocumentAtomically`) | reopening a file DB after close; two-process access; busy contention |
| 3. Frontend | 207 unit + 79 component | reducer invariants with rejection codes; persistence round-trip; REST adapters; save-failure banner; restore flow | cross-tab behavior; no fetch timeouts to test against |
| 4. Desktop E2E | 6 Playwright tests **against the Vite dev server + localStorage** | shell mounting, responsive layout, web-reload persistence | everything through Tauri/sidecar/REST: no packaged-app spec (→ R-3, P1-12) |
| 5. Resilience | **does not exist** | — | kill/inject/restart harness (→ R-3) |

Plan §5.5's strong-test shape (create → close app → restart → verify) is
implemented **nowhere below the web adapter**. This is the single largest
verification gap and the core of R-3.

## 6. Plan §6 failure injection — current state

What exists today (application-level failures, the plan's type A):

- Truncated/corrupt document rejected atomically, prior row intact
  (`store_test.go`); foreign payload rejected before DB touch in all
  three guards; save-failure banner E2E via throwing `Storage`
  (`shell/error-handling` component tests); backup import failure matrix
  (`backup.test.ts`, `backups_test.go`); restore fail-closed without a
  safety copy (`backup.test.ts`); REST 401/degraded matrix
  (`persistence.test.ts`, `rest.test.ts`).

What does not exist anywhere (the plan's type B — process-level):

- No test terminates a process at a controlled point (sidecar, vetcare,
  shell) and restarts. No migration-interruption test. No concurrent-
  writer test. No oversized-body test (the 64 MiB `LimitReader`
  truncation path is unpinned). No WAL-recovery test (all Go tests use
  `:memory:`). The Rust spawn/timeout/kill paths have no tests at all.
  → **R-3** proposes the harness; the plan's injection-point table maps
  onto: owner/patient (REST slice 1 + document), consultation/prescription
  (document save), invoice/payment (document save + offlineapi), backup
  (sidecar `POST /backups`), restore (client swap), migration (both
  runners), sidecar (lib.rs lifecycle).

## 7. Plan §7 backup/restore/upgrade — gaps

Implemented and strong: versioned envelope with clinic identity, preview
before restore, wrong-clinic warning, mandatory pre-restore snapshot
(fail-closed; web requires a manual safety copy), daily auto-backup gated
on the audit trail, sidecar-owned `backups/` dir with 0600 files, path-
traversal-guarded reads, rotation to 14 keeping newest (delete only after
successful write) — `backup.ts`, `backups.go`, ADR-0014/0021.

Gaps against plan §7:

1. **No verification of the incoming backup before swap**: parse +
   shape-guard only. No `PRAGMA integrity_check`, no FK re-validation,
   no post-restore smoke (the plan's restore pipeline steps 4–6, 9–10).
   → R-4 (extends P1-11).
2. **No checksums** in the envelope (plan's manifest includes them);
   parse-success is the only integrity signal. Acceptable to defer under
   the document model; revisit when SQLite-level backups arrive (P1-11).
3. **No restore endpoint in the REST backend** (`backups.go` has
   save/list/get only) — restore would be impossible once vetcare is
   authoritative. Tracked in P1-11.
4. **No interrupted-migration test** for either runner, and no checksum
   on applied migrations (`db.go`, `db.rs`) → R-13.
5. **No upgrade test from a real previous install**; installer
   verification is a manual checklist (P0-5, issue 0018).

## 8. Plan §8 CI/CD — conformance

| Plan requirement | Status |
| --- | --- |
| Standard root commands; `ci` = what CI runs | ✅ `make ci` |
| Parallel per-language stages | ✅ `ts` / `go` / `rust` / `android` jobs, pinned toolchains |
| Type gate | ✅ `make typecheck` (added by P0-1) |
| Dependency scanning | ⚠️ `vuln-go` only; no SBOM, Dependabot, or CodeQL (→ R-14) |
| Desktop E2E in CI | ⚠️ dev-server pages only; nothing packaged (→ R-3/R-9) |
| Windows runners testing the real app | ❌ no Windows job; Windows is exercised only by the unsigned release build (→ R-9) |
| Resilience suite (main/nightly) | ❌ does not exist (→ R-3) |
| Upgrade/restore verification per RC | ❌ manual checklists only (P0-5, issue 0018) |
| PR trigger | ⚠️ deliberately disabled (fork-safety comment in `ci.yml`); push-only |
| Release pipeline | ✅ tag-driven, native builds (MSI/NSIS, dmg, deb/rpm/AppImage, APK), draft releases; bundles unsigned; first release through the *new* pipeline hasn't happened yet (`v0.1.0` predates it by 29 commits) |

## 9. Gap backlog

New findings from this audit, prioritized. Items marked **tracked**
already have an owner elsewhere; the rest should be filed as issues in
the `docs/issues/` series (next free numbers: 0022+).

### P0 — reliability blockers for a pilot

| ID | Gap | Evidence | Plan ref | Tracking |
| --- | --- | --- | --- | --- |
| R-1 | Sidecar lifecycle: death mid-session is undetectable and unrecoverable (no watchdog, no respawn; stale `backend_url` served all session); exit is SIGKILL via `Drop`, no graceful stop; readiness = one 10 s announcement wait whose timeout is non-fatal; `stdout.take()` failure would orphan a spawned child | `lib.rs:30–39,151–227,268–309` | §2, E4 | new issue |
| R-2 | Write-path durability: no flush-on-close, no `beforeunload`, no save retry/queue; a failed save leaves data memory-only until close; desktop quit right after a commit can lose the final write; corrupt localStorage payloads are discarded without quarantine (fall back to seed/empty) | `store.tsx:1268–1280`; `persistence.ts:49–65,269–299`; grep: zero guards | §3, §5.3 | new issue |
| R-3 | No process-level verification at any layer: no restart-persistence test (Go all-`:memory:`; E2E is web-reload only), no kill/injection harness, no concurrent-write, oversized-body, WAL-recovery, or migration-interruption tests | §1, §5, §6 above | §5.5, §6, E2/E6/E8 | new issue (builds on issue 0018) |
| R-4 | Restore verification: no `integrity_check`/FK validation before swap, no post-restore smoke; REST backend has no restore route | `backup.ts`, `settings/index.tsx`, `offlineapi/api/backups.go` | §7 | extends P1-11 |
| R-5 | Document-store concurrency: GET→PUT has no optimistic-concurrency check (last-completed-writer-wins, whole document); `/sync/run` saves cursor and document as two non-transactional statements — a crash between them silently skips pulled changes; simultaneous `/sync/run` calls can each read-merge-write the old row | `store.go:88–92`; `engine.go:153–176` | §4, E1/E2 | new issue |

### P1 — pilot-relevant

| ID | Gap | Evidence | Tracking |
| --- | --- | --- | --- |
| R-6 | No single-instance guard: two launches spawn two sidecar pairs on the same SQLite files with no coordination | no `tauri-plugin-single-instance`; `tauri.conf.json` | new issue |
| R-7 | False save-failure reporting: desktop save reports "changes are not being saved" when only the sidecar leg failed and the SQLite document **was** persisted | `persistence.ts:274–288` | new issue (small) |
| R-8 | `setAppointmentStatus` accepts any→any transition; matrix lives only in UI; unknown-id case is a silent `return store` (ADR-0015 wants rejections surfaced) | `store.tsx:596–604` | new issue (small) |
| R-9 | Windows verification absent: no Windows CI job (lint/test at minimum), packaged app never exercised, unsigned bundles | `.github/workflows/` | builds toward P0-5 |
| R-10 | `offlineapi` blind spots: `auth` (bcrypt/sessions), `db` (open/PRAGMAs), `migrations` (embed/runner), `cmd/vetcare` have zero tests; REST registration double-submit idempotency unpinned | `server/internal/offlineapi/` | new issue; pairs with issue 0020 slices |
| R-11 | No fetch timeouts in `backend.ts`/`rest.ts` (discovery poll is the only bound); a hung sidecar connection stalls saves/sync indefinitely | `backend.ts:71–126`; `rest.ts` | new issue (small) |

### P2 — hardening and hygiene

| ID | Gap | Evidence | Tracking |
| --- | --- | --- | --- |
| R-12 | HTTP hardening: no write/idle timeouts or `MaxHeaderBytes`; CORS reflects any `Origin`; `OPTIONS` bypasses the secret check (order: cors wraps requireSecret); internal error strings returned verbatim | `main.go:76–79`; `server.go:62–94,119` | new issue |
| R-13 | Migration runner: no checksum for applied migrations; non-`NNNN_` files silently skipped; no interrupted-run test | `db.go:37–119`; `db.rs:24–59` | new issue |
| R-14 | Supply chain: no SBOM, Dependabot, or CodeQL; release bundles unsigned | `.github/` | new issue |
| R-15 | `csp: null` in the webview config (capabilities are otherwise minimal: `core:default` only) | `tauri.conf.json:22–24` | new issue |
| R-16 | Cross-tab last-writer-wins on the web adapter (no `storage` listener); acceptable for the desktop MVP, document it or lock | `persistence.ts` | note in docs |
| R-17 | Hygiene/doc drift: `AGENT.md` says ADR series is 0001–0023 (0024/0025 exist); `RELEASE-READINESS.md` P0-4 says vetcare "has no callers" (it is now spawned and sliced per ADR-0025); `server/bin/vetcare` and `server/uploads/*.png` are committed build/asset artifacts; rusqlite `backup` feature compiled but unused | `AGENT.md`, `RELEASE-READINESS.md`, `server/` | small PRs |

Already tracked elsewhere (do not re-file): first-run setup (P0-2),
server-enforced RBAC for all writes (P0-3), clean-Windows installer
verification (P0-5), structured clinical fields + auditable corrections
(P1-8), service catalog (P1-9), exports (P1-10), SQLite-level backup +
restore route (P1-11), full-visit UI E2E (P1-12 / issue 0018 remaining
rows), invoice numbering (P2-19), REST cutover slices 2–5 (issue 0020),
offline reconciliation (issue 0021), release-gate manual rows (issue
0018).

## 10. Plan epics E0–E8 → repo state

| Epic | State |
| --- | --- |
| E0 audit | **This report** (exit criterion met: gap report exists) |
| E1 app boundary hardening | Largely decided differently (reducer owns invariants); applicable remainder: R-5 transaction boundaries, R-10/R-12 contracts, client-id idempotency tests |
| E2 SQLite reliability | R-2, R-3, R-5, R-13 |
| E3 clinical/financial invariants | Mostly done (§4); remainder P1-8, P2-19, R-8 |
| E4 Tauri/sidecar lifecycle | R-1, R-6, R-11 |
| E5 backup/restore | Strong base; R-4, P1-11 |
| E6 desktop E2E | P1-12 / issue 0018 + R-3 (packaged-app spec) |
| E7 Windows release | P0-5 + R-9 + R-14 (+ signing decision) |
| E8 resilience/pilot | After the above; vet walk-through stays the manual gate |

Suggested order matches `RELEASE-READINESS.md` §Suggested order with R-1/R-2
inserted beside P0-2/P0-3 (they are the same class of pilot blocker: a
clinic must be able to trust that running software is healthy and that
closing the laptop didn't lose the morning).

## 11. If you do only five things

1. **R-1**: watchdog + graceful stop for the sidecar (health probe on
   `backend_url`, respawn policy, SIGTERM/graceful endpoint, fatal
   readiness timeout).
2. **R-2**: flush-on-close + save retry (write queue with last-payload
   retention; correct the false-failure banner while there — R-7).
3. **R-3**: one restart-persistence test per stack (Go file-DB reopen,
   Rust reopen, one packaged-app Playwright spec: save → quit → relaunch
   → verify), then grow into the injection harness.
4. **R-4**: verify-before-swap restore (staging + `integrity_check` + FK
   check), shared by the document flow and the future REST route.
5. **R-9**: a Windows CI job running the existing suites — the plan is
   explicit that Linux cannot prove Windows behavior.

## Appendix — how to reproduce the baseline

```bash
cd apps/sidecar && go test -race ./...
cd server && go test -race ./...
pnpm -C apps/clinic typecheck
pnpm -C apps/clinic test:ci      # unit + component (screenshots excluded)
make test-pages                  # dev-server Playwright
cargo test --manifest-path apps/clinic/src-tauri/Cargo.toml
```
