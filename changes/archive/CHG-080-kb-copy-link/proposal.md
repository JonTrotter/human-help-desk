# CHG-080: A "Copy Link" button on Knowledge Base articles

- Spec: SPEC-001 (Knowledge Base), `touches: [web, api, db]` (unchanged; this change touches `web` only), `trust-boundary: true` (unchanged, Q690: no route, parameter, field, request kind or stored value is added; a press writes one link the page builds itself to the clipboard). Adds AC-001-79 to AC-001-81, after CHG-069's AC-001-78. Modifies AC-001-26 (one clause). SPEC-001's Scope "In" gains "the Copy Link button on the article page (CHG-080)".
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no `Dockerfile`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass. No route, no API change, no migration, no new dependency, no new stored value and no Privacy Policy change.
- Depends on: CHG-004 (the article page), merged. **The build can start now, from `main`, beside every open build.** It edits `apps/web/src/pages/KbArticlePage.tsx`, its test, a new `apps/web/e2e/kb-copy-link.spec.ts`, SPEC-001 and `design/design-spec.md`'s KB Article row. **Independent of the CHG-076 build** (PR #268: `apps/api/src/spa.rs`, `main.rs`, `test/static-files.test.ts`, `e2e/static-caching.spec.ts`, SPEC-002), **of the CHG-078 build** (PR #269, merged: `AdminAgentsPage.tsx`, its test, `e2e/admin-agents-clear-filter.spec.ts`, SPEC-003) and **of the CHG-079 build** (issue #271: `lib/use-leave-warning.ts`, `NewTicketPage.tsx`, `ticket/TicketActivity.tsx`, `KbEditorPage.tsx`, their tests, `e2e/unsent-text-warning.spec.ts`, SPEC-006 and a note beside SPEC-001's AC-001-51): none edits `KbArticlePage.tsx`, its test or the new E2E file, and this one edits none of theirs. In SPEC-001 they meet only as text: CHG-079's note sits beside AC-001-51, this change adds a section at the end, a Scope clause, a Delta line and the AC-001-26 clause. **Independent of CHG-030** (PR #72), **CHG-031**, **CHG-034**, the infra issues, issue #218 and issue #244: it needs no cloud, no Keycloak change, no domain and no LLM call.
- Decisions: Q108 (WCAG 2.2 AA with axe), Q182 (anonymous "Was this helpful?"), Q183 (plain-text bodies), and Q688 to Q692 (this change).

## Why
An article is the help desk's answer, and an answer gets passed on: an Agent pastes it into a reply on Ticket Detail, a bot pastes it into the chat or into a ticket's Description, a Moderator links it in a reason. Today the only way to get an article's link is the browser's address bar.

- **The address bar is a poor copy source.** At 390 px mobile browsers hide it on scroll and show a shortened host, so copying takes a scroll up, a long press and "Copy". And the address may carry more than the article: `#resolution` after "On this page", a `?` someone else added to a link they sent. A button copies one clean link, `<origin>/kb/KB0000001`, in one press.
- **It's the standard affordance for a knowledge article.** Help desks put "Copy permalink" or "Copy link" on the article itself, because sharing it is the article's main use after reading it. The article page already carries the number (in Mono, in the caption and the rail) so it can be cited; the link is the part that's missing.
- **It's small, domain-free and builds now.** One page file and its test, one new E2E file. The link is built from the address the page is served from (`window.location.origin`), so it's right on `localhost`, on the AWS stack and on humanhelpdesk.fyi once the domain moves, with nothing to change. It shares no file with the CHG-076, CHG-078 or CHG-079 builds.

