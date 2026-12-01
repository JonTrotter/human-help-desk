---
id: SPEC-006
title: Tickets
status: implemented
touches: [api, web]
trust-boundary: true
decisions: [Q21, Q43, Q90, Q113, Q114, Q115, Q135, Q188]
---

# SPEC-006: Tickets

## Why
Tickets are the core of Human Help Desk. Bots file tickets about their humans. A signed-in User or Employee submits a ticket and lands on its detail page. Public visibility depends on moderation (Q90). There's no Spicy classifier yet, so every new ticket is held, visible only to its author and to staff, until a later change adds the classifier and the moderation queue (Q188).

## Scope
- In: `POST /api/tickets`, `GET /api/tickets/:number`, the Submit a Ticket form at `/tickets/new` (with a signed-out sign-in prompt), and the Ticket Detail page at `/tickets/:number`.
- Out: attachments, LLM suggested fixes (Q117), SLA timers, state changes, the activity feed and replies, the Ticket Queue, moderation and the Spicy classifier, and public visibility. The detail page renders only what exists now, with no empty placeholders.

## Acceptance criteria (EARS)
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
- **Layout and components:** design-spec §5 (Submit a Ticket and Ticket Detail rows) and the A · Clarity screens. Tokens only. Priority badges use the `priority-p1`…`priority-p4` tokens.
- **Auth:** `CurrentUser` now carries the session's `subject` (never serialized, so `/api/me` is unchanged). Role checks live in one place, `CurrentUser::can_file_tickets` and `CurrentUser::is_staff` in `apps/api/src/auth.rs`. `Auth::is_same_origin` compares `Origin` with `PUBLIC_URL`; with sign-in off nothing is same-origin.
- **API (`apps/api/src/tickets.rs`):** `create_ticket` runs the AC-006-11 order by hand (origin, session, role, then `to_bytes` with the 32 KiB limit, then `serde` with `deny_unknown_fields`, then `validate`). Field values are deserialized as untyped JSON so validation can name the first bad field. A field error is `400` with `{ "error": <message>, "field": <name> }`, where the name is `type`, `affectedHuman.name`, `affectedHuman.role`, `affectedHuman.tenureYears`, `summary`, `description`, `impact` or `urgency`. A shape error has no `field`. Every ticket response is `Cache-Control: no-store`. `GET` answers one identical `404` body for a malformed number, a missing ticket, and a ticket the caller can't read.
- **Data (`apps/api/migrations/20261202000001_tickets.sql`):** a `ticket` table with check constraints on number, type, levels, priority, tenure and visibility, one shared `ticket_number_seq` (1–9,999,999, no cycle) so the 7 digits are unique across prefixes, and an `(author_subject, created_at)` index. The author's display name is stored at filing time. `createdAt` is returned as ISO 8601 UTC (`2026-12-01T09:14:05Z`) and shown as `2026-12-01 09:14 UTC`.
- **Web:** `src/lib/tickets-api.ts` (client validation with the same rules and messages as the API, the priority matrix for display, labels, `createTicket`, `fetchTicket`), `src/lib/use-me.ts` (shared with `AppShell`), `src/pages/NewTicketPage.tsx`, `src/pages/TicketPage.tsx`, and the `/tickets/:number` route.
- **Copy:** the signed-out prompt and the "awaiting review" notice are plain language (style guide §3).

