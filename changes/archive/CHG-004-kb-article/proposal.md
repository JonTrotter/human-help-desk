# CHG-004: Knowledge Base article page

- Spec: SPEC-001 (Knowledge Base)
- Status: implemented
- Decisions: Q150 (CMS in the database), Q182 (anonymous "Was this helpful?" counts), Q183 (article bodies as structured sections)

## Why
The `/kb` list links to articles that don't exist yet. This change adds the article page, the core of the Knowledge Base and the page bots land on from search. It extends the Postgres schema with the article body the editor (a later change) will write.

## Delta (ADDED)

**API**
- **AC-001-21**: When a client requests `GET /api/kb/articles/:number` for a published article, the API shall return `200` with `number`, `title`, `category` (slug and name), `summary`, `appliesTo`, `symptoms`, `cause`, `resolution`, `note` (or `null`), `views`, `helpful` (yes and no counts), `updatedAt`, and up to 3 `related` articles from the same category (each with `number` and `title`).
- **AC-001-22**: If `:number` is not `KB` plus 7 digits, or no published article has that number, then the API shall return `404` with a JSON body `{ "error": "<message>" }`.
- **AC-001-23**: When a client requests an article, the API shall add 1 to its `views` count.
- **AC-001-24**: When a client sends `POST /api/kb/articles/:number/feedback` with `{ "helpful": true }` or `{ "helpful": false }`, the API shall add 1 to the matching count and return `204`. If `:number` is malformed or no published article has it, the API shall return `404`, checked before the body, to match AC-001-22. Otherwise, if the body is anything other than exactly that object, it shall return `400`.
- **AC-001-31**: The API shall validate `:number` as `KB` plus exactly 7 digits before it reaches any query. All values shall be bound parameters. It shall reject feedback bodies over 1 KiB with `413`, and reject unknown fields with `400`. The server doesn't deduplicate feedback: the counts are totals of submissions, not of people (Q182).
- **AC-001-25**: The migrations shall give every seed article a body: `appliesTo`, `symptoms`, `cause` and `resolution`, with a `note` on at least 3 articles. The copy follows the content style guide (PG-13 and dry), and `KB0000001` stays about coffee (AC-001-18).

**Page (`/kb/:number`)**
- **AC-001-26**: When a visitor opens an article, the page shall show:
  - a breadcrumb (Knowledge Base › Category)
  - the H1 title, with a meta caption giving the number in the Mono style, the updated date and the view count
  - the category badge
  - the Symptoms, Cause and Resolution sections, each as an H2
  - the Note callout when there is one
  - a right rail with "On this page" (links to the sections), "Article details" and "Related"
- **AC-001-27**: Below 1280px, the right rail shall stack below the article content (design-spec §3).
- **AC-001-28**: When the visitor answers "Was this helpful?", the page shall send the feedback once, replace the buttons with a thank-you line, and remember the answer on this device, so a reload shows the thank-you line instead of the buttons. This device memory is the only guard. The server doesn't deduplicate (AC-001-31).
- **AC-001-29**: If the article doesn't exist, the page shall show the not-found state (§7), with a link back to the Knowledge Base. While it loads, it shall show a skeleton shaped like the article. If the request fails, it shall show the error state with Retry.
- **AC-001-30**: Every article in the `/kb` list and in "Related" shall link to its page, and the page shall be reachable by deep link (a reload on `/kb/KB0000001` renders it).
- **AC-002-7** (SPEC-002): The E2E suite shall run axe on `/kb/KB0000001` in both themes at both viewports, with no violations, and cover feedback through to the thank-you state.

## Design
- **Layout and components:** design-spec §5 (KB Article row), §3 (breakpoints) and §7 (states), plus the A · Clarity KB Article screens in Penpot (desktop and mobile). Tokens only (AGENTS.md rule 3).
- **Schema** (a new migration, never an edited one):
  - Add `applies_to`, `symptoms`, `cause` and `resolution` (text, not null) and `note` (text, null) to `kb_article`.
  - Add `helpful_yes` and `helpful_no` (bigint, default 0).
  - Fill in the seed bodies in the same migration.
- **Body format** (Q183, 🟡): each section is plain text with paragraphs separated by blank lines, rendered as `<p>` elements. No Markdown and no HTML from the database, so there's nothing to sanitize yet. The editor change can revisit this.
- **Views and feedback:** use one atomic `UPDATE … SET views = views + 1` (or `helpful_yes`, `helpful_no`). There's no sign-in yet (Q182, 🟡), so feedback is anonymous counts, and the device remembers its answer in `localStorage` under `hhd.kb.feedback.<number>`. Rate limiting comes with the platform's edge protection later. Note it in the PR.
- **Related:** up to 3 other published articles in the same category, by views descending.
- **Routing:** add `/kb/:number` to React Router. The API already serves deep links (ADR-0001).
- **The Edit Article button** is out of scope. It needs sign-in and roles.
- **Out of scope:** the editor, sign-in, search highlighting, and the Home page's "Trending articles".

## Trust boundary
This change adds the first unauthenticated writes: `POST …/feedback`, and the `views` bump on `GET`. Anyone can inflate the counts, and "Related" orders by `views`. That's acceptable for a satire site before sign-in. The real protection is the edge rate limiting that comes with the platform. The builder sets SPEC-001's `trust-boundary` to `true`, so the security reviewer runs on the build PR. Input handling is pinned down by AC-001-31.

## Delta notes
- SPEC-001 gains AC-001-21 to AC-001-31, and SPEC-002 gains AC-002-7, when this change merges. SPEC-001's front matter changes to `trust-boundary: true`.
