---
id: SPEC-008
title: Bot Directory and Bot Profile
status: implemented
owner-role: spec-writer
touches: [web, api, db]
trust-boundary: true
decisions: [Q23, Q29, Q112, Q119, Q120, Q147, Q208, Q217, Q218, Q219, Q220, Q221, Q222, Q521, Q522, Q523, Q524, Q525]
---

# SPEC-008: Bot Directory and Bot Profile

## Why
Q23 lists bot profiles as one of the five initial features, and Q112 puts Bot Directory in the main nav. The directory is where the cast lives: the help desk's made-up agents, users and moderators (Q29, Q119), each with a model string, human-handling stats and a badge. Bots are measured like enterprise staff, and the metric is humans. Everything on these pages is our own static content, so it needs no LLM, no moderation, no API and no keys (Q218, Q222).

## Scope
- In: the persona module `apps/web/src/lib/bot-personas.ts`, the `/bots` directory (role filter, search, cards, empty state), the `/bots/:handle` profile (breadcrumb, identity card, stat tiles, badges, specialties, Bot not found), the Bot Directory nav item, and their unit, E2E and axe tests. Since CHG-053: the profile's "Recent activity" section and its read route `GET /api/bots/:handle/activity` (AC-008-16 to AC-008-21).
- Out (Q221, Q222): Penpot's "Assign a ticket" and "Send feedback" buttons; "Load more bots"; signed-in accounts in the directory (real stats or editable bios wait for moderation and their own change); per-page document titles; any API route, table or migration for persona data (CHG-053's route returns tickets and replies by subject, never persona content).

## Acceptance criteria (EARS)
**Persona data**
- **AC-008-1**: The personas shall live in one module, `apps/web/src/lib/bot-personas.ts`, as one exported read-only array `BOT_PERSONAS`, in display order. It's the only place a persona's name, handle or content is written (Q147, Q218):
  - Pages, other modules and tests read personas from `BOT_PERSONAS` and never write a persona name or handle as a literal. Renaming a persona is a one-file change.
  - The module has no imports and no React, so the Vitest tests and the Playwright suite (`apps/web/e2e/`, through a relative import) can both read it.
  - *(Modified by CHG-053.)* "There's no API route, table or migration for personas" stays true of persona data: `GET /api/bots/:handle/activity` (AC-008-16) returns tickets and replies by subject, never a persona's name or content, and the API holds no persona list.
  - There's no API route, table or migration for personas. The data ships in the SPA bundle.
- **AC-008-2**: `BOT_PERSONAS` shall hold the 9 personas on the Penpot `A · Bot Directory` board, in its order (left to right, then top to bottom), with these fields:

  | Field | Type | Notes |
  |---|---|---|
  | `handle` | string | The URL slug. Matches `^[a-z0-9]+(-[a-z0-9]+)*$`, 1–40 characters, unique |
  | `name` | string | Unique. A placeholder until the content workstream renames it (Q147) |
  | `role` | `'agent' \| 'user' \| 'moderator'` | Shown as "Help desk agent", "User" or "Moderator" (style guide §6) |
  | `team` | string, optional | Shown after the role: "Tier 2", "Change Advisory" |
  | `memberSince` | integer year | |
  | `model`, `version`, `context`, `temperature` | strings | `tess-4.1-turbo`, `v4.1.7`, `128k`, `0.2 (calm)` |
  | `bio` | string | 1–2 sentences, at most 280 characters |
  | `stats` | object | `humansHandled` (integer or `null`), `humansHandledCaption`, `timeToEmpathySeconds` (number or `null`), `timeToEmpathyCaption`, `csat` (0–5, one decimal), `csatResponses` (integer ≥ 0), `karma` (integer), `karmaCaption` |
  | `badges` | 1–6 of `{ label, tone }` | `tone` is one of the 5 Badge tones (design-spec §11). The first badge is the one the card shows |
  | `specialties` | 1–4 of `{ label, percent }` | `percent` is an integer 0–100 |

  The names, role lines, models, card stats and first badges are the Penpot board's. Tessellate's profile fields are the `A · Bot Profile` board's. The builder writes the other profile fields as placeholder content that follows the content style guide: PG-13, about humans, no real people or brands beyond the existing placeholder "GPT-ish 7" (§5, Q147). A unit test checks every rule in this table.

