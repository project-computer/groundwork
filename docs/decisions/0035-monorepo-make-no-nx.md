# 0035 — Monorepo: keep Make + GitHub Actions; no Nx

- Status: accepted
- Date: 2026-12-15
- Supersedes the *orchestration* half of
  the “never add a root workspace” rule in `AGENT.md` (see ADR-0036 for the
  package half). Amends no architecture rule.
- **Context.** Repo deliberately has no `nx.json`, no root `package.json`,
  no Cargo workspace. `Makefile` (242 lines) is the cross-language task
  surface; CI is path-filtered jobs keyed to stacks (TS/Rust/Android/Worker/
  sync-e2e). Two Rust crates and a dependency-free Worker already build
  outside any JS task graph.
- **Decision.** **Do not adopt Nx.** Keep Make as root orchestration and
  extend the existing path-filter CI with mobile jobs. Nx’s graph would cover
  only JS packages while Rust, D1/Worker, Tauri Android, and EAS builds —
  the expensive parts — stay outside it, adding a second task system to learn
  and keep honest.
- **Alternatives.** *Nx (rejected):* affected-project caching is real, but CI
  already skips untouched stacks via path filters, and `make ci` mirrors CI
  exactly — a property Nx would put at risk. *Turborepo:* same JS-only limit,
  smaller footprint; unnecessary while Make+CI already works. *Status quo
  (chosen).*
- **Consequences.** Mobile build/test commands must exist as Make targets
  (`make test-mobile`, `make lint-mobile`, …) and CI jobs mirror them, per
  repo discipline. Revisit only if JS package count makes Make unwieldy.

