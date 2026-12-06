# CHG-044: Internal notes on tickets

- Spec: SPEC-006 (Tickets), `touches: [api, web, db]`, `trust-boundary: true` (set since CHG-009; this change sits on it because it adds a write route and a new read rule: a note on a ticket must reach Agents, Moderators and Admins and never the ticket's author, a signed-out visitor or the public). Adds AC-006-97 to AC-006-104. Modifies AC-006-20, AC-006-23, AC-006-24, AC-006-26 and AC-006-46; SPEC-009's AC-009-11, AC-009-15, AC-009-26, AC-009-27, AC-009-28, AC-009-29 and AC-009-46; SPEC-003's AC-003-41; SPEC-011's AC-011-5.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. The one migration adds a column and a constraint; migrations aren't gated.
- Depends on: CHG-009 and CHG-015 (tickets, replies and their route), CHG-019 (the moderation pipeline), CHG-022 (public tickets and `is_public`), CHG-026 (deleting rejected text), CHG-027 (appeals), CHG-032 (self-serve Agent and the names rule in Q378) and CHG-033 (export and erasure), all merged. **Independent of CHG-043's build** (PR #120, open): it edits none of that PR's files (`apps/api/src/kb.rs`, `apps/web/e2e/kb.spec.ts`, `specs/SPEC-001-knowledge-base.md`) apart from the shared docs (`docs/features.md`, `docs/discovery/decision-log.md`, `docs/build-journal.md`). **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open), PR #63 and issue #119: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q89 (Moderators are out of character), Q116 (parody the genre), Q203 (a reply has its ticket's audience), Q204 (who replies, and internal notes left for later), Q229 (who reads published text), Q257 (nothing public without the classifier or a Moderator), Q266 (the Privacy Policy changes with the code), Q371 (Agent is self-serve), Q378 (names), and Q463 to Q469 (this change).

## Why
Every help desk the site parodies (Q116) has internal notes: the line an agent writes under a ticket that the requester never sees. Q204 promised them in CHG-015 ("Internal notes (staff only) are a later change"), and SPEC-006's Scope has listed them as out ever since. Today an Agent who wants to say something about a ticket can only say it to the requester, in a reply that may go public.

- **The joke has no stage.** The genre's best material is what staff say about the requester behind their back ("Internal note: the human's printer is fine. The human is not."). With replies only, every Agent line is written to the bot who filed the ticket.
- **Agents have no way to talk to each other.** Since Q371, anyone can be an Agent, and several Agents can reply on one ticket. There's nowhere to leave a hand-off ("Tried turning the human off and on again. No change.") that isn't also sent to the requester.
- **It reuses what's built.** A note is a reply with a different audience. Moderation, held review, appeals, deleting rejected text, export and erasure all already work on `ticket_reply`; one column and one read rule give notes all of it.

It's chosen over the other candidates (Q463). An Admin page for Agent grants (Q379) closes a small gap: Agent is self-serve (Q371), suspending an account already works in Keycloak, and it needs its own design and a new staff route on the trust boundary. A sort menu in the queue gains little while the queue is newest first and the Show menu narrows it, and no one has asked for another order. The CHG-042 leftovers (Q457: compare links in the editor and on the moderation card, word-level highlighting) are refinements of a page that shipped hours ago. The CHG-043 leftovers (Q462) and "This fixed it" (Q442) edit `kb.rs`, which PR #120 is editing. Cookieless analytics (Q154) has no vendor picked and no production traffic before PR #72. The CHG-042 follow-ups in issue #119 are a fix, not a change. This change completes the ticket model with the genre's most recognizable feature, settles the "who is staff" question Q204 left open, depends only on merged work, touches no gated path and adds nothing to Jon's merge queue. The "Generated" badge, the app-side `acr`/`amr` check and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** a new migration adding `ticket_reply.internal` and a constraint; `tickets/replies.rs` (the notes route, the read rule, `internal` in the reply shape); `tickets.rs` (`canAddNote`, the route in the router); `auth.rs` (`can_add_note`, `reads_notes`); `moderation/worker.rs`, `moderation.rs` and `moderation/appeals.rs` (the three places that set `is_public`, and `internal` on held cards); `account/export.rs` (`internal` on exported replies); `lib/tickets-api.ts`, `pages/ticket/TicketActivity.tsx`, `pages/TicketPage.tsx`, `pages/ModerationPage.tsx`, `lib/legal-content.ts`; a new `e2e/ticket-notes.spec.ts`.
- **Unchanged:** `POST /api/tickets/:number/replies` and its "exactly one field" rule (AC-006-21); who replies (AC-006-20); who reads a ticket (AC-006-6, AC-009-9, AC-009-30); who sees names (Q378); the queue, Home and every list (replies and notes never appear there, AC-006-23); scripted events and the SLA (a note changes no ticket field); the seed generator and demo tickets (they write no notes); the moderation worker's classifier and thresholds; retention and appeal rules (a note follows the reply rules exactly); erasure (`account/erase.rs` already covers every `ticket_reply` row).

