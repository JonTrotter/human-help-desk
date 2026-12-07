# CHG-063: The "Contacting the human…" loading line

- Spec: SPEC-002 (Accessibility and end-to-end quality), `touches: [web, api]` (unchanged; this change touches `web` only), `trust-boundary: false` (as SPEC-002 has always been; this change stays off the boundary because it adds no route, no request, no response field, no input and no stored data: it shows fixed text while a page waits for requests it already sends). Adds AC-002-38 to AC-002-42, after CHG-062's AC-002-33 to AC-002-37. Modifies no criterion. Adds "the loading line on slow page loads" to SPEC-002's Scope "In".
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No new route, no migration, no new dependency (the timers are `setTimeout`, and the E2E uses Playwright's built-in `page.clock`).
- Depends on: CHG-003 (the E2E and axe suite), CHG-004, CHG-008, CHG-009, CHG-010, CHG-021, CHG-042, CHG-047, CHG-051 and CHG-057 (the pages and their loading states), CHG-025 (the error states and the offline banner), all merged. **The build waits for the CHG-061 build (issue #200).** It edits `TicketPage.tsx`, `ModerationPage.tsx` and `NotificationsPage.tsx`, which the CHG-061 build also edits, so it starts from `main` after that build's PR merges. **Independent of CHG-062** (issue #201): that build edits `App.tsx`, `AppShell.tsx`, `ServerErrorPage.tsx`, a new `lib/page-title.ts`, their tests and a new `e2e/page-changes.spec.ts`, and this build edits none of those, so it can run before, beside or after it. **Independent of CHG-030** (PR #72), **CHG-031** (waits on #72), **CHG-034** (PR #78), PR #63, PR #116, issue #109 and the infra issues: it needs no cloud, no Keycloak change and no LLM call.
- Decisions: Q108 (WCAG 2.2 AA with axe), Q130 (minimal, no decorative motion), Q132 (the mascot in empty, error and loading states), Q451 (axe in a change's own E2E file), Q573 (the loading line named the strongest candidate after CHG-061), and Q578 to Q583 (this change).

## Why
Design-spec §7 sets the loading pattern: "Skeletons in the shape of the content for lists and cards. The mascot loading line ('Contacting the human…') only on full-page loads over 1 s." The style guide (§8, "Loading") gives the wording: "Contacting the human… · Waiting for the human to finish their thought…". The skeletons are built (CHG-004 onward). The line isn't: nothing in `apps/web/src` says "Contacting the human", so a page whose request is slow (a cold start, a busy database, a slow phone network) shows a grey shimmer and nothing else for as long as it takes.

- **It finishes an approved pattern.** §7 is the one state in the design spec with an unbuilt half. The line is the mascot's only job outside empty and error states (design-spec §10), and it's the parody's voice at the moment a reader is most likely to wonder whether the site is broken.
- **It tells a slow load from a stuck one.** A skeleton looks the same at 200 ms and at 8 s. A line that appears after 1 s, and changes once at 5 s, says the page is still working.
- **It closes a gap for screen-reader users on the way.** Four pages' waiting states (Moderation, the KB editor, a KB revision and the compare page) are `aria-busy` boxes with no text, so a screen reader says nothing while they load. Every other page already has a `role="status"` line ("Loading tickets…", "Checking your sign-in…"). This change gives those four the same.
- **It's small.** One new component, one line added to each page's waiting state, four status lines, and their tests. No API, no data.

**It's chosen now, and why it waits (Q578).** Q573 named it the strongest candidate after CHG-061, because its slowest pages (Ticket Detail, Moderation and Notifications) are in CHG-061's build. Specced now, against `main`, so the build is ready to start the moment the CHG-061 build merges; it shares no file with the CHG-062 build. The other candidates are unchanged from Q573: the search palette's gaps (Q496), polish on a working feature, with recent searches editing `legal-content.ts` with CHG-061; the CHG-044 leftovers (Q469), in CHG-061's Ticket Detail files; the CHG-045 leftovers and KB vote counts (Q474), which finish nothing approved; the Admin area's next pieces (Q485), which need a product call and touch `account/erase.rs` with CHG-061; Built by Bots (CHG-011), which waits on a gated CI change. Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, and streamed Agent replies.

## What changes and what doesn't
- **Changed:** a new `apps/web/src/components/app/LoadingLine.tsx` (`LoadingLine`, the two lines, the 1 s and 5 s thresholds, and the wait clock) and its test; the waiting states of `pages/KnowledgeBasePage.tsx`, `KbArticlePage.tsx`, `KbEditorPage.tsx`, `KbRevisionPage.tsx`, `KbComparePage.tsx`, `StatusPage.tsx`, `TicketQueuePage.tsx`, `NewTicketPage.tsx`, `TicketPage.tsx`, `ModerationPage.tsx`, `AdminAgentsPage.tsx`, `NotificationsPage.tsx`, `AccountPages.tsx` (`SignedIn`, which covers `/account`, `/account/delete` and `/settings`) and `AccountTypePage.tsx` (each gains `<LoadingLine />`; four gain a status line, AC-002-41); a new `apps/web/src/pages/loading-line.test.tsx`; a new `apps/web/e2e/loading-line.spec.ts`; SPEC-002; design-spec §7's Loading row.
- **Unchanged:** every skeleton's shape, size and shimmer; every existing `role="status"` loading text; the pages' loaded, empty, error, not-found, permission and sign-in states; Home and its sections (each keeps its own skeleton); the Bot Profile's activity, the KB categories, Suggested fixes, the queue's "Load more", Ticket Detail's quiet refresh after a state change (AC-006-120), the chat panel and the search palette; `index.css`'s global reduced-motion rule; `App.tsx`, `AppShell.tsx` and everything CHG-062 edits; every existing unit test file (in particular `ModerationPage.test.tsx`, `NotificationsPage.test.tsx`, `NewTicketPage.test.tsx` and `TicketActivity.test.tsx`, which the CHG-061 build edits); `e2e/a11y.spec.ts` and every other E2E file; the API.

## Delta (ADDED: SPEC-002 Accessibility and end-to-end quality)

**The line (Q580)**
- **AC-002-38**: While a page has been waiting for 1 s (1000 ms) or more (AC-002-40), its waiting state shall show the loading line: the mascot (the empty states' placeholder circle at `size-6`, decorative, `aria-hidden`) followed by the text "Contacting the human…" (with the ellipsis character), in `text-body text-muted-foreground`. At 5 s (5000 ms) the text shall change, once, to "Waiting for the human to finish their thought…", and stay. The line shall:
  - render nothing at all before 1 s (no element, no reserved space), so a load under 1 s looks exactly as it does today
  - sit directly above the waiting state's skeleton, or directly below its visible status text where it has one (Ticket Detail, the sign-in checks, the Agent Access list)
  - go away with the waiting state, as the page renders its content, empty, error or other state, and leave no timer running

**Where it shows (Q579)**
- **AC-002-39**: The line shall show in exactly these waiting states, the ones that stand in for a page's main content:

  | Route | Waiting state |
  |---|---|
  | `/kb` | the article list's skeleton (`SkeletonRows`) |
  | `/kb/:number` | the article skeleton (`ArticleSkeleton`) |
  | `/kb/new`, `/kb/:number/edit` | the editor skeleton (`kb-editor-skeleton`), while checking sign-in and while loading the article |
  | `/kb/:number/revisions/:rev` | the revision skeleton (`kb-revision-skeleton`), both |
  | `/kb/:number/compare` | the compare skeleton (`kb-compare-skeleton`), both |
  | `/status` | the service list's skeleton (`SkeletonRows`) |
  | `/tickets` | the queue's skeleton (`Skeleton`) |
  | `/tickets/new` | "Checking your sign-in…" |
  | `/tickets/:number` | "Loading the ticket…" |
  | `/moderation` (both views) | the Moderation skeleton (`moderation-skeleton`), while checking sign-in and while loading the queue or the appeals |
  | `/admin/agents` | "Checking your sign-in…", and the list's "Loading…" |
  | `/notifications` | "Checking your sign-in…", and the list's skeleton |
  | `/account`, `/account/delete`, `/settings` | `SignedIn`'s "Checking your sign-in…" |
  | `/account-type` | "Checking your sign-in…" |

  It shall not show anywhere else: not on Home or in its sections, the Bot Profile's Recent activity, the KB category cards, Suggested fixes, the queue's "Load more", Ticket Detail's refresh after a state change (AC-006-120), the chat panel, the search palette, or a button's own busy text. At most one line shows on a page at a time.

**When it starts (Q580)**
- **AC-002-40**: The 1 s and 5 s shall count from the start of the wait: the first waiting state shown for the current history entry (`location.key`). A page that goes straight from one waiting state to the next, with nothing else rendered in between (checking sign-in, then loading the queue), is one wait, and the line, once shown, stays through the hand-over. A new wait starts at 0: a Retry after an error, a query change that reloads the list (a queue tab, filter or page), or another page.

**Screen readers and motion (Q581)**
- **AC-002-41**: The line shall not be announced: it isn't a live region, has no `role` of `status` or `alert`, and sits outside every `aria-live` element, so it neither repeats nor interrupts the page's own loading status, and the `getByRole('status')` queries in existing tests still find what they find today. Its text stays in the page for a reader who browses to it. What's announced is each waiting state's own `role="status"` text, at once, as today; the waiting states that have none gain a visually hidden one:
  - Moderation: "Checking your sign-in…" while checking sign-in, "Loading the moderation queue…" for the queue, "Loading appeals…" for the Appeals view
  - the KB editor: "Checking your sign-in…", then "Loading the article…" on `/kb/:number/edit`
  - a KB revision: "Checking your sign-in…", then "Loading the revision…"
  - the compare page: "Checking your sign-in…", then "Loading the versions…"

  The line and its mascot have no animation and no transition, in every motion setting: they appear and change in one frame (design-spec §9, "No other animation"). With `prefers-reduced-motion: reduce` the line behaves the same, and the skeletons beside it keep not shimmering (the global rule in `index.css`, design-spec §8).

**The suite (Q582)**
- **AC-002-42** (E2E): The Playwright suite (`e2e/loading-line.spec.ts`), at both viewports, with the page's clock installed (`page.clock.install()`) and the page's request held with `page.route` until the test releases it, shall:
  - open `/status`, run the clock to 999 ms and see no "Contacting the human…"; run it to 1 s and see the line beside the skeleton; run it to 5 s and see "Waiting for the human to finish their thought…" in its place; release the request and see the services and no line
  - open `/kb/KB0000001`, release the request before 1 s, run the clock past 5 s, and see the article and no line at any point (a `MutationObserver` added by `page.addInitScript` records whether the line's text was ever in the page)
  - open a seeded demo ticket from the public queue with its ticket request held, run the clock to 1 s, and see the line below "Loading the ticket…"; release it and see the ticket's H1
  - with `reducedMotion: 'reduce'`, open `/kb` with the article list held past 1 s, and see the line, the line's and the mascot's computed `animation-name` `none` and `transition-duration` `0s`, and the skeleton rows' `animation-name` `none`
  - run axe on `/status` with the line showing, in both themes

  Axe runs in this file, not `e2e/a11y.spec.ts` (Q451).

## Design

```mermaid
flowchart LR
  P[Page's waiting state] --> L[LoadingLine]
  L -- reads --> C[wait clock<br/>location.key + start]
  C -- < 1 s --> N[nothing]
  C -- 1 s to 5 s --> A["mascot + Contacting the human…"]
  C -- 5 s and on --> B["mascot + Waiting for the human<br/>to finish their thought…"]
  P -- loaded, error, empty --> X[LoadingLine unmounts,<br/>timers cleared]
```

- **One component, placed by each page.** `LoadingLine` takes no props; each waiting state in AC-002-39 renders it next to its skeleton or status text. The pages already decide what their waiting state is (and which parts of them are sections that load on their own), so the line goes where the page says it's waiting, not where the shell guesses. The shell isn't touched, which keeps this build off CHG-062's `AppShell.tsx`.
- **"Full-page" means the page's main content (Q579).** Design-spec §7 contrasts the line with skeletons "for lists and cards". The reading here: every page shows its skeleton at once, and a page whose main content is waiting also gets the line after 1 s. Sections that load beside content already on screen (Home's sections, a bot's activity, the KB categories, Suggested fixes) don't: the page isn't waiting, a part of it is. Home has no single main load (its sections load in parallel, each with a skeleton), so it gets none; a line per section would put three jokes on one screen.
- **The clock (AC-002-40).** A module-level record holds the current wait's `location.key` and start time. A `LoadingLine` that mounts with the same key, within one frame of the last one unmounting, keeps the start; otherwise it starts a new wait. Each instance sets its own timeouts for the time left to 1 s and to 5 s, and clears them on unmount. Any equivalent that passes the AC-002-40 tests is fine. Without the carry-over, Moderation and the KB editor (a sign-in check, then a data load) would show the line only after 1 s of the second wait, and a line already on screen would vanish and come back.
- **No reserved space (Q580).** Reserving the line's row from the first frame would push every skeleton down for the common fast load, and then the content would jump up when it arrived. Not reserving it moves the skeleton down by one line, once, and only on a load that has already taken 1 s, when the skeleton is just a placeholder.
- **Two lines, no cycle.** The style guide gives exactly two. Cycling through more would be decoration (design-spec §9 allows none) and would read as a slot machine. The second line, at 5 s, is the only change.
- **Not announced (Q581).** The page's status text is announced the moment it waits ("Loading tickets…"), which is what a screen-reader user needs. Announcing the line too would add a second message after 1 s and a third at 5 s, each a joke, while they wait. It isn't hidden either (`aria-hidden` would hide visible text), so it's there for anyone who browses to it. Design-spec §8 already keeps the SLA timers `aria-live="off"` for the same reason.
- **The four missing statuses.** The line isn't announced, so a waiting state with no status text leaves a screen-reader user with silence. The Moderation, editor, revision and compare skeletons get the same visually hidden `role="status"` line the other pages already use. Their wording follows the existing ones ("Loading …", "Checking your sign-in…").
- **The mascot is a placeholder.** It's the empty states' circle (`rounded-full border-2 border-primary bg-accent`) at `size-6`, until the artwork arrives (Q122); swapping it later changes one class string, in this component.

## Security
`trust-boundary: false`. No route, request, parameter, field, input, query or stored data is added, and the line is fixed text, so no STRIDE category gains a threat and there's no STRIDE table. The line doesn't change when or how often a page sends its requests, and it never shows text from the URL or a response. Its timers are cleared on unmount, so leaving a slow page leaves nothing running.

## Test plan
- **Web, unit** (`components/app/LoadingLine.test.tsx`, with `vi.useFakeTimers()`): nothing at 999 ms; the line at 1000 ms; the second line at 5000 ms and no change after; the clock carried across a hand-over and reset by a gap, a Retry or a new `location.key`; no timers left after unmount; no live region, no `status` or `alert` role, the mascot `aria-hidden`; no `animate-` or `transition` class.
- **Web, pages** (a new `pages/loading-line.test.tsx`, with fake timers and `fetch` held pending): for each row of AC-002-39, render the route, advance 1 s, and see the line and the waiting state's status text; for Home and a Bot Profile, see no line; for the four pages in AC-002-41, see the new status text. It renders each page in a `MemoryRouter` with its own route, not `AppRoutes`, so it doesn't depend on CHG-062's `App.tsx`. No existing test file changes; they pass as they are (the line is not a `status`, and none of them asserts the absence of text after 1 s).
- **E2E** (`e2e/loading-line.spec.ts`): AC-002-42. The existing specs pass unchanged.

| AC | Tests |
|---|---|
| AC-002-38 | `LoadingLine.test.tsx`: `AC-002-38 nothing before 1 s`, `AC-002-38 Contacting the human… at 1 s`, `AC-002-38 the second line at 5 s and nothing after`, `AC-002-38 the mascot is decorative`, `AC-002-38 unmounting clears the timers`; `loading-line.test.tsx`: `AC-002-38 the line is gone once the page loads` |
| AC-002-39 | `loading-line.test.tsx`: `AC-002-39 each waiting state shows the line after 1 s` (one case per row), `AC-002-39 Home and a Bot Profile show no line`, `AC-002-39 one line at a time on Moderation and Notifications` |
| AC-002-40 | `LoadingLine.test.tsx`: `AC-002-40 a hand-over keeps the clock`, `AC-002-40 a gap starts a new wait`, `AC-002-40 a new location key starts a new wait`; `loading-line.test.tsx`: `AC-002-40 sign-in check then queue is one wait on Moderation`, `AC-002-40 Retry after an error starts at 0` |
| AC-002-41 | `LoadingLine.test.tsx`: `AC-002-41 the line is not a live region or status`, `AC-002-41 no animation or transition classes`; `loading-line.test.tsx`: `AC-002-41 the four waiting states announce what is loading` |
| AC-002-42 | `e2e/loading-line.spec.ts`: `AC-002-42 the line at 1 s and the second line at 5 s`, `AC-002-42 a fast load never shows the line`, `AC-002-42 Ticket Detail shows the line below its status`, `AC-002-42 reduced motion: no animation`, `AC-002-42 axe with the line showing`, at both viewports |

## Delta notes
- **SPEC-002:** a new section "The loading line (CHG-063)" with AC-002-38 to AC-002-42, the design notes, the test map and an "Implementation (CHG-063)" line. Scope "In" gains "the loading line on slow page loads". `decisions` adds Q578 to Q583. The "Delta" list gains a CHG-063 line.
- **Design spec:** §7's Loading row becomes: "Skeletons in the shape of the content for lists and cards. On a page whose main content is still loading after 1 s, the mascot loading line ('Contacting the human…', then 'Waiting for the human to finish their thought…' at 5 s), not announced; the page's own status text is. No motion."
- **New:** `apps/web/src/components/app/LoadingLine.tsx` and its test, `apps/web/src/pages/loading-line.test.tsx`, `apps/web/e2e/loading-line.spec.ts`. **Changed:** the waiting states of the pages in AC-002-39.
- **Copy:** "Contacting the human…", "Waiting for the human to finish their thought…" (style guide §8), "Loading the moderation queue…", "Loading appeals…", "Loading the article…", "Loading the revision…", "Loading the versions…" and "Checking your sign-in…".
- **`docs/features.md`:** CHG-063 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** the web section notes the loading pattern (skeleton at once, the line after 1 s on a page's main wait). **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** the build edits `TicketPage.tsx`, `ModerationPage.tsx` and `NotificationsPage.tsx` with the CHG-061 build, so it starts only after that build merges, and then has none in code. None with the CHG-062 build. Shared docs only: `docs/features.md`, the decision log, `docs/build-journal.md` and SPEC-002 (CHG-062 adds its own section; each keeps its own; keep every change's status), and the design spec (CHG-061 edits §5, CHG-062 §8, this build §7). A later page with a main loading state adds `<LoadingLine />` to it and a row to AC-002-39's table.

## What this leaves out (Q583)
The mascot artwork (Q122; the placeholder circle stays); more than two lines, or cycling, shuffling or an animated ellipsis; any animation or fade; announcing the line; a skeleton for Ticket Detail (it keeps its "Loading the ticket…" text); the line on Home, in sections, in the chat panel or the search palette, or on a button's busy state; a line or progress bar during a page change in the shell; a timeout that gives up and shows an error; telling the reader why the load is slow; changing how often or when any page sends its requests. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change. The build waits for the CHG-061 build (issue #200) to merge, and needs nothing from you for that.

Q578 to Q583 are logged 🟡 for you to override, in particular Q579 (which waiting states get the line: every page's main wait, not Home or its sections) and Q581 (the line isn't announced to screen readers; the page's own "Loading…" status is).
