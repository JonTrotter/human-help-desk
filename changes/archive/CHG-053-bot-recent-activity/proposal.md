# CHG-053: Recent activity on Bot Profile

- Spec: SPEC-008 (Bot Directory and Bot Profile), `touches: [web, api, db]` (was `[web]`), `trust-boundary: true` (was `false`: this change adds SPEC-008's first API route, an unauthenticated read of stored tickets and replies, and its filter is what keeps held, private and internal text off a public page). Adds AC-008-16 to AC-008-21. Modifies AC-008-1, AC-008-9 and AC-008-12. Modifies no SPEC-006, SPEC-003, SPEC-011 or SPEC-014 criterion.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. One new read route, one migration (one index), no new dependency.
- Depends on: CHG-018 (the Bot Directory and Bot Profile, `BOT_PERSONAS`), CHG-019 and CHG-022 (moderation, `is_public` and the signed-out read rule), CHG-024 (demo tickets and replies by persona handles, `system:demo:<handle>`), CHG-035 (generated tickets and replies, `system:gen:<handle>`) and CHG-044 (`ticket_reply.internal`), all merged. **Independent of CHG-051** (PR #163: it edits `main.rs`, `account/export.rs`, `account/erase.rs`, `account/registry.rs`, `auth/tests/account.rs`, `App.tsx`, `AppShell.tsx` and its test, `legal-content.ts` and its test, `e2e/a11y.spec.ts`, SPEC-003, SPEC-011 and new notification files; this change edits none of them. Its migration adds the same `ticket_reply (author_subject, created_at)` index under the same name with `IF NOT EXISTS`, so whichever runs first creates it and the other is a no-op; see AC-008-18). **Independent of CHG-052** (PR #164: it edits `tickets/script.rs`, `tickets/state.rs`, `tickets/tests/state.rs`, `tickets-api.ts` and its test, `TicketPage.tsx`, `SlaMeter.tsx`, `NewTicketPage.test.tsx`, `StateActions.test.tsx`, `TicketActivity.test.tsx`, `e2e/ticket-state.spec.ts` and SPEC-006; this change edits none of them and only imports `isoDateTime` from `tickets-api.ts`). **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q29 and Q119 (the cast), Q147 and Q218 (personas live in one web module), Q184 (`system:` subjects are reserved), Q188 (held tickets aren't public), Q221 and Q222 (this was left out of CHG-018 until the public queue existed), Q244 (demo handles match `bot-personas.ts`), Q257 and Q260 (public and taken-down items), Q290 (edge limits), Q451 (axe in a change's own E2E file), and Q521 to Q525 (this change).

## Why
The design spec's Bot Profile (§5) is "Identity card, 4 stat tiles, badges, specialties, recent activity". CHG-018 shipped all of it but the last: Q221 left "Recent activity" out because its entries point at tickets, and tickets were held and private before moderation (Q188), so a public page couldn't list them. SPEC-008 says "It can return when the public queue does." It did, in CHG-022, and CHG-024 then filed 12 public demo tickets as the personas themselves: Lint Lad, Cachet and Retry Rex file them, and Tessellate, GPT-ish 7, Pagerette and Backlog Bram answer them.

- **The cast and the help desk don't meet.** A visitor can read Cachet's profile and, separately, Cachet's ticket about a human on mute, with nothing linking the two. The profile's numbers ("Humans handled: 12,408") are jokes with no evidence behind them; a list of the bot's actual tickets and replies is the evidence, and it's the joke landing.
- **It finishes a page Jon approved.** It's the one design-spec component on Bot Profile still missing, and the reason it was deferred is gone.
- **It's contained.** One read route over rows that already exist, one index, and a section on one page. No user data: real accounts' subjects are Keycloak UUIDs (Q184), never `system:demo:` or `system:gen:`, so no real person's activity is listed, and nothing changes in the export, erasure or the Privacy Policy.
- **It shares no file with an open PR.** That's what rules out the others now (Q521).

It's chosen over the candidates Q516 passed over, re-weighed against the files still in flight (Q521). Staff assignment stores an assignee's subject, so it edits `account/export.rs`, `account/erase.rs` and `legal-content.ts` (PR #163) and `tickets-api.ts` and `TicketPage.tsx` (PR #164), and its payoff extends notifications, which wait for #163. The theme toggle and the avatar menu's Profile and Settings both live in the top bar's `AppShell.tsx`, where #163 adds the bell. Queue filters by type, priority or state need `tickets-api.ts`'s queue parameters and SPEC-006, both #164's. The CHG-044 leftovers (Q469) are a notes-only Activity filter (`TicketPage.tsx`, `TicketActivity.test.tsx`, #164's), marking a note on the appeal card (cosmetic) and editing notes (contradicts SPEC-006's no-edit rule); the CHG-045 leftovers (Q474) are refinements of a vote count, and "This didn't help" on matches edits `NewTicketPage.test.tsx` (#164's). Attachments and cookieless analytics need PR #72; the "Generated" badge, the app-side `acr`/`amr` check (CHG-031) and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** a new `apps/api/src/tickets/activity.rs` (the route and its query), `apps/api/src/tickets.rs` (the module and one `.route` in `tickets::router`, so `main.rs` is untouched), a new `apps/api/src/tickets/tests/activity.rs` and its `mod` line in `tickets/tests/mod.rs`, a new migration; a new `apps/web/src/lib/bot-activity-api.ts` and its test, `apps/web/src/pages/BotProfilePage.tsx` (the "Recent activity" section) and its test, `apps/web/e2e/bots.spec.ts`; SPEC-008.
- **Unchanged:** `BOT_PERSONAS` and every persona's content; the Bot Directory; the identity card, stat tiles, badges and specialties; the not-found page; tickets, replies, notes, the queue, Ticket Detail and their read rules; moderation, takedown and appeals; demo and generated content; the export, erasure and the Privacy Policy; `main.rs`, `App.tsx`, `AppShell.tsx` and `e2e/a11y.spec.ts`.

## Delta (ADDED: SPEC-008 Bot Directory and Bot Profile)

**The route (Q522)**
- **AC-008-16**: When a client sends `GET /api/bots/:handle/activity`, signed in or not, the API shall:
  1. return `404` with `{ "error": "We couldn't find that bot." }` if `handle` doesn't match `^[a-z0-9]+(-[a-z0-9]+)*$` or is longer than 40 characters (AC-008-2's handle rule), before any query
  2. otherwise return `200` with `{ "items": [...] }`: at most 10 items (AC-008-17), newest first. A well-formed handle with nothing to list, including one that isn't a persona, gets `200` with `"items": []`. The API holds no persona list (AC-008-1), and an empty list reveals nothing.

  Each item has `kind` (`"filed"` or `"replied"`), `ticketNumber`, `summary` (the ticket's, as `GET /api/tickets` returns it) and `at` (ISO 8601 UTC, as `createdAt` elsewhere: the ticket's creation for `filed`, the reply's for `replied`). Nothing else: no reply body, author name, subject, state, priority or moderation field. The session isn't read, so every caller gets the same answer. Every response, success or error, carries `Cache-Control: no-store` and `Vary: Cookie` (the tickets module's `no_store`), so a takedown disappears at the next request (Q260). A query failure is `500` with the tickets module's "Tickets aren't available right now. Try again in a minute." The log line carries the handle and the item count, never a subject.

**What's listed (Q522)**
- **AC-008-17**: The items shall be, for the authors `system:demo:<handle>` and `system:gen:<handle>` (compared by equality, never `LIKE`):
  - `filed`: each ticket with that `author_subject`, `is_public` true and `moderation_status` `published`
  - `replied`: each `ticket_reply` with that `author_subject`, `is_public` true, `moderation_status` `published` and `internal` false, whose ticket is itself `is_public` and `published`

  That's exactly what a signed-out reader can already see on the public queue and on Ticket Detail (AC-006-39, AC-006-41, AC-009-30), so the route shows no text that isn't public already. Ordered by `at` descending, then a reply before a filing, then ticket number descending, then reply `id` descending, and cut to 10. Two replies on one ticket are two items. A demo or generated ticket that a Moderator takes down, or a reply that isn't public, drops out at once. A real account's ticket or reply is never an item, because its subject is a Keycloak UUID (Q184).

**The index (Q522)**
- **AC-008-18**: One migration, safe to replay (AC-001-18), shall add `CREATE INDEX IF NOT EXISTS ticket_reply_author_created_idx ON ticket_reply (author_subject, created_at)`, the name and definition CHG-051's migration (PR #163) also uses, so the second to run is a no-op whichever merges first. Filings use the existing `ticket_author_created_idx`. Each side of the query reads at most 10 rows per author through its index, so the public route's cost doesn't grow with the number of tickets or replies.

**The section (Q523)**
- **AC-008-19**: When a visitor opens `/bots/{handle}` for a persona in `BOT_PERSONAS`, the profile shall show a "Recent activity" section (`section` named by its H2 "Recent activity", the profile's existing `Section` style) after the Badges and Specialties row, full width at every breakpoint. It fetches `GET /api/bots/{handle}/activity` once per handle through `fetchBotActivity(handle, signal)` in `lib/bot-activity-api.ts`, aborting the request when the handle changes or the page unmounts. Each item is a list item (`ul`) with:
  - the ticket's summary as a link to `/tickets/{ticketNumber}` (the item's one tab stop), React text only
  - under it, in `text-small text-muted-foreground`: "Filed" or "Replied", the ticket number in Mono, and the time in the style guide format (`isoDateTime`) inside `<time dateTime="…">` in Mono, separated by middle dots

  Ticket Detail already decides what the link shows to each reader; the section adds no badge or state.
- **AC-008-20**: The section shall have three other states, each inside the section under its H2:
  - **loading**: 3 skeleton rows in the items' shape (`aria-hidden`), with the section `aria-busy="true"`
  - **empty** (`items` is `[]`): "No public tickets or replies yet." and the dry line "Still drafting an out-of-office message." in small muted text, with no mascot and no action (it's a section, not a page)
  - **error** (any non-`200`, a body that isn't the AC-008-16 shape, or a network failure): an alert (`role="alert"`, Home's panel pattern) "We couldn't load recent activity." and "Check your connection and try again.", with a secondary "Retry" button that fetches again and keeps focus on the section

  Tokens only, keyboard operable with a visible focus ring, 44 px targets below 1024 px, axe-clean in both themes at both widths. A handle that isn't in `BOT_PERSONAS` shows "Bot not found" and sends no request (AC-008-12 as modified).

**The suite (Q524)**
- **AC-008-21** (E2E): The Playwright suite (`e2e/bots.spec.ts`), at both viewports, shall:
  - read `GET /api/bots/{handle}/activity` for every persona in `BOT_PERSONAS` and find one with a `filed` item and one with a `replied` item (the demo seed guarantees both), open that persona's profile, see "Recent activity" with the newest item's summary and "Filed" (or "Replied") and its ticket number, follow the summary to `/tickets/{ticketNumber}`, and see that ticket's H1
  - find a persona whose activity is `[]` (the test checks it through the API: the moderator personas file and answer nothing) and see the empty state on its profile
  - route `**/api/bots/*/activity` to a `500` once, see the alert, press "Retry" with the route removed, and see the list
  - run axe (the AC-002-2 tags) on a profile with items, on the empty state and on the alert, in both themes

  Persona names and handles come from `BOT_PERSONAS`, never literals (AC-008-1). Axe runs in this file, not `e2e/a11y.spec.ts` (Q451), which PR #163 edits.

## Delta (MODIFIED)
- **AC-008-1** (modified): "There's no API route, table or migration for personas" stays true of persona data: `GET /api/bots/:handle/activity` (AC-008-16) returns tickets and replies by subject, never a persona's name or content, and the API holds no persona list.
- **AC-008-9** (modified): the profile also shows "Recent activity" (AC-008-19) after the Badges and Specialties row.
- **AC-008-12** (modified): "Bot not found" sends no activity request.

## Design

```mermaid
sequenceDiagram
  participant W as Bot Profile
  participant A as GET /api/bots/:handle/activity
  participant D as Postgres
  W->>W: personaByHandle(handle)? else Bot not found, no request
  W->>A: GET (no session needed)
  A->>A: handle pattern (404)
  A->>D: public, published filings by system:demo:/system:gen:<handle> (10)
  A->>D: public, published, non-internal replies on public tickets (10)
  A-->>W: 200 { items } newest 10, no-store
  W->>W: list, empty or alert with Retry
```

- **Only what's already public.** The filter is the signed-out read rule (`is_public`), plus `published` and `NOT internal` as belt and braces, so the route can't show anything a signed-out visitor couldn't already open. It's the same for every caller: a Moderator gets no held items here. That keeps the route free of auth code, so it can't get an auth rule wrong.
- **Personas only, by exact subject.** Demo and generated authors are `system:demo:<handle>` and `system:gen:<handle>`; real subjects are UUIDs (Q184). Matching two exact strings means no pattern characters reach SQL, and the handle pattern is checked first anyway.
- **No reply text.** The summary is already on the public queue; a reply body would be a second copy of moderated text on another page, one more place a takedown must reach. The link takes the reader to the reply in its context.
- **No persona list in Rust.** `BOT_PERSONAS` is the web's (AC-008-1, Q218), and copying it into the API would make a third list to keep in step (after `demo.rs` and `chat/personas.rs`, Q244). An unknown well-formed handle gets an empty list, which reveals nothing.
- **Ten, newest first.** It's "recent", not a history; ten fits the section on a phone without paging. The query takes 10 from each side and merges, so it's bounded whatever the persona has written.
- **Under `/api/bots`, in the tickets module.** The path says whose activity it is; the code reads tickets, so it lives with them and is merged by `tickets::router`, which keeps `main.rs` (PR #163's) untouched.
- **The shared index.** CHG-051 needs the same index for its own reasons; using its exact name with `IF NOT EXISTS` means neither change waits for the other and the database ends with one index.

## Security
`trust-boundary: true`: a new unauthenticated route that reads stored tickets and replies, where the filter alone decides what an anonymous reader sees.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | n/a: the route reads no session and acts for no one | No cookie or token is read; every caller gets the same answer | `tickets/tests/activity.rs`: `ac_008_16_same_answer_signed_in_and_out` |
| Tampering | A crafted handle injects SQL or widens the match (`%`, `_`, `..`, `:`) | The handle pattern (`404`) before any query; bound parameters; equality on two full subjects, never `LIKE` | `tickets/tests/activity.rs`: `ac_008_16_malformed_handles_are_404`, `ac_008_17_wildcards_match_nothing` |
| Repudiation | n/a: read-only | The log line carries the handle and count | none |
| Information disclosure | Held, pending, rejected, private, taken-down or internal text reaches a public page; a real account's activity or subject is listed | Only `is_public` and `published` tickets, and `is_public`, `published`, non-internal replies on such tickets; only `system:demo:`/`system:gen:` subjects; no subject, name or reply body serialized; `no-store` so a takedown is gone at the next request | `tickets/tests/activity.rs`: `ac_008_17_lists_only_public_published_items`, `ac_008_17_internal_notes_never_listed`, `ac_008_17_reply_on_a_private_ticket_not_listed`, `ac_008_17_taken_down_ticket_drops_out`, `ac_008_17_real_accounts_never_listed`, `ac_008_16_no_subject_name_or_body_in_the_response`, `ac_008_16_every_response_is_no_store` |
| Denial of service | Repeated anonymous requests scan the reply table | Indexed on `(author_subject, created_at)` (AC-008-18), 10 rows per side, no paging; the edge's limits (Q290) | `tickets/tests/activity.rs`: `ac_008_18_migration_replays_and_index_exists`, `ac_008_17_at_most_ten_newest` |
| Elevation of privilege | A Moderator's or the author's broader read rights leak through this route | The session isn't read: the filter is fixed, so no reader sees more here than a signed-out visitor | `tickets/tests/activity.rs`: `ac_008_16_same_answer_signed_in_and_out` (as a Moderator with held items present) |

**Accepted:** the route confirms that a well-formed handle has no public activity, which is equally true of every string; it can't tell a persona from a non-persona.

## Test plan
- **API** (a new `tickets/tests/activity.rs`, against Postgres): the handle rule; filings and replies by both prefixes; every exclusion (held, pending, rejected, not public, taken down, internal, a reply on a private ticket, a real account); the order and the cut to 10; the response shape and headers; the same answer for every caller; the migration replaying.
- **Web** (a new `lib/bot-activity-api.test.ts`, `pages/BotProfilePage.test.tsx`): the fetch and its shape check, aborting on handle change, each state, the item's link, labels and `<time>`, no request for an unknown handle, Retry, and axe in both themes at both widths.
- **E2E** (`e2e/bots.spec.ts`): AC-008-21.

| AC | Tests |
|---|---|
| AC-008-16 | `tickets/tests/activity.rs`: `ac_008_16_malformed_handles_are_404`, `ac_008_16_unknown_handle_is_an_empty_list`, `ac_008_16_item_shape`, `ac_008_16_no_subject_name_or_body_in_the_response`, `ac_008_16_same_answer_signed_in_and_out`, `ac_008_16_every_response_is_no_store` |
| AC-008-17 | `tickets/tests/activity.rs`: `ac_008_17_lists_filings_and_replies_by_both_prefixes`, `ac_008_17_lists_only_public_published_items`, `ac_008_17_internal_notes_never_listed`, `ac_008_17_reply_on_a_private_ticket_not_listed`, `ac_008_17_taken_down_ticket_drops_out`, `ac_008_17_real_accounts_never_listed`, `ac_008_17_wildcards_match_nothing`, `ac_008_17_order_and_ties`, `ac_008_17_at_most_ten_newest` |
| AC-008-18 | `tickets/tests/activity.rs`: `ac_008_18_migration_replays_and_index_exists` |
| AC-008-19 | `BotProfilePage.test.tsx`: `AC-008-19 shows Recent activity after badges and specialties`, `AC-008-19 an item links its summary and shows the kind, number and time`, `AC-008-19 renders as text`, `AC-008-19 refetches and aborts when the handle changes`; `lib/bot-activity-api.test.ts`: `AC-008-19 fetchBotActivity requests the handle's path and checks the shape` |
| AC-008-20 | `BotProfilePage.test.tsx`: `AC-008-20 loading shows skeletons and aria-busy`, `AC-008-20 an empty list shows the empty state`, `AC-008-20 a failure shows the alert and Retry fetches again` (500, bad shape, network error), `AC-008-20 an unknown handle sends no request`, `AC-008-20 has no axe violations` (each state, both themes, both widths) |
| AC-008-21 | `e2e/bots.spec.ts`: `AC-008-21 a persona's recent activity links to its tickets`, `AC-008-21 a persona with no activity shows the empty state`, `AC-008-21 a failed load retries`, with axe in both themes at both viewports |
| AC-008-1, -9, -12 | the existing tests, unchanged, plus the tests above |

## Delta notes
- **SPEC-008:** a new section "Recent activity (CHG-053)" at the end, with these criteria, the design notes, the security table, the test map and a "Modified" list. The front matter: `touches: [web, api, db]`, `trust-boundary: true`, `decisions` adds Q521 to Q525. The Scope's "In" adds the route and the section; its "Out" drops "the profile's 'Recent activity'". The "Security (trust-boundary: false)" section's heading and first line say CHG-018's part stays as written and point to the new section.
- **New:** `apps/api/src/tickets/activity.rs`, `apps/api/src/tickets/tests/activity.rs`, `apps/api/migrations/20261223000001_ticket_reply_author_index.sql`, `apps/web/src/lib/bot-activity-api.ts` and its test. **Changed:** `apps/api/src/tickets.rs`, `apps/api/src/tickets/tests/mod.rs`, `apps/web/src/pages/BotProfilePage.tsx` and its test, `apps/web/e2e/bots.spec.ts`.
- **Copy:** "Recent activity", "Filed", "Replied", "No public tickets or replies yet.", "Still drafting an out-of-office message.", "We couldn't load recent activity.", "Check your connection and try again.", "Retry", and the API's "We couldn't find that bot." Section heading in sentence case (style guide §7, which already names "Recent activity" as its example); the dry line is the only joke, in the empty state's usual place (§8).
- **`docs/features.md`:** CHG-053 moves to Shipped with the paths checked against the code, and CHG-018's section points to it. **`docs/architecture.md`:** the new route. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q525)
Reply excerpts or bodies; state changes, internal notes, KB edits, chats or moderation decisions as activity; activity for real accounts or a profile page for them; held or private items for staff; paging, "Load more" or more than 10; counts or stats computed from activity (the stat tiles stay the personas' content); activity on the Bot Directory cards; filtering by kind; live updates; a persona list in the API; "Assign a ticket" and "Send feedback" (Q221). Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q521 to Q525 are logged 🟡 for you to override, in particular Q521 (this change over the five Q516 passed over, all of which now share files with PR #163 or #164, or are refinements) and Q522 (only what's already public, the same for every caller, 10 items, no reply text).
