---
name: pick-up-issue
description: Pick up a VetCare GitHub issue from project board #4 and deliver it as a reviewed PR — claim it, work in a fresh worktree on its own branch, run the make harness, push, open a PR and wait for CI. Use when asked to work on the next issue, claim a Todo task, start issue work, or coordinate parallel agent work on the board.
---

# Pick up an issue — VetCare

Board: **project #4** (`gh project view 4 --owner project-computer`). Status means:

- **Todo** — ready to pick up now (all `Blocked by` issues are closed).
- **no status** — backlog: a blocker is still open. Do not start it.
- **In Progress** — claimed by an agent or human. Do not touch it.

Labels: `ready-for-agent` (AFK — implement and merge it) · `ready-for-human`
(HITL — device/Mac/human steps; prepare everything, never fake verification).

## 1. Choose and claim

```bash
gh project item-list 4 --owner project-computer --limit 100 --format json \
  --jq '.items[] | select(.status == "Todo") | "#\(.content.number) \(.content.title)"'
```

Pick the highest-priority (project `Priority` field), smallest `Size` issue whose
blockers are all closed. Before claiming, re-check the issue itself: no claim
comment, no linked PR, still open. Then claim it:

- Move its board item to **In Progress**:
  `gh project item-list 4 ...` to get the item id, `gh project field-list 4 ...`
  for the Status field/option ids, then `gh project item-edit 4 --id <item> --field-id <Status> --single-select-option-id <In Progress>`.
- Comment on the issue: `Picked up — working in branch <branch> (worktree).`

One agent = one issue = one worktree = one branch. Never claim an issue another
agent has claimed, and never reset/review another agent's branch.

## 2. Set up the worktree (never work in the main checkout)

```bash
git fetch origin
git worktree add ../groundwork-<n> -b issue/<n>-<slug> origin/main
cd ../groundwork-<n>
```

`<slug>` is a few lowercase words from the title. All work happens in this
worktree. If the main checkout has uncommitted work, leave it exactly as it is.

## 3. Read before coding

- The issue in full: **Why / What / Acceptance criteria / Testing plan / Blocked by**.
- `AGENT.md` (always), `CONTEXT.md` (vocabulary), and the skill for the area:
  `repo-structure` (new/moved files, migrations, store), `code-standard` (any TS),
  `component-testing` (component/screenshot tests), `add-page-test` (Playwright).

Restate the acceptance criteria as your done-list. If a criterion is unclear or
contradicts the code, comment a specific question on the issue and stop — do not guess.

## 4. Implement the thin slice

- Follow the issue's Testing plan literally; tests live beside the code
  (`AGENT.md` rule 10). Prefer the real reducer/adapters; mock only the network edge.
- Arrow functions only; mutations only through reducers; `CONTEXT.md` words
  (Patient, Owner, Visit — never pet/client/consultation).
- Desktop/web strings: `<Trans>`/`t` + `make i18n-extract`, fill `contracts/locales/th.po`.
  Mobile strings: `translate(...)` and add the string to both PO files.
- Touch only what the issue needs. Frozen areas need an explicit issue: native
  Android/iOS apps, `vetcare-ffi`/`vetcare-wasm`, Rust domain actions.

## 5. Run the local harness before committing

Pick by area (all from the worktree root; `make ci` mirrors the CI workflow):

- Desktop/web: `make lint-ts typecheck test-ts` (+ `make test-pages test-pwa` if UI flows changed)
- Mobile: `make lint-mobile typecheck-mobile test-mobile`
- Shared core (`packages/**`): the above for **both** apps + `make test-sync-e2e`
- Rust (`crates/**`, `server/`): `make lint-rust test-rust`
- Store/model-scale or cross-stack changes: `make ci`

Red tests you did not cause: prove they are pre-existing (run the same suite on
clean `origin/main` in a scratch worktree) and say so in the PR. Never weaken a
test, threshold, or lint rule to make the run green.

## 6. Commit, push, PR — then wait for CI

Conventional commits: `type(scope): summary` (see `AGENT.md`).

```bash
git push -u origin issue/<n>-<slug>
gh pr create --title "<type>(<scope>): <summary>" --body "..."   # include Closes #<n> only when acceptance is fully met
gh pr checks <pr> --watch                                        # wait for the harness verdict
```

CI triggers on push (the workflow deliberately does not run on PRs), so checks
appear on the branch/PR. If red: read the failing job log (`gh run view <id> --log-failed`),
fix, push again, re-watch. Do not report done while CI is red or pending.

When the prompt authorizes it ("merge when green"), merge as soon as CI is
fully green — do not merge on optimism:

```bash
gh pr merge <pr> --squash --delete-branch
gh issue view <n> --json state,title   # Closes #<n> should have closed it; verify
```

Then move the board item to **Done**. Without merge authorization, stop at a
green PR and hand it back for review instead.

When CI is green **and** the prompt/task authorizes merging ("merge when green"),
merge it yourself and finish the loop:

```bash
gh pr merge <pr> --squash --delete-branch   # then confirm the issue closed and board = Done
```

Without that authorization, leave the PR open for review with CI green — never
merge a red or pending PR, and never merge HITL work with unverified manual steps.

## 7. Hand back

- PR body must state: what changed and why, acceptance criteria checklist with
  evidence (commands run + results, CI run link), and anything unverified
  (especially HITL/manual steps still owed).
- Leave the board item **In Progress** until the PR merges; after merge, move to
  **Done** (the `Closes #<n>` link closes the issue; verify, don't assume). If you
  stop early, move it back (clear Status = backlog) and comment exactly where you stopped.
- HITL issues (`ready-for-human`): deliver code + a step-by-step manual checklist
  in the PR; mark device/Mac steps as *unverified* for the human.

## Parallel agents

- Check the board and the issue's comments immediately before claiming (§1) —
  claims race; the comment is the lock.
- If your files overlap an open PR's files, say so on your issue and keep your
  diff minimal; rebase on `origin/main` rather than rewriting history.
- Never merge, close, or retitle another agent's PR/issue.