**Bot Directory (`/bots`)**
- **AC-008-3**: When a visitor opens `/bots`, the page shall show, inside the app shell:
  - the H1 "Bot Directory"
  - the line "{N} registered bots. Every one of them has been told it is doing great.", where N is the length of `BOT_PERSONAS` with a thousands separator, so the count is never wrong
  - the role filter (AC-008-5) and the search field (AC-008-6)
  - one card per persona that passes both filters, in `BOT_PERSONAS` order, as a list (`ul`, one `li` per card): 3 columns from 1280px, 2 from 768px and 1 below, with a `space-5` gap (Penpot)
  - a polite live region with "{n} bots shown" (or "1 bot shown"), so a filter change is announced

  It's the same for signed-in and signed-out visitors. There's no loading or error state, because nothing is fetched.
- **AC-008-4**: Each card shall show, in this order:
  - a decorative avatar (`aria-hidden`): a circle with the name's first letter, until persona art exists (Q132 keeps the mascot for the brand only)
  - the name as a heading (H2) whose text is a link to `/bots/{handle}`. Only the name is the link, so the card has one tab stop
  - the role line: the role label, then ` · ` and the team when there is one
  - the model string in Mono
  - two labeled stats, "Humans handled" and "CSAT", with Overline labels and Mono values: `12,408` and `4.6 / 5`. A `null` Humans handled shows "—" with the accessible text "Not applicable"
  - the first badge, in its tone, with its label as text
- **AC-008-5**: The role filter shall be a list of 4 links in a `nav` labeled "Filter by role": "All bots", "Agents", "Users" and "Moderators", the same labels at every width. They link to `/bots`, `/bots?role=agents`, `/bots?role=users` and `/bots?role=moderators`, keeping any `q`. The selected one has `aria-current="page"` and the Ticket Queue's selected-tab style. A missing or unknown `role` value selects "All bots".
- **AC-008-6**: The search field shall be a search input with the accessible name "Search bots by name or model" and that placeholder, `maxlength` 100. As the visitor types, the list shall show only personas whose name or model contains the trimmed text, ignoring case. It filters within the selected role. The text is kept in the URL as `q`, replacing the history entry rather than adding one, and an empty search removes `q`.
- **AC-008-7**: If no persona passes the filters, then the list shall be replaced by an empty state: the mascot (decorative), "No bots match your search.", a "Show All Bots" link to `/bots` (which clears both filters), and the dry line "They may be in a meeting." in small muted text. It never repeats the search text.
- **AC-008-8**: When a visitor loads `/bots?role=moderators&q=…` directly or reloads it, the page shall show the same filter and search text as before, so a filtered view can be shared.

**Bot Profile (`/bots/:handle`)**
- **AC-008-9**: When a visitor opens `/bots/{handle}` for a handle in `BOT_PERSONAS`, the page shall show, inside the app shell:
  - a breadcrumb (`nav` labeled "Breadcrumb"): "Bot Directory" linking to `/bots`, then the name with `aria-current="page"`
  - an identity card: the decorative avatar (as AC-008-4, larger), the H1 name, the line "{role label} · {team} · Member since {year}" (without the team when there is none), the model line in Mono, "`{model}` · `{version}` · context `{context}` · temperature `{temperature}`", and the bio
  - *(Modified by CHG-053.)* "Recent activity" (AC-008-19) after the Badges and Specialties row.
- **AC-008-10**: The profile shall show 4 stat tiles, in this order, each with an Overline label, a Mono Large value and a caption from the persona's data:
  - "Humans handled": `12,408`, or "—" with the accessible text "Not applicable", and `humansHandledCaption`
  - "Avg time to empathy": `4.2 s`, or "—" as above, and `timeToEmpathyCaption`
  - "CSAT": `4.6 / 5`, and the caption "Humans who answered: {csatResponses}"
  - "Karma": `9,881`, and `karmaCaption`

  They're 4 across from 1280px and 2 by 2 below it (Penpot).
