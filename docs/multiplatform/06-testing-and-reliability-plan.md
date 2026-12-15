# 6 — Testing & reliability plan

Extends the existing suites — nothing is replaced. Web/desktop/Rust/Worker
tests keep running exactly as today (`make ci`); mobile adds layers below.
Screenshot baselines remain local-only on web; mobile gets no screenshot
tests in v1 (RNTL + manual device scripts instead).

## 6.1 Test layers

| Layer | Where | Runner | Covers |
|---|---|---|---|
| Domain/reducer/sync-engine unit | `packages/clinic-core` (runs in clinic’s existing Vitest unit project during migration, own config after) | Vitest | Invariants, ledger math, FEFO, `runSync` decisions, guards vs fixtures — **once, for all platforms** |
| Web component/page/PWA | Existing `apps/clinic` suites | Vitest browser + Playwright | Unchanged |
| Rust + Worker | Existing | cargo test; `node --test` | Unchanged; new attachment endpoints (T5.3) add contract tests to both |
| Mobile unit (adapters/logic) | `apps/mobile/src/**/__tests__` | Jest (jest-expo) | Ports with fakes, navigation helpers, scheduling logic |
| Mobile component | `apps/mobile/src/**/__tests__/*.test.tsx` | React Native Testing Library | Forms, Today board, conflict sheet, gate explanations |
| Mobile integration (device) | Manual/CI device scripts (06 §6.3) | Android emulator + iOS sim (CI where available), real-device checklist pre-release | SQLite durability, camera/barcode, notifications, SecureStore |
| Live sync e2e (multi-client) | Extend `sync.live.test.ts` pattern: core client harness vs (a) Rust server (b) Worker dev server (c) real mobile build against dev server | Existing Make targets + new `make test-sync-e2e-mobile` (Phase 3) | Push/pull/conflict/resolution/duplicate/revoke across **three** client kinds |

Coverage policy: `clinic-core` keeps the repo’s floor-style thresholds
(statements/branches/functions/lines just under measured current, like web’s
45/31/28/47) — floors prevent rot without gaming. New mobile adapter code
requires tests for every port behavior; UI coverage is by RNTL flows, not a
percentage target.

## 6.2 Reliability simulations (the point of the exercise)

Each scenario is a named, repeatable test or scripted drill with a pass
definition. “Never silently lose” is tested, not asserted.

| ID | Scenario | Method | Pass criterion |
|---|---|---|---|
| R-1 | Network drops mid-push (response lost) | Dev server kills connection after accepting push; client retries | Retry dedupes (`duplicate:true`) or conflicts visibly; **zero** duplicate records server-side; local doc intact |
| R-2 | App killed mid-encounter-edit | Type PE/RX, kill process before debounce flush, relaunch | All text up to last persisted save (≤ debounce window + background flush) present; user sees honest save status, never a blanked visit |
| R-3 | App killed mid-sync (after push accepted, before ack processed) | Kill during `runSync` confirming pull | Next launch: retry no-ops or pulls cleanly; no data loss, no false “synced” |
| R-4 | Offline creation burst | Airplane mode: create 20 patients + visits + appointments, restart app, reconnect | All 20 sync in order; MRNs unique; audit complete |
| R-5 | Duplicate money/stock attempts | Double-tap settle; retry settle after lost response; dispense twice; refund twice (06 §6.4) | Exactly one settle/dispense/refund-restock takes effect; others rejected with codes (`payment.amount_mismatch` family) |
| R-6 | Concurrent edits on two clients | Web client + mobile client edit same patient/visit offline, both push | Second push = visible conflict (keep/use theirs); **no field-level silent overwrite**; resolution recorded in audit |
| R-7 | Interrupted photo upload (Phase 5) | Kill mid-upload of a 4 MiB photo; retry | Server ends with exactly 0 or 1 complete object for the hash; metadata claims `cloud` only on confirmed complete |
| R-8 | Database migration failure | Corrupt/partial migration state fixture on mobile SQLite | App moves bad file aside (desktop discipline), starts fresh with notice, backup-restore path offered; **file never deleted** |
| R-9 | Expired/revoked credentials | Server revokes device mid-session; token rotated server-side | Mobile enters revoked state, finalizing actions refused, local reads + export still work, re-enrollment path clear |
| R-10 | Low storage | Fill device storage to <50 MB free; attempt photo + save | Actionable error (stable code), nothing half-written; clinic doc save either succeeds whole or not at all |
| R-11 | Clock skew | Device clock +1 day / −7 days vs server | Sync still correct (server version + fingerprint are clock-independent); audit timestamps noted as device-time |

## 6.3 Scenario catalogue (acceptance flows)

