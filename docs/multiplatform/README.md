# VetCare multi-platform plan

- Status: **Revived — implementation started; direction updated by
  ADR-0046 (2026-12-16).** Produced 2026-12-15 from a
  read-only investigation of this repository. The owner explicitly revived
  the plan on 2026-12-15 (“start Phase 0–7; this is a migration”).
  [ADR-0046](../decisions/0046-mobile-to-expo-desktop-stays-tauri.md)
  then decided the end state: the Expo app **replaces** the former
  native mobile apps on Android+iOS (they are frozen, then retired
  after the parity + pilot gates), the Expo app is local-first
  (onboarding first, sync optional in Settings), builds run via
  `expo prebuild` + Gradle/Xcode with EAS later, and desktop stays
  Tauri. ADR-0037…0044 remain the record underneath that decision.
  Phase 0 spike verdicts and the decision freeze are recorded in
  [`08-phase0-spike-notes.md`](08-phase0-spike-notes.md) (G0); the
  revised phases/gates are in
  [`10-decision-and-revised-phases.md`](10-decision-and-revised-phases.md).
- Branch at investigation time: `feature/work` (based on `main`, plus the
  earlier microchip-search change and uncommitted working-tree state — none of
  that is modified by this plan).
- **Merge note (2026-12-15):** `main` has since implemented its own
  multi-platform direction (ADR-0034…0036: native apps on a shared Rust core).
  This plan’s ADRs were renumbered to 0037–0044 on merge and were kept as the
  record of the Expo-based proposal from the `feature/work` branch until the
  revival above.

## Documents

| # | Document | Answers |
|---|---|---|
| 1 | *(removed)* | Architecture assessment snapshot — superseded by the landed layout and code; still-open unknowns carried below |
| 2 | [`../decisions/`](../decisions/README.md) | ADRs 0037–0044 (Expo vs WebView/Tauri, packages, sync, state, DB, UI, navigation, native modules) — filed individually; the combined proposal doc was removed as a duplicate |
| 3 | *(removed)* | Target folder structure — landed as ADR-0045 + `AGENT.md` placement rules; non-decisions in ADR-0038/0039 |
| 4 | *(removed)* | Dependency map — boundaries now in ADR-0044 + `architecture.md`; forward mobile-dependency table preserved as appendix in `05` |
| 5 | [`05-implementation-roadmap.md`](05-implementation-roadmap.md) | Phases 0–7 with per-task objective, files, dependencies, approach, tests, acceptance criteria, risks |
| 6 | [`06-testing-and-reliability-plan.md`](06-testing-and-reliability-plan.md) | Test layers, failure simulations, measurable release gates, performance budgets |
| 7 | [`07-migration-plan.md`](07-migration-plan.md) | How mobile joins without breaking web/desktop, data-join rules, rollback per phase |
| 8 | [`08-phase0-spike-notes.md`](08-phase0-spike-notes.md) | Phase 0 spike verdicts (Expo tooling, i18n fallback, crypto, SQLite), decision-freeze errata, G0 gate record |
| 9 | *(removed)* | Phase 1 extraction record — landed (ADR-0039/0044, G1 gate all green); rollback = revert the extraction commit |
| 10 | [`10-phase2-notes.md`](10-phase2-notes.md) | Phase 2 record: Expo scaffold, platform adapters, enrollment, read-only patients, toolchain decisions (no babel.config, Jest 30), G2 gate (device items pending) |
| 10 (decision) | [`10-decision-and-revised-phases.md`](10-decision-and-revised-phases.md) | ADR-0046 recorded: Expo replaces the former native mobile apps (frozen, then retired), onboarding first / sync optional, prebuild builds; revised Phases A, 2–7 and gates |

## Decisions (summary — as recorded by ADR-0037…0044, amended by ADR-0046)

1. **Expo (React Native) is the mobile app** at `apps/mobile`
   (Android + iOS), running the TS `clinic-core`, no WebView shell.
   The former native mobile apps are frozen and retired after the
   parity + pilot gates (ADR-0046, amending ADR-0037 — the Expo app
   is the replacement, not an addition alongside them). Desktop
   stays Tauri (ADR-0036 desktop half); the PWA stays.
2. **No Nx, no big-bang `packages/*`.** Keep GNU Make + path-filtered GitHub
   Actions. Exactly **two** shared packages (ADR-0039, landed Phase 1):
   `packages/clinic-core` (domain + reducers + sync engine) and
   `packages/design-tokens`, in the root pnpm workspace. The Expo app is
   a consumer from the start (ADR-0046).
3. **Mobile joins the existing whole-document sync protocol v1 unchanged**
   (ADR-0032/0042): optimistic `baseVersion`, content-fingerprint
   idempotency, explicit keep-mine/use-theirs conflicts, device tokens.
   No record-level merging in v1 — revisited only with measured document
   sizes from the clinic trial. Sync is **optional** after onboarding
   (Settings → Sync, ADR-0046 amending ADR-0040); the app is fully
   usable offline with no server.
4. **Mobile v1 cannot finalize money/stock actions while unsynced** when
   sync is configured — the same `requireSyncAuthority` gate the pharmacy
   already uses on web/desktop. Drafts offline; settle/deduct only when
   synced (or when sync is off, single-device rules).
5. **Photo bytes do not sync yet** on any platform. Mobile v1 captures photos
   locally (downscaled via `expo-image-manipulator`, ADR-0046 amending
   ADR-0044) and must not imply they reach the clinic PC. Byte sync
   (content-addressed upload to the server) is its own later phase with
   its own ADR.

Everything else in these documents follows from those five decisions plus the
repository’s existing invariants (reducer-owned rules, fixture-pinned document
shapes, append-only migrations, EN/TH Lingui).

## Carried-forward unknowns (from former `01`)

- Real clinic document sizes/growth rates (trial not yet run) — decides
  record-level sync timing. **Unknown.**
- Whether trial clinics want >1 device, and which (phone vs second
  full workstation) — informs the Expo cutover/pilot gate timing
  (retirement of the frozen apps is decided by ADR-0046, gated on
  parity + pilot). **Unknown.**
- PDPA applicability once owner data leaves the clinic device — legal check
  before hosted sign-ups. **Unknown.**
