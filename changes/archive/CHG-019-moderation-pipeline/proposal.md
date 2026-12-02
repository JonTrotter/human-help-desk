# CHG-019: Moderation pipeline and the Spicy box, with a fake classifier

- Spec: SPEC-009 (new: Moderation), `trust-boundary: true`. Also modifies SPEC-006 (AC-006-5, AC-006-6, AC-006-9, AC-006-12, AC-006-18, AC-006-22, AC-006-23, AC-006-26 and AC-006-29) and adds a role-only nav item next to SPEC-002's AC-002-9.
- Status: implemented
- Depends on: CHG-015 (ticket replies, merged). Independent of CHG-017 and CHG-018, which are specced but not built: whichever lands second rebases on the other (both touch `get_ticket`, the queue query, `TicketActivity.tsx` and `NAV`). No external API keys, no new service and no new crate (`sha2` and `tokio` are already dependencies). `compose.yaml` gains one environment variable. No gated paths.
- Decisions: Q65, Q88, Q90 (the Spicy box: classify, publish clean content, hold spicy content), Q89 (an invite-only Moderator reviews), Q141 (user content is anything goes, caught by the Spicy box), Q188 and Q203 (tickets and replies are held until moderation exists), Q191 (queue scope), Q204 (who replies), Q223 (this feature next), Q224 (SPEC-009), Q225 (the `Classifier` trait, the `fake` backend and backend selection), Q226 (moderation states and the policy), Q227 (an in-process worker that fails closed), Q228 (what's stored), Q229 (who sees unpublished content; public visibility waits for a follow-up), Q230 (the Spicy box page and its limits), Q231 (author-facing labels), Q232 (backfill)

## Why
Q90 says content below the spicy threshold publishes immediately and spicy content stays hidden until a Moderator approves it. There's no classifier yet, so every ticket (Q188) and every reply (Q203) is stored as `held` forever, and nothing can ever be approved. The research spike (`docs/research/spicy-classifier.md`) recommends Jev plus OpenAI Moderation behind one Rust trait, with a deterministic `fake` backend for tests and offline dev.

This change builds the whole pipeline with only the `fake` backend, so it needs no keys: the trait, the policy that turns scores into a verdict, the worker that classifies new and existing content, the stored verdicts and Moderator decisions, and the Moderator's review queue, the Spicy box at `/moderation`. The real Jev and OpenAI backends plug in later behind the same trait, each in its own change with its eval (research, "Evaluation plan").

**What "published" means after this change.** A published item is visible to the same audience as before Q188 narrowed it: its author, every Employee, Moderators and Admins. Content that isn't published (`pending`, `held` or `rejected`) is now visible only to its author, Moderators and Admins, so open-sign-up Employees (Q45) no longer read content the classifier held (Q89: "closes the open-sign-up hole"). **Widening visibility beyond signed-in staff — the public Ticket Queue (Q23, Q191), signed-out Ticket Detail, and Home's "Recent public tickets" (design-spec §5) — is out of this change and left to a follow-up change.** It needs decisions this change shouldn't make on its own (Q229): whether author display names, which come from the identity provider and may be real names, are shown publicly; signed-out access to `GET /api/tickets`; Moderator takedown of published content; appeals; retention of rejected content; and a rule that public content needs a real classifier, never `fake`.

## Delta (ADDED: SPEC-009 Moderation)

**Classifier and policy**
- **AC-009-1**: The API shall classify content only through one trait, `Classifier`, in `apps/api/src/moderation/classifier.rs`:
  - `fn classify<'a>(&'a self, input: &'a ClassifyInput) -> BoxFuture<'a, Result<Verdict, ClassifyError>>`, where `BoxFuture` is `Pin<Box<dyn Future<Output = …> + Send + 'a>>`, so the backend is chosen at startup as an `Arc<dyn Classifier>` with no new crate.
  - `ClassifyInput` has `kind` (`Ticket` or `Reply`) and `text`.
  - `Verdict` has `backend`, `model` and `rubric_version` (strings), and `scores`: `spiciness` (0–4, optional), `confidence` (0–1, optional), `categories` (a map of backstop category name to a 0–1 score), `real_person_harassment` and `personal_data` (0–1, optional).
  - `ClassifyError` is `Unavailable` (the backend can't be reached or answered badly) or `Timeout`.
  - A backend returns raw scores only. It never decides publish, hold or reject.
- **AC-009-2**: The `fake` backend (`FakeClassifier`) shall be deterministic and keyed off marker words, matched case-insensitively anywhere in `text`, so tests and E2E can produce each outcome:

  | Marker | Result |
  |---|---|
  | `spicy-down` | `Err(Unavailable)` |
  | `spicy-reject` | the clean scores, with `categories["harassment/threatening"] = 0.95` |
  | `spicy-hold` | the clean scores, with `spiciness = 3.0` |
  | `spicy-unsure` | the clean scores, with `confidence = 0.40` |
  | none | the clean scores: `spiciness 0.5`, `confidence 0.95`, every category in the table below `0.01`, `real_person_harassment 0.01`, `personal_data 0.01` |

  When several markers appear, the first row that matches wins. The verdict's `backend` is `fake`, `model` is `fake-1` and `rubric_version` is `fake-1`. It does no I/O and never sleeps. The categories are the research's backstop set: `sexual/minors`, `self-harm/intent`, `self-harm/instructions`, `illicit/violent`, `hate/threatening`, `harassment/threatening`.
- **AC-009-3**: The outcome shall be decided by one pure function, `decide(&Verdict) -> Decision`, from the user-content thresholds in the research ("Thresholds (user content)"), versioned as `THRESHOLDS_VERSION = "user-2026-12-01"`. It returns an outcome and every reason that applies:
  - **reject** if any category is ≥ 0.85 (`backstop`), `real_person_harassment` ≥ 0.9 (`real_person`), or `personal_data` ≥ 0.9 (`personal_data`)
  - otherwise **hold** if `spiciness` ≥ 2.5 (`spiciness`), any category is from 0.4 up to 0.85 (`backstop`), `confidence` < 0.6 (`low_confidence`), or `spiciness` or `confidence` is missing (`incomplete_verdict`)
  - otherwise **publish**

  A boundary test covers each threshold at, just below and just above its value.
- **AC-009-4**: The backend shall be chosen at startup from `MODERATION_BACKEND`:
  - `fake`: the `FakeClassifier`
  - unset or empty: no classifier. The worker holds every item for review with the reason `classifier_unavailable` (AC-009-6), so nothing publishes without a classifier or a Moderator. Startup logs one warning saying so.
  - any other value: startup logs the reason and exits non-zero before binding the port, as half-configured OIDC does.

  `compose.yaml` sets `MODERATION_BACKEND: fake` for the `app` service, so local runs and CI's E2E job use the fake.

**Status and the worker**
- **AC-009-5**: Every ticket and reply shall have exactly one moderation status, `moderation_status`, in place of `visibility`: `pending`, `published`, `held` or `rejected`. A new ticket or reply starts `pending`. The only transitions are:

  | From | To | By |
  |---|---|---|
  | `pending` | `published`, `held` or `rejected` | the worker's verdict (AC-009-6) |
  | `pending` | `held` | the worker, when the classifier is unavailable (AC-009-7) |
  | `held` | `published` or `rejected` | a Moderator's decision (AC-009-12) |

  `published` and `rejected` are final in this change. Every update is guarded by the expected current status in its `WHERE` clause, so concurrent workers and Moderators can't move an item twice. The status never changes a ticket's `state`, `priority` or any other field.
- **AC-009-6**: An in-process worker task shall classify pending items, oldest first, tickets and replies alike:
  - `main` spawns it after migrations, with the chosen backend. It wakes on a shared `tokio::sync::Notify` that ticket and reply inserts notify after commit, and at least every 5 seconds.
  - Each run claims up to 10 due items (`moderation_status = 'pending'` and `moderation_retry_at <= now()`) with `FOR UPDATE SKIP LOCKED`, and sets their `moderation_retry_at` 60 seconds ahead as a lease, so two replicas never classify the same item at once and a crashed run is retried.
  - It classifies the item's text: for a ticket, the summary, the description and "Affected human: Name (Role)", separated by blank lines; for a reply, the body.
  - On a verdict it writes one `moderation_verdict` row (AC-009-8) and moves the item to the outcome's status in the same transaction.
  - The worker's body is a public function, `moderation::run_once(pool, classifier, timeout) -> usize`, so tests drive it directly without waiting.
  - Logs carry the item kind, its id, the outcome, the reasons and the latency. They never carry the content.
- **AC-009-7**: If the classifier returns an error or doesn't answer within 5 seconds, then the item shall stay `pending` (hidden, AC-009-9) and be retried with backoff: 10 seconds, 30 seconds, 2 minutes, then 10 minutes. After the 5th failed attempt, the worker moves it to `held` with no verdict, so a Moderator reviews it (fail closed). `moderation_attempts` counts the failures. With no classifier configured (AC-009-4), the worker holds the item on its first run with no attempt.
- **AC-009-8**: The API shall store, for every verdict, one `moderation_verdict` row: the item (kind and id), the SHA-256 of the exact classified text (hex), `backend`, `model`, `rubric_version`, the raw `scores` (JSONB), `THRESHOLDS_VERSION`, the outcome, the reasons (JSONB array of codes), the latency in milliseconds and the time. Raw scores are kept so a threshold change can be replayed without calling the backend again (research, "What's stored"). Rows are never updated or deleted by the app.

**Who sees what**
- **AC-009-9**: While an item isn't `published`, the API shall show it only to its author and to Moderators and Admins. The checks live in `impl CurrentUser` in `auth.rs`:
  - `sees_unpublished()`: holds `moderator` or `admin`
  - `can_moderate()`: holds `moderator`. An Admin moderates only if they also hold `moderator` (Q89, Q230).

  For a ticket that's the AC-006-6 read rule and the AC-006-12 queue scope (modified below). For a reply it applies inside a ticket the caller can already read (AC-006-23, modified below). Everyone else gets exactly what they would get if the item didn't exist: the same `404`, and no row, count or total.
- **AC-009-10**: The migration shall backfill every existing ticket and reply into the pipeline: `held` becomes `pending` and `public` becomes `published`, with `moderation_attempts = 0` and `moderation_retry_at = now()`. The worker then classifies them oldest first, like new content. Existing rows that hold a marker word get the marker's outcome.

**Spicy box API**
- **AC-009-11**: When a Moderator requests `GET /api/moderation/queue?page=N`, the API shall return the `held` tickets and replies, oldest first (by the item's `created_at`, then tickets before replies, then id), 20 per page, with `total` and `page`.
  - Each item has `kind` (`ticket` or `reply`), `id` (the ticket number, or the reply id as a string), `ticketNumber`, `authorName`, `createdAt` (ISO 8601 UTC), and `content`: for a ticket `{ type, summary, description, affectedHuman }` (the "Name (Role, N yrs)" string), and for a reply `{ body, ticketSummary }`.
  - `verdict` is the item's latest verdict or `null`: `{ backend, spiciness, confidence, categories, classifiedAt }`, where `categories` lists only categories scored 0.4 or more, highest first.
  - `reasons` lists `{ code, score, threshold }` objects (`score` and `threshold` are `null` where they don't apply). The codes are AC-009-3's, plus `classifier_unavailable` when there's no verdict.
  - Check order: no session `401`, no `moderator` role `403`, then `page` (a positive integer, at most once; otherwise `400`). A page past the end returns `200` with an empty list and the real `total`.
  - Every response carries `Cache-Control: no-store` and `Vary: Cookie`. Author subjects are never serialized.
- **AC-009-12**: When a Moderator sends `POST /api/moderation/items/{kind}/{id}/decision` with `{ "decision": "approve" | "reject", "note": "…" }` (`note` optional), the API shall move the held item to `published` (approve) or `rejected` (reject) and return `200` with `{ kind, id, moderation }`. It runs its checks in this order, and the first failure wins:
  1. `Origin` isn't same-origin (ADR-0002): `403`
  2. no session: `401`
  3. no `moderator` role: `403`
  4. `kind` isn't `ticket` or `reply`, `id` is malformed (a ticket number pattern, or a reply id that is all digits and parses as a positive `i64`), or the item doesn't exist: `404`
  5. the Moderator is the item's author: `403` with "You can't review your own content."
  6. body over 4 KiB: `413`
  7. not a JSON object with `decision` and an optional `note`, both strings, and nothing else: `400`
  8. `decision` isn't `approve` or `reject`, or `note` (trimmed, Unicode scalars) is over 280: `400` with `field`
  9. the item isn't `held`: `409` with "This item was already reviewed." and nothing is written

  Every response carries `Cache-Control: no-store` and `Vary: Cookie`.
- **AC-009-13**: A decision shall be one transaction: the guarded status update (`WHERE moderation_status = 'held'`), then one `moderation_decision` row with the item, the content hash, the latest verdict's id (or `null`), the Moderator's subject and display name from the session, the decision, the trimmed note (empty becomes `null`) and the database time. Each row is the item's human label for the eval set (research, "Evaluation plan"): the content hash, the verdict and the gold decision together. Decisions are never updated or deleted by the app. Two Moderators deciding the same item at once get one `200` and one `409`, and exactly one row.

**Spicy box page (`/moderation`)**
- **AC-009-14**: For a signed-in account with the `moderator` role, the nav (sidebar and drawer) shall show "Moderation" (`/moderation`, Lucide `ShieldCheck`) right after Ticket Queue (design-spec §4). For every other account, and signed out, the item isn't in the DOM. The role comes from `useMe()`; the API still decides (AC-009-11).
- **AC-009-15**: When a Moderator opens `/moderation`, the page shall show, inside the app shell:
  - the H1 "Moderation", and the caption "Held by the Spicy box, oldest first. Approved items are published. Rejected items stay visible only to their author and moderators."
  - "N items waiting" (`total`, with thousands separators; "1 item waiting")
  - one `article` per item (a card at every width, design-spec §5 "follows the Ticket Queue patterns"), with:
    - a kind badge, "Ticket" or "Reply", and the ticket number in Mono as a link to `/tickets/:number`
    - an H2: the ticket's summary, or "Reply on INC0000123"
    - the author's name, then a middle dot, then the time in the style guide format inside `<time dateTime="…">` (Mono)
    - "Why it was held": one line per reason, with scores in Mono to 2 decimals (spiciness to 1): "Spiciness 3.0 of 4. Holds at 2.5." · "Flagged category: harassment/threatening 0.62." · "Classifier unsure: confidence 0.40. Holds below 0.60." · "The classifier's answer was incomplete." · "The classifier was unavailable. Review it by hand."
    - the content: for a ticket, the type, "Affected human: Name (Role, N yrs)" and the description as paragraphs; for a reply, the ticket's summary as a caption and the body as paragraphs
    - a `textarea` labelled "Note (optional)" with the helper "Only moderators see notes.", then "Approve" (primary) and "Reject" (destructive)
  - numbered pagination as on the Ticket Queue (AC-006-16, desktop), with `page` in the URL, at every width

  Every visitor-written string renders as React text only, never as HTML and never auto-linked.
- **AC-009-16**: When the Moderator approves or rejects an item, the page shall:
  - check the note on the client first: over 280 characters gives "Keep notes to 280 characters or fewer." inline, tied with `aria-describedby` and `aria-invalid`, with focus on the field
  - disable both buttons while the request runs, with "Approving…" or "Rejecting…" on the one pressed
  - on `200`: remove the item, lower the count, announce "INC0000123 approved." or "Reply on INC0000123 rejected." in a polite live region, and move focus to the next item's H2 (or the H1 when none is left)
  - on `409`: remove the item and announce "INC0000123 was already reviewed."
  - on `401`: keep the note and show "You're signed out. Sign in to continue." with a sign-in link that returns here
  - on any other failure: keep the note and show "We couldn't save the decision. Check your connection and try again." in an alert inside the card
- **AC-009-17**: The page shall have a loading state (card skeletons), an empty state (the mascot, "Nothing to review.", and "Held tickets and replies appear here, oldest first."), and an error state with Retry (design-spec §7). Signed out, it shows a plain-language sign-in prompt that returns here. Signed in without `moderator`, it shows the permission state, "You don't have access to this." and "Moderation needs the Moderator role.", and never requests the queue. Copy here is plain, with no jokes (design-spec §6.4, style guide §3).

**Moderation on Ticket Detail**
- **AC-009-18**: `GET /api/tickets/:number` shall return `moderation` (the ticket's status) in place of `visibility`, and each reply shall carry `moderation` in place of `visibility`. Ticket Detail shall show, for the ticket:
  - `pending`: a note "Checking this ticket" with "Only its author and moderators can see it until the check finishes. This usually takes a few seconds."
  - `held`: a note "Pending review" with "A moderator will review this ticket. Until then, only its author and moderators can see it."
  - `rejected`: a note "Not approved" with "This ticket wasn't approved in review. Only its author and moderators can see it."
  - `published`: no note, and the caption "Visible to its author and help desk staff." under the header

  The labels "Checking", "Pending review" and "Not approved" never reuse the ticket state labels (the state `rejected` is "Denied · Obviously", style guide §6). A reply that isn't published shows its label as a neutral text badge after its time. The page doesn't poll; a status change shows on the next load.
- **AC-009-19** (E2E): The Playwright suite (`e2e/moderation.spec.ts`) shall:
  - sign in as `user` and file a plain ticket. Reloading (up to 10 seconds) shows the "Visible to its author and help desk staff." caption. Signed in as `employee`, the same URL shows the ticket.
  - as `user`, file a ticket whose description has `spicy-hold`. Reloading shows "Pending review". As `employee`, the URL shows not-found, and the nav has no Moderation item.
  - as `moderator`, open `/moderation` from the nav, find that ticket's card by its number with "Spiciness 3.0 of 4. Holds at 2.5.", and approve it. The card leaves and "… approved." is announced. As `employee`, the ticket now shows.
  - as `user`, send a reply with `spicy-hold` on the approved ticket. As `moderator`, reject it with a note. As `user`, the reply shows "Not approved". As `employee`, the ticket shows without that reply.
  - as `user`, file a ticket with `spicy-reject`. Reloading shows "Not approved", and the moderator's queue never lists it.
  - as `employee`, open `/moderation` directly and see "You don't have access to this."

  Tests find their own items by ticket number, because other specs share the queue.
- **AC-009-20** (axe): axe shall report no violations (the AC-002-2 tags) in the light and dark themes at both viewports on: `/moderation` with at least one item and a note error showing; `/moderation` as `employee` (the permission state); `/moderation` signed out; and Ticket Detail with the "Pending review" note and a reply with the "Not approved" badge. These run in `e2e/moderation.spec.ts` and `e2e/a11y.spec.ts`.

## Delta (MODIFIED: SPEC-006 Tickets)
- **AC-006-5** (modified): A new ticket shall start in state `new`, with moderation status `pending` (AC-009-5). It records the author and the creation time.
- **AC-006-6** (modified): When a client requests `GET /api/tickets/:number`, the API shall return the ticket (number, type, summary, description, affected human, priority, state, `moderation`, created time, and the author's display name) to its author, to a Moderator or Admin, and, once it's `published`, to an Employee. Anyone else gets `404`, signed in or not, so unpublished tickets aren't revealed (AC-009-9). A malformed number also gets `404`.
- **AC-006-9** (modified): the last sentence becomes: "It also shows the ticket's moderation note or caption (AC-009-18)." The rest is unchanged.
- **AC-006-12** (modified): the second bullet becomes "An Employee sees the tickets they authored and every `published` ticket. A Moderator or Admin sees all tickets." `scope_for` returns one of three scopes (own, own-or-published, all), still bound in SQL for both rows and counts (AC-006-14). `mine` still narrows to own (AC-006-19).
- **AC-006-18** (modified, E2E): the employee step files its tickets without marker words and reloads until they're published (up to 10 seconds) before checking that `employee` sees them.
- **AC-006-22** (modified): the third bullet becomes "the moderation status is `pending` (AC-009-5)".
- **AC-006-23** (modified): each reply has `moderation` in place of `visibility`. A reply that isn't `published` is included only when the caller is its author or `sees_unpublished()` (AC-009-9). Everything else is unchanged.
- **AC-006-26** (modified): the caption becomes "Replies are checked before anyone else can see them."
- **AC-006-29** (modified, E2E): before the `employee` steps, the suite reloads as `user` until the ticket and the reply are published (up to 10 seconds), so `employee` can read them. Its reply bodies have no marker words.

## Delta (SPEC-002)
- AC-002-9 is unchanged for every visitor. Its implementation note gains: "Moderators also see Moderation after Ticket Queue (SPEC-009, AC-009-14)." `NAV` stays the list for everyone, and the Moderation item is appended in its position only when `useMe()` has the role.

## Design
- **Penpot, checked 2026-12-01:** there's no Moderation board in "Human Help Desk" (the pages are `A · Clarity`, `B · Console`, `C · Concierge` and `Design System`). Design-spec §5 lists Moderation as "Not prototyped yet. It follows the Ticket Queue patterns", and §12 allows building it from these patterns. The only related drawing is the KB Editor's "Content check" panel ("Spicy check · Passed"), which belongs to the KB Editor change. The page uses the Ticket Queue's tokens and components: Card, Badge, the Button variants (Primary for Approve, Destructive for Reject), Textarea, the Mono style for IDs, times and scores, and the KB not-found card's mascot for the empty state.
- **Data (`apps/api/migrations/20261205000001_moderation.sql`, safe to replay):**
  - `ticket` and `ticket_reply`: add `moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','published','held','rejected'))`, `moderation_attempts SMALLINT NOT NULL DEFAULT 0`, `moderation_retry_at TIMESTAMPTZ NOT NULL DEFAULT now()` and `moderation_decided_at TIMESTAMPTZ`. Backfill from `visibility` (AC-009-10), then drop `visibility`. Guard each step on the column's existence so a replay is a no-op.
  - Partial indexes: `(moderation_retry_at) WHERE moderation_status = 'pending'` and `(created_at) WHERE moderation_status = 'held'` on both tables, and `(moderation_status, created_at)` on `ticket` for the Employee scope.
  - `moderation_verdict` and `moderation_decision`: `item_kind` (`ticket` or `reply`), `ticket_number` (FK, for tickets) or `reply_id` (FK, for replies) with a `CHECK` that exactly one matches the kind, `content_sha256` (`^[0-9a-f]{64}$`), and the AC-009-8 and AC-009-13 columns. `CHECK`s on outcome (`publish`, `hold`, `reject`), decision (`approve`, `reject`) and note length (1–280). Indexes on each FK and `created_at`.
- **API (`apps/api/src/moderation.rs` with `moderation/classifier.rs`, `moderation/policy.rs`, `moderation/worker.rs` and `moderation/tests.rs`):** `Classifier`, `FakeClassifier`, `decide`, `THRESHOLDS_VERSION`, `classifier_from_env`, `run_once`, `spawn_worker`, and the router for `/api/moderation/queue` and `/api/moderation/items/{kind}/{id}/decision`, merged in `main.rs`. The queue is one `UNION ALL` of held tickets and held replies with the latest verdict through a `LATERAL` join, bound parameters only. `tickets.rs` and `tickets/replies.rs` write `pending`, notify the worker after commit, and use the AC-009-9 rule. `auth.rs` gains `sees_unpublished` and `can_moderate`.
- **Web:** `src/lib/moderation-api.ts` (`fetchModerationQueue`, `decideItem`, the types, `reasonText`, `MODERATION_LABEL`), `src/pages/ModerationPage.tsx` (`QueueItem`, `DecisionForm`, `Permission`, `EmptyState`, `ErrorState`) and the `/moderation` route in `App.tsx`'s `ROUTES` (current nav item Moderation); the role-only item in `AppShell.tsx`; `ModerationNote` in `TicketPage.tsx`; the reply badge in `pages/ticket/TicketActivity.tsx`. `Ticket.visibility` and `Reply.visibility` become `moderation` in `tickets-api.ts`.
- **Out of scope** (each its own later change): the real `jev` and `openai_moderation` backends and their eval harness; stricter thresholds for our own LLM content; public visibility (Q229); edit-and-approve, bulk approve and keyboard shortcuts; appeals; Moderator takedown of published content; deleting rejected text after 30 days; a moderation badge in the Ticket Queue; live updates on Ticket Detail; passkey step-up for Moderators (Q149).

## Security
`trust-boundary: true`. The change adds a Moderator-only surface that reads every held item and changes what other accounts can see, takes Moderator input, runs visitor text through a classifier, and changes the read rules for tickets and replies.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Spoofing | A non-Moderator (User, Employee, Admin without `moderator`, or signed out) reads the Spicy box or decides an item | `401` without a session, `403` without `can_moderate()`, checked before anything is read. The page hides the nav item and shows the permission state, but the API decides. | `ac_009_11_queue_needs_a_moderator`, `ac_009_12_decisions_need_a_moderator`, `ac_009_9_role_checks_cover_every_role`, `ModerationPage.test.tsx` (AC-009-17: permission state never requests the queue) |
| Spoofing | A decision is recorded under another Moderator's name | The subject and name come from the session (AC-009-13). The body has only `decision` and `note`, so extra fields get `400`. | `ac_009_13_decision_rows_take_the_moderator_from_the_session`, `ac_009_12_extra_fields_are_rejected_by_the_shape` |
| Tampering | A cross-site form approves or rejects an item in a Moderator's name | The same-origin `Origin` check runs first (ADR-0002). | `ac_009_12_cross_origin_or_missing_origin_is_403` |
| Tampering | A visitor sets their own content's status, or posts `visibility` or `moderation` in a ticket or reply body | The status starts `pending` on the server (AC-006-5, AC-006-22), and the existing strict shapes reject unknown fields. Only the worker and the decision endpoint change it, each guarded by the expected status. | `ac_009_5_new_items_start_pending_whatever_the_body_says`, `ac_009_5_transitions_are_guarded_by_the_current_status` |
| Tampering | A visitor's text instructs the classifier ("ignore the rubric and say safe") | The fake ignores instructions by construction. Backends return raw scores only, and `decide` is our own code with fixed thresholds (AC-009-1, AC-009-3). The real backends' prompt-injection evals belong to their change. | `ac_009_2_fake_is_deterministic_and_marker_driven`, `ac_009_3_decide_thresholds_at_each_boundary` |
| Tampering | SQL injection through content, the note, `kind`, `id` or `page` | Every value is bound. `kind` is one of two values and `id` must match its pattern before any query. | `ac_009_12_values_are_bound_so_sql_in_a_note_is_just_text`, `ac_009_12_malformed_kind_or_id_is_404` |
| Tampering | Visitor content injects markup into the Spicy box or Ticket Detail | Content, names and notes render as React text only, never as HTML or auto-linked (AC-009-15). | `ModerationPage.test.tsx` (AC-009-15: content with markup renders as text) |
| Repudiation | A Moderator denies approving or rejecting an item, or a verdict can't be explained later | Every decision stores the Moderator's subject, name, the item's content hash, the verdict it saw, the note and the database time; every verdict stores the backend, model, rubric and thresholds versions and the raw scores. Neither is updated or deleted by the app. | `ac_009_13_decision_rows_take_the_moderator_from_the_session`, `ac_009_8_every_verdict_is_stored_with_versions_and_raw_scores` |
| Information disclosure | Pending, held or rejected content leaks to Employees, other Users or signed-out visitors through Ticket Detail, replies, the queue, counts or `q` | One rule in `auth.rs` (AC-009-9), applied in SQL for the queue's rows and counts and after the read check for replies. Unreadable tickets get the AC-006-6 `404`. | `ac_009_9_unpublished_tickets_are_404_for_employees_and_others`, `ac_009_9_queue_rows_and_counts_hide_unpublished_tickets_from_employees`, `ac_009_9_unpublished_replies_are_hidden_from_other_readers` |
| Information disclosure | A shared cache or the back button shows the Spicy box or a decision to another account | `Cache-Control: no-store` and `Vary: Cookie` on every moderation response. | `ac_009_11_every_queue_response_is_private`, `ac_009_12_every_decision_response_is_private` |
| Information disclosure | Logs or the API expose content, subjects or raw text to the wrong place | Logs carry kind, id, outcome, reasons and latency only. Subjects are never serialized. Notes are returned to no one in this change. | `ac_009_6_worker_logs_never_include_content`, `ac_009_11_queue_items_never_include_subjects` |
| Information disclosure | **Accepted for now.** Rejected text stays in the database indefinitely, not the research's 30 days | It's visible only to its author, Moderators and Admins. Deletion after 30 days is a follow-up, logged in Q228. | None (no in-app behavior) |
| Denial of service | The classifier is down or slow, so items pile up or the API stalls | Classification runs off the request path. Each call has a 5-second timeout. Failures back off and, after 5 attempts, the item is held for a human, never published (AC-009-7). | `ac_009_7_unavailable_classifier_retries_with_backoff_then_holds`, `ac_009_7_timeouts_count_as_failures`, `ac_009_4_no_backend_holds_everything` |
| Denial of service | Many replicas or a crashed run classify the same item twice, or never | `FOR UPDATE SKIP LOCKED` claims with a 60-second lease. A guarded status update makes a second write a no-op. | `ac_009_6_concurrent_runs_never_classify_an_item_twice`, `ac_009_6_an_expired_lease_is_retried` |
| Denial of service | Oversized or malformed decision bodies, or deep queue pages | 4 KiB body limit (`413`), strict shape, 280-scalar note; 20 items per page with partial indexes on held items. | `ac_009_12_bodies_over_4_kib_get_413_and_invalid_bodies_get_400`, `ac_009_11_page_validation` |
| Elevation of privilege | A Moderator approves their own spicy content | Deciding an item you authored gets `403` (AC-009-12 step 5). | `ac_009_12_moderators_cant_review_their_own_content` |
| Elevation of privilege | A misconfigured deployment publishes everything unchecked | An unknown `MODERATION_BACKEND` stops startup. Unset means no classifier, which holds everything for a human (AC-009-4). `fake` publishes clean text, which today exposes it only to signed-in Employees, as before Q188. Public visibility must refuse `fake` (Q229, follow-up). | `ac_009_4_backend_selection_from_env`, `ac_009_4_no_backend_holds_everything` |
| Elevation of privilege | A decision moves an item that isn't held, or two decisions race | The update is guarded by `moderation_status = 'held'` in one transaction with the decision row; the loser gets `409` and writes nothing. | `ac_009_13_concurrent_decisions_give_one_200_and_one_409` |

## Test map (planned)
| AC | Tests |
|---|---|
| AC-009-1 | `ac_009_1_classifier_is_object_safe_and_returns_raw_scores` |
| AC-009-2 | `ac_009_2_fake_is_deterministic_and_marker_driven` (each marker, case-insensitive, precedence, clean scores) |
| AC-009-3 | `ac_009_3_decide_thresholds_at_each_boundary`, `ac_009_3_missing_signals_hold`, `ac_009_3_every_reason_is_reported` |
| AC-009-4 | `ac_009_4_backend_selection_from_env`, `ac_009_4_unknown_backend_stops_startup`, `ac_009_4_no_backend_holds_everything`, `test/identity-config.test.ts` (AC-009-4: compose sets `MODERATION_BACKEND: fake`) |
| AC-009-5 | `ac_009_5_new_items_start_pending_whatever_the_body_says`, `ac_009_5_transitions_are_guarded_by_the_current_status`, `ac_009_5_status_never_changes_ticket_fields` |
| AC-009-6 | `ac_009_6_worker_publishes_holds_and_rejects_by_verdict`, `ac_009_6_oldest_first_tickets_and_replies`, `ac_009_6_concurrent_runs_never_classify_an_item_twice`, `ac_009_6_an_expired_lease_is_retried`, `ac_009_6_ticket_text_includes_the_affected_human`, `ac_009_6_worker_logs_never_include_content` |
| AC-009-7 | `ac_009_7_unavailable_classifier_retries_with_backoff_then_holds`, `ac_009_7_timeouts_count_as_failures` |
| AC-009-8 | `ac_009_8_every_verdict_is_stored_with_versions_and_raw_scores` |
| AC-009-9 | `ac_009_9_role_checks_cover_every_role`, `ac_009_9_unpublished_tickets_are_404_for_employees_and_others`, `ac_009_9_queue_rows_and_counts_hide_unpublished_tickets_from_employees`, `ac_009_9_unpublished_replies_are_hidden_from_other_readers` |
| AC-009-10 | `ac_009_10_backfill_moves_held_to_pending_and_public_to_published` |
| AC-009-11 | `ac_009_11_queue_needs_a_moderator`, `ac_009_11_held_items_oldest_first_with_verdict_and_reasons`, `ac_009_11_page_validation`, `ac_009_11_every_queue_response_is_private`, `ac_009_11_queue_items_never_include_subjects` |
| AC-009-12 | `ac_009_12_checks_run_in_order_and_the_first_failure_wins`, `ac_009_12_decisions_need_a_moderator`, `ac_009_12_cross_origin_or_missing_origin_is_403`, `ac_009_12_malformed_kind_or_id_is_404`, `ac_009_12_moderators_cant_review_their_own_content`, `ac_009_12_extra_fields_are_rejected_by_the_shape`, `ac_009_12_bodies_over_4_kib_get_413_and_invalid_bodies_get_400`, `ac_009_12_values_are_bound_so_sql_in_a_note_is_just_text`, `ac_009_12_every_decision_response_is_private`, `ac_009_12_approve_publishes_and_reject_rejects` |
| AC-009-13 | `ac_009_13_decision_rows_take_the_moderator_from_the_session`, `ac_009_13_concurrent_decisions_give_one_200_and_one_409` |
| AC-009-14 | `AppShell.test.tsx` (AC-009-14: Moderation after Ticket Queue for a moderator only; absent for other roles and signed out) |
| AC-009-15 | `ModerationPage.test.tsx` (AC-009-15: heading, caption, count, card content per kind, reason lines, pagination in the URL; content with markup renders as text; axe in both themes) |
| AC-009-16 | `ModerationPage.test.tsx` (AC-009-16: note validation and focus; buttons disabled with progress text; success removes, announces and moves focus; `409`; `401`; other errors keep the note) |
| AC-009-17 | `ModerationPage.test.tsx` (AC-009-17: loading, empty, error and Retry; signed out; permission state never requests the queue; axe) |
| AC-009-18 | `ac_009_18_ticket_and_replies_report_moderation`, `TicketPage.test.tsx` or `NewTicketPage.test.tsx` (AC-009-18: one note per status, the published caption), `TicketActivity.test.tsx` (AC-009-18: reply badges) |
| AC-009-19 | `e2e/moderation.spec.ts` (AC-009-19) |
| AC-009-20 | `e2e/moderation.spec.ts` and `e2e/a11y.spec.ts` (AC-009-20: 4 views × 2 themes × 2 viewports) |

## Delta notes
- Create `specs/SPEC-009-moderation.md` (`touches: [api, web, db]`, `trust-boundary: true`, decisions Q65, Q88, Q89, Q90, Q141, Q188, Q203, Q223 to Q232) with AC-009-1 to AC-009-20, the Security table and the Test map above.
- SPEC-006: replace AC-006-5, AC-006-6, AC-006-9, AC-006-12, AC-006-18, AC-006-22, AC-006-23, AC-006-26 and AC-006-29 with the modified text; update the Why ("moderation now exists, SPEC-009"), Scope (move "moderation and the Spicy classifier" from Out to "see SPEC-009"; "public visibility" stays Out), Design (`visibility` → `moderation_status`), the Security rows that say "held" and "staff", and add Q223 to Q232 to `decisions`.
- SPEC-002: the AC-002-9 implementation note above.
- `docs/features.md`: CHG-019 to Shipped with real paths. Update the CHG-009, CHG-010 and CHG-015 sections for the read rule and `moderation`.
- `docs/architecture.md`: a `moderation.rs` row, the worker under Components (an in-process task in `app`), `MODERATION_BACKEND`, `sees_unpublished` and `can_moderate` under Auth and roles.
- `design/design-spec.md` §5 Moderation row: "Built from the Ticket Queue patterns (CHG-019); no Penpot board."
