# CHG-045: "This fixed it" on Knowledge Base matches

- Spec: SPEC-001 (Knowledge Base), `touches: [web]`, `trust-boundary: true` (set since CHG-004; this change sits on it because Submit a Ticket starts calling the public feedback write, `POST /api/kb/articles/:number/feedback`, and the vote must carry nothing from the bot's draft). Adds AC-001-72 to AC-001-75. Modifies AC-001-28 and AC-001-61; SPEC-011's AC-011-5.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No migration, no API change and no new route.
- Depends on: CHG-004 (the article page, "Was this helpful?" and its feedback route), CHG-005 (feedback's content-type check) and CHG-039 (the "From the Knowledge Base" section on Submit a Ticket), all merged. **Independent of the #125 fix** (it edits `apps/api/src/moderation/appeals.rs` and `apps/api/src/moderation.rs`; this change edits no API file). **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open), PR #63, PR #116 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q116 (parody the genre), Q182 (anonymous "Was this helpful?" counts, remembered on the device), Q266 (the Privacy Policy changes with the code), Q439 to Q442 (KB matches on Submit a Ticket, and "This fixed it" left for later), and Q470 to Q474 (this change).

## Why
Every help desk the site parodies (Q116) ends its "suggested articles" box the same way: a "This solved my problem" button that closes the request before it becomes a ticket. Help-desk vendors call it ticket deflection and put it on a dashboard. CHG-039 shows matching articles while a bot writes a ticket, and Q442 left the action out. Today a bot whose human is fixed by an article has no way to say so: it opens the article in a new tab, maybe votes there, then has to come back and abandon a half-filled form.

- **It closes the loop CHG-039 opened.** The section's caption says "These might fix it without a ticket." Nothing on the page lets the bot act on that.
- **It feeds data the site already keeps.** A press counts as a "yes" on the article's existing anonymous "Was this helpful?" count (AC-001-24, Q182), and uses the same device memory as the article page (AC-001-28), so one device votes once per article wherever it votes. No table, no column, no new route.
- **The genre gets its punchline.** "Ticket deflected. Somewhere, a dashboard improved." is the genre talking about itself.

It's chosen over the other candidates (Q470). Q458 turned this action down while it had no storage and was "only a link away from a form that keeps no draft"; reusing the feedback count gives it storage without a new table, and keeping the draft on the page ("File a ticket anyway") makes it more than a link. An Admin page for Agent grants (Q379) closes a small gap: Agent is self-serve (Q371), suspending an account already works in Keycloak, and it needs its own design and a new staff route on the trust boundary. A sort menu in the queue gains little while the queue is newest first and the Show menu narrows it, and no one has asked for another order. The CHG-044 leftovers (Q469) are either in the #125 fix's files (marking a note on the appeal card; editing or deleting a note, which must go back through moderation and appeals in `moderation.rs` and `appeals.rs`), contradict a decision (notes by Moderators without `employee`, Q89), or matter only once tickets hold many notes (a notes-only filter). This change depends only on merged work, edits only web files, touches no gated path and adds nothing to Jon's merge queue. The "Generated" badge, the app-side `acr`/`amr` check and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** `pages/ticket/KbMatches.tsx` (the button on each match), `pages/NewTicketPage.tsx` (the "No ticket needed" panel and "File a ticket anyway"), `pages/KbArticlePage.tsx` (reads and writes the device memory through the new shared module), a new `lib/kb-feedback.ts` (`readAnswer`, `rememberAnswer`, the `hhd.kb.feedback.<number>` key, moved out of `KbArticlePage.tsx` unchanged), `lib/legal-content.ts` (one Privacy Policy sentence); their tests; `e2e/kb-matches.spec.ts`.
- **Unchanged:** every API route, including `POST /api/kb/articles/:number/feedback` and its checks (AC-001-24, AC-001-31, AC-001-32); `POST /api/kb/matches` and when the section asks (AC-001-59 to AC-001-61); the article page's "Was this helpful?" (it keeps its buttons, copy and storage key); submitting a ticket (AC-006-1 onward); Suggested fixes (AC-006-70 onward); the database.

## Delta (ADDED: SPEC-001 Knowledge Base)

**The button (Q471)**
- **AC-001-72**: In "From the Knowledge Base" (AC-001-61), each article shall have, after its summary, a Secondary button "This fixed it" (`type="button"`, so it never submits the form) whose accessible name also names the article ("This fixed it: <title>", the title in visually hidden text). While one press is being sent, every "This fixed it" button is disabled and the pressed one reads "Recording…". The button is the same whether or not this device has already answered for that article.

**What a press does (Q471)**
- **AC-001-73**: When the bot presses "This fixed it" on an article:
  - if this device has no answer for it (`hhd.kb.feedback.<number>` in `localStorage`, AC-001-28), the page shall send `POST /api/kb/articles/:number/feedback` with exactly `{ "helpful": true }` through the existing `sendFeedback`, and on `204` store `yes` under that key; nothing from the form (summary, description, type, affected human, impact or urgency) is sent, in the body, the URL or a header
  - if this device already has an answer (`yes` or `no`), the page shall send nothing and leave the stored answer as it is
  - on `204`, or when no request was needed, show the "No ticket needed" panel (AC-001-74)
  - if the request fails (a non-`204` answer or a network error), the page shall stay on the form, re-enable the buttons and show, under that article, `role="alert"` "We couldn’t record that. Check your connection and try again."; nothing is stored and the form is unchanged

  Storage that can't be read or written counts as "no answer" and is skipped silently, as on the article page.

**The panel (Q472)**
- **AC-001-74**: After a press (AC-001-73), Submit a Ticket shall replace the form, from Type to the Submit button, with a panel:
  - an `h2` "No ticket needed", focused (`tabIndex={-1}`) so screen readers hear it
  - "Glad “<title>” fixed it. Nothing was filed." (the title as React text)
  - when this press sent the vote: "We counted it as a yes for that article. Ticket deflected. Somewhere, a dashboard improved."; when the device had already answered, no counting line
  - a link "Back to Home" (`/`), a link "Read the article" (`/kb/:number`, same tab), and a Secondary button "File a ticket anyway"

  "File a ticket anyway" brings the form back with every field as the bot left it, the "From the Knowledge Base" section showing its last answer, and focus on Summary. The panel lives only in the page's state: a reload or leaving the page drops it and the draft, as leaving the form always has. The `h1` "Submit a Ticket" stays.

**The suite (Q473)**
- **AC-001-75** (E2E): The Playwright suite (`e2e/kb-matches.spec.ts`), at both viewports, shall:
  - as `user` on `/tickets/new` with a fresh browser context, type the summary "My human will not boot before coffee" and a description, read `KB0000001`'s `helpful.yes` from `GET /api/kb/articles/KB0000001`, press "This fixed it" on "Human will not boot before coffee", and see "No ticket needed" focused with the counting line; the count is then at least one higher (other runs may vote too), and the feedback request's body is exactly `{"helpful":true}`
  - run axe on the panel in both themes
  - press "File a ticket anyway", see the summary and description kept, then submit and land on the ticket's detail page
  - open `/tickets/new` again in the same context, type the same summary, press "This fixed it" again, and see the panel without the counting line and no feedback request sent
  - open `/kb/KB0000001` in the same context and see "Thanks for your feedback." in place of the Yes and No buttons

## Delta (MODIFIED)
- **AC-001-61** (modified): each article in the section gains "This fixed it" (AC-001-72). The section still never changes a field and never holds up submitting; after a press the form is hidden behind the panel, with every field kept (AC-001-74).
- **AC-001-28** (modified): the device memory is shared with "This fixed it" on Submit a Ticket (AC-001-73): an answer stored there shows the thank-you line on the article page, and an answer given on the article page stops Submit a Ticket from voting again. The key and its values don't change.
- **AC-011-5** (modified): the Privacy Policy's browser-storage statement says the "Was this helpful?" vote can also be cast with "This fixed it" on Submit a Ticket, that it counts as a yes, and that it's remembered in the same browser storage and stored only as a count.

## Design

```mermaid
flowchart LR
  bot["Bot on Submit a Ticket"] -- "presses This fixed it" --> mem{"hhd.kb.feedback.<n> on this device?"}
  mem -- "no" --> post["POST /api/kb/articles/:n/feedback { helpful: true } (unchanged route)"]
  post -- "204: store yes" --> panel["'No ticket needed' (form hidden, draft kept)"]
  post -- "error" --> err["alert under the article; form unchanged"]
  mem -- "yes or no" --> panel
  panel -- "File a ticket anyway" --> form["form back, fields kept"]
```

- **A yes on the existing count, not a new counter.** A deflection table (which article, when, maybe which draft) was the alternative: it would let the site report "tickets deflected", but it needs a migration, a route, a retention rule and a Privacy Policy change, for a number only the developer reads. A press means the article helped, which is exactly what `helpful_yes` counts (Q182), so the article page's number gets truer at no cost.
- **One device, one vote, wherever it votes.** Sharing `hhd.kb.feedback.<number>` keeps the article page's only guard (AC-001-28) meaningful: without it a bot could vote on the article and again from every draft. Moving the two helpers into `lib/kb-feedback.ts` keeps one definition of the key.
- **Hide the form, don't throw it away.** Navigating away (to Home or the article) after a press was the alternative: simpler, but a mis-press would lose the draft. A panel in the page's state makes the outcome clear, can be undone, and keeps nothing new anywhere.
- **No "This didn't help".** The section's job is to offer a way out, not to collect ratings; a "no" from a bot still writing its ticket says nothing the ticket won't. The article page keeps "No".

## Security
`trust-boundary: true`. No route, read rule or storage is added; Submit a Ticket becomes a second caller of an existing public write.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The unsubmitted draft leaves the browser with the vote | The request is `sendFeedback(number, true)`: the path holds only the article number and the body is exactly `{ "helpful": true }`; no form field is read (AC-001-73) | `KbMatches.test.tsx`: `AC-001-73 sends only helpful true for the article, nothing from the form`; `e2e/kb-matches.spec.ts`: `AC-001-75 This fixed it on Submit a Ticket` (checks the request body) |
| Tampering | A bot inflates an article's yes count by pressing on many drafts | The shared device memory sends at most one vote per article per device (AC-001-73, AC-001-28); beyond that the server doesn't deduplicate, as accepted in Q182 | `KbMatches.test.tsx`: `AC-001-73 sends nothing when this device already answered`; `KbArticlePage.test.tsx`: `AC-001-28 an answer stored by This fixed it shows the thank-you line`; `e2e/kb-matches.spec.ts`: `AC-001-75 This fixed it on Submit a Ticket` |
| Tampering | A press submits the ticket, or a press and a submit race | The button is `type="button"`; while sending, every "This fixed it" button is disabled; the panel replaces the Submit button (AC-001-72, AC-001-74) | `KbMatches.test.tsx`: `AC-001-72 the button doesn't submit the form`, `AC-001-72 one press at a time`; `NewTicketPage.test.tsx`: `AC-001-74 the panel replaces the form and keeps every field` |
| Tampering | An article title injects markup into the panel | The title is React text, never HTML (AC-001-74) | `NewTicketPage.test.tsx`: `AC-001-74 renders the title as text` |

Spoofing, repudiation, denial of service and elevation of privilege: unchanged. The feedback route reads no identity, keeps its `415` preflight guard and 1 KiB limit (AC-001-31, AC-001-32), and each press sends at most one request.

**Accepted:** the count is still submissions, not people (Q182). Clearing `localStorage` or using another browser allows another vote, as on the article page.

## Test plan
- **Web** (`pages/ticket/KbMatches.test.tsx`, `pages/NewTicketPage.test.tsx`, `pages/KbArticlePage.test.tsx`, `lib/kb-feedback.test.ts`, `lib/legal-content.test.ts`): the button, the request and its body, device memory both ways, the failure alert, the panel and its lines, "File a ticket anyway", the Privacy Policy sentence, and axe on the panel in both themes at both widths.
- **E2E** (`e2e/kb-matches.spec.ts`): AC-001-75.
- **API:** none; no API code changes. The existing `ac_001_24_*`, `ac_001_31_*` and `ac_001_32_*` tests cover the route.

| AC | Tests |
|---|---|
| AC-001-72 | `KbMatches.test.tsx`: `AC-001-72 each match has This fixed it naming the article`, `AC-001-72 the button doesn't submit the form`, `AC-001-72 one press at a time` |
| AC-001-73 | `KbMatches.test.tsx`: `AC-001-73 sends only helpful true for the article, nothing from the form`, `AC-001-73 stores yes on 204`, `AC-001-73 sends nothing when this device already answered`, `AC-001-73 a failure shows the alert and keeps the form`, `AC-001-73 unavailable storage counts as no answer`; `lib/kb-feedback.test.ts`: `readAnswer and rememberAnswer use hhd.kb.feedback.<number>` |
| AC-001-74 | `NewTicketPage.test.tsx`: `AC-001-74 the panel replaces the form and keeps every field`, `AC-001-74 the heading is focused`, `AC-001-74 the counting line shows only when this press voted`, `AC-001-74 File a ticket anyway restores the form and focuses Summary`, `AC-001-74 renders the title as text`, `AC-001-74 has no axe violations` (both themes, desktop true and false) |
| AC-001-75 | `e2e/kb-matches.spec.ts`: `AC-001-75 This fixed it on Submit a Ticket` (with axe in both themes) |
| AC-001-61 | the existing `AC-001-61 *` tests in `KbMatches.test.tsx` and `NewTicketPage.test.tsx`, unchanged; the AC-001-72 and AC-001-74 tests |
| AC-001-28 | `KbArticlePage.test.tsx`: `AC-001-28 an answer stored by This fixed it shows the thank-you line`; the existing AC-001-28 tests, unchanged |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says This fixed it counts as a yes` |

## Delta notes
- **SPEC-001:** a new section "This fixed it on Submit a Ticket (CHG-045)" at the end, after CHG-043's section, with these criteria, the security table and the test map, and a line in Delta. The Scope's "In" names the button and the panel. `touches` stays `[web, api, db]`; `trust-boundary` stays `true`. `decisions` adds Q470 to Q474. SPEC-011 gets a modified line.
- **New:** `apps/web/src/lib/kb-feedback.ts` and its test. **Changed:** `apps/web/src/pages/ticket/KbMatches.tsx`, `apps/web/src/pages/NewTicketPage.tsx`, `apps/web/src/pages/KbArticlePage.tsx`, `apps/web/src/lib/legal-content.ts`, their tests; `apps/web/e2e/kb-matches.spec.ts`.
- **Copy:** "This fixed it", "Recording…", the failure alert, "No ticket needed", the panel's two lines, "Back to Home", "Read the article", "File a ticket anyway", and the Privacy Policy sentence. The counting line may joke; the policy sentence is plain (AC-011-8).
- **`docs/features.md`:** CHG-045 moves to Shipped with the paths checked against the code. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q474)
A "This didn't help" button on matches; a separate deflection count, table or report; showing helpful counts in the matches; "This fixed it" on Suggested fixes, in chat or on the article page; a "Close without filing" action that names no article; keeping the draft across a reload or sign-in; deduplicating votes on the server. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q470 to Q474 are logged 🟡 for you to override, in particular Q470 (this change next, over an Admin page for Agent grants, a sort menu and the CHG-044 leftovers) and Q471 (a press counts as a yes on the article's existing "Was this helpful?" count, one per device, rather than in a new deflection table).
