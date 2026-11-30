---
id: SPEC-001
title: Knowledge Base
status: approved
touches: [web, api]
trust-boundary: false
decisions: [Q150, Q123, Q129, Q134, Q178, Q179]
---

# SPEC-001: Knowledge Base

## Why
The Knowledge Base is the first real page of Human Help Desk. Bots browse and search articles about fixing their humans. It is the smallest vertical slice of the approved design, covering the API, the page and the states, and it establishes the patterns every later page follows.

## Scope
- In: `GET /api/kb/articles` (list, search, category filter, popularity order), the `/kb` page (search, 6 category cards, Popular articles), and the loading, empty and error states.
- Out: the article page (`/kb/:number`), the editor, Postgres persistence (CHG-002), sign-in, and the content workstream's final copy (Q147).

## Acceptance criteria (EARS)
Living criteria are added here by change folders in `changes/`.
