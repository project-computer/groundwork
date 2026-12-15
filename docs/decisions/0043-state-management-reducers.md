# 0043 — State management: reducers + sync session, no new libraries

- Status: accepted
- Date: 2026-12-15
- **Context.** Web state = two reducer stores (data + ephemeral session) with
  debounced persistence and a sync engine. There is no server-state fetch
  layer to cache: the document *is* the state, synced whole.
- **Decision.** Mobile uses the **same split**: `clinic-core` reducers own
  data + invariants; a mobile store provider owns session state (sync status,
  enrollment, navigation-adjacent UI state) with `useReducer`/context as on
  web. **No Zustand, no TanStack Query in v1** — there is no HTTP query
  surface for them to manage, and adding both would duplicate the document
  store. Server state (when it later exists: device lists are the only remote
  reads) stays session state fetched through the sync transport.
- **Alternatives.** *Zustand everywhere:* fine library, wrong problem — the
  reducer+audit commit semantics (ADR-0015) are the product’s safety core and
  must stay identical across platforms. *TanStack Query:* solves fetch caching
  VetCare doesn’t have.
- **Consequences.** One mental model across platforms; tests for reducers run
  once in `clinic-core` for all consumers.

