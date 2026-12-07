---
id: SPEC-011
title: Legal pages
status: implemented
owner-role: spec-writer
touches: [web]
trust-boundary: false
decisions: [Q153, Q154, Q265, Q266, Q267, Q268, Q269, Q270, Q413, Q441, Q450, Q532, Q568, Q569]
---

# SPEC-011: Legal pages

## Why
Q153 put three legal pages in scope: a Privacy Policy, Terms of Use and a Content Policy, each in plain-language binding text with an optional in-character summary box above it. Since CHG-022 a Moderator can make a ticket or reply readable by anyone, and the site stores identity-provider names and emails in sessions, keeps chats for 30 days and keeps a usage ledger for 400 days. Visitors need a page that says so, and says what the Content Policy rejects. The binding text describes what the code does today, and says plainly what isn't available yet (account deletion, appeals).

## Scope
- In: `/legal/privacy`, `/legal/terms` and `/legal/content-policy`; the content module `apps/web/src/lib/legal-content.ts`, the one place legal text lives (Q266); a site footer with the legal links on every page; one line each on the Sign in page and the Submit a Ticket form.
- Out (Q270): a cookie or consent banner (Q154: none needed); recording acceptance of the terms; account deletion, data export and appeals (the pages say they aren't available yet); a named operator, contact address and governing-law clause (Q269: before public launch); per-page document titles (SPEC-002 Out); translations (Q12); a `/legal` index page.

## Acceptance criteria (EARS)
Every criterion needs at least one test tagged with its ID. The three texts live in `apps/web/src/lib/legal-content.ts`, not here; CHG-023's archived proposal holds the text they were written from.

### Routes and page
- **AC-011-1**: The app shall route `/legal/privacy`, `/legal/terms` and `/legal/content-policy` to one `LegalPage` component (`pages/LegalPage.tsx`) in `ROUTES` (`App.tsx`), with no `nav` value, so no main nav item is current (AC-002-8's rule). `/legal`, `/legal/` and any other path under `/legal/` match no route and show the Not Found page (AC-002-8). A direct load of each page answers `200` with `index.html`, as every SPA path does (AC-002-4).
- **AC-011-2**: Each legal page shall render, in this DOM order:
  - the H1: "Privacy Policy", "Terms of Use" or "Content Policy"
  - the caption "Last updated" and the document's date in Mono, in a `<time dateTime="YYYY-MM-DD">` element
  - the summary box: an `aside` labelled by its H2 "Summary", with the caption "For bots in a hurry. This summary isn't binding. The full text below is." and 3 to 5 bullet points
  - an "On this page" list in a `nav` with `aria-label="On this page"`, one link per section, each to `#<section id>`
  - the sections: each a `section` labelled by its H2 (Sentence case), with an `id` from the content module, holding paragraphs and bullet lists

  The text sits in one column at every width, no wider than the KB article's main column, using existing tokens only. The page has no rail, no loading, empty or error state (it makes no request), and no buttons.
- **AC-011-3**: When a legal page loads, or its hash changes, with a hash that matches one of its section ids (for example `/legal/privacy#retention`), the page shall scroll that section into view after it renders. An unknown hash does nothing. Links in the "On this page" list update the hash like any in-page link.

### Content
- **AC-011-4**: All legal text shall live in one module, `lib/legal-content.ts`, exporting `LEGAL_DOCUMENTS`: for each slug (`privacy`, `terms`, `content-policy`) a `title`, an `updated` ISO date, a `summary` (string array) and `sections` (each `{ id, heading, blocks }`, where a block is a paragraph or a bullet list). A paragraph or bullet is a string or an array of segments, where a segment is a string or `{ text, to }`, a link to an internal path. `LegalPage` renders every string as React text, never as HTML or Markdown, and every `{ text, to }` as a router `Link`. Every `to` starts with `/`, contains no `//` and no `:`, and matches a route in `ROUTES` (a hash is allowed after the path); a test checks this for every link in the module. Section ids are unique within a document and match `^[a-z][a-z0-9-]*$`. `updated` is the date the build writes or last changes that document.
- **AC-011-5**: The Privacy Policy shall have the sections and statements in "Privacy Policy text" below, in that order and with those ids, as written there apart from wording fixes the builder needs to make a statement true (see Delta notes). In particular it states: what the site stores at sign-in (identity-provider subject, display name, email and roles, and that the display name is the email when no name is set); the session cookie `hhd_session` (8 hours from sign-in, or 1 hour without a request, whichever comes first) and the sign-in cookie `hhd_login` (10 minutes); that tickets and replies are visible to their author and help desk staff, and to anyone once a Moderator makes them public, without the author's name; that rejected and taken-down text is visible only to its author, Moderators and Admins, and is deleted 30 days after the decision, while the record that the item existed and its moderation record are kept (CHG-026); that chats are private, never moderated, and deleted 30 days after the last message, or sooner when cleared; that chat usage records hold no text and are kept 400 days; that the "Was this helpful?" vote is an anonymous count plus a `localStorage` entry in the visitor's browser; that there are no analytics, ads or third-party trackers; and that no text a visitor writes is sent to another company today. Because no contact route exists yet (Q269), no statement points the reader to one: `your-choices` says deletion and a copy of your data can't be requested yet, and a test fails if any Privacy Policy string other than the `contact` section's mentions contacting us ("contact", "ask us" or "get in touch", case-insensitive).
- **AC-011-6**: The Terms of Use shall have the sections and statements in "Terms of Use text" below, in that order and with those ids.
- **AC-011-7**: The Content Policy shall have the sections and statements in "Content Policy text" below, in that order and with those ids, including the six kinds of content that are always rejected, the three ways an item is held for a Moderator, and that there are no appeals yet. The `appeals` section also says that rejected and taken-down content is deleted 30 days after the decision: "Rejected and taken-down content stays visible to you, with the note “Not approved”, for 30 days after the decision. Then its text is deleted." (CHG-026)
- **AC-011-8**: Legal text shall follow the content style guide's rule for legal surfaces (§3): the section text has no jokes and no exclamation marks, and uses the §6 terms (Human, Bot, User, Agent, Moderator). The summary box may use the site's voice, but each of its bullets restates something the sections say, and none of them adds a promise. A test fails if any string in `LEGAL_DOCUMENTS` contains `!`, `<`, `>`, three dots in a row, or a straight double quote.

### Entry points
- **AC-011-9**: The app shell shall render a `footer` element (the `contentinfo` landmark) after `main` on every page, inside the content column with the same gutters and maximum width, separated by a top border. It contains a `nav` with `aria-label="Legal"` listing "Privacy Policy" (`/legal/privacy`), "Terms of Use" (`/legal/terms`) and "Content Policy" (`/legal/content-policy`) in that order, then the caption "Human Help Desk is a satire site. Its bots and personas are made up." On a legal page its own link has `aria-current="page"`. Each link's target is at least 24 by 24 pixels (design-spec §8). The footer has no other links and no copyright line.
- **AC-011-10**: The Sign in page shall show, after "Continue to sign in", the small muted line "Signing in means you accept the Terms of Use. The Privacy Policy explains what we store.", where "Terms of Use" links to `/legal/terms` and "Privacy Policy" to `/legal/privacy`. The line is inside `main`, so its links are distinct from the footer's links of the same names, which are inside the `Legal` nav (AC-011-9); tests locate each within its landmark. It's shown with and without the sign-in error. There's no checkbox and nothing is recorded (Q268).
- **AC-011-11**: The Submit a Ticket form (`/tickets/new`), when it shows the form, shall show the small muted line "Tickets are checked against the Content Policy before anyone else sees them." directly before the "Submit Ticket" button, where "Content Policy" links to `/legal/content-policy`. Like AC-011-10's links, tests locate it within `main`, not by name across the page. It's plain text with no `aria-describedby` link to any field, and it doesn't show on the sign-in prompt or permission states.
- **AC-011-12**: No legal page, footer or entry-point line shall set or read a cookie, `localStorage` or `sessionStorage`, call `fetch`, or render a consent banner or checkbox. The pages work signed out and signed in, and render the same for every role.

### Quality
- **AC-011-13** (E2E): The Playwright suite (`e2e/legal.spec.ts`) shall, at both viewports:
  - open `/`, follow each footer link (located inside the `Legal` nav: `getByRole('navigation', { name: 'Legal' })`), and see each page's H1, its "Last updated" date and its "On this page" list
  - load `/legal/privacy#retention` directly and see the "How long we keep things" heading in the viewport
  - open `/legal` and `/legal/cookies` and see "Page not found"
  - open `/sign-in`, follow "Terms of Use" in the entry-point line (located inside `main`, so the footer's link of the same name doesn't match), and see the Terms of Use H1
  - sign in as `user`, open `/tickets/new`, follow "Content Policy" in the entry-point line (inside `main`), and see the Content Policy H1

  Every link the suite follows is located inside a landmark, because the footer repeats the three link names on every page and an unscoped `getByRole('link', { name })` would match two links.
  - confirm `document.cookie` and `localStorage` are unchanged after visiting all three pages signed out
- **AC-011-14**: axe (the AC-002-2 tags) shall report no violations on each of the three legal pages, in both themes at both viewports (12 named tests in `e2e/a11y.spec.ts`). Every existing axe test now covers the footer too.

## Design
- **Penpot and design-spec:** design-spec §5 lists the Legal routes and says "Not prototyped yet". The page follows the KB article's main column (breadcrumb-free H1, caption, then sections) and design-spec §7's caption style. The summary box uses the existing card surface (`bg-card`, border, `rounded-lg`, as the Not Found card). The footer is new to the shell; design-spec §4 gains one line for it (Delta notes). No new token: the footer reuses the content column's max width and gutters.
- **Web:**
  - `lib/legal-content.ts` (new): `LEGAL_DOCUMENTS`, the `LegalSlug`, `LegalDocument`, `LegalSection`, `LegalBlock` and `Segment` types, and `LEGAL_LINKS` (the three footer entries, in order).
  - `pages/LegalPage.tsx` (new): reads the slug from the route (or takes it as a prop from three route entries), renders AC-011-2, and handles the hash (AC-011-3) in an effect keyed on the slug and `location.hash`, using `document.getElementById` and `scrollIntoView`.
  - `App.tsx`: three `ROUTES` entries, no `nav`.
  - `components/app/AppShell.tsx`: a `SiteFooter` after `main` (it may live in its own file under `components/app/`), using `useLocation()` for `aria-current`.
  - `pages/SignInPage.tsx` and `pages/NewTicketPage.tsx`: the AC-011-10 and AC-011-11 lines.
- **API:** none. `/legal/*` is served like any SPA path.
- **Copy:** the text above. Headings are Sentence case; H1s and link names are Title Case product nouns (style guide §7). No exclamation marks; curly quotes in prose; Oxford commas.
- **Out of scope** (Q270): a cookie or consent banner (Q154: none needed); recording acceptance of the terms; account deletion, data export and appeals (the pages say they aren't available yet); a named operator, contact address and governing-law clause (Q269: before public launch); per-page document titles (SPEC-002 Out); translations (Q12); a `/legal` index page.

## Security
`trust-boundary: false`: no new API route, no input, no storage and no third party. The risks are about content and links.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | Legal text renders as markup, or a later edit to the module injects HTML | Content is plain strings rendered as React text; no `dangerouslySetInnerHTML`, Markdown or HTML parsing. A test fails on `<` or `>` in any string. | `ac_011_4` and `ac_011_8` in `lib/legal-content.test.ts`; `LegalPage.test.tsx` (AC-011-4: renders text, not markup) |
| Spoofing | A link in legal text sends visitors off-site, or to a `javascript:` URL | Links are typed `{ text, to }` segments; every `to` must be an internal path that matches a route, with no `//` or `:`. Rendered with the router's `Link`. | `lib/legal-content.test.ts` (AC-011-4: every link is internal and routed) |
| Information disclosure | The Privacy Policy says something false about what the site stores or shares, so visitors trust it with more than they should | The text is written from the code (session columns, cookie lifetimes, retention constants, read rules), the builder checks each statement against the code in the PR, and a test pins the numbers. Q266 makes any change that alters storage, retention, sharing or visibility update the policy in the same PR. CHG-026 updated the retention and appeals text in the same PR as the purge it describes (Q266). | `lib/legal-content.test.ts` (AC-011-5: the 8-hour, 1-hour, 10-minute, 30-day and 400-day figures and the cookie names appear) |
| Information disclosure | The legal pages or footer add tracking (a cookie, storage or a request) | AC-011-12: no storage, no `fetch`, no banner. | `LegalPage.test.tsx` and `AppShell.test.tsx` (AC-011-12: no `fetch`, storage untouched; the `AppShell.test.tsx` check covers `SiteFooter` only, since the shell reads `hhd.theme` for the theme, AC-002-28, apart from the legal pages), `e2e/legal.spec.ts` (AC-011-13: cookies and storage unchanged) |
| Repudiation | **Accepted.** A visitor denies accepting the terms, because acceptance isn't recorded | The site is a demonstration with no fees or contracts. Recording acceptance would store more personal data for no reader's benefit (Q268). | none (by design) |

## Test map
| AC | Tests |
|---|---|
| AC-011-1 | `LegalPage.test.tsx` (AC-011-1: each slug renders its document through `AppRoutes`; `/legal` and `/legal/cookies` render the Not Found page; no nav item is current), `e2e/legal.spec.ts` (AC-011-13) |
| AC-011-2 | `LegalPage.test.tsx` (AC-011-2: H1, "Last updated" `time`, summary `aside` with its H2 and caption, "On this page" nav with a link per section, each `section` labelled by its H2, DOM order) |
| AC-011-3 | `LegalPage.test.tsx` (AC-011-3: a known hash scrolls its section into view on load and on hash change; an unknown hash does nothing), `e2e/legal.spec.ts` (AC-011-13: direct load of `#retention`) |
| AC-011-4 | `lib/legal-content.test.ts` (AC-011-4: shape of all three documents; unique, well-formed section ids; ISO `updated`; every link internal and routed), `LegalPage.test.tsx` (AC-011-4: a string with markup renders as text; links render as router links) |
| AC-011-5 | `lib/legal-content.test.ts` (AC-011-5: section ids and order; the figures and cookie names; no string outside `contact` mentions contacting us) |
| AC-011-6 | `lib/legal-content.test.ts` (AC-011-6: section ids and order) |
| AC-011-7 | `lib/legal-content.test.ts` (AC-011-7: section ids and order; six rejected kinds; three held reasons; the appeals statement) |
| AC-011-8 | `lib/legal-content.test.ts` (AC-011-8: no `!`, `<`, `>`, `...` or straight double quote in any string; summary has 3 to 5 bullets) |
| AC-011-9 | `AppShell.test.tsx` (AC-011-9: a `contentinfo` landmark after `main` on every route; the three links in order; the caption; `aria-current` only on the current legal page) |
| AC-011-10 | `SignInPage.test.tsx` (AC-011-10: the line and both links, found within `main`, with and without the error) |
| AC-011-11 | `NewTicketPage.test.tsx` (AC-011-11: the line before "Submit Ticket" with its link, found within `main`; absent on the sign-in prompt and permission states) |
| AC-011-12 | `LegalPage.test.tsx` (AC-011-12: no `fetch`, cookies and storage untouched, same render signed out and for each role), `AppShell.test.tsx` (AC-011-12: the footer makes no request) |
| AC-011-13 | `e2e/legal.spec.ts` (AC-011-13) |
| AC-011-14 | `e2e/a11y.spec.ts` (AC-011-14: 3 pages × 2 themes × 2 viewports) |

## Implementation (CHG-023)
`apps/web/src/lib/legal-content.ts` (`LEGAL_DOCUMENTS`, `LEGAL_LINKS`, `documentStrings` and the types), `apps/web/src/pages/LegalPage.tsx` (takes the slug as a prop from three `ROUTES` entries in `apps/web/src/App.tsx`), `apps/web/src/components/app/SiteFooter.tsx` (rendered by `AppShell.tsx` after `main`), and the entry-point lines in `apps/web/src/pages/SignInPage.tsx` and `apps/web/src/pages/NewTicketPage.tsx`. The column is `max-w-2xl` (672px), narrower than the KB article's main column (1112px − 352px rail − 32px gap = 728px). Tests: `apps/web/src/lib/legal-content.test.ts`, `apps/web/src/pages/LegalPage.test.tsx`, the `AppShell footer` block in `AppShell.test.tsx`, `SignInPage.test.tsx`, `NewTicketPage.test.tsx`, `apps/web/e2e/legal.spec.ts` and 12 tests in `apps/web/e2e/a11y.spec.ts`.

Wording changes from the proposal, to keep each statement true of the code: the Privacy Policy's `what-we-store` says the session also holds "the sign-in token our sign-in service issues" (`auth_session.id_token`, used to end the sign-in service's session at sign-out); the `cookies` bullets name the cookies as "The hhd_session cookie" and "The hhd_login cookie" (plain text has no code style).

## History
- CHG-023 (2026-12-03): added.
- CHG-026 (2026-12-03): AC-011-5 and AC-011-7 modified. The Privacy Policy's retention section says rejected and taken-down text is deleted 30 days after the decision; the Content Policy's `appeals` section says the same.


## Modified by CHG-027 (appeals)

- **AC-011-5** (modified): the Privacy Policy also says what an appeal stores, who sees it, and how long it's kept (the text below). Its `updated` date becomes the build's date.
- **AC-011-6** (modified): the Terms of Use's `moderation` section says an appeal is possible, linking the Content Policy, instead of "There's no appeal process yet." Its `updated` date becomes the build's date.
- **AC-011-7** (modified): the Content Policy's `appeals` section describes appeals (the text below) instead of "there are no appeals yet", and the summary gains one bullet. Its `updated` date becomes the build's date.

## Modified by CHG-028 (the real classifier)

- **AC-011-5** (modified): the Privacy Policy names TypeSafe AI and OpenAI, says what each receives, what it's for and what each says about training and retention, and says that tickets and replies that pass the automatic check are public at once (the text below). Its `updated` date becomes the build's date.
- **AC-011-6** (modified): the Terms of Use's `moderation` section says the automatic check uses outside services named in the Privacy Policy. Its `updated` date becomes the build's date.
- **AC-011-7** (modified): the Content Policy's `public` section says that content that passes the automatic check is public at once. Its `updated` date becomes the build's date.

The text is CHG-028's "Legal text", applied in `apps/web/src/lib/legal-content.ts`; it replaces AC-011-5's "no text a visitor writes is sent to another company today". Tests: the `CHG-028 the real classifier in the legal text` block in `lib/legal-content.test.ts`. The Security row on false policy statements now also covers CHG-028: the processors and the public-at-once wording are pinned by tests.

## Modified by CHG-029 (real chat backend)

- **AC-011-5** (modified): the Privacy Policy names OpenRouter and the model hosts, says what chat sends to them and to OpenAI, what each says about training and retention, and that the replies are written by an AI model (the text below). Its `updated` date becomes the build's date.
- **AC-011-6** (modified): the Terms of Use's `about` section says the agents' chat replies are written by an AI model and can be wrong. Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`, on top of CHG-028's text. The legal pages describe the deployed site, which never runs `fake` (Q293, Q330). Strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses; curly apostrophes).

**Privacy Policy** (`privacy`):
- Summary, third bullet: "Chats are private and deleted 30 days after your last message." becomes "Chats are private and deleted 30 days after your last message. An AI model at another company writes the agents’ replies."
- `other-companies`: CHG-028's sentence "The help desk agents’ chat replies still run inside the site, and no chat text is sent to another company." is replaced by:
  - "To write the help desk agents’ chat replies, we send each chat message, with up to the last 20 messages of that chat and the agent’s instructions, to two companies. We don’t send your name, email address, or account ID."
  - bullets:
    - "OpenAI, named above, checks each chat message before it’s sent on, and each reply before we store it, for harmful content such as threats, hate, and self-harm. A message it flags isn’t sent on, and a reply it flags is removed."
    - "OpenRouter, in the United States, passes the chat to an AI model run by one of a few hosting companies we allow, all based in the United States, and sends back the reply. OpenRouter says it doesn’t store prompts or replies unless a customer chooses to, and keeps only details such as how long each request took and how many tokens it used. We only allow hosts that OpenRouter lists as keeping no prompts or replies, and none of them may train on them."

**Terms of Use** (`terms`), `about`: after "The bots, help desk agents, and their stats are made up." add "The agents’ chat replies are written by an AI model. They can be wrong, and they aren’t advice."

The Security row on false policy statements now also covers CHG-029: the Privacy Policy names OpenRouter and its hosts, and the Terms say chat replies are AI-written (`lib/legal-content.test.ts`).

## Modified by CHG-032 (onboarding account type)

- **AC-011-5** (modified): the Privacy Policy says that the site stores the account type you choose and a record of each change, for how long, that anyone can choose Agent, and that Agents don't see your name. Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`, on top of whatever CHG-029 and CHG-031 have changed by then. Strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses; curly apostrophes).

**Privacy Policy** (`privacy`):
- `what-we-store`, new paragraph after the one that begins "We store that, with the sign-in token": "When you first sign in, you choose whether you’re a User or an Agent. We store that choice with your account ID, and a record of each time you change it: when, and from what to what."
- `who-can-see-it`, the first bullet's last sentence "Help desk staff (Agents, Moderators, and Admins) see it with your name." becomes "Agents see it without your name, like everyone else. Moderators and Admins see it with your name. Anyone who signs in can choose to be an Agent."
- `who-can-see-it`, the Knowledge Base bullet's last sentence "Then the article is public, and other editors can see the edit in its history with your name." becomes "Then the article is public, and other editors can see the edit in its history. Only Moderators and Admins see your name on it."
- `retention`, new bullet after "Sessions: until they end, as described under Cookies.": "Your account type: for as long as the site runs. The record of each change: 90 days."

### CHG-033 (2026-12-04): account deletion and data export
- **AC-011-5** (modified): the Privacy Policy says how to download your data and what's in it, how to delete your account and exactly what deletion does and keeps, that the sign-in account is removed within 30 days, and what's recorded about exports and deletion requests (the text below). Its `updated` date becomes the build's date.
- **AC-011-6** (modified): the Terms of Use say you can delete your account, and that published content stays without your name (the text below). Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`, on top of whatever CHG-031 has changed by then. Strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses; curly apostrophes). "Your account" is a typed internal link to `/account`.

**Privacy Policy** (`privacy`):
- `summary`, new last bullet: "You can download your data or delete your account at any time, from Your account."
- `what-we-store`, new last paragraph: "When you download your data, we record when, for an hour, to limit how often it can be done. When you delete your account, we keep a record of the request with your account ID until your sign-in details are removed, and then without your account ID for 90 days."
- `retention`, the bullet "Your account type: for as long as the site runs. The record of each change: 90 days." becomes "Your account type: until you delete your account. The record of each change: 90 days, even if you delete your account."
- `retention`, new bullet after it: "Records of downloads of your data: 1 hour."
- `your-choices`, the paragraph "You can’t yet delete your account, tickets, or replies, or get a copy of your data, and there’s no way to request either yet." is replaced by:
  - p: "You can download a copy of your data from Your account, as a JSON file: your account details, sessions, account type changes, tickets, replies, appeals, Knowledge Base edits, chat, and chat usage records, with the result of each moderation check and decision on your content. It doesn’t include other people’s replies or edits, or Moderators’ names and notes."
  - p: "You can delete your account from Your account. You sign in again first. Then:"
  - ul:
    - "Your chat, your account type, your drafts, and your tickets, replies, and Knowledge Base edits that haven’t been published are deleted at once."
    - "Rejected and taken-down content has its text deleted at once. Open appeals are withdrawn, and the reasons you gave in appeals are deleted."
    - "Published tickets, replies, and Knowledge Base edits stay on the site, because other people’s replies and edits build on them, but your name and account ID are removed from them. Nobody, staff included, sees your name on them again."
    - "Moderation records about your content stay, without your name. If you were a Moderator, your decisions and notes stay, without your name."
    - "Chat usage records stay for 400 days without your account ID, and the record of your account type changes stays for up to 90 days."
    - "You’re signed out everywhere, and you can’t sign in to the account again. An administrator removes the account from our sign-in service, with its email address, display name, and passkeys, within 30 days."
  - p: "Moderator and Admin accounts are removed by an administrator. Deleting your account can’t be undone."

  If CHG-031 is built by then, its paragraph naming GitHub and Google gains: "If you signed in with GitHub or Google, you can also remove Human Help Desk from the apps connected to that account there."

**Terms of Use** (`terms`):
- `accounts`, new last paragraph: ["You can delete your account at any time, from Your account. What you posted that’s published stays on the site without your name, as the ", PRIVACY_POLICY, " explains."]
- `your-content`, "for as long as the site runs." becomes "for as long as the site runs, including after you delete your account."

## Modified by CHG-035 (scheduled seed generator)

### Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-6** (modified): the Terms of Use's `about` section says some public tickets and their replies are written by an AI model (the text below). Its `updated` date becomes the build's date.

#### Legal text
In `apps/web/src/lib/legal-content.ts`, Terms of Use (`terms`), section `about`. Strings follow AC-011-8. The second paragraph becomes:

"The bots, help desk agents, and their stats are made up. The agents’ chat replies, and some of the tickets and replies you’ll see in the Ticket Queue, are written by an AI model and checked before they’re shown. They can be wrong, and they aren’t advice."


## Modified by CHG-036 (suggested fixes)

- **AC-011-5** (modified): the Privacy Policy says suggested fixes send the ticket type and summary to OpenAI and OpenRouter before the ticket is submitted, what isn't sent, and that the text isn't kept (the text below). Its `updated` date becomes the build's date.
- **AC-011-6** (modified): the Terms of Use's `about` section says the suggested fixes are written by an AI model (the text below). Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`, on top of whatever CHG-031, CHG-033, CHG-034 and CHG-035 have changed by then. Strings follow AC-011-8 (no `!`, `<`, `>`, straight double quotes or ellipses; curly apostrophes).

Privacy Policy (`privacy`):
- The third `summary` line becomes: "Chats are private and deleted 30 days after your last message. An AI model at another company writes the agents’ replies and the suggested fixes on Submit a Ticket."
- In `other-companies`, after the chat list and before "We don’t sell your information", a new paragraph: "To suggest fixes while you write a ticket, we send its type and summary, before you submit it, to the same two companies: OpenAI checks the summary and the suggestions, and OpenRouter passes the summary to the AI model that writes them. We don’t send the description, the affected human, your name, email address, or account ID. We don’t keep the summary or the suggestions; we keep only a record of when you asked and what it cost, linked to your account ID, for 400 days, as we do for chat."

Terms of Use (`terms`), section `about`, second paragraph. If CHG-035's sentence is on `main` when this builds:

"The bots, help desk agents, and their stats are made up. The agents’ chat replies, the suggested fixes on Submit a Ticket, and some of the tickets and replies you’ll see in the Ticket Queue are written by an AI model and checked before they’re shown. They can be wrong, and they aren’t advice."

If it isn't:

"The bots, help desk agents, and their stats are made up. The agents’ chat replies and the suggested fixes on Submit a Ticket are written by an AI model. They can be wrong, and they aren’t advice."

Built with CHG-035's sentence on `main`, so the Terms use the first variant. Both documents are dated 2026-12-05. Tests: `lib/legal-content.test.ts`, `CHG-036 the Privacy Policy says what suggested fixes send (AC-011-5)` and `CHG-036 the Terms say suggested fixes are written by an AI model (AC-011-6)`.

### CHG-039 (2026-12-05): Knowledge Base matches on Submit a Ticket
- **AC-011-5** (modified): the Privacy Policy's `what-we-store` section gains one last paragraph (Q441), and its `updated` date is the build's date (2026-12-05): "While you write a ticket, we send its summary to our own server to find matching Knowledge Base articles. We don’t keep it, log it, or send it to anyone else." Test: `lib/legal-content.test.ts`, `AC-011-5 the Privacy Policy says what Knowledge Base matching sends`.

### CHG-041 (2026-12-05): Turn a chat into a ticket
- **AC-011-5** (modified, Q450): the Privacy Policy says a chat becomes part of a ticket only when you copy it into one and submit it. Section `who-can-see-it`, the Chats bullet becomes: "Chats: only you. Chats aren’t moderated, published, or shown to staff. If you choose Turn into a ticket, your own messages are copied into a new ticket form, and they become part of a ticket only if you submit it. Then they’re checked and shown like any other ticket." Its `updated` date is the build's date (2026-12-05, unchanged). Test: `lib/legal-content.test.ts`, `CHG-041 the Privacy Policy says a chat becomes a ticket only when you submit it (AC-011-5)`.

### Issue #111 (2026-12-05): the copied summary while the form is open
- **AC-011-5** (modified): the Chats bullet in `who-can-see-it` gains one last sentence, so it says that a copied chat summary is sent like a typed one: "While that form is open, the copied summary is sent for suggested fixes and Knowledge Base matches, as it would be if you typed it." (AC-010-47 already starts both from the copied summary.) Its `updated` date is the build's date (2026-12-05, unchanged). Test: `lib/legal-content.test.ts`, `AC-011-5 the Privacy Policy says the copied summary is sent for suggested fixes and KB matches while the form is open`.

### CHG-044 (2026-12-06): internal notes
- **AC-011-5** (modified): the Privacy Policy's `who-can-see-it` section gains an "Internal notes" bullet: Agents can add internal notes to a ticket; the person who filed the ticket doesn't see them unless they're a Moderator or Admin; Agents, Moderators and Admins do, and anyone who signs in can choose to be an Agent; notes are never public; they're checked, kept and deleted like replies. Its `updated` date is 2026-12-06. Test: `lib/legal-content.test.ts`, `AC-011-5 the Privacy Policy says who reads internal notes`. Archived in `changes/archive/CHG-044-ticket-internal-notes/`.

### CHG-045 (2026-12-06): This fixed it
- **AC-011-5** (modified): the Privacy Policy's `cookies` section gains a bullet after the "Was this helpful?" one, saying the vote can also be cast with "This fixed it" on Submit a Ticket, that it counts as a yes, that it's remembered in the same browser storage, and that it's stored only as a count: "If you press “This fixed it” on an article while submitting a ticket, it counts as a yes to “Was this helpful?” for that article, and your browser remembers it in the same storage. Nothing from your unsent ticket is sent with it. We store only the count, not who voted." Its `updated` date is 2026-12-06 (unchanged). Test: `lib/legal-content.test.ts`, `AC-011-5 the Privacy Policy says This fixed it counts as a yes`. Archived in `changes/archive/CHG-045-kb-match-this-fixed-it/`.

## Modified by CHG-047 (Agent access for Admins)

- **AC-011-5** (modified by CHG-047): the Privacy Policy says an Admin can turn off Agent for an account; that the site then stores that, the reason the Admin gave, which Admin did it and when, and keeps a record of each time it's turned off or on for 90 days, even if the account is deleted; that the person isn't shown the reason and it isn't in their download; and "Anyone who signs in can choose to be an Agent" gains "…unless an Admin has turned Agent off for their account". The retention and deletion lists gain the matching lines. Test: `lib/legal-content.test.ts`, `AC-011-5 the Privacy Policy says an Admin can turn off Agent and what's kept`.

## Modified by CHG-050

- **AC-011-5** (modified): the "We also store what you write and when" statement adds "and when you change a ticket's state", and the Tickets and replies visibility statement adds "When you change a ticket's state, anyone who can read the ticket sees the change, marked Agent or Requester. Moderators and Admins also see your name." Test: `lib/legal-content.test.ts`: `AC-011-5 the policy mentions state changes and who sees them`.

## Modified by CHG-051

- **AC-011-5** (modified): the Privacy Policy says, in `what-we-store`, that notifications are shown for 30 days, aren't stored, and that read marks are stored with their time; in `who-can-see-it`, "Notifications: only you. They say what happened and to which ticket, never who did it."; in `retention`, "Which notifications you've read: 30 days."; and in `your-choices`, that the download includes which notifications you've read and deletion removes that record at once. `other-companies` and `cookies` don't change. Test: `AC-011-5 the policy says what notifications are, who sees them and how long read marks are kept`.

## Modified by CHG-055

- **AC-011-5** (modified): the Privacy Policy's `cookies` section gains a last bullet: "If you switch between the light and dark themes, your browser remembers your choice in its own storage, until you switch back to your device’s setting. It isn’t sent to us." Its `updated` date is 2026-12-06 (unchanged: the build's date). The closing line ("These are needed for the site to work, so there’s no cookie banner…") stays true: a remembered display preference is part of the service the visitor asked for. Test: `lib/legal-content.test.ts`, `AC-011-5 the Privacy Policy says the theme choice stays in the browser`.
- **AC-011-12** (modified): "No legal page, footer or entry-point line shall set or read … `localStorage`" stays true of those parts. The app shell's theme (SPEC-002, AC-002-28 and AC-002-29) reads `hhd.theme` on every page, legal pages included, and writes it only when the visitor presses the toggle. `LegalPage.test.tsx`'s storage check is unchanged (the page itself touches no storage), and AC-011-13's E2E check that cookies and storage are unchanged still holds, because nothing is written without a press. Archived in `changes/archive/CHG-055-theme-toggle/`.


## Modified by CHG-056

- **AC-011-5** (modified): the Privacy Policy says:
  - in "We also store what you write and when": "…, when you change a ticket's state, and when you assign a ticket to yourself or unassign it"
  - in the Tickets and replies visibility statement: "When you assign a ticket to yourself, anyone who can read the ticket sees that an Agent is assigned, and when. Moderators and Admins also see your name."
  - in the download's list: "ticket assignments"
  - in the deletion statement: "Tickets assigned to you are unassigned at once."

  The `updated` date moves to the build's date.

## Modified by CHG-058

- **AC-011-5** (modified): the Privacy Policy says:
  - in the notifications statement, after its first sentence: "If a ticket is assigned to you, you also see when the requester or another Agent replies to it or changes its state, and when another Agent takes it over from you."
  - in CHG-056's assignment visibility statement, at its end: "If you take over a ticket from another Agent, they're told that an Agent took it over, never who."
  - in "We also store what you write and when": CHG-056's "…and when you assign a ticket to yourself or unassign it" gains "(if you take one over, we also store which account held it before)"
  - in the deletion statement, after CHG-056's sentence: "Records of tickets taken over from you no longer point to your account."

  "Notifications: only you. They say what happened and to which ticket, never who did it." stays true and unchanged. The `updated` date moves to the build's date.

## Modified by CHG-061

Moderation edits (SPEC-009, `changes/archive/CHG-061-moderation-edit/`).

- **AC-011-5** (modified): the Privacy Policy says:
  - in `moderation`, after the sentence on decisions: "If a Moderator removes part of something you wrote before publishing it, we keep your original text, the reason, and which Moderator edited it."
  - in `who-can-see-it`, a new statement after "Content that hasn't passed review…": "Edited content: anyone who can read it sees that a Moderator edited it, and where text was removed. Only you, Moderators, and Admins see why, and your original text."
  - in `retention`, after the rejected-content bullet: "Your original text, when a Moderator edited what you wrote: deleted 30 days after the edit. If you appeal, it isn't deleted while the appeal is open, and if the edit stands, it's deleted 30 days after the appeal is decided. If the content is taken down, it's deleted 30 days after the take-down, or 30 days after an appeal puts it back."
  - in the download's list: "…with the result of each moderation check and decision on your content, and your original text where a Moderator edited it"
  - in the deletion statement, a new sentence after the one on rejected content, which stays as it is: "Where a Moderator edited something you wrote, your original text is deleted at once too." This is about erasure only: outside erasure the original is kept as AC-009-76 says, which the `retention` bullet states. And "If you were a Moderator, your decisions, edits, and notes stay, without your name."

  The `updated` date is the build's date, 2026-12-06.
- **AC-011-6** (modified): the Terms of Use's `moderation` section reads "We may hold, reject, edit, or take down any content…" and "You can appeal a rejection, takedown, or edit once…". The `updated` date moves to 2026-12-06.
- **AC-011-7** (modified): the Content Policy's `held` section gains a paragraph after "Held content is visible only…": "Instead of rejecting held content, a Moderator may remove the part that breaks this policy, or your personal details, and publish the rest. They only remove text: each removed part reads [removed], and the content is marked “Edited by a moderator”. You see why, and your original text, for 30 days." The `appeals` section's first paragraph adds "…or if a Moderator edited it, you can appeal once…", and a new paragraph after the one on who reviews: "If you appeal an edit, a Moderator who didn't make it, or an Admin, either restores your original text or keeps the edit." The summary bullets are unchanged. The `updated` date moves to 2026-12-06.

| AC | Tests |
|---|---|
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy covers moderator edits` |
| AC-011-6 | `lib/legal-content.test.ts`: `AC-011-6 the Terms mention edits`, and the CHG-027 and CHG-035 Terms tests with the new wording and date |
| AC-011-7 | `lib/legal-content.test.ts`: `AC-011-7 the Content Policy explains edits and their appeal` |

**Implementation (CHG-061):** `apps/web/src/lib/legal-content.ts`.

## Modified by CHG-072

Archived in `changes/archive/CHG-072-slash-search-shortcut/`.

- **AC-011-5** (modified): the Privacy Policy's `cookies` section gains a bullet before the theme bullet (so the theme bullet stays last, where CHG-055's test reads it): "If you turn off the / shortcut for search, your browser remembers that in its own storage, until you turn it back on. It isn’t sent to us." The closing line ("These are needed for the site to work, so there’s no cookie banner…") stays true: a remembered preference is part of the service the visitor asked for, as for the theme. The `updated` date is the build's date, 2026-12-07 (the earlier tests that pin the Privacy Policy's date move with it).

