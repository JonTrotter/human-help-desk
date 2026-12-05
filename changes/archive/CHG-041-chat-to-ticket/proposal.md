# CHG-041: Turn a chat into a ticket

- Spec: SPEC-010 (Chat), `touches: [web]`, `trust-boundary: true` (set since CHG-020; this change sits on it because text that's private to its author, a chat, can now become a ticket, which other people read and which may become public). Adds AC-010-44 to AC-010-48. Modifies AC-010-17 and AC-010-19 in SPEC-010, AC-006-7 in SPEC-006 and AC-011-5 in SPEC-011.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass.
- Depends on: CHG-009 (Submit a Ticket), CHG-019 (moderation of tickets), CHG-020 (the chat panel), CHG-023 (the Privacy Policy), CHG-028 (the real classifier, so a ticket can become public), CHG-029 (the chat screen and its `screened` refusal), CHG-032 (account types, for the E2E's fresh account), CHG-036 (Suggested fixes) and CHG-039 (KB matches on Submit a Ticket), all merged. **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open) and **CHG-040** (issue #105, PR #106, building): it needs no cloud, no Keycloak change, no LLM call, no API change, no new table, no new column and no migration. It edits no file the CHG-040 build edits (`HomePage.tsx` and its test, `TicketQueuePage.tsx`, `home/HomeTicketRow.tsx`, `home/RecentPublicTickets.test.tsx`, `ticket/TicketBadge.tsx` and its test, `e2e/home-my-tickets.spec.ts`, `SPEC-004`) apart from the shared docs (`docs/features.md`, `docs/build-journal.md`).
- Decisions: Q145 (the approved design, including design-spec §6.3's "The transcript can be turned into a ticket with one action"), Q239 (anything that publishes chat text goes through moderation as a ticket), Q243 and Q343 (transcript-to-ticket left for later), Q257 (what makes a ticket public), and Q447 to Q452 (this change).

## Why
The design the site was built from says a chat "can be turned into a ticket with one action" (design-spec §6.3, approved in Q145). It was left out twice: CHG-020 (Q243) because a ticket publishes chat text and moderation didn't exist yet, and CHG-029 (Q343) because the real backend was enough for one change. Moderation, appeals and the real classifier are all merged now, so the reason it waited is gone.

Today, a bot who chats with an agent and then wants a ticket has to retype everything:

- **The chat already says "Submit a ticket instead".** When chat is unavailable or the month's AI budget is used up, the panel sends the bot to Submit a Ticket (AC-010-19, AC-010-20), which opens empty. The words they just typed stay behind in the panel.
- **The ticket form already reads the summary.** Suggested fixes (CHG-036) and KB matches (CHG-039) both start from the summary. A chat that turns into a ticket gets both at once, with nothing new built for them.
- **Escalating a chat is what a help desk does.** "This chat didn't fix it, open a ticket" is the genre's most familiar move, and ours can't make it.

It's chosen over the other candidates (Q447). Compare and restore for KB revisions (Q252) helps only editors and needs a diff view and a restore path through moderation. An Admin page for Agent grants (Q379) closes a small gap (Agent is self-serve, Q371, and suspension already works in Keycloak) and needs its own design and a new staff route. A sort menu in the queue edits `TicketQueuePage.tsx`, which the CHG-040 build is editing, and no one has asked for another order. Internal notes on tickets (Q204) need a new table, a new reader and a decision on who "staff" is now that Agent is self-serve. This change finishes an approved design, helps every bot who chats, depends only on merged work, adds no API change and no migration, and adds nothing to Jon's merge queue. The "Generated" badge, the app-side `acr`/`amr` check, issue #99 and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** a new `lib/chat-to-ticket.ts` (`chatDraft`, `readChatDraft`, `CHAT_DRAFT_NOTE`) and its test; `components/app/ChatPanel.tsx` (the "Turn into a ticket" button) and its test; `lib/chat-api.ts` (the button's copy in `CHAT_MESSAGES`); `pages/NewTicketPage.tsx` (reads the draft) and its test; `lib/legal-content.ts` (one Privacy Policy sentence) and its test; a new `e2e/chat-to-ticket.spec.ts`.
- **Unchanged:** every API route, field, scope and query, `POST /api/tickets` included (AC-006-1, AC-006-2): the API never copies chat text and never learns that a ticket came from a chat; the chat itself, which stays as it was (copying isn't moving); moderation, publishing and Make Public (a ticket from a chat is checked and shown like any other); Suggested fixes and KB matches (they read the summary as they always do); `e2e/chat.spec.ts` and `e2e/a11y.spec.ts`; every migration.

## Delta (ADDED: SPEC-010 Chat)

**What's copied (Q448)**
- **AC-010-44**: `chatDraft(messages)` in `apps/web/src/lib/chat-to-ticket.ts`, a pure function, shall take the transcript the panel holds and return `{ summary, description }`, or `null` when nothing can be copied. It copies only the bot's own messages (`role` `user`) whose trimmed body isn't empty, oldest first, and skips:
  - every agent message, whatever its status or refusal (the agent's words are AI-generated and would sit in the ticket as the author's own, unlabelled; design-spec §6.2)
  - a user message whose next message is an agent message with `refusal` `screened` (the chat screen flagged it, AC-010-35, so it was never sent on and isn't copied either)

  It returns `null` when no message is left.
- **AC-010-45**: The draft shall fit Submit a Ticket's rules (AC-006-2), counted in Unicode scalar values as `validateTicket` counts them:
  - **summary**: the first copied message with every run of whitespace (line breaks included) turned into one space and trimmed. Over 120 scalars, it's cut at the last space within the first 119 (or at 119 when there's none), trimmed, and ends with "…", so it's at most 120. It isn't padded: a summary under 5 scalars is left for the form's own check (AC-006-8).
  - **description**: the copied messages, each trimmed with its line breaks kept, joined by one blank line (`\n\n`), oldest first. Messages are added whole while the total stays at most 4,000 scalars; the first one that doesn't fit, and every one after it, is left out. Nothing is added that the bot didn't write: no heading, no names, no times.

**The panel (Q449)**
- **AC-010-46**: While the panel shows a transcript (AC-010-19's Transcript or Unavailable state) and `chatDraft` returns a draft, it shall show "Turn into a ticket" (Secondary) right after the transcript and before the composer or the Unavailable text. It's hidden while a reply streams and while "Clear chat" asks to confirm. Choosing it:
  - sends no request
  - closes the panel and goes to `/tickets/new` with the draft in the router's navigation state (`{ chatDraft: { summary, description } }`), never in the URL, `localStorage`, `sessionStorage` or a cookie
  - leaves the chat as it was: reopening the panel shows the same transcript

  Focus goes to the form (AC-010-47), not back to the button that opened the panel.

**Submit a Ticket (Q449)**
- **AC-010-47**: When `/tickets/new` is reached with a `chatDraft` in its navigation state and the visitor can file (AC-006-7), the form shall:
  - check the state with `readChatDraft`: anything but an object with string `summary` and `description` is ignored; the summary is put on one line and cut to 120 scalars, and the description cut to 4,000, by AC-010-45's rules
  - set Summary and Description to the draft, replacing what they held, and keep every other field as it was (the type is never chosen from a chat; `?type=` still pre-selects it, AC-004-9)
  - show, above the form and in a `role="status"` region, the plain note "We copied your messages from the chat into Summary and Description. The agent's replies weren't copied. Check them before you submit." (no jokes, design-spec §6.4)
  - move focus to the first empty field in `FIELD_ORDER`, or to Summary when none is empty
  - replace the history entry with the same path and search and no state, so going back or forward, or reloading, never fills the form again and the chat text doesn't stay in the browser's history

  Signed out, or for an account that can't file, the state is ignored and the page is as today. Suggested fixes (AC-006-70 onward) and KB matches (AC-001-59 onward) start from the copied summary as they would from a typed one. Nothing is filed until the bot chooses "Submit Ticket".

**The suite (Q451)**
- **AC-010-48** (E2E): The Playwright suite (`e2e/chat-to-ticket.spec.ts`), at both viewports, shall, with a fresh account created for the test (`createFreshAccount`, choosing User at first sign-in), so no other spec's chat can change its transcript:
  - open the panel, send a plain message (at least 10 characters, with no `spicy-*` or `llm-*` marker), wait for the reply, then send one with `screen-flag` and see its `screened` caption
  - see "Turn into a ticket"; run axe on the open panel in both themes
  - choose it and see `/tickets/new` with no query string, Summary equal to the first message, Description equal to the first message (neither the agent's reply nor the `screen-flag` message), and the note; run axe on the page in both themes
  - choose a type, fill in the affected human and submit, and see `/tickets/:number` with that description
  - reopen the panel and see both messages still there

  It sends 2 chat messages per project, under the 6-a-minute limit (AC-010-9).

## Delta (MODIFIED: SPEC-010 Chat)
- **AC-010-17** (modified): no chat text appears in any other API response, the Ticket Queue, Ticket Detail, Home or the Spicy box **unless the bot copies it into Submit a Ticket (AC-010-46) and submits it**; it's then the ticket's text, sent by the bot, and the API treats it like any other ticket. The API still never copies chat text itself.
- **AC-010-19** (modified): the Transcript and Unavailable states show "Turn into a ticket" when there's something to copy (AC-010-46).

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-7** (modified): Summary and Description may start filled in from a chat, with the note and focus of AC-010-47.

## Delta (MODIFIED: SPEC-011 Legal) (Q450)
- **AC-011-5** (modified): the Privacy Policy says a chat becomes part of a ticket only when you copy it into one and submit it (the text below). Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`. Strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses; curly apostrophes).

Privacy Policy (`privacy`), section `who-can-see-it`, the Chats bullet becomes:

"Chats: only you. Chats aren’t moderated, published, or shown to staff. If you choose Turn into a ticket, your own messages are copied into a new ticket form, and they become part of a ticket only if you submit it. Then they’re checked and shown like any other ticket."

## Design

```mermaid
flowchart LR
  panel["ChatPanel (transcript in memory)"] -- "chatDraft(messages)" --> draft["{ summary, description } (user messages only, no screened ones)"]
  draft -- "navigate('/tickets/new', { state })" --> form["NewTicketPage: readChatDraft, fill Summary and Description"]
  form -- "replace history entry, no state" --> clean["no chat text left in history"]
  form -- "Submit Ticket (the bot's choice)" --> api["POST /api/tickets (unchanged)"]
  api --> mod["moderation (unchanged): Checking, published or held"]
```

- **The bot's words only.** The agent's replies are AI-generated (design-spec §6.2 labels every one). In a ticket they'd sit under the author's name, unlabelled, and once published could be public (Q257). Copying them was the alternative: it reads as a fuller transcript, but it makes model text look human-written, which the site never does. The note says the replies weren't copied, so nothing is silently dropped.
- **No `screened` messages.** The chat screen kept those from the model (AC-010-35). Copying one into Summary would send it out again through Suggested fixes the moment the form opens. The ticket's own check would catch it later, but the bot never asked to file it.
- **In the browser, not through the API.** A route such as `POST /api/chat/ticket` would let the server file a ticket from stored chat text: one click, but a new write route on the trust boundary, a second way to create a ticket with its own checks, and a ticket the bot never saw before it was filed. Filling the form keeps the one filing path, the one set of rules (AC-006-2) and the bot's own review, and the API can't tell the difference.
- **Navigation state, cleared at once.** The URL would put chat text in the address bar, the server's access logs and the history list; storage would outlive the visit. Router state is in-memory for the navigation (the pattern `AccountPages.tsx` and `KbEditorPage.tsx` already use), and AC-010-47 replaces the history entry as soon as the form has it, so Back and reload don't refill the form.
- **Replace, not merge.** If the bot is already on Submit a Ticket, Summary and Description are replaced and the rest is kept. They chose to turn the chat into the ticket, and merging text into a half-written description has no clean rule.
- **Focus on the first empty field.** Type and the affected human are never in the chat, so focus usually lands on the first type card, which is the next thing to do; the status note is read out once.
- **A new E2E file and a fresh account.** `e2e/chat.spec.ts` runs serially as the shared `user` and `employee` accounts and clears their chats; a fresh account per test (as `account.spec.ts` and the CHG-040 build do) owns its own chat and can run in parallel with it. The axe runs sit in the same test, so `e2e/a11y.spec.ts` isn't touched.

## Security
`trust-boundary: true`. No route, parameter, field or query is added, so the API's threats are unchanged. What changes is a path from text only its author reads to a ticket others may read, all in the author's browser.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | Private chat text becomes readable by staff or the public without the bot meaning it to | Nothing is filed until the bot submits the form, where the text is in front of them and editable; the note says where it came from; the panel sends no request (AC-010-46, AC-010-47); a filed ticket goes through moderation and the existing visibility rules (Q229, Q257); the Privacy Policy says so (AC-011-5) | `ChatPanel.test.tsx`: `AC-010-46 choosing it closes the panel and opens Submit a Ticket with the draft and no request`; `NewTicketPage.test.tsx`: `AC-010-47 a chat draft fills Summary and Description, shows the note and focuses the first empty field`; `e2e/chat-to-ticket.spec.ts`: `AC-010-48 turn a chat into a ticket`; `legal-content.test.ts`: `CHG-041 the Privacy Policy says a chat becomes a ticket only when you submit it (AC-011-5)` |
| Information disclosure | Chat text left behind in the URL, the server's access logs, storage or the history list | The draft travels only in navigation state, never in a URL or storage, and the history entry is replaced without it once read (AC-010-46, AC-010-47) | `NewTicketPage.test.tsx`: `AC-010-47 the draft is cleared from history after use`; `e2e/chat-to-ticket.spec.ts`: `AC-010-48 turn a chat into a ticket` (no query string on `/tickets/new`) |
| Spoofing | Model-written text filed under a person's name, unlabelled | Agent messages are never copied, whatever their status (AC-010-44) | `chat-to-ticket.test.ts`: `AC-010-44 copies only the bot's own messages, oldest first`, `AC-010-44 skips screened messages and agent replies` |
| Tampering | A crafted navigation state puts oversized or non-text values in the form | `readChatDraft` accepts only two strings and cuts them to the form's limits; the fields are React-controlled inputs, so the text is never markup; the API checks the ticket as always (AC-006-2) | `NewTicketPage.test.tsx`: `AC-010-47 a malformed or oversized state is ignored or cut`; the existing `ac_006_2_*` API tests |
| Elevation of privilege | An account that can't file uses the draft to reach the form | The draft is read only inside the form an account that can file sees (AC-006-7); the API's role check is unchanged | `NewTicketPage.test.tsx`: `AC-010-47 signed out or unable to file, the draft is ignored` |

**Accepted:** none new. The bot can still paste any chat text into a ticket by hand, as today; this change only saves the typing.

## Test plan
- **Web** (`lib/chat-to-ticket.test.ts`, `components/app/ChatPanel.test.tsx`, `pages/NewTicketPage.test.tsx`, `lib/legal-content.test.ts`): what's copied and skipped, the summary and description rules at their limits, the button's states, no request on choosing it, the draft's place in navigation state and its removal, focus, the note, malformed state, signed out, and axe with the button and with the note in both themes at both widths.
- **E2E** (`e2e/chat-to-ticket.spec.ts`): AC-010-48.
- **API:** none; no API code changes.

| AC | Tests |
|---|---|
| AC-010-44 | `chat-to-ticket.test.ts`: `AC-010-44 copies only the bot's own messages, oldest first`, `AC-010-44 skips screened messages and agent replies`, `AC-010-44 no message left gives no draft` |
| AC-010-45 | `chat-to-ticket.test.ts`: `AC-010-45 the summary is the first message on one line, cut to 120 at a word`, `AC-010-45 the description joins messages and stops before the one that would pass 4,000`, `AC-010-45 lengths count Unicode scalar values` |
| AC-010-46 | `ChatPanel.test.tsx`: `AC-010-46 Turn into a ticket shows with something to copy and hides while streaming, confirming or with nothing`, `AC-010-46 choosing it closes the panel and opens Submit a Ticket with the draft and no request`, `AC-010-46 the Unavailable state shows it after the history`, `AC-010-46 has no axe violations with the button, in both themes` |
| AC-010-47 | `NewTicketPage.test.tsx`: `AC-010-47 a chat draft fills Summary and Description, shows the note and focuses the first empty field`, `AC-010-47 already on the page, only Summary and Description are replaced`, `AC-010-47 the draft is cleared from history after use`, `AC-010-47 a malformed or oversized state is ignored or cut`, `AC-010-47 signed out or unable to file, the draft is ignored`, `AC-010-47 has no axe violations with the note, in both themes (desktop true/false)` |
| AC-010-48 | `e2e/chat-to-ticket.spec.ts`: `AC-010-48 turn a chat into a ticket` (with axe on the panel and the form in both themes) |
| AC-010-17 | the existing `ac_010_17_*` API tests, unchanged; `ChatPanel.test.tsx`: `AC-010-46 choosing it closes the panel and opens Submit a Ticket with the draft and no request` |
| AC-010-19 | `ChatPanel.test.tsx`: the existing AC-010-19 tests, plus `AC-010-46 the Unavailable state shows it after the history` |
| AC-006-7 | `NewTicketPage.test.tsx`: the existing AC-006-7 tests, plus `AC-010-47 a chat draft fills Summary and Description, shows the note and focuses the first empty field` |
| AC-011-5 | `legal-content.test.ts`: `CHG-041 the Privacy Policy says a chat becomes a ticket only when you submit it (AC-011-5)` |

## Delta notes
- **SPEC-010:** a new section "Turn a chat into a ticket (CHG-041)" at the end, after "Modified by CHG-036", with these criteria, the test map, a security note and the modified AC-010-17 and AC-010-19. `touches` stays `[api, web, db]` (the spec's, not this change's); `trust-boundary` stays `true`. `decisions` adds Q145, Q447 to Q452.
- **SPEC-006:** a line under AC-006-7's history for the modification. **SPEC-011:** a "CHG-041" entry with the Legal text, like CHG-039's.
- **New:** `apps/web/src/lib/chat-to-ticket.ts`, `chat-to-ticket.test.ts`, `apps/web/e2e/chat-to-ticket.spec.ts`. **Changed:** `apps/web/src/components/app/ChatPanel.tsx`, `ChatPanel.test.tsx`, `lib/chat-api.ts`, `pages/NewTicketPage.tsx`, `pages/NewTicketPage.test.tsx`, `lib/legal-content.ts`, `lib/legal-content.test.ts`.
- **Copy:** "Turn into a ticket"; the note in AC-010-47; the Privacy Policy sentence above. Plain language, no jokes.
- **`docs/features.md`:** CHG-041 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** no change. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q452)
Copying the agent's replies, or a choice to include them; a server route that files a ticket from a chat; linking the ticket to the chat, or the chat to the ticket; clearing the chat after filing; choosing the type, impact, urgency or affected human from the chat, by rule or by model; a summary written by the model; turning one message, or a selection, into a ticket; adding a chat to an existing ticket as a reply; keeping the draft across sign-in. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q447 to Q452 are logged 🟡 for you to override, in particular Q447 (this change next, over KB revision compare and restore, an Admin page for Agent grants, a sort menu and internal notes) and Q448 (only the bot's own messages are copied, never the agent's replies).