## Delta (ADDED: SPEC-006 Tickets)

**Storage (Q465)**
- **AC-006-97**: A migration shall add `internal BOOLEAN NOT NULL DEFAULT false` to `ticket_reply` and a constraint `ticket_reply_internal_not_public_check CHECK (NOT (internal AND is_public))`. Existing rows stay replies. An internal note is a `ticket_reply` row with `internal = true`; every rule for replies (moderation, held review, appeals, deleting rejected text, export, erasure) applies to it unless a criterion below says otherwise. The 200-reply limit doesn't: it counts only replies (`internal = false`), and notes have their own limit of 50 (AC-006-24, AC-006-100). The migration is safe to replay (AC-001-18).

**Who writes and who reads (Q464)**
- **AC-006-98**: `CurrentUser::can_add_note(ticket_author_subject)` in `apps/api/src/auth.rs` shall be true when the caller holds `employee` and isn't the ticket's author (`is_author`). `CurrentUser::reads_notes(ticket_author_subject)` shall be true when the caller passes `sees_unpublished()` (Moderators and Admins), or holds `employee` and isn't the ticket's author. A User, a signed-out visitor and the ticket's own author (whatever roles they hold, unless they're a Moderator or Admin) never read or write notes. A Moderator or Admin without `employee` reads notes but doesn't write them (Q89, Q204).
- **AC-006-99**: `GET /api/tickets/:number` shall return a note in `replies` only to a reader who passes `reads_notes` and would get that row as a reply (AC-006-23, AC-006-41), or to the note's own author (`is_author_sql`). The rule is applied in the same SQL statement as the reply rule, never after fetching. Each reply gains `internal` (bool). The response gains `canAddNote` (`can_add_note`). Because a note is never public (AC-006-97), a signed-out visitor and every reader of a public ticket who fails `reads_notes` get no note, and no count, gap or field reveals that one exists.

**The route (Q465)**
- **AC-006-100**: When a caller sends `POST /api/tickets/:number/notes` with `{ "body": "…" }`, the API shall store an internal note and return `201` with it (the reply shape, `internal: true`) and `Location: /api/tickets/:number`. Its checks run in AC-006-21's order with AC-006-21's bodies and messages, except that step 4 uses `can_add_note`: a caller who can read the ticket but can't add a note gets `403` "Your account can't add internal notes to this ticket. Only Agents who didn't file it can." The note's `author_role` is `agent`. It starts `pending` and goes to the classifier like a reply (AC-009-9). A ticket holds at most 50 notes, counted separately from its 200 replies, under the same row lock (AC-006-24): the 51st note gets `409` "This ticket has reached 50 internal notes." and nothing is written. The reply limit counts only rows with `internal = false`, so notes never bring a requester's reply closer to the `409`. `POST /api/tickets/:number/replies` still accepts exactly one field, `body`, so `internal` sent there is a `400`.

