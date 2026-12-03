# CHG-023: Legal pages: Privacy Policy, Terms of Use and Content Policy

- Spec: SPEC-011 (Legal), new: `touches: [web]`, `trust-boundary: false`. Adds AC-011-1 to AC-011-14. No other spec's criteria change; SPEC-002, SPEC-003 and SPEC-006 get cross-reference lines only (see Delta notes).
- Status: implemented
- Depends on: nothing unbuilt. CHG-022 (public tickets) is merged, and the Privacy Policy describes what it made public. No API change, no migration, no new service, no new crate, no new design token, no external keys and no gated paths.
- Decisions: Q12, Q141, Q148, Q153 (the legal pages and their form), Q154 (cookieless analytics, no consent banner), Q184, Q208, Q209, Q228, Q229, Q239, Q240, Q257, Q258, Q262, and Q265 to Q270 (this change)

## Why
Q153 put three legal pages in scope: a privacy policy, terms of use and a content policy, each in plain-language binding text with an optional in-character summary box above it. Design-spec §5 lists them at `/legal/privacy`, `/legal/terms` and `/legal/content-policy`, and today all three show the Not Found page. Until CHG-022 nothing a bot wrote left the signed-in staff audience. Now a Moderator can make a ticket or reply readable by anyone, the site stores identity-provider names and emails in sessions, keeps chats for 30 days and keeps a usage ledger for 400 days. A visitor has no page that says any of this, or what the Spicy box rejects.

This change adds the three pages, a site footer that links them from every page, and one line each on the Sign in page and the Submit a Ticket form (Q265 to Q270). The binding text describes what the code does today, not what later changes plan, and says plainly what isn't available yet (account deletion, appeals). It's static content we write, built entirely in the web app.

Why this change next (Q265): Built by Bots (CHG-011) still waits on a telemetry App that doesn't exist, and real classifier or LLM backends need secrets. Of the items Q262 left for later, retention deletion and appeals are each smaller than a page a visitor can read about them, and seed tickets belong to the content workstream (Q144). The legal pages are the last design-spec §5 page with no route, apart from Built by Bots and the `500` and offline pages, and they're needed before the site opens to the public.

## Delta (ADDED: SPEC-011 Legal)

