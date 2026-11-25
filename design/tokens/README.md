# Design tokens

`tokens.json` is the single source of truth for the Human Help Desk visual design (Q126). It follows the W3C Design Tokens Community Group format.

Direction: **A · Clarity** (Q143). The palette is provisional until it's recolored from the mascot artwork (Q122).

## Structure

| Group | Purpose |
|---|---|
| `primitive` | Raw values: color scales, font families, weights and sizes, the 4px spacing scale, radii |
| `typography` | Composite text styles (display, h1–h3, body, label, small, caption, overline, mono) |
| `layout` | App-shell dimensions (sidebar, top bar, content width, control heights) |
| `shadow` | Elevation |
| `light`, `dark` | Semantic color themes that reference primitives. Mode follows the system setting, with a toggle (Q124). |

## Naming

The semantic color names match shadcn/ui CSS variables (Q125): `background`, `foreground`, `card`, `primary`, `muted`, `accent`, `destructive`, `border`, `input`, `ring`, `sidebar-*`. Code generation maps them one to one, for example `light.color.primary` becomes `--primary` under `:root` and `dark.color.primary` becomes `--primary` under `.dark`.

The project-specific semantics are:

- `success`, `warning`, `danger`, each with a `-subtle` background
- `note` and `note-border` for internal notes
- `priority.p1`–`p4`, each with a `-subtle` background
- `placeholder` and `table-header`

## Rules

- Components use semantic tokens only. Primitives exist to be referenced.
- Every text/background pair used by components meets WCAG 2.2 AA (Q108). Text needs 4.5:1. Input borders, focus rings and other UI boundaries need 3:1. This was verified for both themes on 2026-11-23. Re-check after any palette change.
- IDs, SLA timers and timestamps use the `mono` styles (Q123).

## Penpot

The Penpot file "Human Help Desk" mirrors these tokens. It has the sets `primitive`, `light` and `dark`, and the themes `Mode / Light` and `Mode / Dark`. If the two disagree, this file wins.