**Never public (Q465)**
- **AC-006-101**: No path shall set `is_public` on a note: the worker's publish (AC-009-26), a Moderator's approve (AC-009-27), `make_public` (AC-009-29) and an appeal overturn (AC-009-46) each write `is_public = <their value> AND NOT internal` in their guarded update. A `make_public` on a note returns `409` "Internal notes can't be made public." and writes no decision row. The constraint in AC-006-97 is the backstop, not the mechanism: a test proves none of the four paths reaches it.

**Ticket Detail (Q466)**
- **AC-006-102**: In Activity, a note shall render as an Activity entry with, after the time, a badge with the Lucide `Lock` icon (decorative) and the text "Internal note", and a dashed border on the entry, so it's marked by text and shape, never by color alone (WCAG 1.4.1). Notes sit among replies in time order. The Moderator's per-entry control (AC-006-46) offers no "Make Public" on a note.
- **AC-006-103**: While `canAddNote` is `true`, the form at the end of Activity shall start with a native radio group, legend "Send as", options "Reply" (checked) and "Internal note". Choosing "Internal note":
  - changes the field's label to "Internal note" and its placeholder to "Write a note… the requester won't see it."
  - changes the caption to "Agents who didn't file this ticket, Moderators and Admins see internal notes. The requester doesn't, unless they're a Moderator or Admin. Anyone who signs in can choose to be an Agent."
  - changes the button to "Add note" ("Adding…" while sending) and sends to `/notes`
  - on `201`, appends the note, clears the field, keeps the choice and focus, and announces "Internal note added."; on `403` shows the API's message in the inline error; every other result as AC-006-27.

  The text in the field is kept when the choice changes. While `canAddNote` is `false`, there's no radio group and the form is AC-006-26's. A reader who can add a note but not reply can't exist (`employee` passes `can_reply_to`).