| ID | Flow | Clients | Key assertions |
|---|---|---|---|
| S-1 | Create patient offline (mobile) → sync → visible on web | Mobile → Rust + Worker variants | MRN assigned once; owner linked; audit `patient.create` present |
| S-2 | Full day: book → check-in (swipe) → start encounter → save sections → complete → sync | Mobile + web observer | Status transitions legal; editable visit; appointment completes by explicit action only |
| S-3 | Walk-in offline → queue → start | Mobile only | `checked_in` walk-in with empty vet matches web semantics |
| S-4 | Concurrent visit edits (R-6) both resolutions | Mobile + web | Keep-mine overwrites deliberately (audit visible); use-theirs drops local edits **with confirm** |
| S-5 | Photo capture offline → (Phase 5) bytes sync → view on web | Mobile → web | Hash dedupe; missing-byte state honest pre-T5.3 |
| S-6 | Backup round-trips: desktop→phone, phone→desktop (T5.4) | All | Counts/hashes match manifest; tampered backup refused, current data untouched |
| S-7 | Pharmacy gate matrix: settle/dispatch/refund attempted while offline / conflict / revoked / never-synced / sync-off | Mobile | Refused with guidance in all sync-on-not-synced states; allowed synced or sync-off; drafts always allowed |
| S-8 | First-join rules: empty phone joins server clinic; phone with different clinic + data refuses | Mobile + server | Matches web `runSync` first-time rules exactly; nothing uploaded on refusal |
| S-9 | Revoke device → phone locked from sync, data readable, re-enroll after admin action | Mobile + server | Local records intact; stock/money finalizing refused |
| S-10 | Restore older backup on synced phone (T3.5 fix) | Mobile | Restored doc marked dirty and pushes as deliberate overwrite after user confirmation flow — never silently forks |

## 6.4 Measurable release gates

A mobile build may ship (internal track → production) only if **all** hold:

1. **Zero silent loss:** R-1…R-11 pass; any failure = release blocked, no
   waiver by schedule pressure.
2. **Sync correctness:** S-1…S-10 pass against **both** servers (Rust binary
   + Worker dev server) in CI harness.
3. **Existing suites untouched-green:** `make ci` passes; web/desktop/Rust/
   Worker behavior diffs limited to the named fixes (T1.4 docs, T3.5
   restore-dirty, T5.2 pharmacy backup) each with regression tests.
4. **Performance budgets (§6.5)** measured on release builds; over-budget =
   fix or re-baseline with written reason in the phase PR.
5. **i18n completeness:** `lingui compile --strict` (web) + mobile catalog
   check green; TH renders on every shipped screen (manual checklist).
6. **Rollback ready:** previous store build + server protocol v1 servers
   still accept the new client (protocol unchanged until Phase 5/7 gate
   its own versioning).

## 6.5 Performance budgets & benchmark plan

No benchmark results are claimed in this plan — budgets below are **targets
to measure against**, on release (non-dev) builds, mid-range Android
(Pixel 7a class) and a representative iPhone (12 or newer), with fixture
documents generated at 1k and 10k patients (≈ trial-scale and 10×).

| Metric | Budget | Measured how |
|---|---|---|
| Cold start to interactive (synced device) | ≤ 2.5 s | 5 runs, median; release build |
| Patient list scroll (10k) | 60 fps target, no dropped-frame jank on fling | RN `FlashList`-free v1: `FlatList` windowing verified; profile in DevTools |
| Search (name/MRN/phone/microchip) over 10k | ≤ 100 ms to first results | On-device keystroke timing harness |
| Full sync push/pull of 10k-patient fixture doc | ≤ 10 s on clinic Wi-Fi; progress shown, cancellable by backgrounding safely | Live harness timing log |
| Encounter section save (debounced persist) | ≤ 50 ms SQLite write for 10k doc (whole-doc upsert — if missed, this is the Phase-7 trigger metric, reported honestly) | Instrumented persist timing |
| Photo capture→stored (downscaled) | ≤ 2 s | Device script |
| Memory (steady, 10k doc open) | ≤ 250 MB Android | `adb dumpsys meminfo` |

WebView/Tauri-Android comparison: the benchmark script also runs the
existing Tauri Android debug APK on the same device class for cold-start and
search, so the Phase-7 retirement decision uses numbers, not taste.
Fully-native comparison is out of scope (no native app exists to measure);
theoretical startup advantages are not counted as evidence.

## 6.6 CI integration (summary; detail in 07)

- New path-filters: `mobile` (apps/mobile/** + clinic-core + tokens),
  `core` (packages/** + fixtures) triggering web **and** mobile jobs.
- Mobile jobs: typecheck, lint (oxlint config mirroring clinic’s layering),
  Jest unit + RNTL, `clinic-core` Vitest (shared), live sync e2e vs dev
  servers. EAS builds: manual/release-tag only (secrets + cost), never per-push.
- Screenshots stay out of CI (web rule unchanged). No mobile screenshot
  baselines in v1.
