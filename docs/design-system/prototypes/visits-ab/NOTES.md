# Visits encounter — layout A/B (PROTOTYPE)

**Question:** should the clinical encounter stay as one boxed panel per section
(current), or read as a single continuous inline sheet?

Throwaway prototype — not production code. Open it, pick a variant, show the
founder, then either delete this folder or fold the winning layout into
`apps/clinic/src/features/vet/visits/encounter.tsx`.

## Run

```bash
# from the repo root
python3 -m http.server -d docs/design-system/prototypes/visits-ab 8000
# → http://localhost:8000/?v=a
```

The page also opens straight from disk (`file://…/index.html`), but serving it
keeps the font loading clean.

Controls: bottom bar **A / B / เทียบกัน** (compare side-by-side), or keys
`1` / `2` / `3`. `?v=a|b|compare` deep-links a variant; `&shot=1` hides the
prototype chrome for screenshots; `&embed=1` hides the app shell (used inside
the compare iframes).

## Variants

| | A — หลายกล่อง (current production shape) | B — หน้าเดียว |
|---|---|---|
| Structure | 7 bordered panels, each section isolated | One sheet, sections separated by hairlines |
| Editing | Inputs/textarea with visible borders | Borderless fields, underline appears on hover/focus |
| Vitals | 4-column labelled grid | Inline `Wt 32.4 kg · T 38.6 °C · HR 96 · RR 24` |
| RX | 8-column table of inputs | One line per drug: dose · route · frequency · qty |
| Density | Tall; scrolling between sections | Compact; whole visit close to one screen |
| Trade-off | Clear boundaries, easier to target a field | Reads like a record; precise field targeting is harder |

## Sample content

Mock visit for *Moo Daeng* (PT-2026-0001, Dog · Thai Ridgeback · 32.4 kg),
7 Dec 2026: vomiting after a new kibble, gastritis assessment, IV fluids +
anti-emetic, maropitant + omeprazole, follow-up in 2 days. Layouts differ only
in form presentation; the header, section nav and app shell are identical.

## Verdict

_Superseded 2026-12-07._ The real encounter page now carries the A/B switch
(`apps/clinic/src/features/vet/visits/encounter.tsx`: header **A · Boxed** /
**B · Sheet**), rendering the live visit in either layout — no demo data, and
the choice is remembered per device. This standalone page stays only as a
static reference; delete it (and record the final choice) once the layout
question is settled.
