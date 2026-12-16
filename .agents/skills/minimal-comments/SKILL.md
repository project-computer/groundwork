---
name: minimal-comments
description: Write the fewest possible code comments; omit restatements and keep only non-obvious why/risk notes.
---

# Rules

- Default to zero comments. Add a comment only when behavior cannot be inferred from names, types, or tests.
- Never narrate what the code does line-by-line or leave leftover AI/TODO fluff.
- Keep comments to one short clause stating the constraint, invariant, or failure consequence.
- When editing existing code, delete stale or redundant comments in touched blocks.
