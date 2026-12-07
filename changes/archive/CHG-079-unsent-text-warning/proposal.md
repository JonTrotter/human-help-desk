# CHG-079: A warning before leaving with an unsent ticket or reply

- Spec: SPEC-006 (Tickets), `touches: [api, web, db]` (unchanged; this change touches `web` only), `trust-boundary: true` (unchanged, Q685: no route, parameter, field, request kind or stored value is added; the page only asks the browser to confirm before it unloads). Adds AC-006-147 to AC-006-149, after CHG-077's AC-006-146. Modifies AC-006-7, AC-006-27 and AC-006-103 (one clause each). SPEC-006's Scope "In" gains "the warning before leaving with unsent ticket or reply text (CHG-079)".
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no `Dockerfile`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No route, no API change, no migration, no new dependency, no new stored value and no Privacy Policy change.
- Depends on: CHG-009 (Submit a Ticket), CHG-015 (the reply form), CHG-041 (a chat draft in the form), CHG-044 (internal notes) and CHG-045 ("This fixed it" on the form), all merged. **The build can start now, from `main`, beside every open build.** It edits `apps/web/src/pages/NewTicketPage.tsx`, `apps/web/src/pages/ticket/TicketActivity.tsx`, `apps/web/src/pages/KbEditorPage.tsx` (one effect swapped for the shared hook, behavior unchanged), a new `apps/web/src/lib/use-leave-warning.ts`, their tests, a new `apps/web/e2e/unsent-text-warning.spec.ts`, and SPEC-006. **Independent of the CHG-076 build** (PR #268: `apps/api/src/spa.rs`, `main.rs`, `test/static-files.test.ts`, `e2e/static-caching.spec.ts`, SPEC-002) and **of the CHG-078 build** (PR #269: `AdminAgentsPage.tsx`, its test, `e2e/admin-agents-clear-filter.spec.ts`, SPEC-003): neither edits SPEC-006 or any file this one edits, and this one edits none of theirs. **Independent of CHG-030** (PR #72), **CHG-031**, **CHG-034**, the infra issues, issue #218 and issue #244: it needs no cloud, no Keycloak change, no domain and no LLM call.
- Decisions: Q108 (WCAG 2.2 AA with axe), Q203 and Q206 (replies on Ticket Detail), Q463 to Q466 (internal notes), Q472 ("This fixed it" replaces the form), and Q683 to Q687 (this change).

## Why
Two forms on the site hold the longest text a reader writes: Submit a Ticket (up to 4,000 characters of Description, plus Summary and the affected human) and the reply or internal-note form at the end of Ticket Detail's Activity (up to 2,000). Neither keeps a draft, and neither says anything when the page is about to go away. Reloading, closing the tab, typing another address, a bookmark, or "Sign in to continue" after a `401` (AC-006-27) throws the text away without a word.

- **It's real data loss, not polish.** A bot that writes a long description, then reloads because the suggested fixes look stuck or closes the wrong tab, starts again from nothing. A draft from the chat (AC-010-47) is worse: the form removes it from the history entry on arrival, so after a reload it can't come back at all.
- **The site already does this once, and only once.** The KB editor asks the browser's native "Leave site?" confirmation while it has unsaved changes (AC-001-51, CHG-021), and it also autosaves every 10 seconds. The two ticket forms, which don't autosave, are the ones without the guard.
- **It's small, invisible until needed, and builds now.** No new control, text, request or stored value: the browser shows its own dialog. Two page files, one new hook and the KB editor moved onto it, their tests and one new E2E file. It shares no file and no spec with the CHG-076 build (PR #268) or the CHG-078 build (PR #269).

It's chosen over the other candidates (Q683): "Clear filter" on the moderation queue or another page (Q676, Q682; another small filter button, after two in a row); the identity in the drawer (Q653; declined in Q650); a dropdown panel on the bell (Q515; a larger design call in the shared shell); "Load more" on Bot Profile's activity (Q525; no persona has more than 10 public items); status-check pruning and issue #225 (no measured need, Q622, Q628); the Admin area (Q485, a product call and new staff routes); palette highlighting (rejected in Q628); a keyboard-shortcuts list or another one-key shortcut (Q638); a favicon badge (Q632; the CSP's `img-src 'self'`); Settings or "Your account" in the search palette (Q548; SPEC-002, which the CHG-076 build is changing); "sign out everywhere" (little gain with 8-hour sessions); issues #244 and #218 (fix-branch items); request IDs and logs (CHG-034, SPEC-013); "This didn't help" in the chat (Q648; a weaker signal and a design call); a `theme-color` meta tag (Q535; `index.html` and SPEC-002); CHG-075's and CHG-076's leftovers (Q666, Q671: SPEC-002, `spa.rs` or the stack); `robots.txt` or a sitemap (Q590; `spa.rs`, and a sitemap names the domain, which is about to change); saving the drafts on the device (it stores ticket text, which the Privacy Policy would have to list and sign-out would have to clear; a bigger call than a warning, left out in Q687); attachments on Submit a Ticket (design-spec §5; storage, scanning and a cloud bucket). Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, streamed Agent replies.

## What changes and what doesn't
- **Changed:** a new `apps/web/src/lib/use-leave-warning.ts` (`useLeaveWarning(active: boolean)`: while `active`, a `beforeunload` listener that calls `preventDefault()` and sets `returnValue = ''`; removed when `active` turns false or the component unmounts); `apps/web/src/pages/NewTicketPage.tsx` (in `TicketFormView`, `useLeaveWarning` with AC-006-147's condition); `apps/web/src/pages/ticket/TicketActivity.tsx` (in `ReplyForm`, `useLeaveWarning(text.trim() !== '')`); `apps/web/src/pages/KbEditorPage.tsx` (its `beforeunload` effect becomes `useLeaveWarning(dirty)`, the same listener under the same condition); a new `apps/web/src/lib/use-leave-warning.test.tsx`; `apps/web/src/pages/NewTicketPage.test.tsx` and `apps/web/src/pages/ticket/TicketActivity.test.tsx` (new tests); a new `apps/web/e2e/unsent-text-warning.spec.ts`; SPEC-006.
- **Existing tests that change:** none. No E2E spec listens for dialogs, and Playwright accepts a `beforeunload` dialog by itself when nothing listens, so the specs that fill a form and then go elsewhere (`tickets.spec.ts`, `ticket-replies.spec.ts`, `ticket-notes.spec.ts`, `kb-editor.spec.ts` and others) navigate as before. The KB editor's tests pass unchanged: its condition and handler are the same.
- **Unchanged:** every field, label, caption, button, message and layout on both forms; validation, sending, the `role="status"` and `role="alert"` regions and focus (AC-006-8, AC-006-27, AC-006-103); the chat draft and its note (AC-010-47); "This fixed it" and "File a ticket anyway" (AC-001-74); `POST /api/tickets`, `/replies` and `/notes`; the KB editor's behavior and autosave (AC-001-51); in-app navigation (nav links, the palette, Back and Forward inside the app), which asks nothing (Q685); the Privacy Policy; every other page and `App.tsx`.

## Delta (ADDED: SPEC-006 Tickets)

**Submit a Ticket (Q684, Q685)**
- **AC-006-147**: While `/tickets/new` shows the form and any of Name, Role, Tenure (years), Summary or Description holds text other than whitespace, whether typed or filled in from a chat (AC-010-47), the page shall ask the browser to confirm before the page unloads (a `beforeunload` listener that calls `preventDefault()` and sets `returnValue` to `''`), so reloading, closing the tab or window, going to another address or a bookmark, or a full-page link shows the browser's own "Leave site?" (or "Reload site?") dialog. The ticket type, Impact and Urgency don't count: they're choices, not text. The listener is registered only while the condition holds and removed as soon as it doesn't, so:
  - with every text field empty or whitespace-only, nothing is asked
  - while the ticket is sending, and after a failure (the text is kept, AC-006-8), it's asked
  - once the ticket is created and the page moves to `/tickets/:number`, nothing is asked
  - while "No ticket needed" replaces the form (AC-001-74), nothing is asked; after "File a ticket anyway" brings the form back with its text, it's asked again
  - signed out, or for an account that can't file, there's no form and nothing is asked

  The page adds no text, control or announcement of its own; the dialog's wording and buttons are the browser's, and a browser may skip it (for example when the reader never interacted with the page, or on iOS Safari). Moving between pages inside the app doesn't unload the page and asks nothing.

**The reply and internal-note form (Q684, Q685)**
- **AC-006-148**: While the form at the end of Ticket Detail's Activity (AC-006-26, AC-006-103) holds text other than whitespace, in either "Send as" choice, the page shall ask the browser to confirm before it unloads, as AC-006-147 does. So:
  - with the field empty or whitespace-only, nothing is asked
  - while the reply or note is sending, and after any failure (`400`, `403`, `409`, `401` or another error, where the text is kept, AC-006-27), it's asked; after a `401`, "Sign in to continue" leaves the page, so the browser asks first and the reader can stay and copy the text
  - after a `201` clears the field (AC-006-27, AC-006-103), nothing is asked
  - while `canReply` is `false` there's no form and nothing is asked

**The suite (Q686)**
- **AC-006-149** (E2E): The Playwright suite (`e2e/unsent-text-warning.spec.ts`), in the `mobile` and `desktop` projects (the behavior doesn't depend on the width; the suite runs at both because the test integrity gate rejects `test.skip`, and the ticket summary carries the project name so the two runs don't collide), signed in as the seeded `user`, with a `dialog` listener that records each dialog's type and dismisses it, shall:
  - open `/tickets/new?type=incident`, click Summary and type a summary (a click and key presses, so the page has the user activation browsers require); reload (`page.reload()`, which rejects when the dialog is dismissed) and see one `beforeunload` dialog, the URL unchanged and Summary still holding the text; select Summary's text and delete it, reload, and see no dialog and the page reloaded
  - fill the form and press "Submit Ticket", land on `/tickets/:number`, and reload with no dialog; click the Reply field and type a reply, reload, and see one `beforeunload` dialog with the text still in the field; press "Send", see the reply in Activity and the field empty, then reload with no dialog

  No axe run: no page looks different (CHG-076's AC-002-71 precedent). The spec files its own ticket, so specs running in parallel as the seeded `user` don't change what it sees.

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-7** (modified): while the form holds text, leaving the page asks the browser's confirmation (AC-006-147). The form itself is unchanged.
- **AC-006-27** (modified): while the field holds text, leaving the page asks the browser's confirmation (AC-006-148); after a `201` clears it, nothing is asked. Every result's handling is unchanged.
- **AC-006-103** (modified): the same holds with "Internal note" chosen (AC-006-148). The choice, label, caption and button are unchanged.

## Design

```mermaid
flowchart LR
  form["Submit a Ticket form, or the reply / note form"] --> text{"any text field holds non-whitespace text?<br/>(Submit a Ticket: form shown, not 'No ticket needed')"}
  text -- no --> none["no listener"]
  text -- yes --> hook["useLeaveWarning(true): beforeunload listener"]
  hook --> leave["reload, close, address bar, bookmark, full-page link"]
  leave --> dialog["the browser's own 'Leave site?' dialog"]
  sent["201: the page moves to the ticket, or the reply field clears"] --> none
  inapp["nav link, palette, in-app Back"] --> nothing["no unload, nothing asked"]
```

- **What counts as unsent text (Q684).** Text a reader would have to write again: the five text fields on Submit a Ticket, and the one field on the reply form. Whitespace doesn't count, as validation treats it as empty (AC-006-2, AC-006-27). Radio cards and selects don't count: redoing them takes a click, and a warning on a page where the reader only picked "Incident" from Home's action card would be noise. A chat draft counts even if the reader typed nothing: it's gone from the history entry (AC-010-47), so leaving loses it for good.
- **When it stops (Q684).** When the text has somewhere else to be: the ticket exists, or the reply is in Activity. Not while sending: if the request hasn't finished, leaving may lose it. Not after a failure: the text is kept for a retry, and leaving would lose it. "No ticket needed" turns it off: the reader said the article fixed it and nothing is to be filed, even though the hidden form still holds the text for "File a ticket anyway".
- **The browser's dialog, not ours (Q685).** `beforeunload` is the only thing that can stop a reload or a closed tab; browsers ignore a page's own message and show theirs, which is accessible, translated and familiar. The listener is added only while there's text, as the KB editor's is, so pages without unsent text keep the back/forward cache and nothing changes for them. One hook, `useLeaveWarning`, holds the only copy, and the KB editor moves onto it so the three forms can't drift.
- **Not in-app navigation (Q685).** The app uses `BrowserRouter`; React Router's `useBlocker`, which would ask before a nav link or the palette changes the page, needs a data router (`createBrowserRouter`), a change to `App.tsx` and every route's wiring, and a custom dialog of the site's own, with its own focus and wording. That's its own change (Q687). Inside the app the page doesn't unload, so this change neither helps nor gets in the way there.
- **Sign out.** "Sign out" ends the session, then loads the address the sign-out call returns (CHG-057), so with unsent text the browser asks after the session has ended. Staying keeps the text to copy, though it can't be sent until the reader signs in again. Asking before signing out is left out (Q687).
- **Not remembered.** Nothing is stored on the device or the account. No Privacy Policy change.

## Security
`trust-boundary: true` (SPEC-006's). This change adds no parameter, field, route, request kind or stored value. It adds one `beforeunload` listener while a form holds text; the text never leaves the form's state and isn't passed to the browser (browsers ignore custom messages, and the handler sets `returnValue` to `''`).

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The dialog shows ticket or reply text, for example on a shared screen | The handler passes no text (`returnValue = ''`); browsers show only their own fixed wording | `use-leave-warning.test.tsx`: `AC-006-147 the handler asks without a message` |
| Denial of service | A reader can't leave a page, or is asked on every page | The listener exists only while non-whitespace text is in a shown form and is removed on send, on "No ticket needed" and on unmount; the browser lets the reader leave from its dialog, and asks at most once per attempt | `use-leave-warning.test.tsx`: `AC-006-147 nothing is asked when inactive or after unmount`; `NewTicketPage.test.tsx` and `TicketActivity.test.tsx`: the "nothing is asked" cases; `e2e/unsent-text-warning.spec.ts` |
| Spoofing, Tampering, Repudiation, Elevation of privilege | None: nothing is sent, stored or shown, and no request changes | No change | None needed |

## Test plan
- **Web, unit** (`use-leave-warning.test.tsx`, new): with `active` true, a dispatched cancelable `beforeunload` event is `defaultPrevented` and its `returnValue` carries no text; with `active` false, after `active` turns false, and after unmount, it isn't; one listener at a time across re-renders.
- **Web, unit** (`NewTicketPage.test.tsx`): nothing asked on the empty form or with only type, Impact and Urgency chosen (also from `?type=`) or whitespace typed; asked once any of the five text fields has text; asked with a chat draft and nothing typed; still asked while sending (a pending `createTicket`) and after a failure; nothing asked after "This fixed it" replaces the form, asked again after "File a ticket anyway"; nothing asked signed out or for an account that can't file; nothing asked once the page has moved to the new ticket.
- **Web, unit** (`TicketActivity.test.tsx`): nothing asked with the field empty or whitespace; asked with text, in "Reply" and in "Internal note", and after switching the choice; still asked while sending and after a `400`, `409`, `401` and another failure; nothing asked after a `201` clears the field; no form, nothing asked, while `canReply` is `false`.
- **Web, unit** (`KbEditorPage.test.tsx`): unchanged and passing.
- **E2E** (`e2e/unsent-text-warning.spec.ts`, new): AC-006-149. Every other spec passes unchanged.

| AC | Tests |
|---|---|
| AC-006-147 | `use-leave-warning.test.tsx`: `AC-006-147 the handler asks without a message`, `AC-006-147 nothing is asked when inactive or after unmount`; `NewTicketPage.test.tsx`: `AC-006-147 nothing is asked with no text`, `AC-006-147 any text field makes the page ask`, `AC-006-147 a chat draft makes the page ask`, `AC-006-147 it still asks while sending and after a failure`, `AC-006-147 No ticket needed stops it and File a ticket anyway brings it back`, `AC-006-147 nothing is asked without the form`, `AC-006-147 nothing is asked after the ticket is created`; `e2e/unsent-text-warning.spec.ts`: `AC-006-149 Submit a Ticket asks before a reload only with text` |
| AC-006-148 | `TicketActivity.test.tsx`: `AC-006-148 nothing is asked with an empty field`, `AC-006-148 a reply or a note makes the page ask`, `AC-006-148 it still asks while sending and after each failure`, `AC-006-148 nothing is asked after the reply is sent`; `e2e/unsent-text-warning.spec.ts`: `AC-006-149 the reply form asks before a reload only with text` |
| AC-006-149 | `e2e/unsent-text-warning.spec.ts`: `AC-006-149 Submit a Ticket asks before a reload only with text`, `AC-006-149 the reply form asks before a reload only with text` |
| AC-006-7, -27, -103 | the AC-006-147 and AC-006-148 tests; the existing `AC-006-7`, `AC-006-27` and `AC-006-103` tests, unchanged and passing |

## Delta notes
- **SPEC-006:** a new section "Unsent text warning (CHG-079)" after CHG-077's section, with AC-006-147 to AC-006-149, a "Modified" block for AC-006-7, AC-006-27 and AC-006-103 (and a "Modified by CHG-079" note beside each), the design notes, the security table, the test map and a "Left out (Q687)" line; Scope "In" gains "the warning before leaving with unsent ticket or reply text (CHG-079)"; a CHG-079 line in its History; `decisions` adds Q683 to Q687.
- **SPEC-001:** no criterion changes. AC-001-51's confirmation now comes from the shared hook; the build adds a one-line note beside it ("since CHG-079, through `useLeaveWarning`").
- **New:** `apps/web/src/lib/use-leave-warning.ts`, `apps/web/src/lib/use-leave-warning.test.tsx`, `apps/web/e2e/unsent-text-warning.spec.ts`. **Changed:** `apps/web/src/pages/NewTicketPage.tsx`, `apps/web/src/pages/NewTicketPage.test.tsx`, `apps/web/src/pages/ticket/TicketActivity.tsx`, `apps/web/src/pages/ticket/TicketActivity.test.tsx`, `apps/web/src/pages/KbEditorPage.tsx`.
- **A test fix outside the feature (build).** `useIsDesktop` in `TicketQueuePage.tsx` and `AdminAgentsPage.tsx` now checks `window.matchMedia` again inside its effect, and its effect has no dependencies. Before, the effect trusted the render-time check, and CI failed on `AdminAgentsPage.test.tsx` `AC-003-73 the button follows Filter and doesn't submit` with `TypeError: window.matchMedia is not a function` when the effect ran after test teardown had removed `matchMedia`. The hook's result is unchanged in a browser, which always has `matchMedia`; no criterion changes. Also changed in the build: `apps/web/src/pages/TicketQueuePage.tsx`, `apps/web/src/pages/AdminAgentsPage.tsx`.
- **Copy:** none. The dialog's wording is the browser's.
- **`docs/features.md`:** CHG-079 moves to Shipped with the paths checked against the code; CHG-009's, CHG-015's and CHG-021's sections note the warning. **`docs/architecture.md`:** one line under the web app's `lib/` hooks for `useLeaveWarning`, if it lists hooks. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code. Shared docs only: `docs/features.md` (every change adds a row and a section; keep every change's status), the decision log (this adds Q683 to Q687; Q677 is taken on `chore/factory-0.6.8`, PR #263, and Q654 to Q657 on `factory/CHG-030`, PR #72; if they collide, renumber this change's) and `docs/build-journal.md`.

## What this leaves out (Q687)
Asking before in-app navigation (nav links, the palette, in-app Back), which needs a data router and a dialog of the site's own; saving drafts on the device or the account, or restoring them after a reload; asking before "Sign out"; the warning on the appeal form, the moderation queue's edit and reason forms, Agent access's reason form, the chat panel's input or Settings; counting the ticket type, Impact or Urgency as unsent; a custom message in the dialog (browsers ignore it); any change to the forms' fields, text, validation or sending, or to the KB editor's behavior. Each is its own change.

## Needs Jon
Nothing to build, test or merge for this proposal: it touches no gated path, so it merges itself once its checks pass. No keys, cloud, domain or Keycloak change.

The build can start as soon as this merges, beside the CHG-076 and CHG-078 builds: it shares no file or spec with them. The factory's build queue is one deep, so its build issue gets `factory:build` when the queue has room; the build merges itself.

Q683 to Q687 are logged 🟡 for you to override, in particular Q683 (this change next: no more silent loss of a long ticket or reply) and Q685 (the browser's own dialog, only on unload, not on in-app navigation).