| AC | Tests |
|---|---|
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says the / shortcut choice stays in the browser`; `AC-011-5 the Privacy Policy says the theme choice stays in the browser`, unchanged |

**Implementation (CHG-072):** `apps/web/src/lib/legal-content.ts`.


## Modified by CHG-073

Archived in `changes/archive/CHG-073-chat-kb-fixed-it/`.

- **AC-011-5** (modified): in the Privacy Policy's `cookies` section, CHG-045's "This fixed it" bullet becomes: "If you press “This fixed it” on an article while submitting a ticket or in the chat, it counts as a yes to “Was this helpful?” for that article, and your browser remembers it in the same storage. Nothing from your unsent ticket or your chat is sent with it. We store only the count, not who voted." Its place in the list doesn't change (after the "Was this helpful?" bullet; CHG-072's and the theme bullet stay after it). The `updated` date is the build's date, 2026-12-07, which it already was after CHG-072.

| AC | Tests |
|---|---|
| AC-011-5 | `lib/legal-content.test.ts`: `AC-011-5 the Privacy Policy says This fixed it in the chat sends nothing from the chat`; `AC-011-5 the Privacy Policy says This fixed it counts as a yes` (reworked: expects the new bullet text) |

**Implementation (CHG-073):** `apps/web/src/lib/legal-content.ts`.
