---
id: SPEC-000            # stable, never reused
title: Short imperative title
status: draft           # draft → approved → implemented → archived
owner-role: spec-writer
touches: [web, api]     # web | api | db | infra | ci | agents  (infra, ci or agents means human approval, Q77)
trust-boundary: false   # true → the security reviewer adds a STRIDE section (Q96)
decisions: [Q000]       # decision-log refs
---

# SPEC-000: Title

## Why
One paragraph: the user value and the decision it implements.

## Scope
- In:
- Out:

## Acceptance criteria (EARS)
Every criterion needs at least one test tagged with its ID.

- **AC-000-1**: When <trigger>, the system shall <response>.
- **AC-000-2**: While <state>, the system shall <response>.
- **AC-000-3**: If <unwanted condition>, then the system shall <response>.
- **AC-000-4**: The system shall <always-true property>. *(For example: axe reports no violations in light and dark, at 390 and 1440.)*

## Design
Links to `design/design-spec.md` sections and Penpot screens, plus API shapes, data model changes and copy (following the style guide).

## Security (if trust-boundary: true)
A STRIDE table: threat, mitigation, test ID.

## Delta
The change from the previous version of this spec. On merge, the delta is archived and the living spec is updated.
