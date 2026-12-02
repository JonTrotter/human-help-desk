# CHG-021: KB Editor, with moderated revisions

- Spec: SPEC-001 (Knowledge Base), `trust-boundary: true` (already set). Adds AC-001-39 to AC-001-58. Also modifies SPEC-009 (Moderation): adds AC-009-21 to AC-009-24 and modifies AC-009-1, AC-009-5, AC-009-6, AC-009-8, AC-009-9, AC-009-11, AC-009-12, AC-009-13, AC-009-15, AC-009-16 and AC-009-17.
- Status: implemented
- Depends on: CHG-019 (moderation pipeline, merged in #100). Independent of CHG-020 (chat, specced): the two touch different files apart from `main.rs` (each merges a router) and `auth.rs` (each adds a role check). Whichever lands second rebases. No external API keys, no new service, no new crate, no new design token and no gated paths.
- Decisions: Q141 (our own content is PG-13), Q150 (the KB is a CMS in the database; Employees or Moderators edit it in the site; revision history; KB edits are moderated through the Spicy box), Q183 (plain-text sections, no Markdown or HTML), Q89, Q90, Q45, Q204, Q206, Q225 to Q232 (the moderation pipeline), and Q245 to Q255 (this change)

## Why
Q150 made the Knowledge Base a CMS stored in the database, edited in the site by Employees or Moderators, with revision history and every edit moderated through the Spicy box. Today the KB is read-only: its articles come only from migrations, design-spec §5's KB Editor and "Edit Article" button don't exist, and SPEC-001's Scope lists the editor as Out. CHG-019 built the moderation pipeline that this needs: the `Classifier` trait, the `decide` policy, the worker, verdict and decision storage, and the Spicy box.

This change adds the editor (`/kb/new`, `/kb/:number/edit`), revisions with drafts and history (`/kb/:number/revisions/:rev`), and a new moderation content kind, `kb_revision`. Edits are full snapshots of the article's plain-text fields. A submitted edit goes through the existing `Classifier` and `decide`, and then **always** waits for a Moderator in the Spicy box, even when the classifier finds nothing (Q247). The live article changes only when a Moderator approves, and no Moderator can approve their own edit. KB articles are public to signed-out visitors, and Employee is open sign-up (Q45), so a clean fake verdict alone must never publish public content (Q229).

It uses only the existing `fake` backend. No new classifier backend is added.

## Delta (ADDED: SPEC-001 Knowledge Base)

**Roles and data**
- **AC-001-39**: Only accounts that hold `employee` or `moderator` shall create or edit articles. The check is one method in `impl CurrentUser` in `auth.rs`, `can_edit_kb()`. A `user` can't edit. An `admin` can edit only if they also hold `employee` or `moderator` (as Q204 and Q230 keep roles to their own jobs). Every editor API route (AC-001-41 to AC-001-45 and AC-001-47) checks, in this order, and the first failure wins:
  1. for `POST` and `PUT`: `Origin` isn't same-origin (ADR-0002): `403`
  2. no session: `401` with "Sign in to edit the Knowledge Base."
  3. the role check fails: `403` with "You don't have access to this." The draft and write routes (AC-001-41 to AC-001-45) need `can_edit_kb()`. The revision routes (AC-001-47) need `can_edit_kb()` or `sees_unpublished()` (AC-009-9), so an Admin without an editor role can read history but can't edit.
  4. `:number` isn't `KB` plus 7 digits (AC-001-31), or the article isn't visible to the caller (below): `404`, the same body as AC-001-22

  An article is visible in editor routes when it's published, or when the caller wrote one of its revisions, or the caller `sees_unpublished()`. Anyone else gets the `404` an unknown number gets, so a new, unpublished article isn't revealed.
- **AC-001-40**: A migration shall add revisions, safe to replay (AC-001-18):
  - a `kb_revision` table: a global `id`; the `article_id`; a per-article `revision` number (null while a draft, assigned at submission); `base_revision_id` (the live revision the draft started from, or null for a new article); the author's subject and display name; the article fields (`title`, `category` (nullable while a draft), `summary`, `applies_to`, `symptoms`, `cause`, `resolution`, `note`); `status` (`draft`, `pending`, `held`, `published` or `rejected`); `lock_version`; `moderation_attempts`, `moderation_retry_at` and `moderation_decided_at` (as on tickets, AC-009-5); `created_at`, `updated_at`, `submitted_at` and `published_at`.
  - at most one `draft` per article and author (a partial unique index), and `revision` unique per article
  - `kb_article.live_revision_id`, the revision the article's live content came from
  - a backfill: every existing article with no revision gets revision 1, `published`, with its current content, author name "Help desk" and subject `system:seed`, and becomes its `live_revision_id`. Seed content is our own PG-13 copy (Q141), so it isn't classified.
  - the `kb_article` identity sequence moved past the highest existing id, because the seed inserted explicit ids and the sequence never advanced. Without this, the first new article would collide with `KB0000001`.

**Editor API**
- **AC-001-41**: When an editor requests `GET /api/kb/articles/:number/draft`, the API shall return `200` with:
  - `number`, `published` (bool) and `liveRevision` (the live revision number, or `null`)
  - `live`: the live content as fields (below), or `null` when the article isn't published
  - `draft`: the caller's own draft as fields plus `lockVersion`, `baseRevision` and `savedAt` (ISO 8601 UTC), or `null`
  - `waiting`: the caller's own `pending` and `held` revisions on this article, newest first, each `{ revision, status }`

  Fields are `{ title, category, summary, appliesTo, symptoms, cause, resolution, note }`, with `category` a slug or `null` and `note` a string or `null`. Other authors' drafts are never returned or counted.
- **AC-001-42**: When an editor sends `POST /api/kb/articles` with the fields, the API shall create a new article and the caller's draft in one transaction, and return `201` with `{ number, draft }` and `Location: /api/kb/articles/<number>/draft`. The article is unpublished (`published = false`, `live_revision_id` null) and gets its `KB` number now, so it's invisible to `/api/kb/articles`, `/api/kb/categories` and `GET /api/kb/articles/:number` until a revision is approved (AC-001-20, AC-001-22). Creating one needs a `title` and a `category`; the other fields may be blank. If the caller already has 5 open new articles, the API shall return `409` with `code: "new_article_limit"` and "You have 5 unpublished new articles. Finish one or wait for review before starting another." and create nothing. An open new article is one the caller created that has never been published and still has a `draft`, `pending` or `held` revision by the caller. A new article stops counting once a Moderator decides it: approval publishes it, and a rejection leaves it with no open revision. Submitting a draft doesn't free a slot by itself, because a `pending` or `held` revision still counts, but every submission is eventually decided, so nothing can lock an author out for good.
- **AC-001-43**: When an editor sends `PUT /api/kb/articles/:number/draft` with the fields and `lockVersion`, the API shall save the caller's draft and return `200` with the draft and its new `lockVersion` and `savedAt`:
  - `lockVersion: null` creates the draft, with `base_revision_id` set to the article's current live revision. If the caller already has a draft, it returns `409` with `code: "draft_changed"`.
  - a number updates the draft only if it equals the stored `lock_version` (`UPDATE … WHERE lock_version = $n`), then adds 1. Otherwise it returns `409` with `code: "draft_changed"` and "This draft was saved in another tab or window. Reload to get the latest version." and changes nothing.

  A draft always belongs to the session's subject. No route takes an author or a draft id, so nobody can read or write another author's draft. The author's display name comes from the session, never the body.
- **AC-001-44**: The API shall validate fields the same way on every save and submit, after normalizing CRLF and CR to LF and trimming each field:

  | Field | Single line | Length (Unicode scalars) | Required to submit |
  |---|---|---|---|
  | `title` | yes | 1–120 | yes |
  | `category` | n/a | one of the 6 slugs (AC-001-4) | yes |
  | `summary` | yes | 1–280 | yes |
  | `appliesTo` | yes | 1–280 | yes |
  | `symptoms`, `cause`, `resolution` | no | 1–4,000 each | yes |
  | `note` | no | 0–1,000 (empty becomes `null`) | no |

  - A save may leave required fields blank (except AC-001-42's `title` and `category` on create), but never exceeds a length.
  - Every field rejects control characters (`\p{Cc}`) other than LF in multi-line fields, and the bidirectional controls U+202A to U+202E and U+2066 to U+2069, so published text can't hide or reorder words.
  - A failure returns `400` with `field` (the camelCase name) and the message, the first failure in table order winning: "Add a title.", "Keep the title to 120 characters or fewer.", "Choose a category.", "Add a summary.", "Keep the summary to 280 characters or fewer.", "Add who this applies to.", "Keep this to 280 characters or fewer.", "Add the symptoms.", "Add the cause.", "Add the resolution.", "Keep each section to 4,000 characters or fewer.", "Keep the note to 1,000 characters or fewer.", "Remove hidden formatting characters."
  - Text is stored as typed, as plain text (Q183). No Markdown, HTML or links are parsed on the server or the page.
- **AC-001-45**: When an editor sends `POST /api/kb/articles/:number/draft/submit` with `{ "lockVersion": n, "confirmBase": n | null }`, the API shall submit the caller's draft for review and return `200` with `{ revision, status: "pending" }`. In one transaction, with the article row locked (`FOR UPDATE`):
  1. no draft, or `lockVersion` doesn't match: `409` with `code: "draft_changed"`
  2. any required field is blank or invalid: `400` with `field` (AC-001-44)
  3. the draft's `base_revision_id` isn't the article's current `live_revision_id`, and `confirmBase` isn't that current live revision number: `409` with `code: "stale_base"`, `liveRevision`, and "This article was published again since you started editing. Review the live version, then submit again." When `confirmBase` equals the current live revision, the author has seen it: the draft's base moves to it and submission continues.
  4. the caller already has 10 revisions `pending` or `held` across the KB, counting revisions the classifier rejected in the last 24 hours with no Moderator decision (so a rejected submission doesn't free its slot at once): `409` with `code: "review_limit"` and "You have 10 changes waiting for review. Submit more after a moderator reviews them."

  Then the draft becomes `pending` with the next `revision` number for the article, `submitted_at` and `moderation_retry_at` set to now and `moderation_attempts` 0, and the worker is woken after commit (AC-009-6). A submitted revision's fields are never changed again.
- **AC-001-46**: A revision that isn't approved shall never change the live article. Until a Moderator approves a revision (AC-009-23), `GET /api/kb/articles`, `GET /api/kb/categories`, `GET` and `HEAD /api/kb/articles/:number`, related articles and feedback keep reading `kb_article`'s live content, whatever drafts, `pending`, `held` or `rejected` revisions exist. Approval copies the revision's fields into `kb_article`, sets `published = true`, `live_revision_id` and `updated_at`, and leaves `views`, `helpful_yes` and `helpful_no` unchanged.
- **AC-001-47**: When an editor, or an account that `sees_unpublished()`, requests `GET /api/kb/articles/:number/revisions?page=N`, the API shall return `200` with `{ items, total, page }`, newest revision first, 20 per page, each item `{ revision, status, live, authorName, submittedAt, reviewedBy, reviewedAt }`. `GET /api/kb/articles/:number/revisions/:rev` shall return one revision: those keys plus `number`, `baseRevision` and the fields, with `category` as `{ slug, name }`.
  - `published` revisions are visible to every caller who passes AC-001-39.
  - `pending`, `held` and `rejected` revisions are visible only to their author and to accounts that `sees_unpublished()` (AC-009-9). Anyone else gets no row and no count, and the same `404` for `:rev`.
  - Drafts never appear here, and have no `revision` number.
  - `reviewedBy` is the deciding Moderator's display name from `moderation_decision`, or `null`. Moderator notes are returned to no one, as in CHG-019. Seed revisions show "Help desk" and `reviewedBy: null`.
  - `:rev` is a positive integer of at most 9 digits; anything else is `404`. `page` follows AC-009-11's rules (`400` when invalid).
  - Author and Moderator subjects are never serialized.
- **AC-001-48**: Every editor and revision response (AC-001-41 to AC-001-47) shall carry `Cache-Control: no-store` and `Vary: Cookie`. Write bodies are read with a 128 KiB limit (`413`) and parsed strictly: a JSON object with exactly the documented keys (the 8 fields plus `lockVersion` for `PUT`; the 8 fields for `POST`; `lockVersion` and `confirmBase` for submit), with the right JSON types, otherwise `400`. Body checks run after AC-001-39's checks. All values are bound parameters.

**Pages**
- **AC-001-49**: For a signed-in account that holds `employee` or `moderator` (from `useMe()`), the article page shall show an "Edit Article" button (Secondary, Lucide `Pencil`) in its header, linking to `/kb/:number/edit`, and `/kb` shall show a "New Article" button (Primary, Lucide `Plus`) beside the H1, linking to `/kb/new`. For every other account, and signed out, neither is in the DOM. The API still decides (AC-001-39).
- **AC-001-50**: When an editor opens `/kb/:number/edit` or `/kb/new`, the page shall show, inside the app shell with Knowledge Base current in the nav:
  - a breadcrumb: Knowledge Base › `KB0000003` (Mono) › Edit, or Knowledge Base › New article
  - the H1 "Edit Article" or "New Article", and the save caption (AC-001-51)
  - a form with labels above fields (design-spec §6.5) and "* required": Title *, Category * (a native `select` of the 6 categories, with a "Choose a category" placeholder), Summary *, Applies to *, Symptoms *, Cause *, Resolution * and Note (optional). Title, Summary and Applies to are `input`s; the four sections are `textarea`s with the helper "Plain text. Leave a blank line between paragraphs or steps."; Summary's helper is "Shown in search results and lists." Each has `maxLength` from AC-001-44.
  - no formatting toolbar and no "Add Section" (Q248)
  - the actions after the form, at every width: "Submit for Review" (Primary), "Save Draft" (Secondary) and "Preview" (Ghost)
  - a right rail with the Publishing panel and Revision history (AC-001-53); below 1280px it stacks after the actions (design-spec §3)

  The form starts from the caller's draft if there is one, otherwise the live content, otherwise blank.
- **AC-001-51**: The page shall save drafts like this:
  - "Save Draft" sends AC-001-43's `PUT` (or AC-001-42's `POST` on `/kb/new`). After the first save of a new article, the page replaces the URL with `/kb/<number>/edit` without adding a history entry.
  - Once a draft exists, the page autosaves every 10 seconds while the form has unsaved changes, and never while a request is running. It never autosaves `/kb/new` before the first save, so typing alone never creates an article.
  - The caption under the H1 reads "Not saved yet." before the first save, then "Draft saved 2026-12-02 09:14 UTC. Autosave is on, because humans forget." (the time in Mono, inside `<time dateTime>`). It isn't a live region, so autosave never announces. "Save Draft" announces "Draft saved." in a polite live region.
  - A field error from the server shows under that field, tied with `aria-describedby` and `aria-invalid`, with focus moved to it.
  - `409 draft_changed`: an alert with the message and a "Reload" button. Autosave stops until the page reloads.
  - `401`: the edits stay in the form, and an alert says "You're signed out. Sign in to continue." with a sign-in link that returns here.
  - Any other failure: the edits stay, and an alert says "We couldn't save your draft. Check your connection and try again."
  - Leaving the page with unsaved changes asks the browser's native "leave site?" confirmation (`beforeunload`).
- **AC-001-52**: When the editor presses "Submit for Review", the page shall:
  - check required fields and lengths on the client first (AC-001-44's messages), show each error under its field, and focus the first one
  - save any unsaved changes, then submit, with both buttons disabled and "Submitting…" on the pressed one
  - on `200`: go to `/kb/:number/revisions/:rev` and announce "Submitted v5 for review."
  - on `409 stale_base`: show an alert with the message, a link "View the live version" (`/kb/:number`, new tab, with "(opens in a new tab)" in its accessible name) and a "Submit anyway" button that resubmits with `confirmBase` set to `liveRevision`
  - on `409 review_limit` or `409 new_article_limit`: an alert with the message
  - on `409 draft_changed`, `401` or any other failure: as AC-001-51
- **AC-001-53**: The rail shall show:
  - **Publishing** (Overline heading): Status (a badge: "Draft" when the caller has a draft, otherwise "Published" or "Not published"), Version (the live `v` number in Mono, or "None yet"), "Waiting for review: v5 (Checking), v6 (Pending review)" when `waiting` isn't empty, and the line "A moderator reviews every change before it's published. Nobody approves their own."
  - **Revision history** (Overline heading): the first page of AC-001-47, one entry per revision: `v4` in Mono as a link to `/kb/:number/revisions/4`, the status label, "Live" on the live one, the author's name, and the submitted time in the style guide format inside `<time dateTime>`. When `total` is more than 20: "Showing the 20 newest of N." The list is empty for a new article: "No published versions yet."

  Status labels reuse Q231's words: `pending` "Checking", `held` "Pending review", `rejected` "Not approved", `published` "Published", and "Draft". They never reuse ticket state labels.
- **AC-001-54**: When the editor presses "Preview", the page shall show the form's current values rendered exactly as the article page renders them (H2 sections, paragraphs split on blank lines, the Note callout, React text only), with the button now reading "Back to Editing". Focus moves to the preview's heading, and back to the Title field on return. Preview sends nothing to the server.
- **AC-001-55**: When an editor opens `/kb/:number/revisions/:rev`, the page shall show a breadcrumb (Knowledge Base › `KB0000003` › `v4`), the revision's title as the H1, a meta caption ("`v4` · status · author · submitted time", and "Reviewed by Name · time" when reviewed), "Live" when it's the live revision, and the content rendered as on the article page. It links to "Edit Article". A revision the caller can't see shows the not-found state, "Revision not found", with a link back to the article, never echoing `:rev` unless it's all digits (as AC-001-36). Every author-written string on the editor, the preview, the revision page and the article page renders as React text only, never as HTML and never auto-linked.
- **AC-001-56**: The editor and revision pages shall have a loading state (a form- or article-shaped skeleton), an error state with Retry, and the not-found state for an unknown or invisible article. Signed out, they show a plain sign-in prompt that returns here. Signed in without `employee`, `moderator` or (revision page only) `admin`, they show the permission state, "You don't have access to this." and "Editing the Knowledge Base needs the Employee or Moderator role.", and never call the editor API. Copy in these states is plain, with no jokes (design-spec §7).
- **AC-001-57** (E2E): The Playwright suite (`e2e/kb-editor.spec.ts`) shall:
  - as `user`, open `/kb/KB0000001` and see no "Edit Article"; open `/kb/KB0000001/edit` and see "You don't have access to this."
  - as `employee`, open `/kb`, choose "New Article", fill every field with a unique title, "Save Draft", and see the URL become `/kb/KB…/edit` and the caption "Draft saved…". "Submit for Review" lands on the revision page showing "Checking" or "Pending review".
  - signed out, the new article's URL shows "Article not found".
  - as `moderator`, open `/moderation`, find the card by the article number with "Knowledge Base changes always need a moderator.", and approve it. Signed out, `/kb/<number>` now shows the title.
  - as `employee`, edit that article: change the title and add `spicy-hold` to Cause, then submit. Signed out, the article still shows the old title. As `moderator`, reject it. As `employee`, Revision history shows that version "Not approved", and the live version is still `v1`.
  - as `moderator`, edit the same article and submit. On `/moderation` the card says "You wrote this. Another moderator needs to review it." and has no Approve button.

  Tests create their own article and find their own cards by number, because other specs share the database and the queue. They never edit seed articles, which other specs read.
- **AC-001-58** (axe): axe shall report no violations (the AC-002-2 tags) in the light and dark themes at both viewports on: `/kb/new` with a field error showing; `/kb/:number/edit` with a draft, the Publishing panel and Revision history; the preview; `/kb/:number/revisions/:rev`; `/kb/:number/edit` as `user` (the permission state); and `/moderation` with a KB edit card. These run in `e2e/kb-editor.spec.ts` and `e2e/a11y.spec.ts`.

## Delta (ADDED: SPEC-009 Moderation)
- **AC-009-21**: KB revisions shall go through the pipeline as a third kind, `kb_revision`:
  - the worker (AC-009-6) claims `pending` revisions alongside tickets and replies, oldest first by `submitted_at`, with the same claim, lease, timeout, backoff and fail-closed rules (AC-009-7)
  - the classified text is `moderation::kb_revision_text`: "Title: …", "Summary: …", "Applies to: …", "Symptoms: …", "Cause: …", "Resolution: …" and, when present, "Note: …", separated by blank lines
  - the verdict goes through the unchanged `decide` (AC-009-3). A `reject` outcome moves the revision to `rejected`. A `hold` **or a `publish`** outcome moves it to `held`, and its reasons gain `kb_review`, so every KB change waits for a Moderator (Q247). With no classifier (AC-009-4), it's held with `classifier_unavailable` and `kb_review`.
  - nothing in the pipeline writes `kb_article`; only an approval does (AC-009-23)
  - logs carry the kind, the revision id, the outcome, the reasons and the latency, never the content
- **AC-009-22**: Each queue item (AC-009-11) shall carry `isOwn`, true when the caller is the item's author, computed on the server, so the page can tell without a subject. A `kb_revision` item has `kind: "kb_revision"`, `id` (the global revision id, as a string), `ticketNumber: null`, `articleNumber`, `revision`, `authorName`, `createdAt` (the `submitted_at`), and `content`: `{ title, category: { slug, name }, summary, appliesTo, symptoms, cause, resolution, note, isNewArticle, changed, stale }`, where `changed` lists the fields that differ from the base revision in form order (all of them for a new article), and `stale` is true when the base isn't the article's live revision any more.
- **AC-009-23**: When a Moderator approves a `kb_revision` (AC-009-12), the API shall, in one transaction with the article row locked: check the revision is `held` (`409` "This item was already reviewed." otherwise); check that its `base_revision_id` is still the article's `live_revision_id` (both null counts as equal for a new article), and otherwise return `409` with "A newer version of this article was published after this change was submitted. Reject it, and its author can submit again." and write nothing; then move it to `published` with `published_at`, copy it into `kb_article` (AC-001-46), and write the `moderation_decision` row (AC-009-13). Rejecting a stale revision is allowed. A Moderator can't approve or reject their own revision (AC-009-12 step 5), so a Moderator's KB edit needs a second Moderator.
- **AC-009-24**: The Spicy box page shall show:
  - for a `kb_revision` item: the badge "KB edit" (or "New article"), the article number and `v5` in Mono, the number linking to `/kb/:number/revisions/:rev`; the revision's title as the H2; the author and time as for other items; "Changed: Title, Resolution."; the reasons, where `kb_review` reads "Knowledge Base changes always need a moderator."; and the fields as labelled paragraphs (Category, Summary, Applies to, Symptoms, Cause, Resolution, Note)
  - when `stale` is true, a warning line before the actions: "Based on an older version. Approving is blocked. Reject it, and its author can submit again." with Approve disabled
  - for any item with `isOwn`, the line "You wrote this. Another moderator needs to review it." in place of the note and both buttons
  - announcements "KB0000015 v2 approved." and "KB0000015 v2 rejected.", and on a stale `409`, the message in the card's alert with the item kept

## Delta (MODIFIED: SPEC-009 Moderation)
- **AC-009-1** (modified): `ClassifyInput.kind` is `Ticket`, `Reply` or `KbRevision` (`kb_revision`). Nothing else in the trait changes.
- **AC-009-5** (modified): "Every ticket and reply" becomes "every ticket, reply and submitted KB revision". A KB revision's `status` adds `draft` before `pending`, moved by its author's submission (AC-001-45), and its `held` → `published` transition is AC-009-23's.
- **AC-009-6** (modified): the worker classifies "tickets, replies and KB revisions alike" (AC-009-21), and KB revision submissions wake it after commit.
- **AC-009-8** (modified): `item_kind` may be `kb_revision`, with a `kb_revision_id` reference, and the check that exactly one reference matches the kind covers all three.
- **AC-009-9** (modified): the rule also covers KB revisions: a `pending`, `held` or `rejected` revision is visible only to its author and to accounts that `sees_unpublished()`, and a `draft` only to its author (AC-001-47).
- **AC-009-11** (modified): items include held KB revisions. Order is the item's `created_at` (for a revision, `submitted_at`), then tickets, replies, KB revisions, then id. `ticketNumber` is `null` for a KB revision. Items add `isOwn` (AC-009-22).
- **AC-009-12** (modified): step 4 accepts `kind` `kb_revision`, whose `id` is all digits and a positive `i64`. Step 9 is followed by AC-009-23's stale check for an approval.
- **AC-009-13** (modified): decision rows may be `kb_revision` items, with `kb_revision_id`. The content hash is of `kb_revision_text`.
- **AC-009-15** (modified): the caption is unchanged. The cards add AC-009-24's KB edit card, and every card follows AC-009-24's rule for own items.
- **AC-009-16** (modified): announcements for KB items follow AC-009-24.
- **AC-009-17** (modified): the empty state's second line becomes "Held tickets, replies and Knowledge Base changes appear here, oldest first."

## Design
- **Penpot, checked 2026-12-02:** `A · KB Editor` (1440) and `M · KB Editor` (390) on the `A · Clarity` page. Both show: breadcrumb Knowledge Base / `KB0012044` / Edit (mobile: "← KB0012044"); H1 "Edit Article"; the caption "Draft saved 12 seconds ago. Autosave is on, because humans forget."; Title *, Category, Applies to; a toolbar (H2, B, I, • List, 1. List, Link, Callout, Code; mobile "More ▾"); Symptoms, Cause and Resolution editors; "+ Add Section"; Preview, Save Draft, Submit for Review (desktop in the header, mobile at the end); and a rail with Publishing (Status Draft, Version "4.3 (draft)", Author, Reviewer, "Moderators publish. Everyone else submits for review."), Content check (Spicy check "Passed", Style guide "1 suggestion") and Revision history (4.3 Draft, 4.2 and 4.1 Published, 4.0 "Rolled back · a human 'fixed' it", "Compare versions").
- **What this change keeps and drops (Q248, Q254):**
  - kept: the breadcrumb, H1, caption joke, Title, Category, Applies to, the three sections, the three actions, Publishing and Revision history
  - added: Summary (the list and search need it, AC-001-1) and Note (optional), the existing body fields (Q183)
  - dropped: the formatting toolbar and "+ Add Section", because sections are fixed plain text (Q183), so there's nothing to sanitize; the pre-submit Content check panel, because classifying unsubmitted drafts every 10 seconds isn't the Spicy box flow and the style-guide check needs an LLM; the Reviewer row (the reviewer is known only after review); "Compare versions" and rollback (later changes)
  - changed: actions sit after the form at every width (design-spec §6.5, one primary button at the end; DOM order matches visual order, as Q206); versions are whole numbers (`v4`), not `4.3`; the saved time is an absolute UTC time, not a ticking "12 seconds ago"; the Publishing line says every change is reviewed, because Moderators no longer publish directly (Q247); Penpot's "Human Communication" category isn't one of the 6 (Q179)
- **Layout:** the article page's grid: one column below 1280px, `minmax(0,1fr)` plus `layout.rail-width` from 1280px (CHG-004). Form fields use the existing Input and Textarea patterns and the shadcn `Button` variants. Badges use the existing tones: Draft `warning`, Checking and Pending review neutral, Not approved neutral, Published `success`.
- **Data (`apps/api/migrations/20261207000001_kb_revisions.sql`, safe to replay):**
  - `kb_revision` (AC-001-40) with `CHECK`s on `status`, field lengths matching AC-001-44 (as a backstop), `revision > 0`, and `category REFERENCES kb_category (slug)`. Indexes: unique `(article_id, revision)`; unique `(article_id, author_subject) WHERE status = 'draft'`; `(moderation_retry_at) WHERE status = 'pending'`; `(submitted_at) WHERE status = 'held'`; `(author_subject) WHERE status IN ('pending','held')` for the review cap.
  - `kb_article`: add `live_revision_id BIGINT REFERENCES kb_revision (id)` and `created_by_subject TEXT` (null for seed articles; used for the new-article cap and AC-001-39's visibility). Backfill revision 1 for each article without one, then `SELECT setval(pg_get_serial_sequence('kb_article','id'), GREATEST((SELECT max(id) FROM kb_article), 1))`.
  - `moderation_verdict` and `moderation_decision`: add `kb_revision_id BIGINT REFERENCES kb_revision (id) ON DELETE CASCADE` and an index on it; replace the `item_kind` check and the one-reference check (dropped by name if present, then added) so `kb_revision` is allowed.
- **API:** a new `apps/api/src/kb/editor.rs` (with `kb/editor/tests.rs`): the routes in AC-001-41 to AC-001-47, `validate_fields`, `Fields`, `REVIEW_LIMIT` (10), `NEW_ARTICLE_LIMIT` (5), `EDIT_MAX_BYTES` (128 KiB), merged in `main.rs`. It runs `sqlx` on `Auth::pool()` like tickets; the read path (`KbRepository`) doesn't change. `auth.rs` gains `can_edit_kb`. In `moderation`: `Kind::KbRevision`, `kb_revision_text`, a third arm in the worker's claim, the queue's `UNION ALL` and `parse_item`, the approval transaction (AC-009-23) and `isOwn`.
  - `GET /api/kb/articles/{number}/draft`, `PUT /api/kb/articles/{number}/draft`, `POST /api/kb/articles`, `POST /api/kb/articles/{number}/draft/submit`, `GET /api/kb/articles/{number}/revisions`, `GET /api/kb/articles/{number}/revisions/{rev}`
  - Error bodies are `{ "error" }`, plus `field` for validation and `code` (and `liveRevision`) for `409`s.
- **Web:** `src/lib/kb-editor-api.ts` (types, `fetchEditor`, `createArticle`, `saveDraft`, `submitDraft`, `fetchRevisions`, `fetchRevision`, `validateFields`, `REVISION_LABEL`); `src/pages/KbEditorPage.tsx` (`EditorForm`, `PublishingPanel`, `RevisionHistory`, `Preview`); `src/pages/KbRevisionPage.tsx`; the article body rendering moved out of `KbArticlePage.tsx` into a shared `src/components/app/ArticleBody.tsx`, so the article, the preview, the revision page and the Spicy box card render text the same way; routes `/kb/new`, `/kb/:number/edit` and `/kb/:number/revisions/:rev` in `ROUTES` (nav `/kb`), declared so `/kb/new` isn't read as an article number; the buttons in `KbArticlePage.tsx` and `KnowledgeBasePage.tsx`; the KB card in `ModerationPage.tsx`.
- **Copy:** buttons Title Case and verb-first; section headings sentence case; status labels from Q231; the only joke is Penpot's caption clause ("because humans forget"). Permission, error and moderation copy is plain.
- **Out of scope** (each its own later change): rich text or Markdown (Q183); compare versions and diffs; rollback ("restore as draft"); discarding a draft or withdrawing a submission; unpublishing or deleting an article; new categories; slugs; the style-guide content check; live classification of drafts; edit-and-approve in the Spicy box; showing Moderator notes to authors; a second seeded Moderator account.

## Security
`trust-boundary: true`. The change turns signed-in, open-sign-up accounts' text into public pages, adds role-gated writes, and adds a content kind to the Moderator's queue.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A User, a signed-out visitor or an Admin without an editor role writes articles | `401` without a session, `403` without `can_edit_kb()`, checked before any read. The page hides the buttons and shows the permission state, but the API decides. | `ac_001_39_editor_routes_need_employee_or_moderator`, `ac_001_39_admin_needs_an_editor_role_to_write`, `KbEditorPage.test.tsx` (AC-001-56: permission state never calls the API) |
| Spoofing | A revision is recorded under another author's name | The subject and name come from the session (AC-001-43). Strict bodies reject `author`. | `ac_001_43_author_comes_from_the_session`, `ac_001_48_unknown_fields_are_400` |
| Tampering | A cross-site form saves or submits a draft in an editor's name | Same-origin `Origin` check first on every write (ADR-0002). | `ac_001_48_cross_origin_or_missing_origin_writes_are_403` |
| Tampering | An editor sets their own revision's status, number, base or live flag through the body | Bodies take only the fields, `lockVersion` and `confirmBase`; the server sets everything else and guards each transition by the expected status. | `ac_001_48_unknown_fields_are_400`, `ac_001_45_submission_sets_status_and_number_on_the_server` |
| Tampering | A held or rejected edit, or a draft, replaces the live article | Only the approval transaction writes `kb_article` (AC-001-46, AC-009-23); the worker never does. | `ac_001_46_unapproved_revisions_never_change_the_live_article`, `ac_009_21_clean_kb_revisions_are_held_for_a_moderator` |
| Tampering | Lost updates: two tabs, two editors or a stale approval overwrite newer content | `lock_version` on drafts, the base check at submission, and the stale check at approval, each in a locked transaction. | `ac_001_43_stale_lock_version_is_409`, `ac_001_45_stale_base_is_409_until_the_author_confirms`, `ac_009_23_stale_revisions_cant_be_approved` |
| Tampering | Someone reads or writes another author's draft | Drafts are keyed by the session's subject; no route takes an author or draft id. | `ac_001_43_drafts_belong_to_their_author` |
| Tampering | Markup or script in article text runs on a public page | Plain text only (Q183): no parser, React text only everywhere it renders. | `KbArticlePage.test.tsx` and `KbRevisionPage.test.tsx` (AC-001-55: markup renders as text), `ModerationPage.test.tsx` (AC-009-24: markup renders as text) |
| Tampering | Hidden or reordering characters (bidi overrides, control characters) disguise published text | Rejected on save and submit (AC-001-44). | `ac_001_44_control_and_bidi_characters_are_rejected` |
| Tampering | SQL injection through any field, `:number`, `:rev` or `page` | `:number` and `:rev` are validated first; every value is bound. | `ac_001_44_values_are_bound_so_sql_in_a_field_is_just_text`, `ac_001_47_malformed_rev_is_404` |
| Tampering | Article text instructs the classifier | Backends return raw scores only, `decide` is ours, and a clean verdict still waits for a Moderator (AC-009-21). | `ac_009_21_clean_kb_revisions_are_held_for_a_moderator` |
| Repudiation | An author or Moderator denies a change | Submitted revisions are immutable and keep the author's subject and name; each decision row keeps the Moderator, the content hash and the verdict seen (AC-009-13). | `ac_001_45_submitted_revisions_never_change`, `ac_001_47_history_records_author_and_reviewer` |
| Information disclosure | Unpublished new articles, or pending, held or rejected revisions, leak to other editors, Users or the public | AC-001-39's visibility rule and AC-001-47's per-status rule, in SQL for rows and counts; public reads only see `published` articles. | `ac_001_39_unpublished_articles_are_404_to_other_editors`, `ac_001_47_unpublished_revisions_are_hidden_from_other_editors`, `ac_001_46_public_reads_never_show_unpublished_articles` |
| Information disclosure | A shared cache or the back button shows a draft to another account | `no-store` and `Vary: Cookie` on every editor response. | `ac_001_48_every_editor_response_is_private` |
| Information disclosure | Subjects or content leak through responses or logs | Subjects are never serialized; worker logs carry ids and outcomes only. | `ac_001_47_responses_never_include_subjects`, `ac_009_21_worker_logs_never_include_kb_content` |
| Denial of service | Oversized bodies, or a flood of new articles or submissions that fills the Spicy box or uses up the 7-digit number space | 128 KiB body limit, field limits, at most 5 never-published new articles (a classifier rejection keeps its slot for 24 hours) and 10 revisions in review per author (classifier rejections also keep their slot for 24 hours), autosave only when changed and at most every 10 s. Cross-account rate limits stay with edge protection (Research Backlog). | `ac_001_48_bodies_over_128_kib_get_413`, `ac_001_42_new_article_limit`, `ac_001_42_auto_rejected_new_articles_keep_their_slot_for_a_day`, `ac_001_45_review_limit`, `ac_001_45_auto_rejected_submissions_count_toward_the_review_limit_for_a_day`, `KbEditorPage.test.tsx` (AC-001-51: autosave timing) |
| Elevation of privilege | An open-sign-up Employee publishes public content without a human, or the `fake` backend publishes it | Every KB revision is held for a Moderator, whatever the verdict (AC-009-21, Q229). | `ac_009_21_clean_kb_revisions_are_held_for_a_moderator`, `ac_009_21_no_backend_holds_kb_revisions` |
| Elevation of privilege | A Moderator approves their own edit | AC-009-12 step 5 covers `kb_revision`; the page hides the actions on own items. | `ac_009_23_moderators_cant_review_their_own_kb_revision`, `ModerationPage.test.tsx` (AC-009-24: own items have no actions) |

## Test map (planned)
| AC | Tests |
|---|---|
| AC-001-39 | `ac_001_39_editor_routes_need_employee_or_moderator`, `ac_001_39_admin_needs_an_editor_role_to_write`, `ac_001_39_checks_run_in_order`, `ac_001_39_unpublished_articles_are_404_to_other_editors`, `ac_001_39_can_edit_kb_covers_every_role` |
| AC-001-40 | `ac_001_40_seed_articles_get_revision_1_live`, `ac_001_40_new_articles_dont_collide_with_seed_numbers`, `ac_001_40_migration_replay_changes_nothing` |
| AC-001-41 | `ac_001_41_editor_state_has_live_draft_and_waiting`, `ac_001_41_other_authors_drafts_are_never_returned` |
| AC-001-42 | `ac_001_42_new_article_is_unpublished_with_a_number`, `ac_001_42_create_needs_title_and_category`, `ac_001_42_new_article_limit`, `ac_001_42_rejected_new_articles_free_a_slot` |
| AC-001-43 | `ac_001_43_create_and_update_draft_with_lock_version`, `ac_001_43_stale_lock_version_is_409`, `ac_001_43_drafts_belong_to_their_author`, `ac_001_43_author_comes_from_the_session` |
| AC-001-44 | `ac_001_44_field_limits_and_messages`, `ac_001_44_drafts_may_be_incomplete`, `ac_001_44_line_endings_are_normalized_and_fields_trimmed`, `ac_001_44_control_and_bidi_characters_are_rejected`, `ac_001_44_values_are_bound_so_sql_in_a_field_is_just_text`, `lib/kb-editor-api.test.ts` (AC-001-44: client validation matches) |
| AC-001-45 | `ac_001_45_submit_moves_draft_to_pending_and_wakes_the_worker`, `ac_001_45_submission_sets_status_and_number_on_the_server`, `ac_001_45_required_fields_on_submit`, `ac_001_45_stale_base_is_409_until_the_author_confirms`, `ac_001_45_review_limit`, `ac_001_45_auto_rejected_submissions_count_toward_the_review_limit_for_a_day`, `ac_001_45_submitted_revisions_never_change` |
| AC-001-46 | `ac_001_46_unapproved_revisions_never_change_the_live_article`, `ac_001_46_approval_copies_fields_and_keeps_counts`, `ac_001_46_public_reads_never_show_unpublished_articles` |
| AC-001-47 | `ac_001_47_history_newest_first_with_pages`, `ac_001_47_unpublished_revisions_are_hidden_from_other_editors`, `ac_001_47_history_records_author_and_reviewer`, `ac_001_47_malformed_rev_is_404`, `ac_001_47_responses_never_include_subjects` |
| AC-001-48 | `ac_001_48_every_editor_response_is_private`, `ac_001_48_cross_origin_or_missing_origin_writes_are_403`, `ac_001_48_bodies_over_128_kib_get_413`, `ac_001_48_unknown_fields_are_400` |
| AC-001-49 | `KbArticlePage.test.tsx` and `KnowledgeBasePage.test.tsx` (AC-001-49: buttons by role, absent signed out) |
| AC-001-50 | `KbEditorPage.test.tsx` (AC-001-50: breadcrumb, headings, labels, helpers, `maxLength`, no toolbar, action order, starts from draft, live or blank; axe in both themes) |
| AC-001-51 | `KbEditorPage.test.tsx` (AC-001-51: first save replaces the URL; autosave every 10 s only when changed and after a draft exists; caption; announcements; field errors; `409`, `401`, other errors; `beforeunload`) |
| AC-001-52 | `KbEditorPage.test.tsx` (AC-001-52: client validation and focus; disabled buttons; success navigates and announces; stale base and Submit anyway; limits) |
| AC-001-53 | `KbEditorPage.test.tsx` (AC-001-53: Publishing panel states, waiting list, history entries, labels, "Showing the 20 newest", empty history) |
| AC-001-54 | `KbEditorPage.test.tsx` (AC-001-54: preview renders sections and note as text, focus moves, no request) |
| AC-001-55 | `KbRevisionPage.test.tsx` (AC-001-55: breadcrumb, meta, Live, content, not-found without echo, markup renders as text), `KbArticlePage.test.tsx` (AC-001-55: markup renders as text) |
| AC-001-56 | `KbEditorPage.test.tsx` and `KbRevisionPage.test.tsx` (AC-001-56: loading, error and Retry, not-found, signed out, permission state never calls the API) |
| AC-001-57 | `e2e/kb-editor.spec.ts` (AC-001-57) |
| AC-001-58 | `e2e/kb-editor.spec.ts` and `e2e/a11y.spec.ts` (AC-001-58: 6 views × 2 themes × 2 viewports) |
| AC-009-21 | `ac_009_21_clean_kb_revisions_are_held_for_a_moderator`, `ac_009_21_kb_rejects_and_holds_follow_decide`, `ac_009_21_no_backend_holds_kb_revisions`, `ac_009_21_kb_revision_text`, `ac_009_21_worker_logs_never_include_kb_content` |
| AC-009-22 | `ac_009_22_queue_includes_kb_revisions_with_changed_and_stale`, `ac_009_22_is_own_is_computed_for_the_caller` |
| AC-009-23 | `ac_009_23_approval_publishes_the_revision_in_one_transaction`, `ac_009_23_stale_revisions_cant_be_approved`, `ac_009_23_stale_revisions_can_be_rejected`, `ac_009_23_moderators_cant_review_their_own_kb_revision`, `ac_009_23_concurrent_approvals_give_one_200_and_one_409` |
| AC-009-24 | `ModerationPage.test.tsx` (AC-009-24: KB card content, changed line, `kb_review` reason, stale warning disables Approve, own items have no actions, announcements, markup renders as text) |
| AC-009-1, -5, -6, -8, -9, -11, -12, -13 (modified) | the existing `ac_009_*` tests extended with a `kb_revision` case, and `ac_009_8_kb_revision_verdicts_reference_the_revision` |
| AC-009-15, -16, -17 (modified) | `ModerationPage.test.tsx` (the new empty-state line; KB announcements) |

## Delta notes
- SPEC-001: add AC-001-39 to AC-001-58 under a new "Editor and revisions (CHG-021)" heading; Scope moves "the editor and the Edit Article button" from Out to In; add the Security table rows above and a Test map entry; add Q141, Q245 to Q255 to `decisions`; add an "Implementation (CHG-021)" paragraph with the real paths.
- SPEC-009: add AC-009-21 to AC-009-24; apply the modifications above; add Q245, Q247, Q251 and Q255 to `decisions`; add the KB rows to its Security table and Test map.
- `docs/features.md`: CHG-021 to Shipped with real paths; update the CHG-019 section (it still says Specced although #100 merged) for `kb_revision`.
- `docs/architecture.md`: `kb/editor.rs` in the module table, `can_edit_kb` under Auth and roles, the worker's third kind, and the `kb_revision` table.
- `design/design-spec.md` §5 KB Editor row: "Employees and Moderators submit for review, and another Moderator approves in the Spicy box (Q247). Autosave runs every 10 s once a draft exists. Plain-text fields, no toolbar (Q183, Q248)."
