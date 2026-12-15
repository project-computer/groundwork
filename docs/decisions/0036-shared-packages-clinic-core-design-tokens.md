# 0036 — Shared packages: extract two, only at the second consumer

- Status: accepted
- Date: 2026-12-15
- **Supersedes ADR-0002** under its own
  rule (“Extract a workspace package only when a second consumer exists” —
  mobile is that consumer). ADR-0002’s folder layering remains as the *inside*
  of each package.
- **Context.** ADR-0002 rejected the original `packages/domain` etc. plan for
  one app. Today clinic logic is already well-layered (`shared/domain` pure,
  reducers in `app/store`, seams in `shared/api`) but provider effects are
  fused to reducers, and `apps/cloud` already borrows clinic’s toolchain by
  relative path — a smell that a workspace would fix honestly.
- **Decision.** Create **exactly two** shared packages, extracted in Phase 1
  behind unchanged web/desktop behavior:
  1. `packages/clinic-core` — framework-free TS: domain types + fixture
     guards, extracted pure reducers (clinic + pharmacy), pharmacy/billing/
     schedule/format pure helpers, generic sync engine (`runSync`), sync
     transport types + error codes (the “contracts”). No React, no DOM, no
     `localStorage`, no Tauri, no RN imports. Platform needs (persistence,
     photo bytes, token storage, clock, id generation, fingerprint) enter
     only through injected port interfaces.
  2. `packages/design-tokens` — token *values* as typed TS (light/dark),
     generated/consumed by web CSS variables and the RN theme. Parity test
     pins web values to tokens.
  Introduce root `package.json` + `pnpm-workspace.yaml` **in the same change**
  (this is the `AGENT.md` amendment), keep Make as orchestrator (ADR-0035),
  and migrate `apps/cloud`’s borrowed toolchain onto the workspace without
  adding runtime deps to the Worker.
- **Alternatives.** *11 packages as proposed in the brief (rejected):*
  `validation`, `api-client`, `state`, `sync-core`, `data-access`,
  `application`, `ui-web`, `ui-native` would mostly be one-consumer folders
  with package ceremony — validation today is fixture-pinned guards, not Zod
  (ADR-0006 retired Zod); “state” is the reducer pattern, not a library;
  UI differs per platform by definition. Each may be extracted later **when a
  second consumer appears**, per ADR-0002’s rule. *Relative-path imports
  across apps (rejected):* breaks publish/build boundaries and oxlint layering.
- **Consequences.** One behavior-preserving refactor (Phase 1) with the full
  existing suites as the safety net; rollback = revert the extraction commit
  (apps keep working from internal copies). Package count is a budget:
  adding a third needs its own justification in the roadmap, not momentum.

