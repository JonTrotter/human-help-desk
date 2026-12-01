# CHG-007: Home portal (signed-out parts)

- Spec: SPEC-004 (new: Home portal)
- Status: implemented
- Decisions: Q113 (ticket types: Incident, Service Request, Problem, Change), Q186 (Home ships in slices as its data sources arrive)
- Independent of CHG-006 (sign-in). It can build in parallel. If both touch the app shell, the factory's conflict resolution merges them.

## Why
`/` is still the walking-skeleton page: one heading and an API health check. Home is the front door, and most of it can be built now from data that already exists: Knowledge Base search and popularity. The parts that need data not built yet (My open tickets, Recent public tickets, Human Status, the chat banner) arrive with their own changes (Q186).

## Delta (ADDED: SPEC-004)
- **AC-004-1**: When a visitor opens `/`, the page shall show:
  - the overline "Self-service portal"
  - the H1 "How can we help your human today?" (Display size at desktop)
  - one supporting line
  - a hero search field with a visible label and a submit button
- **AC-004-2**: When the visitor submits the hero search with text, the app shall navigate to `/kb?q=<text>`, and the Knowledge Base page shall show the matching results for that query. When the visitor submits it empty, the app shall go to `/kb`.
- **AC-004-4**: The page shall show 4 Action Cards in this order: Incident, Service Request, Problem, Change (Q113). Each card shows its name, a one-line description, and an icon. The whole card is one link to `/tickets/new?type=<incident|request|problem|change>` (design-spec component map).
- **AC-004-5**: Until ticket submission exists, `/tickets/new` shall show an honest "not open yet" state (§7 empty-state pattern): the fact, a link to the Knowledge Base, and one dry line. When `type` is exactly one of the 4 known slugs, it shall show "You picked: <name>", using the exact capitalized name from the style guide.
- **AC-004-9**: If `type` is missing, unknown, differently cased, or repeated, `/tickets/new` shall show the "not open yet" state without a "You picked" line. The page shall never display the raw `type` value.
- **AC-004-6**: The page shall show "Trending articles": the 5 most-viewed published articles, each with its number in the Mono style, its title and its category, linking to the article. It shall have loading, empty and error states (§7). The error state's Retry refetches only this panel.
- **AC-004-7**: The walking-skeleton API health line shall be removed from Home.
- **AC-004-8** (E2E): The Playwright suite shall cover the hero search through to KB results, one Action Card through to the "not open yet" page, and a trending article through to its page. axe runs on `/` and `/tickets/new` in both themes at both viewports.

## Delta (MODIFIED: SPEC-001)
- **AC-001-9** (extended): The `/kb` search shall also be driven by the URL. When `/kb` is opened with `q`, the search field shall be pre-filled and the matching results shown, so the URL is shareable. Submitting a search shall set `q`, and clearing it shall remove `q`. A whitespace-only `q` counts as empty and shows Popular articles, matching the API's trimming (AC-001-3). Changing `q` keeps any selected `category`, because the two combine (CHG-001), and clearing the search clears both, as today.

- **AC-001-37** (added in review of PR #38): The `/kb` page shall treat `q` from the URL as untrusted display text. Before it searches for or shows `q`, it shall strip Unicode format and control characters (`\p{Cf}`, `\p{Cc}`, such as U+202E), trim the text, and cut it to 100 characters. When `q` was cut, the page shall show the shortened text with a visible ellipsis wherever it echoes the search. The `/kb` and Home search fields shall accept at most 100 characters.
- **AC-001-38** (added in review of PR #38): If `q` is longer than 100 characters after trimming, then `GET /api/kb/articles` shall return `400` with a JSON body `{ "error": "<message>" }` that doesn't repeat `q`.

## Design
- **Layout and components:** design-spec §5 (Home Portal row) and the A · Clarity Home screens in Penpot (desktop and mobile). The Action Card is a `Card` whose whole surface is a link, with visible focus. Tokens only (AGENTS.md rule 3).
- **Copy:** follow the content style guide. Ticket type names are exact and capitalized (style guide, "Ticket types"). Supporting lines are dry, one sentence, and PG-13.
- **Data:** "Trending" uses the existing `GET /api/kb/articles` list, which is already ordered by views. Take the first 5. There's no new endpoint and no API change.
- **Layout slots:** don't render empty placeholders for My open tickets, Recent public tickets, Human Status or the chat banner. They arrive with their changes.
- **Out of scope:** tickets, status data, chat, sign-in-dependent content, and any API change.

## Delta notes
- New `specs/SPEC-004-home.md` with status `implemented` and AC-004-1, -2, -4 to -9 (AC-004-3 is retired before release; its behavior is AC-001-9's extension). SPEC-001's AC-001-9 is updated as above, and its existing tests keep passing.
