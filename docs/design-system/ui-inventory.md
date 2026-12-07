# UI Inventory

What the interface is built from today, and where each piece belongs. Values
and the token system are in [`design-tokens.md`](design-tokens.md); folder
rules are in [`.agents/skills/repo-structure/REFERENCE.md`](../../.agents/skills/repo-structure/REFERENCE.md).

## Layers

| Layer | Location | Rule |
|---|---|---|
| Primitives | `apps/clinic/src/shared/ui/` | Generic, domain-free controls (button, input, select, card, badge, tabs, switch, label) |
| Patterns | `apps/clinic/src/shared/ui/patterns/` | Clinic shells every View reuses: `Modal`, `DataTable`, `Field`/`Panel`/`Pill`/`PageHeader`, `DatePicker`, `SaveErrorBanner`, `FilesPanel` |
| Views | `apps/clinic/src/features/<view>/` | One folder per View: `patients`, `visits`, `appointments`, `settings`, `onboarding` |
| Shell | `apps/clinic/src/app/layouts/` | Navigation, topbar, boot screen, save status, rejection banner, theme/language toggles |

## Primitives (`shared/ui/`)

`button` · `input` · `select` · `label` · `badge` · `card` · `tabs` · `switch`

Screenshot baselines exist for button, input, select, badge, card, tabs and
switch (light + dark) under each folder's `__componentTests__/__screenshots__/`.

## Patterns (`shared/ui/patterns/`)

| Pattern | Role |
|---|---|
| `modal.tsx` | The one dialog shell: backdrop, Escape, heading, close button, accessible name |
| `data-table.tsx` | Table shell: `records-table` / `table-head` / `empty-state`; grid templates keyed by `className` |
| `fields.tsx` | Form and panel shells: `Field`, `Panel`, `Pill`, `PageHeader` |
| `date-picker.tsx` | Calendar popover for date fields |
| `save-error-banner.tsx` | Persistence-failure surface |
| `files-panel.tsx` | Patient documents & photos, backed by the attachment store |

## Rules of thumb

- **One shell per shape.** A new dialog extends `Modal`; a new table extends
  `DataTable`; a new form field extends `Field`. Do not hand-roll markup.
- **Keep the class hooks** (`.modal-backdrop`, `.modal`, `.form-heading`,
  `.table-row`, `.pill`): stylesheets and query-based tests target them.
- **Feature CSS stays in the feature section** of
  `shared/styles/index.css` and consumes tokens; never redefine a token there.
- **Promote on the second consumer**: one View's component stays in that
  View; move it to `shared/` when another View needs it.
