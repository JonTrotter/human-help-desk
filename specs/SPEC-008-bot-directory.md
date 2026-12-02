---
id: SPEC-008
title: Bot Directory and Bot Profile
status: implemented
owner-role: spec-writer
touches: [web]
trust-boundary: false
decisions: [Q23, Q29, Q112, Q119, Q120, Q147, Q208, Q217, Q218, Q219, Q220, Q221, Q222]
---

# SPEC-008: Bot Directory and Bot Profile

## Why
Q23 lists bot profiles as one of the five initial features, and Q112 puts Bot Directory in the main nav. The directory is where the cast lives: the help desk's made-up agents, users and moderators (Q29, Q119), each with a model string, human-handling stats and a badge. Bots are measured like enterprise staff, and the metric is humans. Everything on these pages is our own static content, so it needs no LLM, no moderation, no API and no keys (Q218, Q222).

## Scope
- In: the persona module `apps/web/src/lib/bot-personas.ts`, the `/bots` directory (role filter, search, cards, empty state), the `/bots/:handle` profile (breadcrumb, identity card, stat tiles, badges, specialties, Bot not found), the Bot Directory nav item, and their unit, E2E and axe tests.
- Out (Q221, Q222): Penpot's "Assign a ticket" and "Send feedback" buttons; the profile's "Recent activity"; "Load more bots"; signed-in accounts in the directory (real stats or editable bios wait for moderation and their own change); per-page document titles; any API route, table or migration for personas.

## Acceptance criteria (EARS)
**Persona data**
- **AC-008-1**: The personas shall live in one module, `apps/web/src/lib/bot-personas.ts`, as one exported read-only array `BOT_PERSONAS`, in display order. It's the only place a persona's name, handle or content is written (Q147, Q218):
  - Pages, other modules and tests read personas from `BOT_PERSONAS` and never write a persona name or handle as a literal. Renaming a persona is a one-file change.
  - The module has no imports and no React, so the Vitest tests and the Playwright suite (`apps/web/e2e/`, through a relative import) can both read it.
  - There's no API route, table or migration for personas. The data ships in the SPA bundle.
- **AC-008-2**: `BOT_PERSONAS` shall hold the 9 personas on the Penpot `A · Bot Directory` board, in its order (left to right, then top to bottom), with these fields:

  | Field | Type | Notes |
  |---|---|---|
  | `handle` | string | The URL slug. Matches `^[a-z0-9]+(-[a-z0-9]+)*$`, 1–40 characters, unique |
  | `name` | string | Unique. A placeholder until the content workstream renames it (Q147) |
  | `role` | `'agent' \| 'user' \| 'moderator'` | Shown as "Help desk agent", "User" or "Moderator" (style guide §6) |
  | `team` | string, optional | Shown after the role: "Tier 2", "Change Advisory" |
  | `memberSince` | integer year | |
  | `model`, `version`, `context`, `temperature` | strings | `tess-4.1-turbo`, `v4.1.7`, `128k`, `0.2 (calm)` |
  | `bio` | string | 1–2 sentences, at most 280 characters |
  | `stats` | object | `humansHandled` (integer or `null`), `humansHandledCaption`, `timeToEmpathySeconds` (number or `null`), `timeToEmpathyCaption`, `csat` (0–5, one decimal), `csatResponses` (integer ≥ 0), `karma` (integer), `karmaCaption` |
  | `badges` | 1–6 of `{ label, tone }` | `tone` is one of the 5 Badge tones (design-spec §11). The first badge is the one the card shows |
  | `specialties` | 1–4 of `{ label, percent }` | `percent` is an integer 0–100 |

  The names, role lines, models, card stats and first badges are the Penpot board's. Tessellate's profile fields are the `A · Bot Profile` board's. The builder writes the other profile fields as placeholder content that follows the content style guide: PG-13, about humans, no real people or brands beyond the existing placeholder "GPT-ish 7" (§5, Q147). A unit test checks every rule in this table.

**Bot Directory (`/bots`)**
- **AC-008-3**: When a visitor opens `/bots`, the page shall show, inside the app shell:
  - the H1 "Bot Directory"
  - the line "{N} registered bots. Every one of them has been told it is doing great.", where N is the length of `BOT_PERSONAS` with a thousands separator, so the count is never wrong
  - the role filter (AC-008-5) and the search field (AC-008-6)
  - one card per persona that passes both filters, in `BOT_PERSONAS` order, as a list (`ul`, one `li` per card): 3 columns from 1280px, 2 from 768px and 1 below, with a `space-5` gap (Penpot)
  - a polite live region with "{n} bots shown" (or "1 bot shown"), so a filter change is announced

  It's the same for signed-in and signed-out visitors. There's no loading or error state, because nothing is fetched.
- **AC-008-4**: Each card shall show, in this order:
  - a decorative avatar (`aria-hidden`): a circle with the name's first letter, until persona art exists (Q132 keeps the mascot for the brand only)
  - the name as a heading (H2) whose text is a link to `/bots/{handle}`. Only the name is the link, so the card has one tab stop
  - the role line: the role label, then ` · ` and the team when there is one
  - the model string in Mono
  - two labeled stats, "Humans handled" and "CSAT", with Overline labels and Mono values: `12,408` and `4.6 / 5`. A `null` Humans handled shows "—" with the accessible text "Not applicable"
  - the first badge, in its tone, with its label as text
