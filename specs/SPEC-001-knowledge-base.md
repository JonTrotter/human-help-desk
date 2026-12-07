---
id: SPEC-001
title: Knowledge Base
status: implemented
touches: [web, api, db]
trust-boundary: true
decisions: [Q150, Q123, Q129, Q134, Q178, Q179, Q82, Q180, Q181, Q182, Q183, Q418, Q428, Q438, Q439, Q440, Q441, Q442, Q252, Q453, Q454, Q455, Q456, Q457, Q458, Q459, Q460, Q461, Q462, Q470, Q471, Q472, Q473, Q474, Q617, Q618, Q619, Q620, Q621, Q644, Q688, Q689, Q690, Q691, Q692, Q693, Q694, Q695, Q696, Q697, Q699, Q700, Q701, Q702, Q703]
---

# SPEC-001: Knowledge Base

## Why
The Knowledge Base is the first real page of Human Help Desk. Bots browse and search articles about fixing their humans. It is the smallest vertical slice of the approved design, covering the API, the page and the states, and it establishes the patterns every later page follows.

## Scope
- In: `GET /api/kb/articles` (list, search, category filter, popularity order; full-text search on `q` since CHG-043), `GET /api/kb/categories`, the `/kb` page (search, 6 category cards, Popular articles), the loading, empty and error states, Postgres persistence with embedded migrations and the seed (CHG-002), and the article page `/kb/:number` with its API, view counts and anonymous "Was this helpful?" feedback (CHG-004). `POST /api/kb/matches` and the "From the Knowledge Base" section on Submit a Ticket (CHG-039), with its "This fixed it" button and the "No ticket needed" panel (CHG-045). The Copy Link button on the article page (CHG-080). Finding an article by its number in the list's search (CHG-081). Links from article numbers in an article's text (CHG-082).
- Out: the editor and the Edit Article button, the LLM ledger tables, sign-in, search highlighting, the Home page's "Trending articles", and the content workstream's final copy (Q147).

## Acceptance criteria (EARS)
Living criteria are added here by change folders in `changes/`.

**API**
- **AC-001-1**: When a client requests `GET /api/kb/articles`, the API shall return `200` with a JSON array of published articles, each with `number`, `title`, `category`, `summary` and `views`, ordered by `views` descending when there's no `q`; with `q`, by AC-001-70. *(Modified by CHG-043.)*
- **AC-001-2**: The API shall format every article `number` as `KB` followed by exactly 7 digits.
- **AC-001-3**: When the request includes `q`, the API shall return only articles that match it by AC-001-69: every word of `q` in the article's text after stemming, or `q` as a substring of the title or summary, or `q` as the article's whole number (AC-001-82), ignoring case and leading or trailing whitespace. *(Modified by CHG-043.)* *(Modified by CHG-081.)*
- **AC-001-4**: When the request includes a `category` that is one of the 6 known category slugs, the API shall return only articles in that category.
- **AC-001-5**: If the request includes a `category` that is not a known slug, then the API shall return `400` with a JSON body `{ "error": "<message>" }`.
- **AC-001-6**: The API shall serve a seed set of at least 12 articles covering all 6 categories, including `KB0000001` about coffee (Q129). Seed copy is PG-13 and follows the content style guide.
- **AC-001-7**: When a client requests `GET /api/kb/categories`, the API shall return the 6 categories in a fixed order, each with `slug`, `name` and `articleCount`.

**Page (`/kb`)**
- **AC-001-8**: When a visitor opens `/kb`, the page shall show an H1 "Knowledge Base", a labelled search field, 6 category cards (name and article count), and a "Popular articles" list of the 5 most-viewed articles, each showing its number in the Mono style, its title and its category.
- **AC-001-9**: When the visitor submits a search, the page shall replace the list with the matching articles, under a heading that states the result count. When the visitor clears the search, the page shall return to Popular articles. The `/kb` search shall also be driven by the URL. When `/kb` is opened with `q`, the search field shall be pre-filled and the matching results shown, so the URL is shareable. Submitting a search shall set `q`, and clearing it shall remove `q`. A whitespace-only `q` counts as empty and shows Popular articles, matching the API's trimming (AC-001-3). Changing `q` keeps any selected `category`, because the two combine (CHG-001), and clearing the search clears both, as today. *(Extended by CHG-007.)*
- **AC-001-10**: When the visitor selects a category card, the page shall show that category's articles, and the card shall expose its selected state to assistive technology (`aria-pressed` or `aria-current`).
- **AC-001-11**: If a search or category returns no articles, then the page shall show the empty state (§7): the mascot placeholder, the fact ("No articles match …"), a next action ("Clear search"), and one dry line.
- **AC-001-12**: While articles are loading, the page shall show skeleton rows shaped like the list, without shimmer when `prefers-reduced-motion` is set.
- **AC-001-13**: If the API request fails, then the page shall show the error state with the fact, what to do, and a Retry button that refetches.
- **AC-001-14**: While on `/kb`, the app shell shall mark the Knowledge Base nav item as current (`aria-current="page"`).
- **AC-001-15**: The `/kb` page shall have no axe violations in light and dark themes, tested in the web unit tests. jsdom can't check color contrast, so contrast and the mobile and desktop breakpoints are covered by SPEC-002 (AC-002-2).

**Persistence (Postgres)**
- **AC-001-16**: When the API starts, it shall apply any pending database migrations from `apps/api/migrations` before it accepts requests.
- **AC-001-17**: If `DATABASE_URL` is not set, or the database can't be reached or migrated at startup, then the API shall log the reason and exit with a non-zero status, instead of serving requests.
- **AC-001-18**: The migrations shall create the KB schema and insert the CHG-001 seed articles (at least 12, covering all 6 categories, with `KB0000001` about coffee). Running them on a database that is already migrated shall change nothing.
- **AC-001-19**: While the API runs with Postgres, the article and category endpoints shall read from Postgres. The Postgres repository shall pass the same repository contract tests as the in-memory one: published articles only, views descending, search, category filter, and category counts. The contract's "search" case checks what both repositories share: substring matches, literal `%`, `_` and `\`, the combination with `category`, published only, and a word that both find in a title. The in-memory repository stands in for full text with a prefix match on title and summary words (as `matching_articles` does); stemming, the body sections, stop words and ranking are checked against Postgres only. The "search" case also checks that a whole article number finds its article first in any letter case, and only in its own category, in both repositories (AC-001-82). *(Modified by CHG-043.)* *(Modified by CHG-081.)*
- **AC-001-20**: When an article is unpublished in the database, the API shall leave it out of `GET /api/kb/articles` and out of every category's `articleCount`.

**Article API (CHG-004)**
- **AC-001-21**: When a client requests `GET /api/kb/articles/:number` for a published article, the API shall return `200` with `number`, `title`, `category` (slug and name), `summary`, `appliesTo`, `symptoms`, `cause`, `resolution`, `note` (or `null`), `views`, `helpful` (yes and no counts), `updatedAt`, and up to 3 `related` articles from the same category (each with `number` and `title`).
- **AC-001-22**: If `:number` is not `KB` plus 7 digits, or no published article has that number, then the API shall return `404` with a JSON body `{ "error": "<message>" }`.
- **AC-001-23**: When a client requests an article, the API shall add 1 to its `views` count.
- **AC-001-24**: When a client sends `POST /api/kb/articles/:number/feedback` with `{ "helpful": true }` or `{ "helpful": false }`, the API shall add 1 to the matching count and return `204`. If `:number` is malformed or no published article has it, the API shall return `404`, checked before the body, to match AC-001-22. Otherwise, if the body is anything other than exactly that object, it shall return `400`.
- **AC-001-31**: The API shall validate `:number` as `KB` plus exactly 7 digits before it reaches any query. All values shall be bound parameters. It shall reject feedback bodies over 1 KiB with `413`, and reject unknown fields with `400`. The server doesn't deduplicate feedback: the counts are totals of submissions, not of people (Q182).
- **AC-001-32**: If `POST /api/kb/articles/:number/feedback` arrives without `Content-Type: application/json` (parameters such as `charset` are allowed), the API shall return `415` with the JSON error body, and change nothing. This forces a CORS preflight, so another site can't make visitors' browsers vote.
- **AC-001-33**: When a client sends `HEAD /api/kb/articles/:number`, the API shall respond as for `GET`, but without adding a view. Only `GET` adds a view. Every article response (`GET` and `HEAD`) shall carry `Cache-Control: no-store`, so caches can't swallow views.
- **AC-001-34**: The API shall time out any request that takes longer than 10 seconds, including the time spent reading its body, with `408` and the JSON error body `{ "error": "<message>" }`. A slow-body client can't hold a connection open indefinitely. Tests may shorten the limit through configuration.
- **AC-001-35**: If an article path segment isn't valid percent-encoded UTF-8, the API shall return `404` with the JSON error body, not the framework's plain-text `400`.
- **AC-001-25**: The migrations shall give every seed article a body: `appliesTo`, `symptoms`, `cause` and `resolution`, with a `note` on at least 3 articles. The copy follows the content style guide (PG-13 and dry), and `KB0000001` stays about coffee (AC-001-18).

**Article page (`/kb/:number`, CHG-004)**
- **AC-001-26**: When a visitor opens an article, the page shall show:
  - a breadcrumb (Knowledge Base › Category)
  - the H1 title, with a meta caption giving the number in the Mono style, the updated date and the view count
  - the category badge
  - the Symptoms, Cause and Resolution sections, each as an H2, with article numbers in them and in the Note linked (AC-001-85) *(Modified by CHG-082.)*
  - the Note callout when there is one
  - a right rail with "On this page" (links to the sections), "Article details" and "Related"
  - the "Copy Link" button in the title row (AC-001-79) *(Modified by CHG-080.)*