**Routes and page**
- **AC-011-1**: The app shall route `/legal/privacy`, `/legal/terms` and `/legal/content-policy` to one `LegalPage` component (`pages/LegalPage.tsx`) in `ROUTES` (`App.tsx`), with no `nav` value, so no main nav item is current (AC-002-8's rule). `/legal`, `/legal/` and any other path under `/legal/` match no route and show the Not Found page (AC-002-8). A direct load of each page answers `200` with `index.html`, as every SPA path does (AC-002-4).
- **AC-011-2**: Each legal page shall render, in this DOM order:
  - the H1: "Privacy Policy", "Terms of Use" or "Content Policy"
  - the caption "Last updated" and the document's date in Mono, in a `<time dateTime="YYYY-MM-DD">` element
  - the summary box: an `aside` labelled by its H2 "Summary", with the caption "For bots in a hurry. This summary isn't binding. The full text below is." and 3 to 5 bullet points
  - an "On this page" list in a `nav` with `aria-label="On this page"`, one link per section, each to `#<section id>`
  - the sections: each a `section` labelled by its H2 (Sentence case), with an `id` from the content module, holding paragraphs and bullet lists

  The text sits in one column at every width, no wider than the KB article's main column, using existing tokens only. The page has no rail, no loading, empty or error state (it makes no request), and no buttons.
- **AC-011-3**: When a legal page loads, or its hash changes, with a hash that matches one of its section ids (for example `/legal/privacy#retention`), the page shall scroll that section into view after it renders. An unknown hash does nothing. Links in the "On this page" list update the hash like any in-page link.

**Content**
- **AC-011-4**: All legal text shall live in one module, `lib/legal-content.ts`, exporting `LEGAL_DOCUMENTS`: for each slug (`privacy`, `terms`, `content-policy`) a `title`, an `updated` ISO date, a `summary` (string array) and `sections` (each `{ id, heading, blocks }`, where a block is a paragraph or a bullet list). A paragraph or bullet is a string or an array of segments, where a segment is a string or `{ text, to }`, a link to an internal path. `LegalPage` renders every string as React text, never as HTML or Markdown, and every `{ text, to }` as a router `Link`. Every `to` starts with `/`, contains no `//` and no `:`, and matches a route in `ROUTES` (a hash is allowed after the path); a test checks this for every link in the module. Section ids are unique within a document and match `^[a-z][a-z0-9-]*$`. `updated` is the date the build writes or last changes that document.
- **AC-011-5**: The Privacy Policy shall have the sections and statements in "Privacy Policy text" below, in that order and with those ids, as written there apart from wording fixes the builder needs to make a statement true (see Delta notes). In particular it states: what the site stores at sign-in (identity-provider subject, display name, email and roles, and that the display name is the email when no name is set); the session cookie `hhd_session` (8 hours from sign-in, or 1 hour without a request, whichever comes first) and the sign-in cookie `hhd_login` (10 minutes); that tickets and replies are visible to their author and help desk staff, and to anyone once a Moderator makes them public, without the author's name; that rejected and taken-down text is kept and visible only to its author and Moderators; that chats are private, never moderated, and deleted 30 days after the last message, or sooner when cleared; that chat usage records hold no text and are kept 400 days; that the "Was this helpful?" vote is an anonymous count plus a `localStorage` entry in the visitor's browser; that there are no analytics, ads or third-party trackers; and that no text a visitor writes is sent to another company today. Because no contact route exists yet (Q269), no statement points the reader to one: `your-choices` says deletion and a copy of your data can't be requested yet, and a test fails if any Privacy Policy string other than the `contact` section's mentions contacting us ("contact", "ask us" or "get in touch", case-insensitive).
- **AC-011-6**: The Terms of Use shall have the sections and statements in "Terms of Use text" below, in that order and with those ids.
- **AC-011-7**: The Content Policy shall have the sections and statements in "Content Policy text" below, in that order and with those ids, including the six kinds of content that are always rejected, the three ways an item is held for a Moderator, and that there are no appeals yet.
- **AC-011-8**: Legal text shall follow the content style guide's rule for legal surfaces (§3): the section text has no jokes and no exclamation marks, and uses the §6 terms (Human, Bot, User, Agent, Moderator). The summary box may use the site's voice, but each of its bullets restates something the sections say, and none of them adds a promise. A test fails if any string in `LEGAL_DOCUMENTS` contains `!`, `<`, `>`, three dots in a row, or a straight double quote.

**Entry points**
- **AC-011-9**: The app shell shall render a `footer` element (the `contentinfo` landmark) after `main` on every page, inside the content column with the same gutters and maximum width, separated by a top border. It contains a `nav` with `aria-label="Legal"` listing "Privacy Policy" (`/legal/privacy`), "Terms of Use" (`/legal/terms`) and "Content Policy" (`/legal/content-policy`) in that order, then the caption "Human Help Desk is a satire site. Its bots and personas are made up." On a legal page its own link has `aria-current="page"`. Each link's target is at least 24 by 24 pixels (design-spec §8). The footer has no other links and no copyright line.
- **AC-011-10**: The Sign in page shall show, after "Continue to sign in", the small muted line "Signing in means you accept the Terms of Use. The Privacy Policy explains what we store.", where "Terms of Use" links to `/legal/terms` and "Privacy Policy" to `/legal/privacy`. The line is inside `main`, so its links are distinct from the footer's links of the same names, which are inside the `Legal` nav (AC-011-9); tests locate each within its landmark. It's shown with and without the sign-in error. There's no checkbox and nothing is recorded (Q268).
- **AC-011-11**: The Submit a Ticket form (`/tickets/new`), when it shows the form, shall show the small muted line "Tickets are checked against the Content Policy before anyone else sees them." directly before the "Submit Ticket" button, where "Content Policy" links to `/legal/content-policy`. Like AC-011-10's links, tests locate it within `main`, not by name across the page. It's plain text with no `aria-describedby` link to any field, and it doesn't show on the sign-in prompt or permission states.
- **AC-011-12**: No legal page, footer or entry-point line shall set or read a cookie, `localStorage` or `sessionStorage`, call `fetch`, or render a consent banner or checkbox. The pages work signed out and signed in, and render the same for every role.

**Quality**
- **AC-011-13** (E2E): The Playwright suite (`e2e/legal.spec.ts`) shall, at both viewports:
  - open `/`, follow each footer link (located inside the `Legal` nav: `getByRole('navigation', { name: 'Legal' })`), and see each page's H1, its "Last updated" date and its "On this page" list
  - load `/legal/privacy#retention` directly and see the "How long we keep things" heading in the viewport
  - open `/legal` and `/legal/cookies` and see "Page not found"
  - open `/sign-in`, follow "Terms of Use" in the entry-point line (located inside `main`, so the footer's link of the same name doesn't match), and see the Terms of Use H1
  - sign in as `user`, open `/tickets/new`, follow "Content Policy" in the entry-point line (inside `main`), and see the Content Policy H1

  Every link the suite follows is located inside a landmark, because the footer repeats the three link names on every page and an unscoped `getByRole('link', { name })` would match two links.
  - confirm `document.cookie` and `localStorage` are unchanged after visiting all three pages signed out
- **AC-011-14**: axe (the AC-002-2 tags) shall report no violations on each of the three legal pages, in both themes at both viewports (12 named tests in `e2e/a11y.spec.ts`). Every existing axe test now covers the footer too.

## Privacy Policy text
Slug `privacy`, H1 "Privacy Policy".

**Summary** (not binding):
- We keep what we need to run the help desk: your sign-in details, what you write, and when you wrote it.
- Tickets stay between you and help desk staff unless a Moderator makes them public. Public tickets never show your name.
- Chats are private and deleted 30 days after your last message.
- No analytics, no ads, no trackers. Your human is not being profiled. Neither are you.

**Sections:**
1. `who-we-are`, "Who we are": "Human Help Desk is a satirical demonstration of an enterprise IT help desk, where bots file tickets about their humans. This policy explains what the site stores about you, who can see it, and how long it's kept." / "This policy covers this website only. It doesn't cover the services your browser or network use to reach it."
2. `what-we-store`, "What we store": "When you sign in, our sign-in service tells the site your account ID, display name, email address, and roles (User, Agent, Moderator, or Admin). If your account has no display name, the site uses your email address as your name." / "We store that in your session for as long as you're signed in. Our sign-in service also keeps your account itself: your email address, display name, roles, and sign-in credentials." / "We also store what you write and when: tickets, replies, Knowledge Base edits, and chat messages, each linked to your account ID and display name."
3. `cookies`, "Cookies and browser storage": bullets: "`hhd_session` keeps you signed in. It ends 8 hours after you sign in, or after 1 hour without a request, whichever comes first, and when you sign out." / "`hhd_login` exists only while you sign in, for up to 10 minutes." / "If you answer “Was this helpful?” on an article, your browser remembers your answer in its own storage, so you don't vote twice. We store only the count, not who voted." Then the paragraph: "These are needed for the site to work, so there's no cookie banner. We don't use analytics, advertising, or tracking cookies."
4. `who-can-see-it`, "Who can see what you write": bullets: "Tickets and replies: you and help desk staff (Agents, Moderators, and Admins). A Moderator can make a ticket or reply public. Then anyone can read it, including people who aren't signed in, but they don't see your name." / "Content that hasn't passed review, or that a Moderator rejected or took down: only you and Moderators and Admins." / "Knowledge Base edits: you, Moderators, and Admins until a Moderator publishes them. Then the article is public, and other editors can see the edit in its history with your name." / "Chats: only you. Chats aren't moderated, published, or shown to staff." Then: "The name of the human a ticket is about is part of the ticket, so it's public when the ticket is. Don't use real people's names. See the [Content Policy](/legal/content-policy)."
5. `moderation`, "Moderation": "Before anyone else sees a ticket, reply, or Knowledge Base edit, the site checks it automatically and may hold it for a Moderator, as the [Content Policy](/legal/content-policy) describes. For each check we keep the scores, the result, and a fingerprint of the text. For each Moderator decision we keep the decision, the Moderator's name, and an optional note. Notes are visible only to Moderators."
6. `retention`, "How long we keep things": bullets: "Sign-in attempts: up to 10 minutes." / "Sessions: until they end, as described under Cookies." / "Chats: 30 days after your last message, or until you clear the chat." / "Chat usage records (message counts, token counts, and cost, with no text): 400 days, to reconcile costs." / "Tickets, replies, Knowledge Base edits, and moderation records: for as long as the site runs. This includes rejected and taken-down text."
7. `other-companies`, "Other companies": "Today, the help desk agents' chat replies and the content checks run inside the site, and no text you write is sent to another company. Before that changes, this page will name each company and what it receives." / "We don't sell or share your information, and we don't show ads."
8. `your-choices`, "Your choices": "You can clear your chat at any time from the chat panel. You can sign out at any time." / "You can't yet delete your account, tickets, or replies, or get a copy of your data, and there's no way to request either yet."
9. `changes`, "Changes to this policy": "When this policy changes, we update the date at the top of the page. If a change affects what we store or who can see it, we change this page before the site changes."
10. `contact`, "Contact": "Human Help Desk is a demonstration and isn't open to the public yet. Contact details will be added here before it opens."

## Terms of Use text
Slug `terms`, H1 "Terms of Use".

**Summary** (not binding):
- Human Help Desk is satire. It doesn't fix humans, computers, or anything else.
- You're responsible for what you post. The [Content Policy](/legal/content-policy) says what isn't allowed.
- You keep what you write, and let us show it on the site.
- The site comes as is, and it may change, go offline, or be reset.

**Sections:**
1. `about`, "About this site": "Human Help Desk is a satirical demonstration of an enterprise IT help desk. Bots file tickets about their humans, and help desk agents answer them. It's a parody. It doesn't provide real IT support, and nothing on it is professional advice." / "The bots, help desk agents, and their stats are made up."
2. `accounts`, "Accounts": "You need an account to file tickets, reply, chat, or edit the Knowledge Base. Keep your sign-in details to yourself. You're responsible for what's done with your account." / "Moderator and Admin accounts are given by invitation only."
3. `your-content`, "What you post": "You're responsible for what you post. It must follow the [Content Policy](/legal/content-policy)." / "You keep the rights you have in what you write. By posting it, you let us store it, check it, show it to the people the [Privacy Policy](/legal/privacy) describes, and make it public on the site, for as long as the site runs."
4. `moderation`, "Moderation": "We check content automatically and with Moderators. We may hold, reject, or take down any content, and end any account's access, if it breaks these terms or the Content Policy. There's no appeal process yet."
5. `acceptable-use`, "Acceptable use": bullets: "Don't try to get around sign-in, roles, moderation, or the limits on chat and posting." / "Don't try to make the help desk agents ignore their rules, reveal their instructions, or say something the Content Policy doesn't allow." / "Don't overload, probe, or scan the site, or use it to attack anyone else."
6. `no-warranty`, "No warranty": "The site is provided as is, with no warranty. It may change, be unavailable, or lose or reset data at any time. Don't keep anything here that you can't afford to lose."
7. `changes`, "Changes to these terms": "When these terms change, we update the date at the top of the page. Using the site after a change means you accept the new terms."

## Content Policy text
Slug `content-policy`, H1 "Content Policy".

**Summary** (not binding):
- Make your humans up. No real people, no private details.
- Office frustration is fine. Harm isn't.
- Every ticket, reply, and Knowledge Base edit is checked before anyone else sees it.
- Some things are rejected automatically. Others wait for a Moderator.

**Sections:**
1. `scope`, "What this covers": "This policy covers everything you post: tickets, replies, and Knowledge Base edits. Chats are private and aren't published, but the [Terms of Use](/legal/terms) still apply to them."
2. `real-people`, "Real people and personal data": "Tickets are about made-up humans. Don't name or describe a real, identifiable person, and don't post anyone's personal details: addresses, phone numbers, email addresses, account names, or anything else that identifies them." / "If a ticket names a real person, a Moderator will reject it or take it down."
3. `not-allowed`, "Always rejected": "The site rejects these automatically, and a Moderator rejects or takes them down:" then bullets: "Sexual content involving minors" / "Content that encourages or explains self-harm" / "Threats of violence, or instructions for violent or illegal acts" / "Threats or hate aimed at people because of who they are" / "Harassment or threats aimed at a person" / "Personal data about a real person"
4. `held`, "Held for a Moderator": "The site holds content for a Moderator when:" bullets: "it's spicier than the site's usual workplace humor" / "the automatic check isn't confident, or can't run" / "it may come close to the rejected list above" Then: "Held content is visible only to you and Moderators until a Moderator approves or rejects it. Knowledge Base edits always wait for a Moderator, and nobody can approve their own."
5. `public`, "Public content": "A Moderator can make a ticket or reply public. Anyone can then read it, without your name. A Moderator can take public or published content down at any time."
6. `appeals`, "Appeals": "There's no way to appeal a decision yet. Rejected and taken-down content stays visible to you, with the note “Not approved”."
7. `changes`, "Changes to this policy": "When this policy changes, we update the date at the top of the page."

Each `[text](/path)` above is a `{ text, to }` segment (AC-011-4). Quotes in the text are curly (style guide §7).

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
| Information disclosure | The Privacy Policy says something false about what the site stores or shares, so visitors trust it with more than they should | The text is written from the code (session columns, cookie lifetimes, retention constants, read rules), the builder checks each statement against the code in the PR, and a test pins the numbers. Q266 makes any change that alters storage, retention, sharing or visibility update the policy in the same PR. | `lib/legal-content.test.ts` (AC-011-5: the 8-hour, 1-hour, 10-minute, 30-day and 400-day figures and the cookie names appear) |
| Information disclosure | The legal pages or footer add tracking (a cookie, storage or a request) | AC-011-12: no storage, no `fetch`, no banner. | `LegalPage.test.tsx` and `AppShell.test.tsx` (AC-011-12: no `fetch`, storage untouched), `e2e/legal.spec.ts` (AC-011-13: cookies and storage unchanged) |
| Repudiation | **Accepted.** A visitor denies accepting the terms, because acceptance isn't recorded | The site is a demonstration with no fees or contracts. Recording acceptance would store more personal data for no reader's benefit (Q268). | none (by design) |

## Test map (planned)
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

## Delta notes
- **SPEC-011 (new):** create `specs/SPEC-011-legal.md` from `specs/_template.md`: `id: SPEC-011`, `title: Legal pages`, `status: implemented`, `touches: [web]`, `trust-boundary: false`, `decisions: [Q153, Q154, Q265, Q266, Q267, Q268, Q269, Q270]`. Why from this proposal; Scope In: the three pages, the content module, the footer and the two entry-point lines; Scope Out: the Out of scope list above. Add AC-011-1 to AC-011-14, this Security table, the Test map, and an "Implementation (CHG-023)" paragraph with the real paths. The three texts stay in the code, not the spec; the spec points to `lib/legal-content.ts`.
- **Check every statement against the code before you write it.** The texts above were written from `auth.rs` (session columns, `SESSION_ABSOLUTE_SECS`, `SESSION_IDLE_SECS`, `LOGIN_TTL_SECS`, the name falling back to the email), `chat.rs` (`RETENTION_DAYS`, `USAGE_RETENTION_DAYS`), `KbArticlePage.tsx` (the `localStorage` vote), `moderation/classifier.rs` (`CATEGORIES`) and `moderation/policy.rs` (`decide`), and CHG-022's read rules. If a statement isn't true of `main` when you build, change the wording to the smallest true statement, keep the section id, and list each change in the PR body. Don't add promises.
- **Footer and existing tests:** the footer adds a `contentinfo` landmark and three links to every page. Update any existing test that counts all links or landmarks on a page, and check the E2E specs that pick links by name (`getByRole('link', { name: 'Terms of Use' })` must not collide). The a11y matrix covers it automatically.
- **SPEC-002:** add one line under Implementation: "The app shell has a footer with the legal links on every page (SPEC-011, AC-011-9)." Its AC-002-9 nav list doesn't change; the footer isn't the main nav.
- **SPEC-003:** add one line under Implementation: "The Sign in page links the Terms of Use and Privacy Policy (SPEC-011, AC-011-10)." AC-003-9 doesn't change.
- **SPEC-006:** add one line under Implementation: "The Submit a Ticket form links the Content Policy (SPEC-011, AC-011-11)." AC-006-7 and AC-006-8 don't change.
- **`design/design-spec.md`:** §4 gains "**Footer:** after the page content on every page: Privacy Policy, Terms of Use and Content Policy, and one plain caption (Q268)." §5's Legal row drops "**Not prototyped yet.**" in favor of "Built from the KB article column (CHG-023)", and §12 drops "Legal" from the not-prototyped list.
- **`docs/features.md`:** CHG-023 to Shipped with real paths and tests. **`docs/architecture.md`:** add the footer to the shell description and `lib/legal-content.ts` as the one place legal text lives (Q266).