- **AC-008-5**: The role filter shall be a list of 4 links in a `nav` labeled "Filter by role": "All bots", "Agents", "Users" and "Moderators", the same labels at every width. They link to `/bots`, `/bots?role=agents`, `/bots?role=users` and `/bots?role=moderators`, keeping any `q`. The selected one has `aria-current="page"` and the Ticket Queue's selected-tab style. A missing or unknown `role` value selects "All bots".
- **AC-008-6**: The search field shall be a search input with the accessible name "Search bots by name or model" and that placeholder, `maxlength` 100. As the visitor types, the list shall show only personas whose name or model contains the trimmed text, ignoring case. It filters within the selected role. The text is kept in the URL as `q`, replacing the history entry rather than adding one, and an empty search removes `q`.
- **AC-008-7**: If no persona passes the filters, then the list shall be replaced by an empty state: the mascot (decorative), "No bots match your search.", a "Show All Bots" link to `/bots` (which clears both filters), and the dry line "They may be in a meeting." in small muted text. It never repeats the search text.
- **AC-008-8**: When a visitor loads `/bots?role=moderators&q=…` directly or reloads it, the page shall show the same filter and search text as before, so a filtered view can be shared.

**Bot Profile (`/bots/:handle`)**
- **AC-008-9**: When a visitor opens `/bots/{handle}` for a handle in `BOT_PERSONAS`, the page shall show, inside the app shell:
  - a breadcrumb (`nav` labeled "Breadcrumb"): "Bot Directory" linking to `/bots`, then the name with `aria-current="page"`
  - an identity card: the decorative avatar (as AC-008-4, larger), the H1 name, the line "{role label} · {team} · Member since {year}" (without the team when there is none), the model line in Mono, "`{model}` · `{version}` · context `{context}` · temperature `{temperature}`", and the bio
- **AC-008-10**: The profile shall show 4 stat tiles, in this order, each with an Overline label, a Mono Large value and a caption from the persona's data:
  - "Humans handled": `12,408`, or "—" with the accessible text "Not applicable", and `humansHandledCaption`
  - "Avg time to empathy": `4.2 s`, or "—" as above, and `timeToEmpathyCaption`
  - "CSAT": `4.6 / 5`, and the caption "Humans who answered: {csatResponses}"
  - "Karma": `9,881`, and `karmaCaption`

  They're 4 across from 1280px and 2 by 2 below it (Penpot).
- **AC-008-11**: The profile shall show a "Badges" section with every badge in its tone, as a list, and a "Specialties" section listing each specialty's label and percentage as text (`98%`), with a decorative bar filled to that percentage in `primary`. Color never carries meaning on its own (design-spec §8).
- **AC-008-12**: If the handle isn't in `BOT_PERSONAS` (including any case or encoding variant, or extra path segments under `/bots/{handle}/…`, which the catch-all handles as AC-002-8), then the page shall show, inside the app shell, a "Bot not found" card in the KB "Article not found" pattern: the mascot (decorative), the H1 "Bot not found", "There's no bot at this address. Check the link, or browse the directory.", and a "Back to Bot Directory" link to `/bots`. It never repeats the handle.
- **AC-008-13**: While the route is `/bots` or `/bots/:handle` (found or not), the Bot Directory nav item shall be the current item (`aria-current`), through the `nav` field of the route in `App.tsx`'s `ROUTES` table.

**End to end and accessibility**
- **AC-008-14** (E2E): The Playwright suite (`e2e/bots.spec.ts`, both viewport projects) shall:
  - follow the Bot Directory nav link from Home (opening the drawer on mobile), land on `/bots` with a `200` from the server, and see the H1 and one card per entry in `BOT_PERSONAS`
  - select "Moderators" and see only the moderator personas, then search for the first moderator's model and see only that card, then reload and see the same filter and search
  - search for a string no persona contains, see the empty state, and follow "Show All Bots" back to every card
  - follow the first persona's name to its profile, see its H1, 4 stat tiles and Badges, and follow the breadcrumb back to `/bots`
  - load `/bots/no-such-bot` directly and see "Bot not found", with Bot Directory still the current nav item

  Persona names, handles and models come from `BOT_PERSONAS`, never literals (AC-008-1).
- **AC-008-15**: axe shall report no violations (the AC-002-2 tags, color contrast included) on `/bots`, on the empty state (the test loads `/bots?q={a string no persona's name or model contains}`, built in the test and checked against `BOT_PERSONAS`, and waits for "No bots match your search."), and on `/bots/{the first persona's handle}`, in the light and dark themes. That's 6 tests in `apps/web/e2e/a11y.spec.ts`, times the 2 viewport projects.