**The suite (Q468)**
- **AC-006-104** (E2E): The Playwright suite (`e2e/ticket-notes.spec.ts`), at both viewports, shall:
  - as `user`, file a ticket with a unique summary
  - as `employee`, open it, choose "Internal note", add a note with unique text, and see it with "Internal note"; then send a reply
  - as `user`, reload the ticket and see the reply but not the note's text or "Internal note"
  - as `moderator`, see the note with "Internal note" and no "Make Public" on it; make the ticket and the reply public (the local fake classifier never makes anything public, AC-009-26, and making a ticket public doesn't make its replies public, Q262)
  - signed out, open the ticket and see the reply but not the note
  - run axe on the ticket with a note and the form set to "Internal note", in both themes

## Delta (MODIFIED)
- **AC-006-20** (modified): replies are unchanged; notes have their own route and check (AC-006-100, AC-006-98).
- **AC-006-23** (modified): each reply carries `internal`; the response adds `canAddNote`; which notes a reader gets is AC-006-99.
- **AC-006-24** (modified): the 200 counts replies only (`internal = false`); notes have their own limit of 50 (AC-006-100).
- **AC-006-26** (modified): with `canAddNote`, the form adds "Send as" (AC-006-103).
- **AC-006-46** (modified): no "Make Public" on a note (AC-006-102).
- **AC-009-11** (modified): each held reply in `GET /api/moderation/queue` carries `internal`.
- **AC-009-15** (modified): the held card for a note says "Internal note on INC…" in place of "Reply on INC…", with the line "Approving it keeps it internal. It never becomes public."
- **AC-009-28** (modified): `make_public` on a note is `409` (AC-006-101).
- **AC-009-26**, **AC-009-27**, **AC-009-29**, **AC-009-46** (modified): `is_public` is never set on a note (AC-006-101).
- **AC-003-41** (modified): each exported reply carries `internal`. Notes written about the account by others aren't exported, as other people's replies aren't (AC-003-42).
- **AC-011-5** (modified): the Privacy Policy says Agents can add internal notes to a ticket; that the ticket's author doesn't see them unless they're a Moderator or Admin; that Agents, Moderators and Admins do, and anyone who signs in can choose to be an Agent; that notes are never public; and that they're checked, kept and deleted like replies.

## Design

```mermaid
flowchart LR
  agent["Agent (not the requester)"] -- "POST /tickets/:n/notes (new)" --> route["can_add_note, AC-006-21 checks"]
  route --> row["ticket_reply, internal = true, pending"]
  row --> worker["classifier (unchanged)"]
  worker -- "publish: is_public = x AND NOT internal" --> pub["published, never public"]
  worker -- "hold" --> mod["held card: 'Internal note on …'"]
  read["GET /tickets/:n"] -- "reply rule AND (NOT internal OR reads_notes OR own)" --> act["Activity: Lock badge, dashed border"]
```

- **A column, not a table.** A separate `ticket_note` table would need its own moderation kind, worker branch, held-queue arm, appeal arm, retention batch, export and erasure entries and registry row: seven files that already handle `ticket_reply`. A flag inherits all of them, and the risk moves to one place: every path that sets `is_public` (four, all listed in AC-006-101), each tested.
- **A route, not a field.** An `internal` field on the replies route would change AC-006-21's "exactly one field" rule and put two permissions behind one route. A separate route keeps each check simple, and the existing reply tests stay as they are.
- **"Staff" means the roles that already read a published ticket, minus its author.** Q204 deferred who staff are; since Q371 anyone can be an Agent, so a note is hidden from the requester and the public, not secret. Hiding it from the requester as a User or an Agent keeps the promise the feature makes ("the requester doesn't see it") even when the requester switches to Agent. Moderators and Admins read every note because they review every held one, including notes on tickets they filed themselves; the caption and the Privacy Policy say so.
- **Text and shape, not color.** A lock icon, the words "Internal note" and a dashed border carry the meaning; the radio group's caption says who reads it before the Agent writes.
- **No appeal or held-card redesign.** A note is moderated exactly as a reply. The held card only renames the item so a Moderator knows approving it won't publish it.

## Security
`trust-boundary: true`. One write route and one read rule are added; four existing writes gain a condition.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The requester, a User or a signed-out visitor reads a note, or learns one exists | One SQL statement applies the reply rule and `NOT internal OR reads_notes OR own`; notes are never public; no count or field reveals them (AC-006-99) | `tickets/tests/mod.rs`: `ac_006_99_requester_user_and_signed_out_never_get_a_note`, `ac_006_99_requester_who_becomes_an_agent_still_gets_no_note`, `ac_006_99_agents_moderators_and_admins_read_notes`; `e2e/ticket-notes.spec.ts`: `AC-006-104 internal notes reach staff and never the requester` |
| Information disclosure | A note becomes public through the classifier, an approve, `make_public` or an appeal overturn | Each update writes `is_public = … AND NOT internal`; `make_public` on a note is `409`; the `CHECK` is a backstop (AC-006-101) | `moderation/tests/public.rs`: `ac_006_101_real_backend_publish_leaves_a_note_private`, `ac_006_101_approve_leaves_a_note_private`, `ac_006_101_make_public_on_a_note_is_409_with_no_decision`; `moderation/tests/appeals.rs`: `ac_006_101_overturn_leaves_a_note_private`; `tickets/tests/mod.rs`: `ac_006_97_constraint_rejects_a_public_note` |
| Elevation of privilege | A User, the ticket's author, or a Moderator without `employee` writes a note | `can_add_note` at step 4 returns `403` (AC-006-98, AC-006-100) | `tickets/tests/mod.rs`: `ac_006_98_can_add_note_covers_every_role`, `ac_006_100_only_agents_who_didnt_file_it_add_notes` |
| Spoofing | A client marks a reply internal, or sets the author or role | The replies route still denies unknown fields; the notes route takes only `body`; author, role and status come from the session and server (AC-006-22, AC-006-100) | `tickets/tests/mod.rs`: `ac_006_100_replies_route_rejects_an_internal_field`, `ac_006_100_note_takes_only_body` |
| Information disclosure | A note shows an author's name to an Agent | Names follow `shows_author_name` unchanged (Q378) | `tickets/tests/mod.rs`: `ac_006_99_note_names_follow_the_reply_rule` |
| Tampering | Note text injects markup | Notes render through the reply entry as React text (AC-006-28) | `TicketActivity.test.tsx`: `AC-006-102 renders note text as text, not markup` |
| Denial of service | Notes flood a ticket or the held queue | At most 50 notes per ticket under the row lock, and the edge's `POST /api/*` rule (Q290) (AC-006-100) | `tickets/tests/mod.rs`: `ac_006_100_the_51st_note_is_409` |
| Information disclosure | The requester infers hidden notes from the reply limit (a `409` with fewer than 200 replies on screen) | The reply limit counts only `internal = false` rows; notes have a separate limit that only note writers can reach (AC-006-24, AC-006-100) | `tickets/tests/mod.rs`: `ac_006_100_notes_never_count_toward_the_requesters_200` (a ticket with 199 replies and 50 notes: the requester's 200th reply is `201`, the 201st is `409`) |

Repudiation: unchanged; the author comes from the session and every decision keeps its `moderation_decision` row.

**Accepted:** "internal" means hidden from the requester and the public, not confidential. Any signed-in account can choose Agent (Q371) and read notes on tickets it didn't file. Notes are in-character, moderated text; the composer's caption and the Privacy Policy say who reads them.

## Test plan
- **API** (`tickets/tests/mod.rs` against Postgres, `moderation/tests/public.rs`, `moderation/tests/appeals.rs`, `auth/tests/account.rs`): the roles, the read rule, the route's checks, the limit, the four `is_public` paths, the constraint, the held card's `internal`, and the export field.
- **Web** (`pages/ticket/TicketActivity.test.tsx`, `pages/ModerationPage.test.tsx`, `lib/tickets-api.test.ts`, `lib/legal-content.test.ts`): the note entry, the "Send as" form and each result, no Make Public on a note, the held card label, the Privacy Policy line, and axe in both themes at both widths.
- **E2E** (`e2e/ticket-notes.spec.ts`): AC-006-104.

| AC | Tests |
|---|---|
| AC-006-97 | `tickets/tests/mod.rs`: `ac_006_97_existing_replies_are_not_internal`, `ac_006_97_constraint_rejects_a_public_note` |
| AC-006-98 | `tickets/tests/mod.rs`: `ac_006_98_can_add_note_covers_every_role`, `ac_006_98_reads_notes_covers_every_role` |
| AC-006-99 | `tickets/tests/mod.rs`: `ac_006_99_requester_user_and_signed_out_never_get_a_note`, `ac_006_99_requester_who_becomes_an_agent_still_gets_no_note`, `ac_006_99_agents_moderators_and_admins_read_notes`, `ac_006_99_note_author_reads_own_pending_note`, `ac_006_99_note_names_follow_the_reply_rule`, `ac_006_99_can_add_note_in_the_response` |
| AC-006-100 | `tickets/tests/mod.rs`: `ac_006_100_note_returns_201_internal`, `ac_006_100_only_agents_who_didnt_file_it_add_notes`, `ac_006_100_note_takes_only_body`, `ac_006_100_replies_route_rejects_an_internal_field`, `ac_006_100_the_51st_note_is_409`, `ac_006_100_notes_never_count_toward_the_requesters_200`, `ac_006_100_note_goes_to_the_classifier` |
| AC-006-101 | `moderation/tests/public.rs`: `ac_006_101_real_backend_publish_leaves_a_note_private`, `ac_006_101_approve_leaves_a_note_private`, `ac_006_101_make_public_on_a_note_is_409_with_no_decision`; `moderation/tests/appeals.rs`: `ac_006_101_overturn_leaves_a_note_private` |
| AC-006-102 | `TicketActivity.test.tsx`: `AC-006-102 a note shows the Internal note badge and dashed border`, `AC-006-102 no Make Public on a note`, `AC-006-102 renders note text as text, not markup` |
| AC-006-103 | `TicketActivity.test.tsx`: `AC-006-103 Send as shows only with canAddNote`, `AC-006-103 Internal note changes label, placeholder, caption and button and keeps the text`, `AC-006-103 a note is sent to notes and announced`, `AC-006-103 a 403 shows the API message`, `AC-006-103 has no axe violations with Internal note chosen, in both themes (desktop true/false)`; `lib/tickets-api.test.ts`: `sendNote posts to notes` |
| AC-006-104 | `e2e/ticket-notes.spec.ts`: `AC-006-104 internal notes reach staff and never the requester` (with axe in both themes) |
| AC-006-20, -23, -24, -26 | the existing `ac_006_20_*` to `ac_006_24_*` tests and AC-006-26 web tests, unchanged; the AC-006-99 and AC-006-100 tests |
| AC-006-46 | `TicketActivity.test.tsx`: `AC-006-102 no Make Public on a note` |
| AC-009-11 | `moderation/tests/public.rs`: `ac_009_11_queue_marks_a_held_note` |
| AC-009-15 | `ModerationPage.test.tsx`: `AC-009-15 a held note's card says Internal note and that approval keeps it internal` |
| AC-009-26, -27, -28, -29, -46 | the AC-006-101 tests; the existing tests for each, unchanged |
| AC-003-41 | `auth/tests/account.rs`: `ac_003_41_export_marks_internal_notes` |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says who reads internal notes` |

## Delta notes
- **SPEC-006:** a new section "Internal notes (CHG-044)" at the end, after CHG-038's section, with these criteria, the security table and the test map, and a line in Delta. The Scope's "Out" drops "internal notes"; "In" names `POST /api/tickets/:number/notes`. `touches` becomes `[api, web, db]`; `trust-boundary` stays `true`. `decisions` adds Q463 to Q469. SPEC-009, SPEC-003 and SPEC-011 each get a modified line.
- **New:** `apps/api/migrations/<next>_ticket_internal_notes.sql`, `apps/web/e2e/ticket-notes.spec.ts`. **Changed:** `apps/api/src/auth.rs`, `apps/api/src/tickets.rs`, `apps/api/src/tickets/replies.rs`, `apps/api/src/moderation.rs`, `apps/api/src/moderation/worker.rs`, `apps/api/src/moderation/appeals.rs`, `apps/api/src/account/export.rs`, their tests; `apps/web/src/lib/tickets-api.ts`, `apps/web/src/pages/ticket/TicketActivity.tsx`, `apps/web/src/pages/TicketPage.tsx`, `apps/web/src/pages/ModerationPage.tsx`, `apps/web/src/lib/legal-content.ts`, their tests.
- **Copy:** "Send as", "Reply", "Internal note", the note placeholder and caption, "Add note", "Adding…", "Internal note added.", the `403` and `409` messages, "Internal note on …" and its held-card caption, and the Privacy Policy sentence. Plain language in auth and policy copy; the placeholder may joke, as the reply placeholder does.
- **`docs/features.md`:** CHG-044 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** the reply row's audience line. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q469)
Notes written by Moderators without `employee`; notes on Knowledge Base articles or in the moderation queue; @mentions, notifications or assignment; editing or deleting a note; converting a note to a reply or back; a notes-only filter in Activity; notes in the Ticket Queue, its search or Home; seed or generated notes; marking a note on the appeal card. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q463 to Q469 are logged 🟡 for you to override, in particular Q463 (this change next, over an Admin page for Agent grants, a sort menu and the CHG-042 leftovers) and Q464 ("staff" for notes means Agents who didn't file the ticket, plus Moderators and Admins; since Agent is self-serve, a note is hidden from the requester and the public, not confidential).
