# CHG-009: Submit a Ticket (core)

- Spec: SPEC-006 (new: Tickets), `trust-boundary: true`
- Status: implemented
- Depends on: CHG-006 (sign-in, #34) and CHG-007 (Home portal, which creates SPEC-004 and `/tickets/new`). Don't open the build issue until both have merged.
- Decisions: Q21, Q43 (Users and Employees file tickets), Q113 (types), Q114 (P1–P4), Q115 (states), Q90 (spicy content is held until approved), Q135 (demo-functional), Q188 (every new ticket is held until the Spicy classifier exists)

## Why
Tickets are the core of Human Help Desk. Bots file tickets about their humans. This change makes filing real: a signed-in User or Employee submits a ticket and lands on its detail page. Public visibility depends on moderation (Q90). There's no Spicy classifier yet, so every new ticket is held, visible only to its author and to staff, until a later change adds the classifier and the moderation queue (Q188).

## Delta (ADDED: SPEC-006)

**API**
- **AC-006-1**: When a signed-in User or Employee sends `POST /api/tickets` with `type`, `affectedHuman` (`name`, `role` and `tenureYears`), `summary`, `description`, `impact` and `urgency`, the API shall create the ticket and return `201` with its `number`. If there's no session, it shall return `401`. If the session has no `user` or `employee` role, it shall return `403`. State-changing requests need a same-origin `Origin` header (ADR-0002), or they get `403`. Moderators and Admins file tickets only if they also hold `user` or `employee`. Filing is a User or Employee action (Q43), and reading is broader (AC-006-6).
- **AC-006-11**: The API shall run checks in this order, and the first failure wins:
  1. `Origin` (`403`)
  2. session (`401`)
  3. role (`403`)
  4. body size (`413`)
  5. JSON shape and unknown fields (`400`)
  6. field validation (`400`)

  So an unauthenticated or cross-origin caller can never probe body validation.
- **AC-006-2**: The API shall validate every field before writing, and return `400` with the JSON error body naming the first invalid field:
  - `type` is one of `incident`, `request`, `problem` or `change`
  - lengths are counted in Unicode scalar values (Rust `chars()`). Every text field is trimmed of leading and trailing whitespace before checking and storing, and a whitespace-only value counts as empty
  - `summary` is 5–120 after trimming
  - `description` is 10–4000 after trimming
  - `affectedHuman.name` is 1–60 and `role` is 1–60, both after trimming
  - `tenureYears` is an integer from 0 to 80
  - `impact` and `urgency` are each `high`, `medium` or `low`
  - unknown fields are rejected
  - bodies over 32 KiB get `413`. That leaves room for a 4000-scalar description of 4-byte characters (16,000 bytes) plus the other fields. Add boundary tests at exactly the maximum length with multi-byte characters, and at the maximum length plus one.
- **AC-006-3**: The ticket number shall be the type's prefix (`INC`, `REQ`, `PRB` or `CHG`) plus 7 digits, unique across all tickets, from a database sequence (never computed by the client).
- **AC-006-4**: Priority shall be calculated on the server from impact and urgency using the standard ITSM matrix. The submitted value is never trusted.

  | Impact × urgency | high | medium | low |
  |---|---|---|---|
  | high | P1 | P2 | P3 |
  | medium | P2 | P3 | P4 |
  | low | P3 | P4 | P4 |
- **AC-006-5**: A new ticket shall start in state `new`, with visibility `held` (Q188). It records the author and the creation time.
- **AC-006-6**: When a client requests `GET /api/tickets/:number`, the API shall return the ticket (number, type, summary, description, affected human, priority, state, created time, and the author's display name) to its author or to an Employee, Moderator or Admin. Anyone else gets `404`, signed in or not, so held tickets aren't revealed. A malformed number also gets `404`.

**Page**
- **AC-006-7**: `/tickets/new` shall show the Submit a Ticket form (design-spec §5):
  - type radio cards, pre-selected from a valid `?type=` (CHG-007's rule)
  - Affected human fields, Summary and Description
  - Impact and Urgency selects, with a live, read-only calculated priority showing `P1`–`P4` in mono with its label
  - a submit button

  Signed out, the page shall show a plain-language prompt to sign in, with a button that returns here afterwards. This replaces CHG-007's "not open yet" state.
- **AC-006-8**: Every field shall have a visible label. Errors show inline, tied to the field with `aria-describedby`, with focus moved to the first invalid field. Server `400` errors map to the same inline messages.
- **AC-006-9**: After submitting, the app shall go to `/tickets/:number`. That page shows the breadcrumb, the number in mono, the H1 summary, type, priority and state badges (state uses the deadpan label from the style guide), the description, and a Details panel (affected human formatted as "Name (Role, N yrs)", priority, type, and created time in ISO UTC). It also shows a notice that the ticket is awaiting review and visible only to the author and staff.
- **AC-006-10** (E2E): The Playwright suite shall sign in as the seeded `user` account, file an Incident, land on its detail page and see its number. It then signs out and confirms the ticket's URL shows not-found. axe runs on `/tickets/new` (signed in and out) and on the detail page, in both themes at both viewports.

## Design
- **Layout and components:** design-spec §5 (Submit a Ticket and Ticket Detail rows) and the A · Clarity screens. Tokens only.
- **Out of scope:** attachments, LLM suggested fixes (Q117), SLA timers, state changes, the activity feed and replies, the Ticket Queue, moderation and the Spicy classifier, and public visibility. Each comes in later changes. The detail page renders only what exists now. There are no empty placeholders for activity or the SLA meter.
- **Auth:** use CHG-006's `CurrentUser` extractor (deny by default). Role checks live in one place.
- **Data:** a new migration with a `ticket` table (number unique, type, summary, description, affected-human columns, impact, urgency, priority, state, visibility, author subject, created_at) and one sequence per prefix or a shared sequence. Index `(author, created_at)` for the queue later.
- **Copy:** the style guide covers ticket types, priority labels, state labels, identifiers and timestamps. The signed-out prompt and the "awaiting review" notice are plain language (style guide §3), not jokes.

## Delta notes
- New `specs/SPEC-006-tickets.md`, with status `implemented`, `trust-boundary: true`, and AC-006-1 to AC-006-11.
- SPEC-004's AC-004-5 and AC-004-9 change: `/tickets/new` now shows the form, or the sign-in prompt when signed out. The type pre-selection follows the same strict-slug rule, and the raw value is never echoed. Mark them MODIFIED in SPEC-004, and update their tests.