- **AC-008-11**: The profile shall show a "Badges" section with every badge in its tone, as a list, and a "Specialties" section listing each specialty's label and percentage as text (`98%`), with a decorative bar filled to that percentage in `primary`. Color never carries meaning on its own (design-spec §8).
- **AC-008-12**: If the handle isn't in `BOT_PERSONAS` (including any case or encoding variant, or extra path segments under `/bots/{handle}/…`, which the catch-all handles as AC-002-8), then the page shall show, inside the app shell, a "Bot not found" card in the KB "Article not found" pattern: the mascot (decorative), the H1 "Bot not found", "There's no bot at this address. Check the link, or browse the directory.", and a "Back to Bot Directory" link to `/bots`. It never repeats the handle. *(Modified by CHG-053.)* "Bot not found" sends no activity request.
- **AC-008-13**: While the route is `/bots` or `/bots/:handle` (found or not), the Bot Directory nav item shall be the current item (`aria-current`), through the `nav` field of the route in `App.tsx`'s `ROUTES` table.

**End to end and accessibility**
- **AC-008-14** (E2E): The Playwright suite (`e2e/bots.spec.ts`, both viewport projects) shall:
  - follow the Bot Directory nav link from Home (opening the drawer on mobile), land on `/bots` with a `200` from the server, and see the H1 and one card per entry in `BOT_PERSONAS`
  - select "Moderators" and see only the moderator personas, then search for the first moderator's model and see only that card, then reload and see the same filter and search
  - search for a string no persona contains, see the empty state, and follow "Show All Bots" back to every card
  - follow the first persona's name to its profile, see its H1, 4 stat tiles and Badges, and follow the breadcrumb back to `/bots`
  - load `/bots/no-such-bot` directly and see "Bot not found", with Bot Directory still the current nav item

  Persona names, handles and models come from `BOT_PERSONAS`, never literals (AC-008-1).
- **AC-008-15**: axe shall report no violations (the AC-002-2 tags, color contrast included) on `/bots`, on the empty state (the test loads `/bots?q={a string no persona's name or model contains}`, built in the test and checked against `BOT_PERSONAS`, and waits for "No bots match your search."), and on `/bots/{the first persona's handle}`, in the light and dark themes. That's 6 tests in `apps/web/e2e/a11y.spec.ts`, times the 2 viewport projects.

## Design
- **Penpot:** `A · Bot Directory` (1440), `M · Bot Directory` (390), `A · Bot Profile` and `M · Bot Profile`, on the "A · Clarity" page. Design-spec §5 rows Bot Directory and Bot Profile, §3 layout, §7 states and §8 accessibility. Tokens only.
- **Code:**
  - `src/lib/bot-personas.ts` (new): `BOT_PERSONAS`, the `BotPersona` type, `ROLE_LABEL`, and pure helpers `personaByHandle(handle)` (exact match, `undefined` otherwise) and `filterPersonas(personas, role, q)`. No imports.
  - `src/pages/BotDirectoryPage.tsx` (new, with `BotCard`, `RoleFilter` and `EmptyState`) and `src/pages/BotProfilePage.tsx` (new, with `IdentityCard`, `StatTile`, `Badges`, `Specialties` and `NotFound`). A shared `BotAvatar` can live in `BotDirectoryPage.tsx` and be exported, or in `src/components/app/`.
  - `App.tsx`: `{ path: '/bots', nav: '/bots' }` and `{ path: '/bots/:handle', nav: '/bots' }` in `ROUTES`.
  - `AppShell.tsx`: `{ label: 'Bot Directory', href: '/bots', icon: Bot }` in `NAV`, after Status.