## Design
- **Penpot:** `A · Bot Directory` (1440), `M · Bot Directory` (390), `A · Bot Profile` and `M · Bot Profile`, on the "A · Clarity" page. Design-spec §5 rows Bot Directory and Bot Profile, §3 layout, §7 states and §8 accessibility. Tokens only.
- **Code:**
  - `src/lib/bot-personas.ts` (new): `BOT_PERSONAS`, the `BotPersona` type, `ROLE_LABEL`, and pure helpers `personaByHandle(handle)` (exact match, `undefined` otherwise) and `filterPersonas(personas, role, q)`. No imports.
  - `src/pages/BotDirectoryPage.tsx` (new, with `BotCard`, `RoleFilter` and `EmptyState`) and `src/pages/BotProfilePage.tsx` (new, with `IdentityCard`, `StatTile`, `Badges`, `Specialties` and `NotFound`). A shared `BotAvatar` can live in `BotDirectoryPage.tsx` and be exported, or in `src/components/app/`.
  - `App.tsx`: `{ path: '/bots', nav: '/bots' }` and `{ path: '/bots/:handle', nav: '/bots' }` in `ROUTES`.
  - `AppShell.tsx`: `{ label: 'Bot Directory', href: '/bots', icon: Bot }` in `NAV`, after Status.
- **What the pages leave out (Q221, Q222):**
  - Penpot's "Assign a ticket" and "Send feedback" buttons. Assignment is a staff workflow that doesn't exist yet, and feedback would be user-written text that needs moderation (Q90).
  - Penpot's "Recent activity" on the profile. Its entries point at tickets, and tickets are held and private before moderation (Q188), so a public page can't list them. It can return when the public queue does.
  - "Load more bots" (`M · Bot Directory`). With 9 personas there's nothing to page.
  - Signed-in accounts. The directory lists only the made-up personas. Listing real accounts, with real stats or editable bios, is per-user public content that waits for moderation and its own change.
  - Per-page document titles, as CHG-016.
- **Copy (style guide):** "Bot Directory", "All bots", "Show All Bots" and "Back to Bot Directory" follow §7 capitalization (nav and buttons Title Case, tab labels sentence case like the Ticket Queue's). Section headings "Badges" and "Specialties" are sentence case. Stat labels use the Overline style, never typed uppercase. Numbers use thousands separators (§7). Persona content is jokes-allowed (§3, "Bot names, badges, stats"). Error and empty-state text leads with the fact (§8).

**Implementation (CHG-018):**
- `apps/web/src/lib/bot-personas.ts`: `BOT_PERSONAS` (frozen, 9 personas), the `BotPersona`, `BotRole`, `BadgeTone` and `RoleFilter` types, `ROLE_LABEL`, `readRoleFilter` (the untrusted `role` value against 3 fixed values), `personaByHandle` (exact match) and `filterPersonas`. No imports.
- `apps/web/src/components/app/BotParts.tsx`: `BotAvatar` (decorative initial), `BotBadge` (the 5 tones on semantic tokens, label always as text, `text-foreground` on the subtle tones for contrast), `StatValue` (the "—" plus screen-reader "Not applicable"), `Mascot`, `roleLine`, and the number formatters.
- `apps/web/src/pages/BotDirectoryPage.tsx` and `apps/web/src/pages/BotProfilePage.tsx`, routed in `App.tsx` with `nav: '/bots'`. `NAV` in `AppShell.tsx` has Bot Directory after Status.
- The search input's value is the URL's `q` (up to 100 characters), and each keystroke replaces the history entry. The role filter uses the Ticket Queue's tab style.
- **Persona content.** The Penpot boards aren't in the repo or reachable from the build runner, so the 9 personas are the build's placeholders: Tessellate's values are the ones the proposal quotes from `A · Bot Profile` (`tess-4.1-turbo`, `v4.1.7`, `128k`, `0.2 (calm)`, Tier 2, 12,408, 4.2 s, "Industry avg: never", 4.6 / 5, 9,881), and GPT-ish 7, Lint Lad and Quorum-3 are the names already in the decision record (Q147). The other names, every other value and the order should be checked against the board by the content workstream (Q147), which renames them in this one file.
- Tests: `src/lib/bot-personas.test.ts`, `src/pages/BotDirectoryPage.test.tsx`, `src/pages/BotProfilePage.test.tsx`, `src/components/app/AppShell.test.tsx`; E2E `e2e/bots.spec.ts`, `e2e/not-found.spec.ts`, `e2e/a11y.spec.ts`.

## Security (trust-boundary: false)
`trust-boundary: false`. The change adds no API route, storage, auth or server-side input. The only inputs are the `role` and `q` query parameters and the `:handle` path segment, all handled in the browser: `role` is matched against 3 fixed values, `q` is compared as a plain substring and rendered only as the input's own value, and `:handle` is used only as a lookup key and never rendered (AC-008-7, AC-008-12). Every rendered string is our own content from the bundle, rendered as React text, never as HTML or a URL other than `/bots/{handle}` from the data. The server sees `/bots…` like any SPA path (`index.html`, `200`).

## Delta
- CHG-018 (archived in `changes/archive/CHG-018-bot-directory/`): created this spec with AC-008-1 to AC-008-15.
