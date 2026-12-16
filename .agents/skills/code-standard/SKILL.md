---
name: code-standard
description: VetCare code style standards, starting with the arrow function rule. Use when writing, reviewing, or refactoring TypeScript/JavaScript in this repo, or when the user asks about code style, conventions, or formatting.
---

# Code Standard — VetCare

These rules apply to every TypeScript/JavaScript file and override personal or
library defaults.

## Arrow functions

**Every function is an arrow function expression assigned to `const`** — no
`function` declarations, no `export default function`.

Why: one shape makes files predictable to scan, keeps `this` lexical, and
matches the React components beside the logic.

```ts
// ✅
export const countActive = (patients: Patient[]): number =>
  patients.filter((patient) => patient.status === 'active').length

const bumpVisit = (visit: Visit): Visit => ({ ...visit, number: visit.number + 1 })
```

```ts
// ❌
function countActive(patients: Patient[]) { ... }
export default function PatientSearch() { ... }
```

Details:

- **Named exports**: `export const createVisit = (...) => ...`; avoid
  `export default`.
- **Parameters**: always parenthesised, even one — `(owner) =>`, not
  `owner =>`.
- **Bodies**: expression body when it fits one line; block body with an
  explicit `return` otherwise.
- **`this`**: arrows capture it lexically; never add `.bind(this)` or
  `const self = this`.
- **React components** are arrows too, with explicit prop types and no
  `React.FC`: `const PatientCard = (props: PatientCardProps) => ...`.
- **Object/class methods** may keep shorthand (`{ applyDiscount(order: Order): Money }`);
  the rule targets standalone declarations.
- **No hoisting**: define before use, in module order.

## Scope

Universal — no file, directory or package is exempt:

- **New code** follows the standard from the first keystroke.
- **Touched code**: convert every violation in the file in the same change;
  never leave a file half-migrated.
- **Generated/vendor code** (lockfiles, build output, third-party patches) is
  the only exemption.
- **Tests, scripts and config** follow the same rules as app code.
- **Tool configs are the one exception**: `vite.config.ts`,
  `vitest.config.ts`, `playwright.config.ts` and `lingui.config.ts` must keep
  the `export default` their tools load. Everywhere else, no default export.
- **Expo Router routes are the second exception**: files under
  `apps/mobile/app/**` are loaded by file-system routing, which requires a
  default export. There the screen is a named `const` arrow and the file
  ends with a one-line `export default <Screen>`.
- When a rule is added, migrate the whole repo, so two eras of style never
  coexist.

When reviewing, flag and fix any convertible `function` declaration in the
file you are already touching.

## Extending

This file is the canonical style reference. Append new rules (naming, imports,
error handling) as sections in the same rule → ✅/❌ example format.