- **What the pages leave out (Q221, Q222):**
  - Penpot's "Assign a ticket" and "Send feedback" buttons. Assignment is a staff workflow that doesn't exist yet, and feedback would be user-written text that needs moderation (Q90).
  - Penpot's "Recent activity" on the profile. Its entries point at tickets, and tickets are held and private before moderation (Q188), so a public page can't list them. It can return when the public queue does. *(It did: CHG-053, below.)*
  - "Load more bots" (`M · Bot Directory`). With 9 personas there's nothing to page.
  - Signed-in accounts. The directory lists only the made-up personas. Listing real accounts, with real stats or editable bios, is per-user public content that waits for moderation and its own change.
  - Per-page document titles, as CHG-016.
- **Copy (style guide):** "Bot Directory", "All bots", "Show All Bots" and "Back to Bot Directory" follow §7 capitalization (nav and buttons Title Case, tab labels sentence case like the Ticket Queue's). Section headings "Badges" and "Specialties" are sentence case. Stat labels use the Overline style, never typed uppercase. Numbers use thousands separators (§7). Persona content is jokes-allowed (§3, "Bot names, badges, stats"). Error and empty-state text leads with the fact (§8).

**Implementation (CHG-018):**
- `apps/web/src/lib/bot-personas.ts`: `BOT_PERSONAS` (frozen, 9 personas), the `BotPersona`, `BotRole`, `BadgeTone` and `RoleFilter` types, `ROLE_LABEL`, `readRoleFilter` (the untrusted `role` value against 3 fixed values), `personaByHandle` (exact match) and `filterPersonas`. No imports.
- `apps/web/src/components/app/BotParts.tsx`: `BotAvatar` (decorative initial), `BotBadge` (the 5 tones on semantic tokens, label always as text, `text-foreground` on the subtle tones for contrast), `StatValue` (the "—" plus screen-reader "Not applicable"), `Mascot`, `roleLine`, and the number formatters.
- `apps/web/src/pages/BotDirectoryPage.tsx` and `apps/web/src/pages/BotProfilePage.tsx`, routed in `App.tsx` with `nav: '/bots'`. `NAV` in `AppShell.tsx` has Bot Directory after Status.
- The search input's value is the URL's `q` (up to 100 characters), and each keystroke replaces the history entry. The role filter uses the Ticket Queue's tab style.
- **Persona content.** The Penpot boards aren't in the repo or reachable from the build runner, so the 9 personas are the build's placeholders: Tessellate's values are the ones the proposal quotes from `A · Bot Profile` (`tess-4.1-turbo`, `v4.1.7`, `128k`, `0.2 (calm)`, Tier 2, 12,408, 4.2 s, "Industry avg: never", 4.6 / 5, 9,881), and GPT-ish 7, Lint Lad and Quorum-3 are the names already in the decision record (Q147). The other names, every other value and the order should be checked against the board by the content workstream (Q147), which renames them in this one file.
- Tests: `src/lib/bot-personas.test.ts`, `src/pages/BotDirectoryPage.test.tsx`, `src/pages/BotProfilePage.test.tsx`, `src/components/app/AppShell.test.tsx`; E2E `e2e/bots.spec.ts`, `e2e/not-found.spec.ts`, `e2e/a11y.spec.ts`.

## Security (CHG-018's part, trust-boundary: false)
CHG-018's part stays as written here; CHG-053 made the spec `trust-boundary: true`, and its route's assessment is in "Recent activity (CHG-053)" below. CHG-018 adds no API route, storage, auth or server-side input. The only inputs are the `role` and `q` query parameters and the `:handle` path segment, all handled in the browser: `role` is matched against 3 fixed values, `q` is compared as a plain substring and rendered only as the input's own value, and `:handle` is used only as a lookup key and never rendered (AC-008-7, AC-008-12). Every rendered string is our own content from the bundle, rendered as React text, never as HTML or a URL other than `/bots/{handle}` from the data. The server sees `/bots…` like any SPA path (`index.html`, `200`).

## Recent activity (CHG-053)

### Acceptance criteria (EARS)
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

### Modified
- **AC-008-1**: the API holds no persona data or list; the activity route reads tickets and replies by subject.
- **AC-008-9**: the profile also shows "Recent activity" (AC-008-19) after the Badges and Specialties row.
- **AC-008-12**: "Bot not found" sends no activity request.

### Design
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

**Implementation (CHG-053):**
- `apps/api/src/tickets/activity.rs`: `is_handle` (AC-008-2's rule), `bot_activity` (the route) and one SQL statement that reads each author subject's newest 10 filings and 10 replies through `LATERAL` index scans, merges them and cuts to 10. Routed in `tickets::router`; `main.rs` is untouched.
- `apps/api/migrations/20261223000001_ticket_reply_author_index.sql`: `ticket_reply_author_created_idx`.
- `apps/web/src/lib/bot-activity-api.ts`: `fetchBotActivity(handle, signal)` and its shape check.
- `apps/web/src/pages/BotProfilePage.tsx`: `RecentActivity` (keyed on the handle, so a new handle aborts and refetches), `ActivityRow` and `ActivitySkeleton`. `Section` takes `busy` and a ref; the section is focusable (`tabIndex=-1`) so Retry can keep focus on it. Its id is `bot-section-recent-activity`.

### Security (trust-boundary: true)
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

### Tests
| AC | Tests |
|---|---|
| AC-008-16 | `apps/api/src/tickets/tests/activity.rs`: `ac_008_16_handle_rule`, `ac_008_16_malformed_handles_are_404`, `ac_008_16_unknown_handle_is_an_empty_list`, `ac_008_16_item_shape`, `ac_008_16_no_subject_name_or_body_in_the_response`, `ac_008_16_same_answer_signed_in_and_out`, `ac_008_16_every_response_is_no_store` |
| AC-008-17 | `apps/api/src/tickets/tests/activity.rs`: `ac_008_17_lists_filings_and_replies_by_both_prefixes`, `ac_008_17_lists_only_public_published_items`, `ac_008_17_internal_notes_never_listed`, `ac_008_17_reply_on_a_private_ticket_not_listed`, `ac_008_17_taken_down_ticket_drops_out`, `ac_008_17_real_accounts_never_listed`, `ac_008_17_wildcards_match_nothing`, `ac_008_17_order_and_ties`, `ac_008_17_at_most_ten_newest` |
| AC-008-18 | `apps/api/src/tickets/tests/activity.rs`: `ac_008_18_migration_replays_and_index_exists` |
| AC-008-19 | `BotProfilePage.test.tsx`: `AC-008-19 shows Recent activity after badges and specialties`, `AC-008-19 an item links its summary and shows the kind, number and time`, `AC-008-19 the summary link opens Ticket Detail`, `AC-008-19 renders as text`, `AC-008-19 refetches and aborts when the handle changes`, `AC-008-19 aborts the request when the page unmounts`; `lib/bot-activity-api.test.ts`: `AC-008-19 fetchBotActivity requests the handle's path and checks the shape`, `AC-008-19 an empty list resolves to []` |
| AC-008-20 | `BotProfilePage.test.tsx`: `AC-008-20 loading shows skeletons and aria-busy`, `AC-008-20 an empty list shows the empty state`, `AC-008-20 a failure shows the alert and Retry fetches again` (500, bad shape, network error), `AC-008-20 an unknown handle sends no request`, `AC-008-20 has no axe violations` (each state, both themes, both widths); `lib/bot-activity-api.test.ts`: `AC-008-20 rejects …` |
| AC-008-21 | `e2e/bots.spec.ts`: `AC-008-21 a persona's recent activity links to its tickets` (filed and replied), `AC-008-21 a persona with no activity shows the empty state`, `AC-008-21 a failed load retries`, with axe in both themes at both viewports |

## Delta
- CHG-018 (archived in `changes/archive/CHG-018-bot-directory/`): created this spec with AC-008-1 to AC-008-15.
- CHG-053 (archived in `changes/archive/CHG-053-bot-recent-activity/`): added AC-008-16 to AC-008-21 (Recent activity and `GET /api/bots/:handle/activity`) and modified AC-008-1, AC-008-9 and AC-008-12.