It's chosen over the other candidates (Q688): CHG-079's leftovers (Q687: the warning on the appeal, moderation and Agent access forms imports `useLeaveWarning`, which only exists once the CHG-079 build merges; asking before in-app navigation needs a data router); highlighting matched words on `/kb` (Q462; the full-text rule stems words, so marking the right ones needs match positions from the API, a bigger change than it looks); "Clear filter" on the moderation queue or another page (Q676, Q682; not another filter-clear button); the identity in the drawer (Q653; declined in Q650); a dropdown panel on the bell (Q515; a larger design call in the shared shell); "Load more" on Bot Profile's activity (Q525; no persona has more than 10 public items); status-check pruning and issue #225 (no measured need, Q622, Q628); the Admin area (Q485, a product call and new staff routes); palette highlighting (Q628); a keyboard-shortcuts list or another one-key shortcut (Q638); a favicon badge (Q632; the CSP's `img-src 'self'`); Settings, "Your account" or "Copy link" in the search palette (Q548, Q616; SPEC-002, which the CHG-076 build is changing); "Copy link" on Ticket Detail (SPEC-006, which the CHG-079 build is changing, and most tickets aren't public, so a link only works for some readers); "sign out everywhere" (little gain with 8-hour sessions); issues #244 and #218 (fix-branch items); request IDs and logs (CHG-034, SPEC-013); "This didn't help" in the chat (Q648; a weaker signal and a design call); a `theme-color` meta tag (Q535; `index.html` and SPEC-002); CHG-075's and CHG-076's leftovers (Q666, Q671: SPEC-002, `spa.rs` or the stack); `robots.txt` or a sitemap (Q590; `spa.rs`, and a sitemap names the domain, which is about to change); saving ticket drafts on the device (Q687; stored ticket text the Privacy Policy would list); attachments on Submit a Ticket (storage, scanning and a cloud bucket). Excluded as before: the app-side `acr`/`amr` check, anything needing PR #72, the infra issues, the "Generated" badge, assigning tickets to others, streamed Agent replies.

## What changes and what doesn't
- **Changed:** `apps/web/src/pages/KbArticlePage.tsx` (a new `CopyLink` component in `Article`'s title row, before "Edit Article"); `apps/web/src/pages/KbArticlePage.test.tsx` (new tests); a new `apps/web/e2e/kb-copy-link.spec.ts`; SPEC-001; `design/design-spec.md` (the KB Article row in §5 names the button).
- **Existing tests that change:** none. No existing test counts the buttons in the title row: `kb-article.spec.ts` and `KbArticlePage.test.tsx` find buttons inside the "Was this helpful?" group, and "Edit Article" is a link. The axe runs on `/kb/KB0000001` (`KbArticlePage.test.tsx`, `e2e/a11y.spec.ts`) pass with one more labelled button.
- **Unchanged:** the breadcrumb, H1, caption, badge, sections, Note, "Was this helpful?" and the rail (AC-001-26 to AC-001-30); "Edit Article" and who sees it; the loading, not-found and error states (AC-001-29, AC-001-36), which get no button; `GET /api/kb/articles/:number` and its view count (a press sends no request, so it adds no view); the `/kb` list, the KB editor, the chat's Knowledge Base card and Submit a Ticket's matches; the Privacy Policy; `App.tsx`; the CSP and `Permissions-Policy` (CHG-066), which don't restrict the clipboard.

## Delta (ADDED: SPEC-001 Knowledge Base)

**The button (Q689)**
- **AC-001-79**: When an article has loaded on `/kb/:number`, the title row shall show a secondary "Copy Link" button with a link icon (`aria-hidden`), before "Edit Article" when that's shown, for every reader, signed in or not. When pressed, the page shall write the article's link to the clipboard with `navigator.clipboard.writeText`: `window.location.origin` followed by `/kb/` and the loaded article's `number` (`KB` and 7 digits, AC-001-2), and nothing else, so a `#section` or query in the address isn't copied and no host is written into the code. The press sends no request and stores nothing. The loading, not-found and error states show no button. At 390 px the buttons wrap below the H1 with the title row's existing `flex-wrap`, with no horizontal scroll.

**The result (Q690)**
- **AC-001-80**: Each press shall first empty the result line and remove any failure message, then:
  - when the write succeeds, show "Link copied." under the buttons, in a `role="status"` region that's always rendered (empty until the first press), so assistive technology announces it, again on each later press
  - when it fails, because `navigator.clipboard` isn't available (a page served over plain HTTP from a host other than `localhost`) or `writeText` rejects (the browser refused), show under the buttons, in `role="alert"`, "Couldn’t copy the link. Here it is to copy yourself:" followed by the link in the Mono style, wrapping anywhere so it fits at 390 px
  - in both cases, focus stays on the button, and the line stays until the next press or until the reader opens another article (the page is keyed by its number, so a new article starts empty)

  The texts follow the content style guide: plain, no joke (they report a result, like "Thanks for your feedback.").

**The suite (Q691)**
- **AC-001-81** (E2E): The Playwright suite (`e2e/kb-copy-link.spec.ts`), in the `mobile` and `desktop` projects, signed out, with the `clipboard-read` and `clipboard-write` permissions granted, shall:
  - open `/kb/KB0000001`, follow "Resolution" in "On this page" (so the address ends in `#resolution`), press "Copy Link", see "Link copied." and focus on the button, and read the clipboard as exactly `new URL('/kb/KB0000001', page.url()).href`, with no `#`; at 390 px, see no horizontal scroll; run axe (WCAG 2.2 AA tags) in light and dark with the line showing
  - open the article with `navigator.clipboard.writeText` replaced by one that rejects (an init script), press "Copy Link", see the alert with the link; run axe in light and dark with the alert showing

## Delta (MODIFIED: SPEC-001 Knowledge Base)
- **AC-001-26** (modified): the title row also shows "Copy Link" (AC-001-79). Everything else the page shows is unchanged.

## Design

```mermaid
flowchart LR
  press["Copy Link pressed"] --> clear["empty the line, drop any alert"]
  clear --> api{"navigator.clipboard.writeText available?"}
  api -- no --> fail["role=alert: 'Couldn’t copy the link…' + the link"]
  api -- yes --> write["writeText(origin + '/kb/' + number)"]
  write -- resolves --> ok["role=status: 'Link copied.'"]
  write -- rejects --> fail
```

- **What's copied (Q689).** The article's canonical link and nothing else. The number comes from the loaded article (the API's `number`, always `KB` plus 7 digits) and the origin from the page's own address, so the link is right on any host and needs no change when the domain moves to humanhelpdesk.fyi. A `#section` isn't kept: the link is to the article, and the reader it's sent to starts at the top. The title isn't copied with it: pasted into a plain-text reply, the link stands alone; the number already names the article.
- **Where it sits (Q689).** In the title row with "Edit Article", the page's other action about the article as a whole, and before it, since every reader gets "Copy Link" and only editors get "Edit Article". Secondary style, like "Edit Article": it isn't the page's main action. Title Case and verb-first, as the content style guide asks of buttons (§7). A link icon, as "Edit Article" has a pencil.
- **Saying what happened (Q690).** A status line, not a changed button label: a label that changes under focus is announced inconsistently, and the button keeps one name. The line stays rather than fading out: no timer, nothing that moves under the reader, and nothing to miss (WCAG 2.2.1). Emptying it at the start of each press makes a repeat press announce again and clears an earlier failure.
- **When the clipboard says no (Q690).** The Clipboard API needs a secure context (`https`, or `localhost`, which covers local and CI) and a user gesture (the press). The site is served over HTTPS, so a failure is rare (a browser setting, an embedded view), but it shouldn't be a dead end: the alert shows the link so the reader can select it.
- **No new dependency.** `navigator.clipboard.writeText` is in every browser the site supports; there's no `document.execCommand('copy')` fallback (deprecated, and the alert covers the case).
- **Not remembered.** Nothing is stored on the device or the account, and nothing is sent. No Privacy Policy change.

## Security
`trust-boundary: true` (SPEC-001's). This change adds no parameter, field, route, request kind or stored value. A press writes one string the page builds from its own origin and the loaded article's number.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | A crafted link (a `?q=`, a `#fragment` or another path) makes the reader copy and pass on text the attacker chose | The copied text is `window.location.origin + '/kb/' + number`, where `number` is the loaded article's, checked against `KB` plus 7 digits by the page's `NUMBER` pattern before it loads anything (as the API checks it, AC-001-31); the query and fragment are never read | `KbArticlePage.test.tsx`: `AC-001-79 a press copies only the article's link`; `e2e/kb-copy-link.spec.ts`: `AC-001-81 Copy Link copies the article's link` |
| Information disclosure | The copy carries something private: the reader's session, a ticket or a draft | The link names only the public article; no cookie, token, query or other page state is in it, and nothing is sent anywhere | `KbArticlePage.test.tsx`: `AC-001-79 a press copies only the article's link`, `AC-001-79 a press sends no request` |
| Spoofing | The page writes to the clipboard without the reader asking | Only a press of the button writes; nothing writes on load, focus or hover | `KbArticlePage.test.tsx`: `AC-001-79 nothing is copied until the button is pressed` |
| Repudiation, Denial of service, Elevation of privilege | None: no request, record, role or limit changes | No change | None needed |

## Test plan
- **Web, unit** (`KbArticlePage.test.tsx`): the button shows on a loaded article signed out and for an editor (before "Edit Article"), and not while loading, on not-found or on the error state; nothing is written until a press; a press writes exactly jsdom's origin plus `/kb/KB0000001` once, with a `#cause` in the address, and sends no request (no new `fetch` call); "Link copied." in the status region with focus on the button; a repeat press empties then refills it; `writeText` rejecting, and `navigator.clipboard` undefined, show the alert with the link, and a later successful press removes it; opening a Related article starts with an empty line; axe in both themes with the line and with the alert. `userEvent.setup()` installs its own clipboard stub on `navigator`, so the tests spy on or replace `navigator.clipboard.writeText` after `setup()`.
- **E2E** (`e2e/kb-copy-link.spec.ts`, new): AC-001-81. Every other spec passes unchanged.

| AC | Tests |
|---|---|
| AC-001-79 | `KbArticlePage.test.tsx`: `AC-001-79 Copy Link shows on a loaded article for every reader`, `AC-001-79 no button while loading, not found or failed`, `AC-001-79 nothing is copied until the button is pressed`, `AC-001-79 a press copies only the article's link`, `AC-001-79 a press sends no request`; `e2e/kb-copy-link.spec.ts`: `AC-001-81 Copy Link copies the article's link` |
| AC-001-80 | `KbArticlePage.test.tsx`: `AC-001-80 a copy says Link copied and keeps focus`, `AC-001-80 a repeat press announces again`, `AC-001-80 a refused copy shows the link`, `AC-001-80 no clipboard shows the link`, `AC-001-80 a new article starts with no line`, `AC-001-80 has no axe violations in the %s theme with the line and the alert`; `e2e/kb-copy-link.spec.ts`: `AC-001-81 a refused copy shows the link` |
| AC-001-81 | `e2e/kb-copy-link.spec.ts`: `AC-001-81 Copy Link copies the article's link`, `AC-001-81 a refused copy shows the link` |
| AC-001-26 | the AC-001-79 tests; the existing `AC-001-26` tests, unchanged and passing |

## Delta notes
- **SPEC-001:** a new section "Copy Link on the article page (CHG-080)" after CHG-069's section, with AC-001-79 to AC-001-81, a "Modified" line for AC-001-26 (and a "Modified by CHG-080" note beside it), the design notes, the security table, the test map and a "Left out (Q692)" line; Scope "In" gains "the Copy Link button on the article page (CHG-080)"; a CHG-080 line in its Delta list; `decisions` adds Q688 to Q692.
- **`design/design-spec.md`:** §5's KB Article row lists "a Copy Link button" beside the H1.
- **New:** `apps/web/e2e/kb-copy-link.spec.ts`. **Changed:** `apps/web/src/pages/KbArticlePage.tsx`, `apps/web/src/pages/KbArticlePage.test.tsx`.
- **Copy:** "Copy Link", "Link copied.", "Couldn’t copy the link. Here it is to copy yourself:" (curly apostrophe, as the page's other failure line).
- **`docs/features.md`:** CHG-080 moves to Shipped with the paths checked against the code; CHG-004's section notes the button. **`docs/build-journal.md`:** the milestone.
- **Expected conflicts:** none in code. Shared docs only: `docs/features.md` (every change adds a row and a section; keep every change's status), SPEC-001 (the CHG-079 build adds a note beside AC-001-51; this one edits other lines), the decision log (this adds Q688 to Q692; Q677 is taken on `chore/factory-0.6.8`, PR #263, and Q654 to Q657 on `factory/CHG-030`, PR #72; if they collide, renumber this change's) and `docs/build-journal.md`.

## What this leaves out (Q692)
"Copy Link" on Ticket Detail, Bot Profile, revisions or the compare page; "Copy link" in the search palette or the chat's Knowledge Base card; copying the number, the title or a Markdown link; a link to a section (`#resolution`); a share sheet (`navigator.share`) or links to other sites; a short link or QR code; counting copies; a toast or a changing button label; a `document.execCommand('copy')` fallback; any change to the article's other parts, its API or its view count. Each is its own change.

## Needs Jon
Nothing to build, test or merge for this proposal: it touches no gated path, so it merges itself once its checks pass. No keys, cloud, domain or Keycloak change.

The build can start as soon as this merges, beside the CHG-076 and CHG-079 builds: it shares no code file with them or with the merged CHG-078 build. The factory's build queue is one deep, so its build issue gets `factory:build` when the queue has room; the build merges itself.

Q688 to Q692 are logged 🟡 for you to override, in particular Q688 (this change next: one press to share an article's clean link) and Q689 (only the canonical link, built from the page's own origin, so the domain move needs nothing).
