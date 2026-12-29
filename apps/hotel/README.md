# @groundwork/hotel — hotel back office

The hotel back-office UI on the Groundwork foundation: a room board, room
types, guests, bookings with check-in / check-out, and hotel settings.
React 19 + TypeScript + Vite + Tailwind v4 + Lingui (English and Thai),
styled with the shared `@vetcare/design-tokens` and LINE Seed Sans TH fonts.

## Run

The data lives in the Rust API (`apps/hotel-api`, PostgreSQL), so start both:

```bash
docker compose -f apps/hotel-api/compose.yml up -d   # PostgreSQL
cargo run -p groundwork-hotel-api                    # API on :8788
pnpm --filter @groundwork/hotel dev                  # UI on http://127.0.0.1:1421
```

In development the Vite server proxies `/v1` and `/health` to
`http://127.0.0.1:8788`. In a deployment, set `VITE_API_URL` to the API's
origin (empty means same origin).

| Command | Purpose |
|---|---|
| `pnpm --filter @groundwork/hotel dev` | Vite dev server (http://127.0.0.1:1421) |
| `pnpm --filter @groundwork/hotel build` | typecheck + production build |
| `pnpm --filter @groundwork/hotel test` | unit and shell tests (Vitest + jsdom) |
| `pnpm --filter @groundwork/hotel lint` | oxlint |
| `pnpm --filter @groundwork/hotel i18n:extract` | sync `src/locales/*.po` from the source |
| `pnpm --filter @groundwork/hotel i18n:compile` | compile the catalogs to `src/locales/*.mjs` |

## Layout

```
src/
  main.tsx                    entry: theme, mount App
  app/
    App.tsx                   providers: locale, API client, error boundary
    layouts/                  shell: sidebar nav, topbar, language + theme toggles
    api/
      api-provider.tsx        the only module that builds the HTTP client; useApi() + re-exported wire types
      use-query.ts            useQuery(key, loader): load / reload / error for a view
    error-boundary.tsx
  features/
    rooms/                    the room board: floor groups, status pills, status actions
    room-types/               capacities, nightly base rates, amenities
    guests/                   searchable list + profile with stay history
    bookings/                 list with status filter, booking dialog, detail with actions
      booking-form.ts         raw form strings -> request body (validated, testable)
    settings/                 hotel profile + JSON export
  shared/
    lib/                      format (money, dates, nights), labels (statuses), i18n, theme, utils
    styles/index.css          the single stylesheet: tokens, shell, board, tables, forms, modal
    ui/                       Base UI primitives (button, input, textarea, select) + patterns (Modal, DataTable, fields)
  locales/                    en.po (source) + th.po, compiled en.mjs + th.mjs
```

## Rules

- Views never import `@groundwork/hotel-api-client`; data access goes through
  `@/app/api/api-provider` (`useApi`, `useQuery`, wire types). oxlint enforces
  this for `src/features/**` and `src/app/layouts/**`.
- Business rules (overlap, transitions, capacity, uniqueness, archive rules)
  live in the API. The UI only shows what is possible and surfaces the API's
  error message; a refusal code such as `ROOM_UNAVAILABLE` is shown as-is.
- Status vocabulary comes from `CONTEXT.md` (`Room`, `Room type`, `Guest`,
  `Booking`, `reserved` / `checked_in` / `checked_out` / `cancelled` /
  `no_show`; `available` / `occupied` / `cleaning` / `out_of_order`).
- Functions are arrow expressions assigned to `const`; named exports only.
- Colors come from the shared design tokens (`--primary`, `--card`,
  `--destructive`, …), never hardcoded hex values.
- Money is integer minor units end to end; `parseMoney` / `formatMoney` in
  `src/shared/lib/format.ts` are the only converters.
- Supported currencies are THB, USD, EUR and GBP (all two-decimal).

## Languages

English is the source locale; Thai is translated in `src/locales/th.po` and
falls back to English for any missing entry. After adding or changing UI
text:

```bash
pnpm --filter @groundwork/hotel i18n:extract   # updates en.po + th.po (new entries empty)
# fill the new msgstr in th.po
pnpm --filter @groundwork/hotel i18n:compile   # regenerates en.mjs + th.mjs (needed before build/tests)
```

Both compiled catalogs are small and loaded up front, so switching language
in the top bar is immediate and tests always see real messages.