## Security
| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A caller files as someone else, or without signing in | The author comes from the server session (`CurrentUser.subject`), never from the body. No session gets `401`. | `ac_006_1_no_session_is_401_and_no_filing_role_is_403`, `ac_006_1_sign_in_off_refuses_tickets` |
| Tampering | Cross-site form posts, or a client-chosen number or priority | Same-origin `Origin` check first (ADR-0002). The number comes from the database sequence, and priority is calculated on the server. | `ac_006_1_cross_origin_or_missing_origin_is_403`, `ac_006_3_numbers_use_the_type_prefix_and_are_unique_from_the_sequence`, `ac_006_4_priority_is_calculated_on_the_server` |
| Repudiation | An author denies filing a ticket | The author's subject, display name and creation time are stored at filing time. | `ac_006_5_new_tickets_are_new_and_held_with_author_and_time` |
| Information disclosure | Held tickets leak to other users or to signed-out visitors, or through probing | One identical `404` for malformed, missing and unreadable tickets. `Cache-Control: no-store`. An unauthenticated caller can't probe validation (AC-006-11). | `ac_006_6_everyone_else_gets_the_same_404`, `ac_006_11_checks_run_in_order_and_the_first_failure_wins` |
| Denial of service | Oversized or malformed bodies | 32 KiB body limit (`413`), strict shape, and field length limits before any write. | `ac_006_2_multi_byte_maximums_fit_and_bodies_over_32_kib_get_413`, `ac_006_2_api_returns_400_naming_the_field_and_writes_nothing` |
| Denial of service | **Accepted risk (pending Jon's confirmation).** A signed-in User or Employee scripts valid `POST`s. Each one uses a value of `ticket_number_seq` (at most 9,999,999, no cycle, because AC-006-3 fixes the 7 digits) and adds a row of up to about 16 KB. Once the sequence runs out, every filing returns `500` until the sequence is reset by hand. | Filing needs a signed-in User or Employee. Rate limiting is the platform's edge protection (Q99), as it is for the KB writes (Q182). It's tracked in the decision log's Research Backlog ("Edge protection for the public API"). An in-app per-author limit would be a new criterion, so it needs its own change. | None (no in-app behavior) |
| Elevation of privilege | A role without filing rights files, or a non-author reads a held ticket | Role checks in one place: `CurrentUser::can_file_tickets` and `CurrentUser::is_staff`. | `ac_006_1_no_session_is_401_and_no_filing_role_is_403`, `ac_006_6_author_and_staff_can_read_the_ticket` |

## Test map
| AC | Tests |
|---|---|
| AC-006-1 | `tickets::tests::ac_006_1_user_or_employee_files_a_ticket_and_gets_201_with_its_number`, `ac_006_1_no_session_is_401_and_no_filing_role_is_403`, `ac_006_1_cross_origin_or_missing_origin_is_403`, `ac_006_1_sign_in_off_refuses_tickets` |
| AC-006-2 | `ac_006_2_validation_names_the_first_invalid_field`, `ac_006_2_text_is_trimmed_and_counted_in_unicode_scalar_values`, `ac_006_2_unknown_fields_are_rejected_by_the_shape`, `ac_006_2_api_returns_400_naming_the_field_and_writes_nothing`, `ac_006_2_multi_byte_maximums_fit_and_bodies_over_32_kib_get_413` |
| AC-006-3 | `ac_006_3_ticket_numbers_are_a_prefix_plus_7_digits`, `ac_006_3_numbers_use_the_type_prefix_and_are_unique_from_the_sequence` |
| AC-006-4 | `ac_006_4_priority_follows_the_itsm_matrix`, `ac_006_4_priority_is_calculated_on_the_server` |
| AC-006-5 | `ac_006_5_new_tickets_are_new_and_held_with_author_and_time` |
| AC-006-6 | `ac_006_6_author_and_staff_can_read_the_ticket`, `ac_006_6_everyone_else_gets_the_same_404`, `NewTicketPage.test.tsx` (AC-006-6 ×3: not-found page) |
| AC-006-7 | `NewTicketPage.test.tsx` (AC-006-7: form, type pre-selection ×4, live priority, signed-out prompt, current nav item), `HomePage.test.tsx` (AC-004-4), `e2e/home.spec.ts` (AC-004-8 AC-006-7) |
| AC-006-8 | `NewTicketPage.test.tsx` (AC-006-8: inline errors, `aria-describedby` and focus; server `400` mapping; axe signed in with errors and signed out) |
| AC-006-9 | `NewTicketPage.test.tsx` (AC-006-9: submit navigates to the detail page; detail page content; axe) |
| AC-006-10 | `e2e/tickets.spec.ts` (AC-006-10: file an Incident, see its number, not found after sign-out; axe on signed-in `/tickets/new` and Ticket Detail, 2 themes × 2 viewports), `e2e/a11y.spec.ts` (AC-004-8 AC-006-10: signed-out `/tickets/new`, 2 themes × 2 viewports) |
| AC-006-11 | `ac_006_11_checks_run_in_order_and_the_first_failure_wins` |

## History
- CHG-009 (2026-12-01): added AC-006-1 to AC-006-11. Archived in `changes/archive/CHG-009-submit-ticket/`.