- **AC-001-27**: Below 1280px, the right rail shall stack below the article content (design-spec §3).
- **AC-001-28**: When the visitor answers "Was this helpful?", the page shall send the feedback once, replace the buttons with a thank-you line, and remember the answer on this device, so a reload shows the thank-you line instead of the buttons. This device memory is the only guard. The server doesn't deduplicate (AC-001-31). The memory is shared with "This fixed it" on Submit a Ticket (AC-001-73) and in the chat's Knowledge Base card (AC-010-58): an answer stored there shows the thank-you line here, and an answer given here stops either from voting again. The key (`hhd.kb.feedback.<number>`) and its values (`yes`, `no`) don't change. *(Modified by CHG-045.)* *(Modified by CHG-073.)*
- **AC-001-29**: If the article doesn't exist, the page shall show the not-found state (§7), with a link back to the Knowledge Base. While it loads, it shall show a skeleton shaped like the article. If the request fails, it shall show the error state with Retry.
- **AC-001-30**: Every article in the `/kb` list and in "Related" shall link to its page, and the page shall be reachable by deep link (a reload on `/kb/KB0000001` renders it).
- **AC-001-36**: When an article isn't found, the page shall show the not-found state without repeating the requested number, unless it's a well-formed `KB` number.
- **AC-001-37**: The `/kb` page shall treat `q` from the URL as untrusted display text. Before it searches for or shows `q`, it shall strip Unicode format and control characters (`\p{Cf}`, `\p{Cc}`, such as U+202E), trim the text, and cut it to 100 characters. When `q` was cut, the page shall show the shortened text with a visible ellipsis wherever it echoes the search. The `/kb` and Home search fields shall accept at most 100 characters. *(Added by CHG-007, review of PR #38.)*
- **AC-001-38**: If `q` is longer than 100 characters after trimming, then `GET /api/kb/articles` shall return `400` with a JSON body `{ "error": "<message>" }` that doesn't repeat `q`. *(Added by CHG-007, review of PR #38.)*

### Editor and revisions (CHG-021)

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
- **AC-001-42**: When an editor sends `POST /api/kb/articles` with the fields, the API shall create a new article and the caller's draft in one transaction, and return `201` with `{ number, draft }` and `Location: /api/kb/articles/<number>/draft`. The article is unpublished (`published = false`, `live_revision_id` null) and gets its `KB` number now, so it's invisible to `/api/kb/articles`, `/api/kb/categories` and `GET /api/kb/articles/:number` until a revision is approved (AC-001-20, AC-001-22). Creating one needs a `title` and a `category`; the other fields may be blank. If the caller already has 5 open new articles, the API shall return `409` with `code: "new_article_limit"` and "You have 5 unpublished new articles. Finish one or wait for review before starting another." and create nothing. An open new article is one the caller created that has never been published and still has a `draft`, `pending` or `held` revision by the caller, or a revision by the caller that the classifier rejected (with no Moderator decision) in the last 24 hours. A new article stops counting once a Moderator decides it: approval publishes it, and a rejection leaves it with no open revision. An automatic rejection frees its slot only after 24 hours, so automatic rejections can't be looped to create articles without limit. Submitting a draft doesn't free a slot by itself, because a `pending` or `held` revision still counts, but every submission is eventually decided or ages out, so nothing can lock an author out for good. Until a revision is approved, the new `kb_article` row holds only the title and category; the body lives in the revision.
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
  - Every field rejects control characters (`\p{Cc}`) other than LF in multi-line fields, and every character that renders as nothing or reorders text, so published text can't hide or reorder words. These are every `Default_Ignorable_Code_Point` (zero-width characters such as U+200B to U+200F, U+2060 to U+206F and U+FEFF, the bidirectional controls U+061C, U+202A to U+202E and U+2066 to U+2069, U+00AD, U+FFF0 to U+FFFB, the fillers U+034F, U+115F, U+1160, U+17B4, U+17B5, U+3164 and U+FFA0, the tag characters U+E0000 to U+E0FFF, and the variation selectors U+180B to U+180F, U+FE00 to U+FE0F and U+E0100 to U+E01EF), every other format character (`\p{Cf}`), and the separators U+2028 and U+2029. Emoji keep the two they need: U+FE0F straight after a visible non-ASCII character, and U+200D between two of them (the first may carry its U+FE0F). The client runs the same check (`kb-editor-api.ts`).
  - A failure returns `400` with `field` (the camelCase name) and the message, the first failure in table order winning: "Add a title.", "Keep the title to 120 characters or fewer.", "Choose a category.", "Add a summary.", "Keep the summary to 280 characters or fewer.", "Add who this applies to.", "Keep this to 280 characters or fewer.", "Add the symptoms.", "Add the cause.", "Add the resolution.", "Keep each section to 4,000 characters or fewer.", "Keep the note to 1,000 characters or fewer.", "Remove hidden formatting characters."
  - Text is stored as typed, as plain text (Q183). No Markdown, HTML or links are parsed on the server or the page, except that the article page links article numbers in the text (AC-001-85); the stored text doesn't change. *(Modified by CHG-082.)*
- **AC-001-45**: When an editor sends `POST /api/kb/articles/:number/draft/submit` with `{ "lockVersion": n, "confirmBase": n | null }`, the API shall submit the caller's draft for review and return `200` with `{ revision, status: "pending" }`. In one transaction, with the article row locked (`FOR UPDATE`):
  1. no draft, or `lockVersion` doesn't match: `409` with `code: "draft_changed"`
  2. any required field is blank or invalid: `400` with `field` (AC-001-44)
  3. the draft's `base_revision_id` isn't the article's current `live_revision_id`, and `confirmBase` isn't that current live revision number: `409` with `code: "stale_base"`, `liveRevision`, and "This article was published again since you started editing. Review the live version, then submit again." When `confirmBase` equals the current live revision, the author has seen it: the draft's base moves to it and submission continues.
  4. the caller already has 10 revisions `pending` or `held` across the KB, counting revisions the classifier rejected in the last 24 hours with no Moderator decision (so a rejected submission doesn't free its slot at once): `409` with `code: "review_limit"` and "You have 10 changes waiting for review. Submit more after a moderator reviews them."

  Then the draft becomes `pending` with the next `revision` number for the article, `submitted_at` and `moderation_retry_at` set to now and `moderation_attempts` 0, and the worker is woken after commit (AC-009-6). A submitted revision's fields are never changed again.
- **AC-001-46**: A revision that isn't approved shall never change the live article. Until a Moderator approves a revision (AC-009-23), `GET /api/kb/articles`, `GET /api/kb/categories`, `GET` and `HEAD /api/kb/articles/:number`, related articles, feedback and `POST /api/kb/matches` (AC-001-60, CHG-039) keep reading `kb_article`'s live content, whatever drafts, `pending`, `held` or `rejected` revisions exist. Approval copies the revision's fields into `kb_article`, sets `published = true`, `live_revision_id` and `updated_at`, and leaves `views`, `helpful_yes` and `helpful_no` unchanged.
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
- **AC-001-51**: The page shall save drafts like this: *(Since CHG-079, the leave confirmation comes through the shared `useLeaveWarning` hook; behavior unchanged.)*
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
- **AC-001-55**: When an editor opens `/kb/:number/revisions/:rev`, the page shall show a breadcrumb (Knowledge Base › `KB0000003` › `v4`), the revision's title as the H1, a meta caption ("`v4` · status · author · submitted time", and "Reviewed by Name · time" when reviewed), "Live" when it's the live revision, and the content rendered as on the article page. It links to "Edit Article". A revision the caller can't see shows the not-found state, "Revision not found", with a link back to the article, never echoing `:rev` unless it's all digits (as AC-001-36); a `:rev` that isn't 1 to 9 digits shows the not-found state without a request, and one with leading zeros is replaced by its canonical URL (`/revisions/007` → `/revisions/7`). Every author-written string on the editor, the preview, the revision page and the article page renders as React text only, never as HTML and never auto-linked.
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

**Implementation (CHG-021):** migration `apps/api/migrations/20261207000001_kb_revisions.sql`; API `apps/api/src/kb/editor.rs` (tests in `kb/editor/tests/mod.rs`), `CurrentUser::can_edit_kb` in `auth.rs`; web `src/lib/kb-editor-api.ts`, `src/pages/KbEditorPage.tsx`, `src/pages/KbRevisionPage.tsx`, `src/components/app/ArticleBody.tsx`.

## Design
- **Layout and components:** `design/design-spec.md` §5 (Knowledge Base row) and §7 (States), plus the Penpot screens "A · Knowledge Base" (desktop) and "M · Knowledge Base" (mobile).
- **Styling:** tokens only (AGENTS.md rule 3). Category cards and KB rows are built from the existing shadcn-style primitives. Article numbers use the Mono style.
- **Routing:** add client-side routing (React Router), with `/` as Home and `/kb` as Knowledge Base. The API already serves deep links with a 200 (ADR-0001).
- **Categories, in order** (Q179, 🟡 placeholder names until the content workstream; slugs are stable):
  `power-and-caffeine` Power & Caffeine · `sleep-and-firmware` Sleep & Firmware · `meetings-and-connectivity` Meetings & Connectivity · `access-and-badges` Access & Badges · `performance-and-motivation` Performance & Motivation · `peripherals` Peripherals
- **API shape:** `{ "number": "KB0000001", "title": "…", "category": "power-and-caffeine", "summary": "…", "views": 12408 }`. Camel case in JSON.
- **Web tests:** add Vitest, Testing Library and an axe matcher to `apps/web` (dev dependencies only, pinned exact versions) and an `npm test` script that runs once and exits (`vitest run`). The `web` CI job already runs `npm test --if-present`, so no CI change is needed. `ci.yml` is gated, so don't touch it.

**Implementation (CHG-001):** `apps/api/src/kb.rs` (`KbRepository` trait, `InMemoryKbRepository` seed, `/api/kb/articles` and `/api/kb/categories`), `apps/web/src/pages/KnowledgeBasePage.tsx`, `apps/web/src/lib/kb-api.ts`, and React Router in `apps/web/src/App.tsx`.

**Implementation (CHG-002):** `apps/api/src/db.rs` (`DATABASE_URL`, connect, embedded `sqlx` migrations, fail-fast startup), `apps/api/migrations/` (`kb_category`, `kb_article` and the seed), `PgKbRepository` and the async `KbRepository` contract in `apps/api/src/kb.rs` (search and filters in SQL, `ILIKE` with escaped wildcards and, since CHG-043, full text, all with bound parameters), `apps/api/tests/startup.rs` (runs the binary), and the `api-test` Docker stage (`cargo test --workspace --no-run`, in the debug profile because it builds much faster than release, while e2e tests the release image; tests run with `DATABASE_URL`, see `docs/running-api-tests.md`). `InMemoryKbRepository` and the Rust seed are test-only now, and a test keeps the seed identical to the migration.

**Implementation (CHG-004):** migration `20261130000002_kb_article_body.sql` adds `applies_to`, `symptoms`, `cause`, `resolution` (text, not null, default `''`), `note` (text, null), and `helpful_yes` and `helpful_no` (bigint, default 0, never negative), and fills the 14 seed bodies only where `symptoms` is empty, so a replay never overwrites an edit. In `apps/api/src/kb.rs`: `parse_number` (`KB` plus 7 ASCII digits, before any query), `KbRepository::view_article` (one `UPDATE … SET views = views + 1 … RETURNING` joined to the category, so the bump is atomic and the response shows the new count; `updated_at` doesn't move), `is_published` and `record_feedback` (one atomic `UPDATE` of `helpful_yes` or `helpful_no`), and the routes `GET /api/kb/articles/{number}` and `POST /api/kb/articles/{number}/feedback`. Feedback checks the number and the article first (`404`), then reads at most 1 KiB of body (`413`), then parses it strictly with `deny_unknown_fields` (`400`). Related is up to 3 other published articles in the category by views descending, then id. `updatedAt` is UTC, `YYYY-MM-DDTHH:MM:SSZ`. The article tests run over HTTP against both repositories. The web side is `apps/web/src/pages/KbArticlePage.tsx` (the article, the rail, the skeleton, not-found and error states, and the feedback control, which stores `yes` or `no` under `hhd.kb.feedback.<number>`), `fetchArticle` and `sendFeedback` in `kb-api.ts`, the `/kb/:number` route, and title links in the `/kb` rows. The rail width is a new token, `layout.rail-width` (352px). The layout is one column below `xl` (1280px) and `minmax(0,1fr)` plus the rail from `xl`. Rate limiting is deferred to the platform's edge protection.

**Implementation (CHG-005):** in `apps/api/src/kb.rs`, the article routes take `Result<Path<String>, PathRejection>`, so a path that isn't valid UTF-8 is the same JSON `404` as any bad number. `GET` and an explicit `HEAD` handler both set `Cache-Control: no-store`. `HEAD` checks `is_published` and returns `200` with `Content-Type: application/json` and no body, so it never calls `view_article`. Feedback now checks, in order: number and existence (`404`), `Content-Type` essence `application/json`, case-insensitive with any parameters (`415`), size (`413`) and shape (`400`). In `apps/api/src/main.rs`, a `from_fn` middleware wraps every request in `tokio::time::timeout` and answers `408` with the JSON error body. Handlers read their bodies inside it, so a slow body is cut off too. The limit is `REQUEST_TIMEOUT` (10 seconds), overridable with `REQUEST_TIMEOUT_MS`, and tests use `app_with_timeout`. On the web, `NotFound` in `KbArticlePage.tsx` repeats the number only if it matches `KB` plus 7 digits.

**Implementation (CHG-007):** `KnowledgeBasePage.tsx` reads the search from `useSearchParams` (`q`, trimmed). Submitting pushes `q` and keeps other parameters. Emptying the field or Clear search removes it (emptying the field replaces the history entry). The field follows the URL on back and forward. The category stays in page state, so it survives a change of `q`. `cleanQuery` and `MAX_QUERY_LENGTH` (100) in `kb-api.ts` clean `q` from the URL and from both search fields (AC-001-37), and both fields set `maxLength`. `list_articles` in `kb.rs` rejects a trimmed `q` over `MAX_QUERY_CHARS` (100) characters with `400` (AC-001-38).

## Delta
- CHG-001 (archived in `changes/archive/CHG-001-kb-list/`): added AC-001-1 to AC-001-15.
- CHG-002 (archived in `changes/archive/CHG-002-kb-postgres/`): added AC-001-16 to AC-001-20.
- CHG-004 (archived in `changes/archive/CHG-004-kb-article/`): added AC-001-21 to AC-001-31 (the article API, view counts, feedback, seed bodies and the `/kb/:number` page) and set `trust-boundary: true`.
- CHG-005 (archived in `changes/archive/CHG-005-api-hardening/`): added AC-001-32 to AC-001-36 (feedback content type, `HEAD` without a view and `no-store`, the request timeout, JSON 404 for bad path encoding, and a not-found page that doesn't echo malformed numbers). Still `trust-boundary: true`.
- CHG-007 (archived in `changes/archive/CHG-007-home-portal/`): extended AC-001-9 so the `/kb` search is driven by `q` in the URL, and added AC-001-37 and AC-001-38 (cleaning and capping that `q`, from the PR #38 security review).
- CHG-039 (archived in `changes/archive/CHG-039-kb-matches-on-submit/`): added AC-001-59 to AC-001-62 (`POST /api/kb/matches` and the "From the Knowledge Base" section on Submit a Ticket) and modified AC-001-46. See "Matching articles on Submit a Ticket (CHG-039)" below. Still `trust-boundary: true`.
- CHG-042 (archived in `changes/archive/CHG-042-kb-compare-and-restore/`): added AC-001-63 to AC-001-68 (the paragraph diff, the compare page `/kb/:number/compare`, Compare versions and Restore as draft on the revision page, and the E2E) and modified AC-001-55 and AC-001-56. See "Compare and restore revisions (CHG-042)" below. Still `trust-boundary: true`.
- CHG-043 (archived in `changes/archive/CHG-043-kb-full-text-search/`): added AC-001-69 to AC-001-71 (full-text search on `GET /api/kb/articles?q=`, its order, and the E2E) and modified AC-001-1, AC-001-3 and AC-001-19. See "Full-text search on the list (CHG-043)" below. Still `trust-boundary: true`.
- CHG-045 (archived in `changes/archive/CHG-045-kb-match-this-fixed-it/`): added AC-001-72 to AC-001-75 ("This fixed it" on each match, what a press sends and stores, the "No ticket needed" panel, and the E2E) and modified AC-001-28 and AC-001-61. See "This fixed it on Submit a Ticket (CHG-045)" below. Still `trust-boundary: true`.
- CHG-073 (archived in `changes/archive/CHG-073-chat-kb-fixed-it/`): modified AC-001-28 (the device memory is also shared with "This fixed it" in the chat's Knowledge Base card, SPEC-010 AC-010-58). Its other criteria are in SPEC-010. Still `trust-boundary: true`.
- CHG-069 (archived in `changes/archive/CHG-069-kb-full-text-index/`): added AC-001-76 to AC-001-78 (the stored full-text documents and their indexes, the statements that read them, and their plans) and modified AC-001-60 and AC-001-69 (where the document is read from, not what it holds). See "The full-text index (CHG-069)" below. Still `trust-boundary: true`.
- CHG-080 (archived in `changes/archive/CHG-080-kb-copy-link/`): added AC-001-79 to AC-001-81 (the Copy Link button, what a press says, and the E2E) and modified AC-001-26 (the title row also shows Copy Link). See "Copy Link on the article page (CHG-080)" below. Still `trust-boundary: true`.
- CHG-081 (archived in `changes/archive/CHG-081-kb-search-by-number/`): added AC-001-82 to AC-001-84 (finding an article by its whole number in `GET /api/kb/articles?q=`, its place first, and the E2E) and modified AC-001-3, AC-001-19, AC-001-69, AC-001-70 and AC-001-78. See "Finding an article by its number (CHG-081)" below. Still `trust-boundary: true`.
- CHG-082 (archived in `changes/archive/CHG-082-kb-number-links/`): added AC-001-85 and AC-001-86 (article numbers in the article's text link to the article, and the E2E) and modified AC-001-26 and AC-001-44 (the page links article numbers; the stored text doesn't change). See "Article numbers link to their articles (CHG-082)" below. Still `trust-boundary: true`.

## Modified by CHG-032 (onboarding account type)

- **AC-001-47** (modified): who may read revision history doesn't change (`can_edit_kb()` or `sees_unpublished()`). Each item's `authorName` is `null` unless the reader is that revision's author or `sees_unpublished()` (a Moderator or an Admin), and `reviewedBy` is `null` unless the reader `sees_unpublished()`. So an Agent reads the history of an article, with every status, time and field, but sees only their own name on it (Q378).
- **AC-001-53 and AC-001-55** (modified): when `authorName` is `null`, the KB Editor's Revision history entry and the revision page's meta caption leave the name and its middle dot out, rendering no "Unknown" or placeholder, like AC-006-45. When `reviewedBy` is `null`, the revision page shows "Reviewed · time" instead of "Reviewed by Name · time".

## Matching articles on Submit a Ticket (CHG-039)

Change: `changes/archive/CHG-039-kb-matches-on-submit/`. Still `trust-boundary: true`: the route is public, takes free text and reads the live articles.

**The API (Q439)**
- **AC-001-59**: When a client sends `POST /api/kb/matches` with `{ "text": string }`, the API shall return `200` with `{ "articles": [...] }`, at most 3 items, each with exactly `number`, `title`, `category`, `summary` and `views`, the same fields as `GET /api/kb/articles` (AC-001-1), and `Cache-Control: no-store`. The route needs no session and reads none, so it answers the same signed in or out. It checks, in order: the content type's essence is `application/json` (`415`); the body is at most 2 KiB (`413`; a body that can't be read for any other reason gets `400`); the body parses with exactly the one field `text`, a string (`400`); `text`, trimmed, is 1 to 120 Unicode scalars, the length of a ticket summary (AC-006-2) (`400`). Every error uses the JSON error body. The text is never stored, and never written to a log line, a span or an error message.
- **AC-001-60**: The API shall turn `text` into search terms by lowercasing it, splitting it on every character that isn't a Unicode letter or digit, keeping terms of 3 or more scalars, dropping repeats and keeping the first 12. If no term is left, it shall return `{ "articles": [] }` without querying. Otherwise it shall match with one query that binds the terms as data: the query is `websearch_to_tsquery('english', <the terms joined with " or ">)`, so an article matches if it contains any term after English stemming and stop words; the document is the article's `title` (weight A), `summary` (weight B) and `symptoms` (weight C). Only published articles, read from `kb_article`'s live content, can match (AC-001-46). Items are ordered by `ts_rank` descending, then `views` descending, then id. A match doesn't count as a view. The document is read from the stored `match_doc` (AC-001-76); what it holds, the query, the limit and the order are unchanged. *(Modified by CHG-069.)*

**The page (Q440)**
- **AC-001-61**: While a signed-in visitor who can file (AC-006-1) fills in Submit a Ticket, the page shall show a "From the Knowledge Base" section directly after Suggested fixes, at every width, whenever the latest answer has at least one article:
  - **When it asks:** 600 ms after the summary stops changing, once the trimmed summary has 12 or more characters, at most one request in flight, and never the same trimmed summary twice while its answer is among the last 20 kept (an earlier answer is reused; older answers are dropped). Only the trimmed summary is sent, as `{ "text" }` with `credentials: "omit"`: never the type, description, affected human, impact, urgency or any cookie. It asks whether or not Suggested fixes is on.
  - **What it shows:** an `h2` "From the Knowledge Base", the caption "These might fix it without a ticket.", and a list with, for each article, its title as a link to `/kb/:number` that opens in a new tab (`target="_blank"`, `rel="noopener noreferrer"`, a visually hidden "(opens in a new tab)" and an `aria-hidden` icon), the category's name from `KB_CATEGORIES`, and the summary as a paragraph. Titles and summaries are React text, never HTML.
  - **When it hides:** with no matches, a non-`200` answer or a network error, or a summary under 12 characters, the section isn't rendered. An answer for a summary the form no longer holds is dropped. A polite `role="status"` region, always present and visually hidden, says "1 matching Knowledge Base article" or "N matching Knowledge Base articles" when the list changes, and nothing when it hides.
  - It never changes the form, never holds up submitting, and isn't shown signed out, while sign-in status is loading, or to an account that can't file.

  Each article in the section has "This fixed it" (AC-001-72). The section still never changes a field and never holds up submitting; after a press the form is hidden behind the "No ticket needed" panel, with every field kept (AC-001-74). *(Modified by CHG-045.)*

- **AC-001-62** (E2E): The Playwright suite, at both viewports, shall:
  - as `user` on `/tickets/new` (`e2e/kb-matches.spec.ts`), type the summary "My human will not boot before coffee" and see "From the Knowledge Base" with "Human will not boot before coffee" first, linking `/kb/KB0000001` with `target="_blank"`; replace it with "Zzqx flurble wibblewob" and see the section go; then submit the ticket and land on its detail page
  - signed out on `/tickets/new`, see no "From the Knowledge Base" and send no `POST /api/kb/matches`
  - run axe on signed-in `/tickets/new` with the section showing, in both themes (`e2e/a11y.spec.ts`)

**AC-001-46** (modified): the list of reads that keep using `kb_article`'s live content gains `POST /api/kb/matches` (AC-001-60).

### Security (CHG-039)

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | A match reveals an unpublished article, or a pending, held or rejected revision's text | The query reads only `kb_article` rows with `published`, whose columns hold only approved content (AC-001-46, AC-001-60) | `ac_001_60_matches_only_published_live_content` (an unpublished article and a pending revision whose words match; neither appears until approval, then only the approved text matches), `ac_001_46_matches_keep_reading_live_content` |
| Information disclosure | The filer's unsubmitted summary is kept or logged | Nothing is stored; the text is in the body, not the URI; the handler logs nothing about it and error messages never echo it; the page sends no cookie (AC-001-59, AC-001-61) | `ac_001_59_match_text_is_never_logged` (captures every log line and span for a request with a marker text, on success and on each error), `KbMatches.test.tsx`: `AC-001-61 sends only the trimmed summary, without credentials` |
| Tampering | The text changes the query: tsquery operators, SQL, or a parse error | Terms are letters and digits only, bound as one parameter and parsed by `websearch_to_tsquery`, which never raises a syntax error (AC-001-60) | `ac_001_60_operator_and_quote_characters_are_ignored` (`& \| ! ( ) : * ' "`, `<->`, `--`, a backslash and `or`, each returning `200`), `match_terms` unit tests |
| Denial of service | Large or many requests make the search expensive | Checks run before any query (`415`, a 2 KiB body, 120 scalars); at most 12 terms and 3 rows; text with no term doesn't query; the 10 s request timeout (CHG-005) still applies; indexed since CHG-069 (AC-001-76 to AC-001-78) | `ac_001_59_rejects_bad_content_type_size_and_shape`, `ac_001_60_uses_at_most_12_terms`, `ac_001_60_no_terms_answers_empty_without_querying` |
| Tampering | An article title or summary injects markup into Submit a Ticket | Rendered as React text, never HTML (AC-001-61) | `KbMatches.test.tsx`: `AC-001-61 renders titles and summaries as text` |

**Accepted:** no per-client rate limit on the route, as for `GET /api/kb/articles` and feedback (CHG-004): it reads public data at a bounded cost, and rate limiting stays with the platform's edge protection. Spoofing and repudiation don't apply: the route reads no identity and changes nothing.

### Tests (CHG-039)

| AC | Tests |
|---|---|
| AC-001-59 | `ac_001_59_returns_at_most_three_items_with_the_list_fields`, `ac_001_59_needs_no_session_and_is_no_store`, `ac_001_59_rejects_bad_content_type_size_and_shape` (`415`, `413`, `400` for unknown fields, a non-string, empty and 121-scalar text, in that order of precedence), `ac_001_59_body_read_error_other_than_size_is_400`, `ac_001_59_match_text_is_never_logged` |
| AC-001-60 | `match_terms` unit tests (splitting, 3-scalar minimum, lowercase, repeats, the 12-term cap, non-ASCII letters), `ac_001_60_coffee_summary_finds_kb0000001_first`, `ac_001_60_stemming_matches_boot_and_booting`, `ac_001_60_title_outranks_summary_outranks_symptoms`, `ac_001_60_ties_order_by_views_then_id`, `ac_001_60_matches_only_published_live_content`, `ac_001_60_operator_and_quote_characters_are_ignored`, `ac_001_60_uses_at_most_12_terms`, `ac_001_60_no_terms_answers_empty_without_querying`, `ac_001_60_a_match_is_not_a_view` |
| AC-001-61 | `KbMatches.test.tsx`: `AC-001-61 asks 600 ms after the summary stops changing, from 12 characters`, `AC-001-61 one request in flight and never the same summary twice`, `AC-001-61 keeps answers for the last 20 summaries only`, `AC-001-61 sends only the trimmed summary, without credentials`, `AC-001-61 shows the heading, caption and each article with a new-tab link and its category`, `AC-001-61 hides on no matches, an error or a short summary`, `AC-001-61 drops an answer for an old summary`, `AC-001-61 the status region counts the matches`, `AC-001-61 renders titles and summaries as text`, `AC-001-61 has no axe violations with matches showing` (both themes); `NewTicketPage.test.tsx`: `AC-001-61 the section follows Suggested fixes and is absent signed out or for an account that can't file` |
| AC-001-62 | `e2e/kb-matches.spec.ts`: `AC-001-62 matching articles on Submit a Ticket`, `AC-001-62 signed out sends no match request`; `e2e/a11y.spec.ts`: `AC-001-62 Submit a Ticket with matching articles` |
| AC-001-46 | `ac_001_46_matches_keep_reading_live_content`, the existing `ac_001_46_*` tests |
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says what Knowledge Base matching sends` |

**Index note:** no index and no migration. The document is built per row, which is cheap for 14 seed articles and the ones editors add through moderation. A `GIN` expression index on the same weighted `tsvector` is the upgrade path when the KB reaches about a thousand articles.

**Implementation (CHG-039):** in `apps/api/src/kb.rs`, `match_terms` (lowercase, split on non-alphanumeric characters, 3 or more scalars, no repeats, at most `MATCH_MAX_TERMS`), `KbRepository::matching_articles` (Postgres: one query, `websearch_to_tsquery('english', $1)` with the terms joined by ` or ` as one bound parameter, weights A/B/C on title, summary and symptoms, `published` only, `ts_rank` desc, views desc, id, `LIMIT 3`; in memory: a prefix-match stand-in that counts calls), `match_text` (a JSON object with exactly one string field, `text`; serde alone would also accept `["…"]`) and the `match_articles` handler (`415`, `413` at 2 KiB, `400`, then terms; no terms answers `[]` without querying; every response `no-store`; no log line mentions the text). The web side is `fetchMatches` in `lib/kb-api.ts` (`credentials: "omit"`, `null` on any non-`200` or network error) and `pages/ticket/KbMatches.tsx`, rendered after `SuggestedFixes` in `pages/NewTicketPage.tsx`. Answers are kept by trimmed summary, so a summary is never asked twice.

## Compare and restore revisions (CHG-042)

Change: `changes/archive/CHG-042-kb-compare-and-restore/`. Still `trust-boundary: true`: the browser shows two revisions side by side and writes one revision's text into the caller's draft, both through routes that already enforce who reads and writes what. No API route, field, scope, query or migration changes.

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
- **AC-001-67**: The compare page shall have a loading state (an article-shaped skeleton), an error state with Retry, and the not-found state "Revision not found" with a link back to the article when either revision is invisible to the reader (the API's `404`), when `from` or `to` is missing, or when either isn't 1 to 9 digits; `from` or `to` with leading zeros is replaced by the canonical URL (`from=01` → `from=1`). It never echoes `from`, `to` or `:number` unless they're well formed (as AC-001-36). Signed out, it shows the sign-in prompt that returns here; signed in without `employee`, `moderator` or `admin`, the permission state of AC-001-56, and it never calls the API. It fetches both revisions in parallel and the history page once, and a new `from` or `to` aborts the requests still in flight. Copy in these states is plain, with no jokes (design-spec §7).

**The suite (Q456)**
- **AC-001-68** (E2E): The Playwright suite (`e2e/kb-revisions.spec.ts`), at both viewports, shall, with a fresh account created for the test (`createFreshAccount`, choosing Agent at first sign-in), so no other spec's draft or review limit can get in its way:
  - as the fresh Agent, create an article with a unique title and submit it; as `moderator`, approve it (v1 live); as the Agent, change Cause and Resolution and submit; as `moderator`, approve it (v2 live)
  - as the Agent, open v2's revision page, see no "Restore as draft" (it's live), choose "Compare versions" and see `/kb/:number/compare?from=1&to=2` with "2 fields changed: Cause, Resolution.", v1's Cause as removed and v2's as added, and "Unchanged:" naming the other six; run axe on the page in both themes
  - open v1's revision page, choose "Restore as draft", land on `/kb/:number/edit` with v1's Cause and Resolution in the form and "Draft" in Publishing; run axe on v1's revision page with the button showing, in both themes
  - type in Title, press "Save Draft", open v1's page again, choose "Restore as draft", see the question, choose "Cancel" and see focus back on the button, then choose it again and "Replace my draft", and see v1's Title in the editor
  - check that the live article (`/kb/:number`) still shows v2's Cause

- **AC-001-55** (modified): the revision page also shows "Compare versions" and, for editors on a published revision that isn't live, "Restore as draft" (AC-001-65).
- **AC-001-56** (modified): the loading, error, not-found, sign-in and permission states also cover the compare page (AC-001-67), which, like the revision page, lets an Admin read without an editor role.

### Security (CHG-042)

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

### Tests (CHG-042)

| AC | Tests |
|---|---|
| AC-001-63 | `kb-diff.test.ts`: `AC-001-63 splits paragraphs as the article page does`, `AC-001-63 keeps common paragraphs and lists removed before added`, `AC-001-63 equal and empty texts`, `AC-001-63 above the cell limit it falls back to removed then added`, `AC-001-63 compareRevisions compares the 8 fields in the editor's order, category by slug, null note as empty`, `AC-001-63 compareRevisions reports a deleted side and no fields` |
| AC-001-64 | `KbComparePage.test.tsx`: `AC-001-64 shows the breadcrumb, selects, caption, summary and each changed field`, `AC-001-64 removed and added paragraphs use del and ins with signs and hidden words`, `AC-001-64 Compare goes to the chosen from and to`, `AC-001-64 a deleted side shows the deleted line and no fields`, `AC-001-64 renders revision text as text, not markup`, `AC-001-64 has no axe violations, in both themes (desktop true/false)`, `AC-001-64 the removed sign has no dead no-underline class and keeps the hidden word` |
| AC-001-65 | `KbRevisionPage.test.tsx`: `AC-001-65 Compare versions links from the base revision`, `AC-001-65 Restore as draft shows only to editors on a published revision that isn't live or deleted` |
| AC-001-66 | `KbRevisionPage.test.tsx`: `AC-001-66 with no draft, restore saves one with lockVersion null and opens the editor`, `AC-001-66 with a draft, restore asks first and Cancel sends nothing`, `AC-001-66 Replace my draft sends the draft's lockVersion`, `AC-001-66 a draft_changed answer changes nothing and says so`, `AC-001-66 a 400, a 401 and a network error each show their alert`, `AC-001-66 restore never submits`, `AC-001-66 has no axe violations with the button and with the question, in both themes` |
| AC-001-67 | `KbComparePage.test.tsx`: `AC-001-67 loading, error with Retry`, `AC-001-67 an invisible revision on either side shows Revision not found and nothing of the other`, `AC-001-67 malformed from or to shows Revision not found without echoing it`, `AC-001-67 signed out or without a role, the page calls nothing`, `AC-001-67 an Admin reads it`, `AC-001-67 a new from or to aborts the requests in flight`, `AC-001-67 leading zeros in from or to are replaced by the canonical URL`, `AC-001-67 from or to that isn't 1 to 9 digits shows Revision not found and calls nothing` |
| AC-001-68 | `e2e/kb-revisions.spec.ts`: `AC-001-68 compare two revisions and restore one as a draft` (with axe on the compare page and the revision page in both themes) |
| AC-001-55 | the existing `KbRevisionPage` tests in `KbEditorPage.test.tsx`, unchanged; `KbRevisionPage.test.tsx`: `AC-001-65 Compare versions links from the base revision`, `AC-001-55 a revision number with leading zeros is replaced by the canonical URL`, `AC-001-55 a :rev that isn't 1 to 9 digits shows Revision not found, calls nothing and doesn't echo it` |
| AC-001-56 | the existing AC-001-56 tests; `KbComparePage.test.tsx`: `AC-001-67 loading, error with Retry`, `AC-001-67 signed out or without a role, the page calls nothing` |

**Implementation (CHG-042):** `apps/web/src/lib/kb-diff.ts` holds `splitParagraphs` (CRLF and CR to LF, split on blank-line runs, trimmed, empties dropped), `diffParagraphs` (strips common ends, then a `Uint32Array` LCS table over the rest, buffering each changed run so removed paragraphs come before added ones; above `DIFF_CELL_LIMIT` cells it returns removed then added), `COMPARE_FIELDS` and `compareRevisions` (category by slug, shown by name; `deleted` is `from`, `to` or `both`). `pages/KbComparePage.tsx` is the `/kb/:number/compare` route (in `App.tsx`, nav `/kb`): it checks `KB` plus 7 digits and 1 to 9 digit `from` and `to` before any request, then fetches both revisions and the first history page in one `Promise.all` under one `AbortController` keyed on `number`, `from`, `to` and Retry. The selects hold local state and Compare navigates. `del` sits on `danger-subtle` and `ins` on `success-subtle` (existing tokens, so no new `destructive-subtle` token was needed), each with an `aria-hidden` sign and an `sr-only` word. `pages/KbRevisionPage.tsx` adds the Compare versions link and `RestoreAsDraft` (`fetchEditor`, then `saveDraft` with `null` or the existing draft's `lockVersion`, then navigate to the editor with `announce`); the question is an in-place block whose paragraph takes focus, and Cancel returns focus to the button through an effect. `revisionFields` and `RESTORE_MESSAGES` are in `lib/kb-editor-api.ts`.

## Full-text search on the list (CHG-043)

Change: `changes/archive/CHG-043-kb-full-text-search/`. Still `trust-boundary: true`: `GET /api/kb/articles` takes free text from anyone, signed in or not. The route, its parameters, its response and its errors are unchanged; only the query behind `q` changes.

**Which articles match (Q459)**
- **AC-001-69**: When `GET /api/kb/articles` has a `q` that is non-empty after trimming, the API shall return the published articles (combined with `category` when given, AC-001-4) that match `q` in either of two ways, plus the article AC-001-82 finds by its number *(Modified by CHG-081)*:
  - **full text:** `q` is turned into terms by `match_terms` (AC-001-60: lowercased, split on every character that isn't a Unicode letter or digit, terms of 3 or more scalars, no repeats, the first 12), and the terms, joined by single spaces, are passed as one bound parameter to `websearch_to_tsquery('english', …)`, so an article matches when it contains **every** term after English stemming and stop words. The document is the article's `title` (weight A), `summary` (B), `symptoms` (C), and `applies_to`, `cause`, `resolution` and `note` (D, a `null` note counting as empty).
  - **substring:** the title or summary contains the trimmed `q`, ignoring case, with `%`, `_` and `\` matched literally (AC-001-3's rule).

  When `q` gives no terms (every word is shorter than 3 scalars, or `q` has no letters or digits), or the terms are all stop words, only the substring rule applies. Only `kb_article`'s live content of published articles can match (AC-001-46): an unpublished article, a draft, and a `pending`, `held` or `rejected` revision never do. A search doesn't count as a view, and `q` is never logged. The full-text document is read from the stored `search_doc` (AC-001-76); what matches is unchanged. *(Modified by CHG-069.)*

**The order of results (Q460)**
- **AC-001-70**: When `q` is present, the API shall order the matching articles by: the article found by its number first (AC-001-83); then full-text matches, by `ts_rank` of the document against the query, descending; then articles that match only by substring; within each, `views` descending, then id. Without `q` the order stays `views` descending, then id (AC-001-1). *(Modified by CHG-081.)*

**The suite (Q461)**
- **AC-001-71** (E2E): The Playwright suite (`e2e/kb.spec.ts`), at both viewports, shall search `/kb` for "caffeine", a word in `KB0000001`'s Cause and in no title or summary, and see `KB0000001` under "for “caffeine”"; then load `/kb?q=coffee%20human` directly and see `KB0000001` in the results (ranking is checked in the API tests, since other specs add articles).

### Security (CHG-043)

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | `q` changes the query: tsquery operators, SQL, quotes, or a tsquery parse error that turns into a `500` | The full-text side uses only `match_terms`' letters-and-digits terms, bound as one parameter and parsed by `websearch_to_tsquery`, which never raises a syntax error; a query with no lexemes becomes `NULL`, so `@@` never sees an empty query; the substring side keeps `like_contains`' escaping and its own bound parameter; user text never enters SQL text | `ac_001_69_operator_and_quote_characters_in_q_are_ignored`; `ac_001_19_contract_search` |
| Information disclosure | A search reveals an unpublished article, or the text of a draft or of a `pending`, `held` or `rejected` revision | The query reads only `kb_article` rows with `published`; revisions and drafts live in `kb_revision` | `ac_001_69_search_reads_only_published_live_content` |
| Information disclosure | Search text ends up in the logs | No new log line; a failure logs only the repository error, which doesn't carry bound values, and the error body never echoes `q` | `ac_001_69_search_text_is_never_logged` |
| Denial of service | Long or many searches make the query expensive | `q` capped at 100 characters (AC-001-38); at most 12 terms; one query per request; the 10 s request timeout (CHG-005); indexed since CHG-069 (AC-001-76 to AC-001-78), so a search reads only the index entries that match | `ac_001_69_uses_at_most_12_terms`; `ac_001_38_q_over_100_characters_is_400_with_error_body` |

Accepted: a visitor can learn whether a word appears anywhere in a published article's body, which they could already learn by opening it.

### Tests (CHG-043)

All API tests are in `apps/api/src/kb.rs`, in the `postgres` module unless noted.

| AC | Tests |
|---|---|
| AC-001-69 | `ac_001_69_q_matches_words_in_the_body_sections`, `ac_001_69_stemming_and_word_order`, `ac_001_69_every_term_must_match`, `ac_001_69_substring_still_matches`, `ac_001_69_short_or_stop_words_fall_back_to_substring`, `ac_001_69_combines_with_category`, `ac_001_69_operator_and_quote_characters_in_q_are_ignored`, `ac_001_69_uses_at_most_12_terms`, `ac_001_69_search_reads_only_published_live_content`, `ac_001_69_a_search_is_not_a_view`, `ac_001_69_search_text_is_never_logged`, `ac_001_69_in_memory_search_matches_word_prefixes` (`in_memory`) |
| AC-001-70 | `ac_001_70_title_outranks_summary_outranks_body`, `ac_001_70_full_text_matches_come_before_substring_only_matches`, `ac_001_70_ties_order_by_views_then_id`, `ac_001_70_without_q_the_order_is_unchanged` |
| AC-001-71 | `e2e/kb.spec.ts`: `AC-001-71 a word from an article's body finds it on /kb` |
| AC-001-1 | the existing `ac_001_1_lists_published_articles_by_views_desc` and `ac_001_1_seed_is_ordered_by_views_desc`; `ac_001_70_without_q_the_order_is_unchanged`; `ac_001_1_without_terms_the_list_skips_full_text_and_keeps_the_order` (#109) |
| AC-001-3 | the existing `ac_001_3_q_matches_title_or_summary_case_and_whitespace_insensitive` (its expected lists needed no change); the AC-001-69 tests |
| AC-001-19 | `ac_001_19_contract_search` (in memory and Postgres): adds "coffee human" (both repositories find `KB0000001` and `KB0000014`, in either order), "COFFEE office" (every word must match) and "door badge" with and without its category |

**Implementation (CHG-043):** in `apps/api/src/kb.rs`, `PgKbRepository::articles` is one statement: a `websearch_to_tsquery('english', $3)` CTE (`NULL` when there are no terms, and `NULL` again when `numnode` is 0, so a query of stop words falls back to substring), a `LATERAL` document of `setweight(to_tsvector(...))` for title (A), summary (B), symptoms (C) and `concat_ws(' ', applies_to, cause, resolution, note)` (D), a `full_text` flag (`coalesce(doc @@ query, false)`), `WHERE published AND category AND (full_text OR title ILIKE OR summary ILIKE)`, and `ORDER BY full_text DESC, ts_rank (full-text rows only) DESC, views DESC, id`. Without `q` every bound value is `NULL` and the order is views, then id, as before. `InMemoryKbRepository::articles` ranks a row by `2 × title hits + summary hits` when every term starts a title or summary word, and puts substring-only rows after. Two title hits (such as `KB0000001` and `KB0000014` for "coffee human") are ordered by Postgres's `ts_rank`, which the tests don't pin. No index, no migration, no web change.

## This fixed it on Submit a Ticket (CHG-045)

Change: `changes/archive/CHG-045-kb-match-this-fixed-it/`. Still `trust-boundary: true`: Submit a Ticket becomes a second caller of the public feedback write, `POST /api/kb/articles/:number/feedback`, and the vote must carry nothing from the bot's draft. No route, read rule, table or storage key is added.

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

Left out (Q474): a "This didn't help" button on matches; a separate deflection count, table or report; helpful counts in the matches; "This fixed it" on Suggested fixes, in chat (added by CHG-073, SPEC-010 AC-010-57 to AC-010-60) or on the article page; a "Close without filing" action that names no article; keeping the draft across a reload or sign-in; deduplicating votes on the server.

### Security (CHG-045)

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Information disclosure | The unsubmitted draft leaves the browser with the vote | The request is `sendFeedback(number, true)`: the path holds only the article number and the body is exactly `{ "helpful": true }`; no form field is read (AC-001-73) | `KbMatches.test.tsx`: `AC-001-73 sends only helpful true for the article, nothing from the form`; `NewTicketPage.test.tsx`: `AC-001-74 the panel replaces the form and keeps every field` (checks the body); `e2e/kb-matches.spec.ts`: `AC-001-75 This fixed it on Submit a Ticket` |
| Tampering | A bot inflates an article's yes count by pressing on many drafts | The shared device memory sends at most one vote per article per device (AC-001-73, AC-001-28); beyond that the server doesn't deduplicate, as accepted in Q182 | `KbMatches.test.tsx`: `AC-001-73 sends nothing when this device already answered`; `KbArticlePage.test.tsx`: `AC-001-28 an answer stored by This fixed it shows the thank-you line`; `e2e/kb-matches.spec.ts`: `AC-001-75 This fixed it on Submit a Ticket` |
| Tampering | A press submits the ticket, or a press and a submit race | The button is `type="button"`; while sending, every "This fixed it" button is disabled; the panel replaces the Submit button (AC-001-72, AC-001-74) | `KbMatches.test.tsx`: `AC-001-72 the button doesn't submit the form`, `AC-001-72 one press at a time`; `NewTicketPage.test.tsx`: `AC-001-74 the panel replaces the form and keeps every field` |
| Tampering | An article title injects markup into the panel | The title is React text, never HTML (AC-001-74) | `NewTicketPage.test.tsx`: `AC-001-74 renders the title as text` |

Spoofing, repudiation, denial of service and elevation of privilege: unchanged. The feedback route reads no identity, keeps its `415` preflight guard and 1 KiB limit (AC-001-31, AC-001-32), and each press sends at most one request. Accepted: the count is still submissions, not people (Q182).

### Tests (CHG-045)

| AC | Tests |
|---|---|
| AC-001-72 | `pages/ticket/KbMatches.test.tsx`: `AC-001-72 each match has This fixed it naming the article`, `AC-001-72 the button doesn't submit the form`, `AC-001-72 one press at a time`, `AC-001-72 has no axe violations with the buttons and the alert, in both themes` (desktop true and false) |
| AC-001-73 | `pages/ticket/KbMatches.test.tsx`: `AC-001-73 sends only helpful true for the article, nothing from the form`, `AC-001-73 stores yes on 204`, `AC-001-73 sends nothing when this device already answered` (yes, no), `AC-001-73 a failure shows the alert and keeps the form` (500, 415, network error), `AC-001-73 unavailable storage counts as no answer`; `lib/kb-feedback.test.ts`: `AC-001-73 readAnswer and rememberAnswer use hhd.kb.feedback.<number>`, `AC-001-73 storage that throws counts as no answer and is skipped silently` |
| AC-001-74 | `pages/NewTicketPage.test.tsx`: `AC-001-74 the panel replaces the form and keeps every field`, `AC-001-74 the heading is focused`, `AC-001-74 the counting line shows only when this press voted`, `AC-001-74 File a ticket anyway restores the form and focuses Summary`, `AC-001-74 renders the title as text`, `AC-001-74 has no axe violations` (both themes, desktop true and false) |
| AC-001-75 | `e2e/kb-matches.spec.ts`: `AC-001-75 This fixed it on Submit a Ticket` (with axe in both themes) |
| AC-001-61 | the existing `AC-001-61 *` tests in `KbMatches.test.tsx` and `NewTicketPage.test.tsx`, unchanged; the AC-001-72 and AC-001-74 tests |
| AC-001-28 | `pages/KbArticlePage.test.tsx`: `AC-001-28 an answer stored by This fixed it shows the thank-you line`; the existing AC-001-28 tests, unchanged |

**Implementation (CHG-045):** `apps/web/src/lib/kb-feedback.ts` holds `feedbackKey`, `readAnswer` and `rememberAnswer`, moved unchanged out of `KbArticlePage.tsx`, which now imports them. `KbMatches` takes an optional `onFixed(article, voted)`; with it, each match gets the button, a press is guarded by a ref (one at a time), checks `readAnswer`, calls `sendFeedback(number, true)` only when there's no answer, stores `yes` on success and shows the per-article alert on failure. `NewTicketPage`'s `TicketFormView` keeps `{ article, voted }` in state, renders `NoTicketNeeded` before the form and sets `hidden` on the form, so the form (and `KbMatches`' cached answers) stay mounted; "File a ticket anyway" clears the state and focuses Summary. The button's name is "This fixed it" plus a visually hidden ": <title>"; because that span is absolutely positioned, Chrome and jsdom put a space before the colon in the computed name, so the tests match `This fixed it ?: <title>`. No API, migration or route change.

## The full-text index (CHG-069)

Change: `changes/archive/CHG-069-kb-full-text-index/`. Still `trust-boundary: true`: `GET /api/kb/articles?q=` and `POST /api/kb/matches` take free text from anyone, signed in or not, and `GET /api/chat` runs the match lookup on every load. This change adds no route, parameter, response field, input or outside call. It stores the two full-text documents, indexes them, and rewrites the two full-text statements to read them, with the same results in the same order (Q618).

**The stored documents and their indexes (Q618)**
- **AC-001-76**: A migration (`20261227000001_kb_full_text_index.sql`), safe to replay (AC-001-18), shall add to `kb_article`:
  - `match_doc tsvector GENERATED ALWAYS AS (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', summary), 'B') || setweight(to_tsvector('english', symptoms), 'C')) STORED`: AC-001-60's document
  - `search_doc tsvector GENERATED ALWAYS AS (…the same three… || setweight(to_tsvector('english', applies_to || ' ' || cause || ' ' || resolution || ' ' || coalesce(note, '')), 'D')) STORED`: AC-001-69's document. `concat_ws` can't be used (it's `STABLE`); the `||` form gives the same `tsvector` on every row, because `to_tsvector` ignores the extra space a `NULL` note leaves.
  - `kb_article_match_doc`, a `GIN` index on `match_doc`, and `kb_article_search_doc`, a `GIN` index on `search_doc`, both `WHERE published`
  - `CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public`, and `kb_article_title_summary_trgm`, one `GIN` index on `(title public.gin_trgm_ops, summary public.gin_trgm_ops) WHERE published`, so the substring test can use an index too. The extension lives in `public` and the operator class is schema-qualified, so the per-test schemas (which `DROP SCHEMA … CASCADE` after each test) neither create nor drop it; sqlx's migration lock already runs migrations one at a time per database.

  On every row, `match_doc` and `search_doc` equal the documents the pre-CHG-069 statements built. Every insert or update of a text column keeps them current (the editor's create, approval and restore, and the seed); the migration and `kb_article`'s other columns, constraints and indexes are otherwise unchanged.

**The statements (Q618)**
- **AC-001-77**: The API shall read the stored documents and never build one per request:
  - `matching_articles` (used by `POST /api/kb/matches` and `GET /api/chat`): `WHERE a.published AND a.match_doc @@ q.query ORDER BY ts_rank(a.match_doc, q.query) DESC, a.views DESC, a.id LIMIT $2`, as a `MATCH_SQL` constant, with the terms still joined by " or " and bound as one parameter
  - `SEARCH_SQL` (`GET /api/kb/articles` with full-text terms): the full-text test is a plain arm of one `OR` with the two `ILIKE` tests, `(a.search_doc @@ q.query OR a.title ILIKE $2 ESCAPE '\' OR a.summary ILIKE $2 ESCAPE '\')`, with no `coalesce` around it and no `$2::text IS NULL OR` before it (`SEARCH_SQL` runs only when `q` gives terms, so `$2` is always bound); the order is AC-001-70's, read from `search_doc`: `ORDER BY m.full_text DESC, CASE WHEN m.full_text THEN ts_rank(a.search_doc, q.query) ELSE 0 END DESC, a.views DESC, a.id`, where `m.full_text` is `coalesce(a.search_doc @@ q.query, false)` (the `coalesce` stays in the sort key, where it keeps a stop-words-only query's `NULL` sorting as `false`; only the `WHERE` drops it)
  - neither statement nor its plan contains `to_tsvector`

  Results and their order are exactly those of the pre-CHG-069 statements for every input (AC-001-60, AC-001-69, AC-001-70 unchanged). `LIST_SQL` is unchanged.

**The plans (Q619)**
- **AC-001-78**: With 2,000 synthetic published articles (and 200 unpublished) in a test's own schema, after `VACUUM ANALYZE`, the plan of each statement the code runs shall use the indexes, both as a custom plan (`EXPLAIN (FORMAT JSON)` of the constant with bound values) and as a generic plan (`EXPLAIN (GENERIC_PLAN, FORMAT JSON)` of the constant with its `$n` placeholders unbound, sent with `sqlx::raw_sql`), the plan a prepared statement can switch to after five runs:
  - `MATCH_SQL`, for a terms string from `match_terms` of a coffee summary: a `Bitmap Index Scan` on `kb_article_match_doc`
  - `SEARCH_SQL`, for "coffee human": a `BitmapOr` of `kb_article_search_doc` and `kb_article_title_summary_trgm`
  - `NUMBER_SQL`, for a published synthetic article's id: an `Index Scan` on `kb_article_pkey` *(Modified by CHG-081)*
  - none of the three has a `Seq Scan` on `kb_article`, and none of the three plans' text contains `to_tsvector` *(Modified by CHG-081)*

  *Built note:* the approved text said "after `ANALYZE`". Right after a bulk insert, a `GIN` index's new entries wait in its pending list until a `VACUUM`, and the planner prices the index too high to use it; `VACUUM ANALYZE` (what autovacuum does on a live table) flushes them. The plans are otherwise as approved.

### Design (CHG-069)
- **Stored generated columns, not expression indexes (Q618).** An expression index would repeat the whole weighted expression in the index and in each statement, and `ts_rank` would still rebuild the document for every matching row. A stored column is written once per edit and read by both the filter and the rank. Postgres recomputes a stored generated column only when a column it reads changes, so the view count and feedback updates stay as cheap as they were.
- **Two documents, two columns.** Matches use title, summary and symptoms (AC-001-60); search adds the four D sections (AC-001-69). One document for both would change which articles match and how they rank.
- **Partial indexes, `WHERE published`.** Every statement already filters on `published`; drafts and unpublished articles stay out of the indexes.
- **The trigram index.** Postgres can combine indexes for an `OR` only if every arm has one, so without it the substring arms would force a scan of every published row. `SEARCH_SQL`'s pattern always has at least 3 characters (it runs only when `q` gives a term of 3 or more), so the trigram index always has trigrams to use.
- **The `OR` rewrite.** In a `WHERE` clause `NULL` and `false` both exclude a row, so dropping `coalesce(…, false)` there changes nothing, and a plain operator is what an index matches. `$2::text IS NULL OR …` is gone because it's never true in `SEARCH_SQL` and it blocks the `BitmapOr` in a generic plan.

### Security (CHG-069)
| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Denial of service | Anonymous `POST /api/kb/matches`, `GET /api/kb/articles?q=` and every `GET /api/chat` each built the document of every published article, so their cost grew with the KB (CHG-039's and PR #221's accepted Lows) | Stored documents and partial `GIN` indexes; each statement reads only the index entries that match (AC-001-76 to AC-001-78). The existing bounds stay: 120-scalar text and 12 terms (AC-001-60), 100-character `q` (AC-001-38), `LIMIT 3`, the 10 s request timeout | `ac_001_78_match_plan_uses_the_match_index`, `ac_001_78_search_plan_uses_the_search_and_trigram_indexes` (custom and generic); `ac_001_77_no_statement_builds_a_document` |
| Information disclosure | An index or plan change lets an unpublished article, a draft or a revision's text match | The statements keep `a.published`; the indexes are `WHERE published`; revisions stay in `kb_revision`; the generated columns derive only from `kb_article`'s live text | the existing `ac_001_60_matches_only_published_articles`, `ac_001_69_search_reads_only_published_live_content` and `chat/tests/kb_matches.rs`, unchanged and passing; `ac_001_76_documents_follow_approval_and_restore` |
| Tampering | A stale stored document: an approved edit isn't searchable, or removed text still matches | `GENERATED ALWAYS … STORED`: Postgres recomputes on every write to the text columns, and no code can write the columns | `ac_001_76_documents_follow_approval_and_restore`; `ac_001_76_documents_equal_todays_expressions` (also checks a direct write is refused) |
| Tampering | The rewritten statements match or order differently | The pre-CHG-069 statements are kept in the test module as oracles, and every input in a fixed set returns the same rows in the same order | `ac_001_77_indexed_statements_return_what_the_old_ones_did` |
| Elevation of privilege | The new extension widens what a database role can do | `pg_trgm` is a trusted extension that adds only functions, operators and operator classes; it grants nothing. The checker role still can't read `kb_article` | the existing `ac_005_1_checker_role_can_only_insert_check_results`, unchanged and passing |
| Spoofing, Repudiation | None: no identity, action or log line changes | No change | None needed |

### Tests (CHG-069)
| AC | Tests |
|---|---|
| AC-001-76 | `kb.rs`: `ac_001_76_documents_equal_todays_expressions`, `ac_001_76_the_migration_replays_cleanly`, `ac_001_76_documents_follow_approval_and_restore`, `ac_001_76_indexes_are_partial_on_published` |
| AC-001-77 | `kb.rs`: `ac_001_77_indexed_statements_return_what_the_old_ones_did`, `ac_001_77_no_statement_builds_a_document`; the existing `ac_001_60_*` and `ac_001_69_*` tests, unchanged and passing |
| AC-001-78 | `kb.rs`: `ac_001_78_match_plan_uses_the_match_index`, `ac_001_78_search_plan_uses_the_search_and_trigram_indexes` (each checks the custom and the generic plan) |
| AC-001-60 | the existing `ac_001_60_*` tests and `chat/tests/kb_matches.rs`, unchanged and passing |
| AC-001-69 | the existing `ac_001_69_*` and `ac_001_70_*` tests, unchanged and passing; `ac_001_1_without_terms_the_list_skips_full_text_and_keeps_the_order`, binding `like_contains("")` for its no-`q` cases |

**Implementation (CHG-069):** migration `apps/api/migrations/20261227000001_kb_full_text_index.sql` (the two stored `tsvector` columns, `kb_article_match_doc`, `kb_article_search_doc`, `pg_trgm` in `public` and `kb_article_title_summary_trgm`). In `apps/api/src/kb.rs`, `MATCH_SQL` (used by `PgKbRepository::matching_articles`) and `SEARCH_SQL` read `match_doc` and `search_doc`; `LIST_SQL`, `match_terms`, `like_contains` and `InMemoryKbRepository` are unchanged. The tests keep the pre-CHG-069 statements as `OLD_MATCH_SQL` and `OLD_SEARCH_SQL`, and `synthetic_kb` builds the 2,000 published and 200 unpublished articles (about 1,300 characters each) in one `generate_series` insert from the seed's words and `md5` tokens. No route, response, web or E2E change.

## Copy Link on the article page (CHG-080)

Change: `changes/archive/CHG-080-kb-copy-link/`. Still `trust-boundary: true` (Q690): no route, parameter, field, request kind or stored value is added. A press writes one link the page builds itself to the clipboard.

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

**Modified:** AC-001-26 (the title row also shows "Copy Link", AC-001-79). Everything else the page shows is unchanged.

### Design (CHG-080)
- **What's copied (Q689).** The article's canonical link and nothing else: the origin is the page's own, so the link is right on any host and needs no change when the domain moves; the number is the loaded article's. No `#section`, no title.
- **Where it sits (Q689).** In the title row, before "Edit Article", secondary style, Title Case, a link icon.
- **Saying what happened (Q690).** A status line that stays (no timer), not a changed button label. Emptying it at the start of each press makes a repeat press announce again and clears an earlier failure.
- **When the clipboard says no (Q690).** The alert shows the link so the reader can select it. No `document.execCommand('copy')` fallback, no new dependency, nothing stored or sent.

### Security (CHG-080)
| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | A crafted link (a `?q=`, a `#fragment` or another path) makes the reader copy and pass on text the attacker chose | The copied text is `window.location.origin + '/kb/' + number`, where `number` is the loaded article's, checked against the page's `NUMBER` pattern before it loads anything; the query and fragment are never read | `KbArticlePage.test.tsx`: `AC-001-79 a press copies only the article's link`; `e2e/kb-copy-link.spec.ts`: `AC-001-81 Copy Link copies the article's link` |
| Information disclosure | The copy carries something private: the reader's session, a ticket or a draft | The link names only the public article; no cookie, token, query or other page state is in it, and nothing is sent anywhere | `KbArticlePage.test.tsx`: `AC-001-79 a press copies only the article's link`, `AC-001-79 a press sends no request` |
| Spoofing | The page writes to the clipboard without the reader asking | Only a press of the button writes; nothing writes on load, focus or hover | `KbArticlePage.test.tsx`: `AC-001-79 nothing is copied until the button is pressed` |
| Repudiation, Denial of service, Elevation of privilege | None: no request, record, role or limit changes | No change | None needed |

### Tests (CHG-080)
| AC | Tests |
|---|---|
| AC-001-79 | `KbArticlePage.test.tsx`: `AC-001-79 Copy Link shows on a loaded article for every reader`, `AC-001-79 Copy Link shows before Edit Article for an editor`, `AC-001-79 no button while loading, not found or failed`, `AC-001-79 nothing is copied until the button is pressed`, `AC-001-79 a press copies only the article's link`, `AC-001-79 a press sends no request`; `e2e/kb-copy-link.spec.ts`: `AC-001-81 Copy Link copies the article's link` |
| AC-001-80 | `KbArticlePage.test.tsx`: `AC-001-80 a copy says Link copied and keeps focus`, `AC-001-80 a repeat press announces again`, `AC-001-80 a refused copy shows the link`, `AC-001-80 no clipboard shows the link`, `AC-001-80 a new article starts with no line`, `AC-001-80 has no axe violations in the %s theme with the line and the alert`; `e2e/kb-copy-link.spec.ts`: `AC-001-81 a refused copy shows the link` |
| AC-001-81 | `e2e/kb-copy-link.spec.ts`: `AC-001-81 Copy Link copies the article's link`, `AC-001-81 a refused copy shows the link` |
| AC-001-26 | the AC-001-79 tests; the existing `AC-001-26` tests, unchanged and passing |

**Implementation (CHG-080):** `apps/web/src/pages/KbArticlePage.tsx`: `useCopyLink(number)`, `CopyLinkButton` and `CopyLinkResult` (the `role="status"` region, `data-testid="kb-copy-status"`, and the failure `role="alert"` with the link in `text-mono break-all`). The title row's buttons sit in their own `flex flex-wrap gap-2` group. No route, API, migration or stored value.

**Left out (Q692):** "Copy Link" on Ticket Detail, Bot Profile, revisions or the compare page; in the search palette or the chat's Knowledge Base card; copying the number, the title or a Markdown link; a link to a section; a share sheet or links to other sites; a short link or QR code; counting copies; a toast or a changing button label; a `document.execCommand('copy')` fallback. Each is its own change.

## Finding an article by its number (CHG-081)

Change: `changes/archive/CHG-081-kb-search-by-number/`. Still `trust-boundary: true`: `GET /api/kb/articles` takes free text from anyone, signed in or not. No route, parameter, response field, migration or stored value is added (Q695); a `q` that is a whole article number also runs one bound primary-key lookup of published articles.

**The match (Q694)**
- **AC-001-82**: When `GET /api/kb/articles` has a `q` that, after trimming, is a whole article number in any letter case (`KB` and exactly 7 ASCII digits, such as `KB0000001`, `kb0000001` or `Kb0000001`), the API shall also look up the article with that number and return it when it's published (and in the requested category when `category` is given, AC-001-4). The case is folded to upper and the text is parsed by `parse_number` (AC-001-31) before any query; the lookup binds the parsed id. A `q` with anything else in it (another word, a space, hyphen or `#` inside the number, 6 or 8 digits, non-ASCII digits) gets no lookup. A number with no published article in scope (missing, unpublished, or in another category) adds nothing, so the answer is the same as for any other search and doesn't tell an unpublished article from a missing one. The full-text and substring rules (AC-001-69) still apply to the same `q`. The lookup adds no view (AC-001-23), and `q` is never logged.

**The order (Q694)**
- **AC-001-83**: When AC-001-82 finds an article, it shall come first in the results, followed by the other matches in AC-001-70's order, without that article a second time (it can also match by full text, when its own text names its number).

**The suite (Q696)**
- **AC-001-84** (E2E): The Playwright suite (`e2e/kb-search-by-number.spec.ts`), in the `mobile` and `desktop` projects, signed out, shall:
  - on `/kb`, type "KB0000001" in "Search the Knowledge Base" and press "Search"; under "for “KB0000001”", see that the first result links to `/kb/KB0000001`
  - load `/kb?q=kb0000001` directly and see that the first result links to `/kb/KB0000001`
  - open the search palette (Control+K at desktop, "Search the help desk" at mobile), type "KB0000001", see that the first option in the "Knowledge Base" group is `KB0000001`'s ("Human will not boot before coffee"), choose it and land on `/kb/KB0000001`

  Only the first place is checked: other specs add and edit articles, and the rest of the order is checked in the API tests.

**Modified (CHG-081):** AC-001-3 (a whole number also matches), AC-001-19 (the contract's search case checks numbers), AC-001-69 (plus the article found by its number), AC-001-70 (that article first) and AC-001-78 (a third bullet for `NUMBER_SQL`, and the last bullet covers all three statements).

### Design (CHG-081)
- **Which `q` counts as a number (Q694).** The whole trimmed `q` and nothing else, in any letter case (`number_in_query`: ASCII uppercase, then `parse_number`). A number is copied whole from a chat reply, an article or the caption, so a whole match is what a reader means; a phone keyboard may capitalize only the first letter.
- **First, and the citing articles still listed (Q694).** The reader asked for that article, so it leads. The articles that name it stay below it in their usual order, and the article is listed once.
- **A separate lookup, not a change to `SEARCH_SQL` (Q695).** `NUMBER_SQL` reads one row by primary key, with the parsed id and the category bound, and returns the same row shape. `SEARCH_SQL` and `LIST_SQL` are unchanged byte for byte, so AC-001-77's oracle and AC-001-78's existing plans hold. `articles` puts the row first and drops its id from the search's rows (`number_first`); `InMemoryKbRepository::articles` applies the same rule.
- **Not a view.** The lookup is a `SELECT` and never calls `view_article`.
- **No web change.** `/kb`, Home's hero search (which lands on `/kb?q=`) and the palette's "Knowledge Base" group show the API's order, so all three gain the match. The result count under "for “…”" includes the article.

### Security (CHG-081)
| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | `q` steers the new lookup: SQL, a different column, or a crafted number | Only a whole `q` that `parse_number` accepts after ASCII uppercasing reaches it, as an integer bound to `$1`; anything else gets no lookup. User text never enters SQL text | `ac_001_82_only_a_whole_number_matches`, `ac_001_82_not_a_whole_number_gets_no_lookup` |
| Information disclosure | A number search reveals an unpublished article, or that one exists | `NUMBER_SQL` has `a.published`; an unpublished, missing or out-of-category number adds nothing | `ac_001_82_unpublished_or_missing_numbers_add_nothing`, `ac_001_82_combines_with_category` |
| Information disclosure | Search text ends up in the logs | No new log line; a failure logs only the repository error, and the error body never echoes `q` | `ac_001_69_search_text_is_never_logged`, extended with a number `q` |
| Tampering | Number searches inflate an article's view count | The lookup is a `SELECT`; it never calls `view_article` | `ac_001_82_a_number_search_is_not_a_view` |
| Denial of service | Number searches cost more | One extra primary-key read, only for a number `q`; the 100-character cap (AC-001-38) and the 10 s request timeout stand; the plan is checked | `ac_001_78_number_plan_uses_the_primary_key` (custom and generic) |
| Spoofing, Repudiation, Elevation of privilege | None: no identity, role, action or record changes | No change | None needed |

Accepted: anyone can learn a published article's title from its number, as they can by opening `/kb/<number>`.

### Tests (CHG-081)
| AC | Tests |
|---|---|
| AC-001-82 | `kb.rs`: `ac_001_82_only_a_whole_number_matches` (unit, `number_in_query`), `ac_001_82_a_number_finds_its_article_first`, `ac_001_82_any_case_and_surrounding_whitespace`, `ac_001_82_not_a_whole_number_gets_no_lookup`, `ac_001_82_combines_with_category`, `ac_001_82_unpublished_or_missing_numbers_add_nothing`, `ac_001_82_a_number_search_is_not_a_view` (`postgres`), `ac_001_82_in_memory_finds_by_number` (`in_memory`); `e2e/kb-search-by-number.spec.ts` |
| AC-001-83 | `kb.rs`: `ac_001_82_a_number_finds_its_article_first`, `ac_001_83_the_article_is_never_listed_twice` |
| AC-001-84 | `e2e/kb-search-by-number.spec.ts`: `AC-001-84 a number finds its article on /kb`, `AC-001-84 a number finds its article in the search palette` |
| AC-001-3, AC-001-69, AC-001-70 | the AC-001-82 and AC-001-83 tests; the existing `ac_001_3_*`, `ac_001_69_*` and `ac_001_70_*` tests, unchanged and passing |
| AC-001-19 | `ac_001_19_contract_search` (in memory and Postgres), with the number cases |
| AC-001-78 | `ac_001_78_number_plan_uses_the_primary_key` (custom and generic); the existing `ac_001_78_*` tests, unchanged and passing |

*Built note:* the approved test plan named `ac_001_82_only_a_whole_number_matches` for both the parse rule and the "today's answer" check; the build splits them into the unit test of `number_in_query` and `ac_001_82_not_a_whole_number_gets_no_lookup` (Postgres, comparing with `SEARCH_SQL` alone).

**Implementation (CHG-081):** in `apps/api/src/kb.rs`, `number_in_query` (trim, ASCII uppercase, `parse_number`), `number_first` (the found article first, then the rest without it), the `NUMBER_SQL` constant run by `PgKbRepository::articles` for a number `q`, and the same rule in `InMemoryKbRepository::articles`. `SEARCH_SQL`, `LIST_SQL` and `MATCH_SQL` are unchanged. New E2E `apps/web/e2e/kb-search-by-number.spec.ts`. No web code, route, response or migration change.

**Left out (Q697):** partial numbers or digits alone; a number inside a longer query; a pasted article link or a ticket number in the KB search; going straight to the article; a "Go to" option or number group in the palette; a badge marking the number match; unpublished articles by number for editors; number matching in `POST /api/kb/matches`, the chat's lookup or Submit a Ticket's matches; linking numbers in replies or article text.

## Article numbers link to their articles (CHG-082)

Change: `changes/archive/CHG-082-kb-number-links/`. Still `trust-boundary: true` (Q701): no route, parameter, field, request or stored value is added. The page turns one fixed pattern in text it already shows into in-app links whose target is built from the matched number alone.

**The links (Q700)**
- **AC-001-85**: When an article has loaded on `/kb/:number`, each article number in its Symptoms, Cause, Resolution and Note text shall render as a link to that article: `KB` in capitals followed by exactly 7 ASCII digits, with no letter, digit or underscore directly before or after it (so `KB0000001.`, `(KB0000001)` and `KB0000001,` match, and `KB00000012`, `xKB0000001`, `KB0000001s`, `kb0000001`, `KB 0000001` and `KB-0000001` don't). The link is an in-app link (same tab) to `/kb/` followed by the matched number, with the number as its only text, in the body text style with `text-primary` and an underline, so it's told apart by more than color (WCAG 1.4.1). Everything else in the text renders as before, as React text, in the same paragraphs; nothing else (addresses, email addresses, ticket numbers, partial numbers) becomes a link. The loaded article's own number stays plain text. A number is linked whether or not that article exists or is published: the page sends no request to check (opening an article counts a view, AC-001-23), and a number with no published article opens the not-found state (AC-001-29, AC-001-36), as any address does. Following a link opens the cited article like any other article link (AC-001-30): a fresh load, feedback and Copy Link state, and Back returns to the citing article.

**The suite (Q702)**
- **AC-001-86** (E2E): The Playwright suite (`e2e/kb-number-links.spec.ts`), in the `mobile` and `desktop` projects, signed out, shall:
  - open `/kb/KB0000003`, see that its "Resolution" section has a link named "KB0000001" to `/kb/KB0000001`, follow it, see the URL end in `/kb/KB0000001` and the caption show `KB0000001`, go back and see the URL end in `/kb/KB0000003`; at 390 px, see no horizontal scroll; run axe (WCAG 2.2 AA tags) in light and dark on `/kb/KB0000003`
  - open `/kb/KB0000014` and see that its "Resolution" section has a link named "KB0000001" to `/kb/KB0000001`

  It checks the address and the caption, not `KB0000001`'s title, because `kb-editor.spec.ts` edits that article.

**Modified:** AC-001-26 (the sections and the Note link article numbers, AC-001-85) and AC-001-44 (the page links article numbers; the stored text doesn't change). Everything else is unchanged.

### Design (CHG-082)
- **What counts as a number (Q700).** Exactly the canonical form the page shows: `KB` in capitals and 7 ASCII digits, as a whole word (`\b(KB\d{7})\b`). Without the `u` flag, `\d` and `\b` are ASCII-only, so full-width digits and other scripts never match.
- **Linked without checking (Q700).** Checking each number would cost a request per citation, and `GET /api/kb/articles/:number` counts a view. A link to an unpublished or missing number lands on the not-found page, the same answer for both.
- **Its own number stays text (Q700).** A link to the page the reader is on goes nowhere.
- **How it looks (Q700).** An inline link in running text: `text-primary underline`, in the body's font and size. Inline links in a sentence are exempt from the 24 px target size (WCAG 2.5.8).
- **Where the code goes (Q701).** `linkArticleNumbers(text, self)` in `lib/kb-number-links.tsx` returns the paragraph's parts: strings and `Link` elements. `KbArticlePage.tsx` calls it inside each `p` of the three sections and the Note. The revision and compare pages keep their plain text.

### Security (CHG-082)
| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | An editor's text makes a link go somewhere else: another site, a `javascript:` URL, another path, or markup | Only the 9 matched characters become a link, and its target is `/kb/` plus those characters, always a same-origin path; every other character stays React text. No `dangerouslySetInnerHTML`, no URL parsing and no attribute built from other text | `kb-number-links.test.tsx`: `AC-001-85 only a whole capital number becomes a link`, `AC-001-85 markup and addresses in the text stay text` |
| Spoofing | A link's text says one article and opens another | The link's only text is the number its target is built from | `kb-number-links.test.tsx`: `AC-001-85 each link opens the number it shows` |
| Information disclosure | Linking reveals whether a cited article exists or is published | The page sends no request for a cited number; the not-found page reads the same for unpublished and missing articles (AC-001-20, AC-001-29) | `KbArticlePage.test.tsx`: `AC-001-85 cited numbers are linked without a request` |
| Denial of service | A crafted text with many numbers, or a pathological one, slows the page | One linear regular expression over text capped at 4,000 characters per section | `kb-number-links.test.tsx`: `AC-001-85 a long text with many numbers` |
| Repudiation, Elevation of privilege | None: no request, record or role changes | No change | None needed |

Accepted: a published article can link to an unpublished or missing number, which leads to the not-found page.

### Tests (CHG-082)
| AC | Tests |
|---|---|
| AC-001-85 | `kb-number-links.test.tsx`: `AC-001-85 only a whole capital number becomes a link`, `AC-001-85 punctuation and line feeds around a number`, `AC-001-85 the article's own number stays text`, `AC-001-85 markup and addresses in the text stay text`, `AC-001-85 each link opens the number it shows`, `AC-001-85 a long text with many numbers`, `AC-001-85 a text with no number is unchanged`; `KbArticlePage.test.tsx`: `AC-001-85 numbers in each section and the Note link to their articles`, `AC-001-85 the article's own number is not a link`, `AC-001-85 cited numbers are linked without a request`, `AC-001-85 a cited link opens that article`, `AC-001-85 has no axe violations in the %s theme with linked numbers`; `e2e/kb-number-links.spec.ts` |
| AC-001-86 | `e2e/kb-number-links.spec.ts`: `AC-001-86 a cited number opens its article`, `AC-001-86 KB0000014 links its citation` |
| AC-001-26 | the AC-001-85 tests; the existing `AC-001-26` tests, unchanged and passing |
| AC-001-44 | the AC-001-85 tests; the existing `ac_001_44_*` API tests, unchanged and passing (the stored text and validation don't change) |

**Implementation (CHG-082):** `apps/web/src/lib/kb-number-links.tsx`: `linkArticleNumbers(text, self)` splits with `/\b(KB\d{7})\b/` and returns strings and react-router `Link`s (`text-primary underline`), merging the article's own number back into the text. `apps/web/src/pages/KbArticlePage.tsx` calls it inside each Symptoms, Cause, Resolution and Note paragraph. No route, API, migration or stored value.

**Left out (Q703):** linking numbers on the revision and compare pages, in the editor, in "Applies to", the title or the summary; in chat replies (AC-010-20), ticket descriptions, replies or notes, or moderation text; lowercase or partial numbers, ticket numbers, addresses or email addresses; showing the cited article's title; marking or hiding links to unpublished or missing numbers; a "Cited by" list or backlinks; checking cited numbers when an editor saves or submits; Markdown or any other formatting in article text. Each is its own change.
