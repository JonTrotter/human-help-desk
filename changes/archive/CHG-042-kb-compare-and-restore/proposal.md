# CHG-042: Compare and restore Knowledge Base revisions

- Spec: SPEC-001 (Knowledge Base), `touches: [web]`, `trust-boundary: true` (set since CHG-004; this change sits on it because it shows revision text, which the API limits by status and reader, side by side, and writes an old revision's text into the caller's draft). Adds AC-001-63 to AC-001-68. Modifies AC-001-55 and AC-001-56.
- Status: implemented. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm, no `compose.yaml` change), so the proposal and the build PR merge themselves once their checks pass.
- Depends on: CHG-004 (the article renderer), CHG-021 (the KB Editor, drafts, revisions, the revision page and the revision routes), CHG-026 (deleted rejected text, AC-009-37 and AC-009-38), CHG-032 (self-serve Agent, and the names rule in AC-001-47 as modified, for the E2E's fresh account), all merged. **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-034** (PR #78, open), PR #63 and the review follow-ups for issues #99, #109 and #111 (another PR, being opened): it needs no cloud, no Keycloak change, no LLM call, no API change, no new table, no new column and no migration. It edits none of the files the follow-ups PR edits (`NewTicketPage.tsx`, `lib/chat-to-ticket.ts`, `pages/ticket/KbMatches.tsx`, the `POST /api/kb/matches` route in `kb.rs`, `lib/legal-content.ts`, `e2e/home-my-tickets.spec.ts` and the scope-matrix E2E) apart from the shared docs (`docs/features.md`, `docs/discovery/decision-log.md`, `docs/build-journal.md`).
- Decisions: Q247 (every KB change needs another Moderator), Q249 (full snapshots), Q251 (optimistic locking and the stale base), Q252 (history, which left "Compare versions" and "restore as draft" for later), Q254 (the editor versus the Penpot boards), Q371 (Agent is self-serve), Q378 (names in revision history), and Q453 to Q457 (this change).

## Why
Q252 built revision history as full snapshots and said a diff view and "restore as draft" were "both easy to add on snapshots". The Penpot boards have "Compare versions" and rollback. Neither exists yet, and three things since then make the gap matter:

- **More editors.** Agent is self-serve now (Q371), so anyone signed in can edit the Knowledge Base. Every change still needs a Moderator (Q247), but a bad edit that gets approved can only be undone by retyping the old text from the revision page into the editor, field by field.
- **More readers.** CHG-039 shows matching articles to every bot writing a ticket, so a broken article now reaches filers as well as browsers.
- **Reviews without the detail.** A Moderator reviewing a KB edit sees "Changed: Cause, Resolution" (Q255) and the whole new text. To see *what* changed in a 4,000-character section, they compare by eye. The revision page that the moderation card links to has no compare either.

It's chosen over the other candidates (Q453). An Admin page for Agent grants (Q379) closes a small gap (Agent is self-serve, Q371, and suspension already works in Keycloak) and needs its own design and a new staff route on the trust boundary. A sort menu in the queue gains little while the queue is newest first and the Show menu narrows it, and no one has asked for another order. Internal notes on tickets (Q204) need a new table, a new reader and a decision on who "staff" is now that Agent is self-serve. Cookieless analytics (Q154) has no vendor picked and no production traffic before PR #72. Full-text search for `/kb`'s own `q` and a "This fixed it" action on KB matches (both left out in Q442) edit `kb.rs` and `KbMatches.tsx`, which the follow-ups PR is editing. This change finishes a design Jon approved (Q252), helps every editor and every Moderator who reviews a KB edit, depends only on merged work, adds no API change and no migration, and adds nothing to Jon's merge queue. The "Generated" badge, the app-side `acr`/`amr` check and the infra follow-ups (#73, #75, #79, #85) wait on other work.

## What changes and what doesn't
- **Changed:** a new `lib/kb-diff.ts` (`diffParagraphs`, `compareRevisions`, `DIFF_CELL_LIMIT`) and its test; a new `pages/KbComparePage.tsx` at `/kb/:number/compare` and its test; `pages/KbRevisionPage.tsx` ("Compare versions" and "Restore as draft") and a new `pages/KbRevisionPage.test.tsx`; `lib/kb-editor-api.ts` (`revisionFields`, and the copy in `RESTORE_MESSAGES`); `App.tsx` (the route); a new `e2e/kb-revisions.spec.ts`.
- **Unchanged:** every API route, field, scope and query: the compare page reads the two revisions through `GET /api/kb/articles/:number/revisions/:rev` (AC-001-47), which already decides who sees which revision, and restore writes through `GET` and `PUT /api/kb/articles/:number/draft` (AC-001-41, AC-001-43), which only ever touch the caller's own draft. Moderation: a restored draft is submitted, checked, held and approved like any other edit (AC-001-45, AC-009-23), and nothing goes live without a Moderator. The editor page (`KbEditorPage.tsx`), which already starts from the caller's draft (AC-001-50) and reads `announce` from navigation state. `ModerationPage.tsx`, `e2e/kb-editor.spec.ts`, `e2e/a11y.spec.ts`, the Privacy Policy and every migration.

## Delta (ADDED: SPEC-001 Knowledge Base)

**The diff (Q454)**
- **AC-001-63**: `diffParagraphs(a, b)` in `apps/web/src/lib/kb-diff.ts`, a pure function, shall split each text into paragraphs the way the article page does (after turning CRLF and CR into LF, on runs of one or more blank lines, each paragraph trimmed, empty ones dropped) and return the paragraphs in order, each `{ kind, text }` with `kind` `same`, `removed` or `added`:
  - it keeps the longest common subsequence of paragraphs as `same`, and within each changed run lists every `removed` paragraph before the `added` ones
  - it first strips the common leading and trailing paragraphs; when the rest would need more than `DIFF_CELL_LIMIT` (250,000) comparison cells, it returns every remaining paragraph of `a` as `removed`, then every remaining paragraph of `b` as `added`, so the result is still correct but coarser and the page never stalls
  - equal texts give only `same` paragraphs; an empty or blank text gives none of its own

  `compareRevisions(from, to)` shall compare the 8 fields of two revisions (AC-001-47's shape) in the editor's order (Title, Category, Summary, Applies to, Symptoms, Cause, Resolution, Note) and return, per field, `changed` (bool) and its `diffParagraphs`. Category compares by slug and shows by name; a `null` note counts as empty. When either revision has `contentDeleted`, it returns no fields and `deleted` naming which side.

**The compare page (Q454)**
- **AC-001-64**: When an account that may read revision history (AC-001-39: `employee`, `moderator` or `admin`) opens `/kb/:number/compare?from=A&to=B`, the page shall, inside the app shell with Knowledge Base current in the nav, show:
  - a breadcrumb: Knowledge Base › `KB0000003` (Mono, linking `/kb/:number`) › Compare
  - the H1 "Compare versions"
  - a form with two native `select`s, "From" and "To", listing the first page of revision history (AC-001-47, the 20 newest) as "`v4` · status label" with "· Live" on the live one, plus A and B themselves if they're older, and a "Compare" button (Secondary) that goes to the same path with the chosen `from` and `to` (a new history entry). Changing a `select` alone fetches nothing.
  - a caption: "`vA` (status) → `vB` (status)", each linking to its revision page
  - a summary line: "N fields changed: Summary, Cause." or "No differences."
  - for each changed field, in the editor's order, an `h2` with the field's label, then the paragraphs: `same` ones as plain text; `removed` ones in a `del` element with a visible "−" and a visually hidden "Removed: " before the text, struck through; `added` ones in an `ins` element with a visible "+" and a visually hidden "Added: ", underlined. Color is extra, never the only sign (WCAG 1.4.1), and `ins` sits on `success-subtle` and `del` on a light tint of `destructive` (there's no `destructive-subtle` token; the builder adds one if axe needs it), with the text at AA contrast in both themes.
  - after them, one line naming the unchanged fields: "Unchanged: Title, Category, Applies to, Note."

  When A or B has `contentDeleted`, the page shows the caption and "The text of `vA` was deleted 30 days after it wasn't approved, so it can't be compared." (or `vB`) and no fields. A and B may be equal; the page then says "No differences." Every revision string renders as React text only, never as HTML and never auto-linked (as AC-001-55).

**The revision page (Q454, Q455)**
- **AC-001-65**: The revision page (AC-001-55) shall show, after the content and before "Edit Article":
  - "Compare versions", a link to `/kb/:number/compare?from=<baseRevision>&to=<rev>` when the revision has a `baseRevision` that isn't itself, otherwise `?from=<rev>&to=<rev>`, for every reader of the page
  - "Restore as draft" (Secondary, Lucide `RotateCcw`) only when the reader can edit (`canEditKb`, `employee` or `moderator`), the revision's status is `published`, it isn't the live revision and its text isn't deleted. An Admin without an editor role, and every `pending`, `held`, `rejected`, live or deleted revision, shows no button.

**Restore (Q455)**
- **AC-001-66**: When the editor presses "Restore as draft" on `vN`, the page shall:
  - request AC-001-41's `GET /api/kb/articles/:number/draft`, with the button disabled and reading "Restoring…"
  - if the caller has no draft, save one at once with AC-001-43's `PUT` and `lockVersion: null`, holding `vN`'s 8 fields (`revisionFields`: `category` as its slug, `note` as given)
  - if the caller has a draft, ask first, in place, without a modal: "You already have a draft of this article. Restoring `vN` replaces it." with "Replace my draft" (Primary) and "Cancel" (Ghost), focus moved to the question. "Replace my draft" sends the `PUT` with that draft's `lockVersion`; "Cancel" sends nothing, hides the question and returns focus to "Restore as draft".
  - on `200`: go to `/kb/:number/edit` with `{ announce: "Restored vN as your draft." }` in navigation state. The editor starts from the draft (AC-001-50) and announces it in its existing polite region.
  - on `409 draft_changed`: an alert with the API's message and nothing changed; on `400`: an alert "We couldn't restore `vN`: <the API's message>" and nothing saved; on `401`: "You're signed out. Sign in to continue." with a sign-in link that returns here; on any other failure: "We couldn't restore this version. Check your connection and try again."

  Restore never submits. The restored draft is the caller's, and goes live only through "Submit for Review" (AC-001-45), the classifier and a Moderator who isn't the caller (AC-009-23). The draft's base is the live revision when it's created now, and stays as it was when an existing draft is replaced, so AC-001-45's stale check still applies.

**States (Q454)**
- **AC-001-67**: The compare page shall have a loading state (an article-shaped skeleton), an error state with Retry, and the not-found state "Revision not found" with a link back to the article when either revision is invisible to the reader (the API's `404`), when `from` or `to` is missing, or when either isn't 1 to 9 digits. It never echoes `from`, `to` or `:number` unless they're well formed (as AC-001-36). Signed out, it shows the sign-in prompt that returns here; signed in without `employee`, `moderator` or `admin`, the permission state of AC-001-56, and it never calls the API. It fetches both revisions in parallel and the history page once, and a new `from` or `to` aborts the requests still in flight. Copy in these states is plain, with no jokes (design-spec §7).

**The suite (Q456)**
- **AC-001-68** (E2E): The Playwright suite (`e2e/kb-revisions.spec.ts`), at both viewports, shall, with a fresh account created for the test (`createFreshAccount`, choosing Agent at first sign-in), so no other spec's draft or review limit can get in its way:
  - as the fresh Agent, create an article with a unique title and submit it; as `moderator`, approve it (v1 live); as the Agent, change Cause and Resolution and submit; as `moderator`, approve it (v2 live)
  - as the Agent, open v2's revision page, see no "Restore as draft" (it's live), choose "Compare versions" and see `/kb/:number/compare?from=1&to=2` with "2 fields changed: Cause, Resolution.", v1's Cause as removed and v2's as added, and "Unchanged:" naming the other six; run axe on the page in both themes
  - open v1's revision page, choose "Restore as draft", land on `/kb/:number/edit` with v1's Cause and Resolution in the form and "Draft" in Publishing; run axe on v1's revision page with the button showing, in both themes
  - type in Title, press "Save Draft", open v1's page again, choose "Restore as draft", see the question, choose "Cancel" and see focus back on the button, then choose it again and "Replace my draft", and see v1's Title in the editor
  - check that the live article (`/kb/:number`) still shows v2's Cause

## Delta (MODIFIED: SPEC-001 Knowledge Base)
- **AC-001-55** (modified): the revision page also shows "Compare versions" and, for editors on a published revision that isn't live, "Restore as draft" (AC-001-65).
- **AC-001-56** (modified): the loading, error, not-found, sign-in and permission states also cover the compare page (AC-001-67), which, like the revision page, lets an Admin read without an editor role.

## Design

```mermaid
flowchart LR
  rev["KbRevisionPage vN"] -- "Compare versions" --> cmp["KbComparePage ?from=A&to=B"]
  cmp -- "GET revisions/A, revisions/B (unchanged, AC-001-47)" --> api["revision routes: visibility by status and reader"]
  cmp -- "compareRevisions (in the browser)" --> view["per field: same, del, ins"]
  rev -- "Restore as draft" --> get["GET draft (unchanged)"]
  get -- "no draft, or 'Replace my draft'" --> put["PUT draft (unchanged): the caller's own"]
  put --> editor["KbEditorPage starts from the draft"]
  editor -- "Submit for Review (the editor's choice)" --> mod["classifier + another Moderator (unchanged)"]
```

- **In the browser, not a new route.** Both revisions are already readable through AC-001-47, which already decides who sees a pending, held or rejected revision. A server-side diff route would repeat that check, add a route on the trust boundary and send the same text twice. Fields are at most 4,000 characters, so the diff is cheap in the browser, and the cell limit keeps a pathological input from stalling it.
- **Paragraphs, not words or characters.** The article renders paragraphs split on blank lines (AC-001-54), and editors write steps one per paragraph, so a paragraph is the unit a reader thinks in. A word diff reads better on a one-word fix but is noisy on rewrites and harder to read with a screen reader; line diffs split nothing the reader sees. A paragraph diff needs no library: a small longest-common-subsequence over at most a few dozen paragraphs. Word-level highlighting inside a changed paragraph is left out (Q457).
- **`del` and `ins`, signs and hidden words.** The elements carry the meaning in the accessibility tree, the "−" and "+" and the strike and underline carry it visually, and the hidden "Removed:" and "Added:" carry it to screen readers that don't announce `del` and `ins`. Color only reinforces.
- **A page with its own URL.** `/kb/:number/compare?from=&to=` can be linked from the moderation card's revision link (via the revision page), shared between Moderators and reloaded. Two selects in a GET-style form keep it working with the keyboard and without custom widgets.
- **Restore writes a draft through the existing route.** "Restore" that published at once would skip moderation, which every KB change goes through (Q247). Restoring into the caller's draft keeps one write path (AC-001-43), one set of field rules (AC-001-44), the optimistic lock (Q251) and the review, and the API can't tell a restored draft from a typed one. Copying into the editor's form without saving (as CHG-041 does for tickets) was the alternative, but the editor autosaves an existing draft within 10 seconds anyway, and an explicit save with its own confirmation is clearer about what happens to the old draft.
- **Published revisions only, never the live one.** A published revision was approved once, so restoring it puts nothing new in front of the Moderator. Restoring a rejected revision would recycle text a Moderator or the classifier refused; a pending or held one is still under review and the author can resubmit by editing. The live revision is what the editor already starts from (AC-001-50).
- **Ask before replacing a draft.** A draft holds unsubmitted work that exists nowhere else. The question is in place, not a modal, so nothing traps focus, and Cancel sends nothing.
- **A new E2E file and a fresh Agent.** `e2e/kb-editor.spec.ts` uses the shared `employee`, whose drafts and 5-new-article limit other runs share; a fresh account owns its drafts. The axe runs sit in the same test, so `e2e/a11y.spec.ts` isn't touched.

## Security
`trust-boundary: true`. No route, parameter, field or query is added to the API, so its threats are unchanged. What changes is that the browser shows two revisions side by side and writes one revision's text into the caller's draft, both through routes that already enforce who reads and writes what.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The compare page shows a pending, held or rejected revision, or an author's name, to a reader who can't see it | Each side is fetched through `GET /api/kb/articles/:number/revisions/:rev`, which returns `404` for an invisible revision and nulls names by AC-001-47 as modified; a `404` on either side shows only "Revision not found", never the other side (AC-001-64, AC-001-67) | `KbComparePage.test.tsx`: `AC-001-67 an invisible revision on either side shows Revision not found and nothing of the other`; the existing `ac_001_47_*` API tests |
| Tampering | Restore writes text into another editor's draft | Restore uses `PUT .../draft`, which writes only the session subject's draft and takes no author or draft id (AC-001-43) | `KbRevisionPage.test.tsx`: `AC-001-66 with no draft, restore saves one with lockVersion null and opens the editor`; the existing `ac_001_43_*` API tests |
| Tampering | A restored revision goes live without review, or brings back rejected text | Restore only saves a draft and never submits; only `published`, non-live revisions offer it; submission goes through AC-001-45 and approval by another Moderator (AC-009-23) (AC-001-65, AC-001-66) | `KbRevisionPage.test.tsx`: `AC-001-65 Restore as draft shows only to editors on a published revision that isn't live or deleted`, `AC-001-66 restore never submits`; `e2e/kb-revisions.spec.ts`: `AC-001-68 compare two revisions and restore one as a draft` (the live article still shows v2) |
| Tampering | Restoring silently overwrites unsubmitted work | An existing draft needs "Replace my draft"; the `PUT` carries its `lockVersion`, so a draft saved meanwhile in another tab returns `409` and nothing changes (AC-001-66, Q251) | `KbRevisionPage.test.tsx`: `AC-001-66 with a draft, restore asks first and Cancel sends nothing`, `AC-001-66 a draft_changed answer changes nothing and says so` |
| Tampering | A crafted `from`, `to` or revision text injects markup or a path | `from` and `to` must be 1 to 9 digits before any request and are URL-encoded; every revision string renders as React text (AC-001-64, AC-001-67) | `KbComparePage.test.tsx`: `AC-001-67 malformed from or to shows Revision not found without echoing it`, `AC-001-64 renders revision text as text, not markup` |
| Denial of service | Two long, very different sections stall the page | The diff strips common ends and falls back to removed-then-added above 250,000 cells (AC-001-63) | `kb-diff.test.ts`: `AC-001-63 above the cell limit it falls back to removed then added` |
| Elevation of privilege | An Admin without an editor role, or a User, restores or reaches the pages | The button shows only for `canEditKb`; the pages show the permission state without calling the API; the API's AC-001-39 checks are unchanged | `KbRevisionPage.test.tsx`: `AC-001-65 Restore as draft shows only to editors on a published revision that isn't live or deleted`; `KbComparePage.test.tsx`: `AC-001-67 signed out or without a role, the page calls nothing` |

**Accepted:** an editor can restore a published revision someone else wrote and submit it under their own name. That's what a revert is; the revision history keeps the original author, the new revision records who submitted it, and a Moderator reviews it like any edit. An editor could already do the same by copying the text by hand.

## Test plan
- **Web** (`lib/kb-diff.test.ts`, `pages/KbComparePage.test.tsx`, `pages/KbRevisionPage.test.tsx`): the paragraph diff and its limit, field comparison, the page's selects, caption, summary, `del` and `ins` with signs and hidden words, deleted text, every state, the revision page's link and button rules, each restore path, and axe on the compare page and on the revision page with the button and with the question, in both themes at both widths.
- **E2E** (`e2e/kb-revisions.spec.ts`): AC-001-68.
- **API:** none; no API code changes.

| AC | Tests |
|---|---|
| AC-001-63 | `kb-diff.test.ts`: `AC-001-63 splits paragraphs as the article page does`, `AC-001-63 keeps common paragraphs and lists removed before added`, `AC-001-63 equal and empty texts`, `AC-001-63 above the cell limit it falls back to removed then added`, `AC-001-63 compareRevisions compares the 8 fields in the editor's order, category by slug, null note as empty`, `AC-001-63 compareRevisions reports a deleted side and no fields` |
| AC-001-64 | `KbComparePage.test.tsx`: `AC-001-64 shows the breadcrumb, selects, caption, summary and each changed field`, `AC-001-64 removed and added paragraphs use del and ins with signs and hidden words`, `AC-001-64 Compare goes to the chosen from and to`, `AC-001-64 a deleted side shows the deleted line and no fields`, `AC-001-64 renders revision text as text, not markup`, `AC-001-64 has no axe violations, in both themes (desktop true/false)` |
| AC-001-65 | `KbRevisionPage.test.tsx`: `AC-001-65 Compare versions links from the base revision`, `AC-001-65 Restore as draft shows only to editors on a published revision that isn't live or deleted` |
| AC-001-66 | `KbRevisionPage.test.tsx`: `AC-001-66 with no draft, restore saves one with lockVersion null and opens the editor`, `AC-001-66 with a draft, restore asks first and Cancel sends nothing`, `AC-001-66 Replace my draft sends the draft's lockVersion`, `AC-001-66 a draft_changed answer changes nothing and says so`, `AC-001-66 a 400, a 401 and a network error each show their alert`, `AC-001-66 restore never submits`, `AC-001-66 has no axe violations with the button and with the question, in both themes` |
| AC-001-67 | `KbComparePage.test.tsx`: `AC-001-67 loading, error with Retry`, `AC-001-67 an invisible revision on either side shows Revision not found and nothing of the other`, `AC-001-67 malformed from or to shows Revision not found without echoing it`, `AC-001-67 signed out or without a role, the page calls nothing`, `AC-001-67 an Admin reads it`, `AC-001-67 a new from or to aborts the requests in flight` |
| AC-001-68 | `e2e/kb-revisions.spec.ts`: `AC-001-68 compare two revisions and restore one as a draft` (with axe on the compare page and the revision page in both themes) |
| AC-001-55 | the existing `KbRevisionPage` tests in `KbEditorPage.test.tsx`, unchanged; `KbRevisionPage.test.tsx`: `AC-001-65 Compare versions links from the base revision` |
| AC-001-56 | the existing AC-001-56 tests; `KbComparePage.test.tsx`: `AC-001-67 loading, error with Retry`, `AC-001-67 signed out or without a role, the page calls nothing` |

## Delta notes
- **SPEC-001:** a new section "Compare and restore revisions (CHG-042)" at the end, after "Tests (CHG-039)", with these criteria, the security table and the test map, and a line in Delta. `touches` stays `[web, api, db]` (the spec's, not this change's); `trust-boundary` stays `true`. `decisions` adds Q252, Q453 to Q457.
- **New:** `apps/web/src/lib/kb-diff.ts`, `kb-diff.test.ts`, `apps/web/src/pages/KbComparePage.tsx`, `KbComparePage.test.tsx`, `apps/web/src/pages/KbRevisionPage.test.tsx`, `apps/web/e2e/kb-revisions.spec.ts`. **Changed:** `apps/web/src/pages/KbRevisionPage.tsx`, `apps/web/src/lib/kb-editor-api.ts`, `apps/web/src/App.tsx`.
- **Copy:** "Compare versions", "From", "To", "Compare", "N fields changed: …", "No differences.", "Unchanged: …", the deleted-text line, "Restore as draft", "Restoring…", the question, "Replace my draft", "Cancel", "Restored vN as your draft." and the alerts in AC-001-66. Plain language, no jokes.
- **`docs/features.md`:** CHG-042 moves to Shipped with the paths checked against the code. **`docs/architecture.md`:** no change. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q457)
Word- or character-level highlighting inside a changed paragraph; a side-by-side layout; comparing a draft, or the editor's unsaved form, with a revision; a compare link in the editor's Revision history or on the moderation card itself; restoring a pending, held or rejected revision; restoring one field rather than the whole revision; a one-click revert that submits for review, or one a Moderator can publish without review; paging the selects past the 20 newest. Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass. No keys, cloud or Keycloak change.

Q453 to Q457 are logged 🟡 for you to override, in particular Q453 (this change next, over an Admin page for Agent grants, a sort menu, internal notes and analytics) and Q455 (restore writes the caller's draft and never submits, and only published revisions that aren't live can be restored).
