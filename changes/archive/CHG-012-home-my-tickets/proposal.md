# CHG-012: Home: My open tickets

- Spec: SPEC-004 (Home) and SPEC-006 (Tickets), `trust-boundary: true`
- Status: implemented
- Depends on: CHG-010 (Ticket Queue, merged). Independent of CHG-008 (Status page) and CHG-011 (Built by Bots), so it can build in parallel.
- Decisions: Q186 (Home is built in slices as its data arrives), Q191 (the queue's scope before moderation), Q193 (this slice is next, and Human Status waits for the Status page), Q194 ("My open tickets" means tickets the account filed, whatever its role, through `mine=true`), Q195 (the panel shows up to 5 tickets, and only when signed in)

## Why
Home is the front door (Q111), and a signed-in bot sees exactly what a signed-out visitor sees. The design spec puts "My open tickets" on Home for signed-in visitors (design-spec §5). It's the next slice Q186 planned, and CHG-010 left it as "a separate small change". It needs no new data and no external keys.

The other candidates wait on something or cost more:
- Human Status needs the Status page, which is still in review (#43).
- Recent public tickets and the chat banner need moderation and an LLM, and both wait on API keys.
- Staff actions on Ticket Detail and the KB Editor each need new workflow, state and moderation decisions (Q135, Q150), so each is a larger change.

## Delta (ADDED to SPEC-006 and SPEC-004)

**API (SPEC-006)**
- **AC-006-19**: When a signed-in visitor requests `GET /api/tickets` with `mine=true`, the API shall limit the rows, `total` and per-tab counts to tickets that visitor authored, whatever their role.
  - `mine` can only narrow the scope from AC-006-12. It never widens it, and the author is always the session's subject, never a value from the request.
  - The scope decision stays in `scope_for`, which now takes `mine`.
  - `mine` accepts only `true`. Any other value, or a repeated `mine`, returns `400` with the JSON error body.
  - Without `mine`, the scope is unchanged (AC-006-12).
  - The check order is unchanged: signed out returns `401` before any parameter is parsed. Every response keeps `Cache-Control: no-store` and `Vary: Cookie`.

**Page (SPEC-004)**
- **AC-004-10**: While the visitor is signed in, Home shall show a "My open tickets" section after "What do you need?" and before "Trending articles". It contains:
  - the open count from `GET /api/tickets?tab=open&mine=true&page=1`, as a caption in tabular figures ("3 open")
  - the 5 newest open tickets from that response
  - a "Go to Ticket Queue" link to `/tickets`
- **AC-004-11**: Each ticket in the section shall show its number in the Mono style, a priority chip (`P1`–`P4` in text, never color alone), its summary as a link to `/tickets/:number`, its state label (style guide §6) and its created time (`2026-12-01 09:14 UTC`). The order is newest first.
- **AC-004-12**: The section shall have its own states (§7):
  - **Loading:** 3 skeleton rows, with no shimmer under `prefers-reduced-motion`.
  - **Empty:** "No open tickets. Your humans are behaving. This is unusual." with a "Submit a Ticket" button linking to `/tickets/new` (style guide §8).
  - **Error:** "We couldn't load your open tickets." and "Check your connection and try again.", with a Retry button that refetches only this section.
- **AC-004-13**: While sign-in status is loading, or the visitor is signed out, Home shall render no "My open tickets" section, heading or placeholder. The rest of Home is unchanged. If the list returns `401` (the session ended), the section disappears and shows no error.
- **AC-004-14** (E2E): The Playwright suite shall:
  - sign in as `user`, file a ticket, open `/`, see it under "My open tickets", and follow its link to the ticket's page
  - sign in as `employee`, file a ticket, open `/`, and see that ticket but not the `user` account's ticket
  - open `/` signed out and see no "My open tickets" section
  - run axe on `/` signed in in both themes at both viewports

## Design
- **Layout and components:** design-spec §5 (Home Portal row) and the A · Clarity Home screens in Penpot. The rows follow the Trending articles list pattern (a bordered list in a card), with the Ticket Queue's priority chip and state label. On mobile the section stacks in the same order. Tokens only.
- **Copy:** the section heading is sentence case ("My open tickets"). The empty state is the style guide's own example (§8). The error state follows §8 (the fact, then what to do). The link and button are Title Case, verb first.
- **API (`apps/api/src/tickets.rs`):** `parse_list_query` also reads `mine`, with the same repeated-parameter rule as `tab`, `q` and `page`. `scope_for(user, mine)` returns the session's subject when `mine` is set, and otherwise keeps today's rule. The rows and the grouped counts query both use that one bound scope parameter, so no SQL changes beyond the binding. There's no new endpoint, migration or index: `(author_subject, created_at)` already serves this query.
- **Web:** `HomePage.tsx` gains a `MyOpenTickets` section, rendered only when `useMe()` returns an account. `fetchTicketQueue` in `src/lib/tickets-api.ts` gains an optional `mine` flag. The section reuses `PRIORITY_BADGE`, `stateLabel` and `isoDateTime`, and takes the first 5 of page 1 (the page size stays 20). A `SignedOutError` from the list hides the section.
- **Why staff see only their own here:** for an Employee, Moderator or Admin, the Ticket Queue shows every ticket (Q191). On Home, "My" means the tickets they filed, so Home asks for `mine=true` for every role (Q194). The "Go to Ticket Queue" link goes to the queue as it is, with no `mine` filter in the queue UI yet.
- **Out of scope:** Human Status (it waits for CHG-008), Recent public tickets (it waits for moderation), the chat banner, a "mine" filter in the Ticket Queue UI, SLA timers, and any change to the signed-out Home.

## Security
The change adds a scope parameter to an authenticated list, and shows account-specific data on the public front page.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | `mine` widens a User's scope, or selects another account's tickets | `mine` only narrows `scope_for`'s result, and the author comes from the session's subject, never from the request. Rows and counts share the one bound scope parameter (AC-006-14). | `ac_006_19_mine_scopes_every_role_to_their_own_tickets`, `ac_006_19_mine_never_widens_a_users_scope` |
| Tampering | Unexpected or repeated `mine` values change behavior | Strict parsing: only `true` is accepted. Any other value, or a repeat, gets `400`. Signed out gets `401` before parsing. | `ac_006_19_mine_accepts_only_true_once`, `ac_006_19_signed_out_is_401_before_parsing` |
| Information disclosure | One account's tickets show to the next person on a shared device or behind a shared cache | `Cache-Control: no-store` and `Vary: Cookie` on every list response. The section's data lives only in component state. Sign-out is a full-page navigation (AC-003-8), so nothing survives it, and a `401` hides the section. | `ac_006_19_mine_responses_are_private`, `HomePage.test.tsx` (AC-004-13) |
| Tampering | Ticket summaries, which visitors write, inject markup on Home | Summaries render as React text only, never as HTML. Links are built from the ticket number the API returns, which matches the number pattern (AC-006-3). | `HomePage.test.tsx` (AC-004-11: a summary with markup renders as text) |
| Denial of service | Every signed-in Home load adds a list query | The query is the existing indexed, 20-row page (AC-006-13). Rate limiting stays with edge protection (Q99, Research Backlog). | `ac_006_19_mine_scopes_every_role_to_their_own_tickets` |

## Delta notes
- SPEC-006 gains AC-006-19 and the Security rows above. Add Q194 to its `decisions`.
- SPEC-004 gains AC-004-10 to AC-004-14. "My open tickets" moves from Out to In, and "sign-in-dependent content" leaves the Out list. Add Q193, Q194 and Q195 to its `decisions`, and add `api` to its `touches`. Its `trust-boundary` stays `false`, because the boundary sits in SPEC-006's API, which carries the threat model.
