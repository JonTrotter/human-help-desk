# Feature index

Where each feature lives: its spec and criteria, change folder, API routes, code, data, tests and decisions. For how the parts fit together, read [architecture.md](architecture.md) first. Paths are relative to the repo root. Backend files are in `apps/api/src/` and frontend files in `apps/web/src/` unless the path says otherwise. Q-numbers are in `docs/discovery/decision-log.md`.

| Change | Feature | Spec and ACs | Status |
|---|---|---|---|
| [CHG-001](#chg-001-knowledge-base-list) | Knowledge Base list | SPEC-001, AC-001-1 to AC-001-15 | Shipped |
| [CHG-002](#chg-002-knowledge-base-on-postgres) | Knowledge Base on Postgres | SPEC-001, AC-001-16 to AC-001-20 | Shipped |
| [CHG-003](#chg-003-e2e-and-accessibility-suite) | E2E and accessibility suite | SPEC-002, AC-002-1 to AC-002-6 | Shipped |
| [CHG-004](#chg-004-knowledge-base-article-page) | Knowledge Base article page | SPEC-001, AC-001-21 to AC-001-31; SPEC-002, AC-002-7 | Shipped |
| [CHG-005](#chg-005-api-hardening) | API hardening | SPEC-001, AC-001-32 to AC-001-36 | Shipped |
| [CHG-006](#chg-006-sign-in) | Sign-in | SPEC-003, AC-003-1 to AC-003-12 | Shipped |
| [CHG-007](#chg-007-home-portal) | Home portal (signed-out parts) | SPEC-004, AC-004-1, AC-004-2, AC-004-4 to AC-004-9; SPEC-001, AC-001-9 (extended), AC-001-37, AC-001-38 | Shipped |
| [CHG-008](#chg-008-status-page-and-checker) | Status page and checker | SPEC-005, AC-005-1 to AC-005-8 | Shipped |
| [CHG-009](#chg-009-submit-a-ticket-and-ticket-detail) | Submit a Ticket and Ticket Detail | SPEC-006, AC-006-1 to AC-006-11; SPEC-004, AC-004-5 and AC-004-9 (modified) | Shipped |
| [CHG-010](#chg-010-ticket-queue) | Ticket Queue | SPEC-006, AC-006-12 to AC-006-18 | Shipped |
| [CHG-011](#chg-011-built-by-bots) | Built by Bots | SPEC-007 (new), AC-007-1 to AC-007-12 | Specced |
| [CHG-012](#chg-012-home-my-open-tickets) | Home: My open tickets | SPEC-004, AC-004-10 to AC-004-14; SPEC-006, AC-006-19 | Shipped |
| [CHG-013](#chg-013-home-human-status) | Home: Human status | SPEC-004, AC-004-15 to AC-004-19 | Shipped |
| [CHG-014](#chg-014-home-desktop-row) | Home: desktop row | SPEC-004, AC-004-20 to AC-004-24 | Shipped |
| [CHG-015](#chg-015-ticket-replies) | Ticket replies | SPEC-006, AC-006-20 to AC-006-29 | Shipped |
| [CHG-016](#chg-016-not-found-page-and-nav) | Not Found page and nav | SPEC-002, AC-002-8 to AC-002-12 | Shipped |
| [CHG-017](#chg-017-scripted-ticket-life-events) | Scripted ticket life events | SPEC-006, AC-006-30 to AC-006-38 | Shipped |
| [CHG-018](#chg-018-bot-directory-and-bot-profile) | Bot Directory and Bot Profile | SPEC-008 (new), AC-008-1 to AC-008-15; SPEC-002, AC-002-9 and AC-002-11 (modified) | Shipped |
| [CHG-019](#chg-019-moderation-pipeline-and-the-spicy-box) | Moderation pipeline and the Spicy box (fake classifier) | SPEC-009 (new), AC-009-1 to AC-009-20; SPEC-006, AC-006-5, -6, -9, -12, -18, -22, -23, -26 and -29 (modified) | Shipped |
| [CHG-020](#chg-020-help-desk-chat-ask-an-agent) | Help desk chat, "Ask an Agent" (fake LLM provider) | SPEC-010 (new), AC-010-1 to AC-010-24 | Shipped |
| [CHG-021](#chg-021-kb-editor) | KB Editor, with moderated revisions | SPEC-001, AC-001-39 to AC-001-58; SPEC-009, AC-009-21 to AC-009-24, and AC-009-1, -5, -6, -8, -9, -11, -12, -13, -15, -16 and -17 (modified) | Shipped |
| [CHG-022](#chg-022-public-tickets) | Public tickets: public Ticket Queue, signed-out Ticket Detail, Recent public tickets, Make Public and Take Down | SPEC-006, AC-006-39 to AC-006-47; SPEC-009, AC-009-25 to AC-009-30; SPEC-004, AC-004-25 to AC-004-28; plus modified ACs (see the section) | Shipped |
| [CHG-023](#chg-023-legal-pages) | Legal pages: Privacy Policy, Terms of Use and Content Policy, with a site footer | SPEC-011 (new), AC-011-1 to AC-011-14 | Shipped |
| [CHG-024](#chg-024-demo-tickets) | Demo tickets: 12 seeded public tickets and replies | SPEC-006, AC-006-48 to AC-006-56 | Shipped |
| [CHG-025](#chg-025-error-and-offline-states) | Error and offline states: the Something went wrong page, the offline banner and API panics | SPEC-002, AC-002-13 to AC-002-21 | Shipped |
| [CHG-026](#chg-026-rejected-text-retention) | Rejected text retention: delete rejected and taken-down text after 30 days | SPEC-009, AC-009-31 to AC-009-39; SPEC-011, AC-011-5 and AC-011-7 (modified) | Shipped |
| [CHG-027](#chg-027-moderation-appeals) | Moderation appeals: an author can appeal a rejection or take down once | SPEC-009, AC-009-40 to AC-009-55; SPEC-011, AC-011-5 to AC-011-7 (modified) | Shipped |
| [CHG-028](#chg-028-real-moderation-classifier) | The real Spicy box classifier: Jev with the OpenAI Moderation backstop | SPEC-009, AC-009-56 to AC-009-70; SPEC-010, AC-010-4 and AC-010-13 (modified); SPEC-011, AC-011-5 to AC-011-7 (modified); plus modified ACs (see the section) | Shipped |
| [CHG-029](#chg-029-real-chat-backend) | The real chat backend: OpenRouter with a screened gpt-oss-120b | SPEC-010, AC-010-25 to AC-010-43; SPEC-011, AC-011-5 and AC-011-6 (modified); plus modified ACs (see the section) | Shipped |
| [CHG-031](#chg-031-production-sign-in) | Production sign-in: the production Keycloak realm, GitHub and Google sign-in, and passkeys for staff | SPEC-003, AC-003-13 to AC-003-28; SPEC-011, AC-011-5 (modified); SPEC-012, AC-012-12, -14, -22, -29 and -30 (modified) | Specced |
| [CHG-032](#chg-032-onboarding-account-type) | Onboarding: choose User or Agent at first sign-in | SPEC-003, AC-003-29 to AC-003-38, and AC-003-4, -7 and -10 (modified); SPEC-009, AC-009-30 (modified); SPEC-006, AC-006-41 (modified); SPEC-001, AC-001-47, -53 and -55 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-033](#chg-033-account-deletion-and-data-export) | Account deletion and data export | SPEC-003, AC-003-39 to AC-003-54, and AC-003-3, -4, -6, -7, -10 and -11 (modified); SPEC-009, AC-009-30 (modified); SPEC-011, AC-011-5 and AC-011-6 (modified) | Shipped |
| [CHG-034](#chg-034-observability-a-cloud-neutral-contract-built-on-aws-first) | Observability: a cloud-neutral contract, built on AWS first: request logs with IDs, five signals and five alarms every stack must raise, 14-day log retention on every cloud, realized with CloudWatch on AWS | SPEC-013 (new), AC-013-1 to AC-013-14; SPEC-012, AC-012-39 to AC-012-44 (new), AC-012-8, AC-012-34 and AC-012-35 (modified); SPEC-002, AC-002-19 (modified); SPEC-011, AC-011-5 (modified) | Specced |
| [CHG-035](#chg-035-scheduled-seed-generator) | Scheduled seed generator: new public tickets written by the model, four times a day | SPEC-006, AC-006-57 to AC-006-69; SPEC-010, AC-010-2, -4 and -13 (modified); SPEC-011, AC-011-6 (modified) | Shipped |
| [CHG-036](#chg-036-suggested-fixes) | Suggested fixes on Submit a Ticket, written by the model while the bot types | SPEC-006, AC-006-70 to AC-006-84; SPEC-010, AC-010-2, -4 and -13 (modified); SPEC-011, AC-011-5 and AC-011-6 (modified) | Shipped |
| [CHG-037](#chg-037-queue-show-menu-and-public-badge) | Ticket Queue: the "Show" menu (All tickets, My tickets, Public, Not public) and a "Public" badge | SPEC-006, AC-006-85 to AC-006-92, and AC-006-12, -13, -15, -16 and -17 (modified); SPEC-004, AC-004-10 (modified) | Shipped |
| [CHG-038](#chg-038-queue-moderation-badges) | Ticket Queue: moderation-status badges ("Checking", "Pending review", "Not approved") | SPEC-006, AC-006-93 to AC-006-96, and AC-006-12, -15, -87 and -90 (modified) | Shipped |
| [CHG-039](#chg-039-matching-kb-articles-on-submit-a-ticket) | Matching Knowledge Base articles on Submit a Ticket | SPEC-001, AC-001-59 to AC-001-62, and AC-001-46 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-040](#chg-040-home-ticket-badges) | Home: moderation and "Public" badges in "My open tickets" | SPEC-004, AC-004-29 to AC-004-31, and AC-004-11 (modified) | Shipped |
| [CHG-041](#chg-041-turn-a-chat-into-a-ticket) | Turn a chat into a ticket: copy the bot's own chat messages into Submit a Ticket | SPEC-010, AC-010-44 to AC-010-48, and AC-010-17 and -19 (modified); SPEC-006, AC-006-7 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-042](#chg-042-compare-and-restore-kb-revisions) | Compare and restore Knowledge Base revisions: a paragraph diff between two revisions, and "Restore as draft" | SPEC-001, AC-001-63 to AC-001-68, and AC-001-55 and AC-001-56 (modified) | Shipped |
| [CHG-043](#chg-043-full-text-search-on-the-knowledge-base-list) | Full-text search on the Knowledge Base list: every word of `q`, stemmed, across the whole article, best match first | SPEC-001, AC-001-69 to AC-001-71, and AC-001-1, -3 and -19 (modified) | Shipped |
| [CHG-044](#chg-044-internal-notes-on-tickets) | Internal notes on tickets: Agents add notes the requester doesn't see, moderated like replies and never public | SPEC-006, AC-006-97 to AC-006-104, and AC-006-20, -23, -24, -26 and -46 (modified); SPEC-009, AC-009-11, -15, -26 to -29 and -46 (modified); SPEC-003, AC-003-41 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-045](#chg-045-this-fixed-it-on-knowledge-base-matches) | "This fixed it" on Knowledge Base matches: a press counts as a yes for the article and closes Submit a Ticket without filing, with the draft kept | SPEC-001, AC-001-72 to AC-001-75, and AC-001-28 and -61 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-046](#chg-046-a-sort-menu-on-the-ticket-queue) | A sort menu on the Ticket Queue: Newest first, Oldest first or Highest priority, signed in and out, kept in the URL | SPEC-006, AC-006-105 to AC-006-108, and AC-006-12, -13, -15, -16 and -85 (modified) | Shipped |
| [CHG-047](#chg-047-agent-access-for-admins) | Agent access for Admins: an Admin turns Agent off for an account that misuses it (it stays a User and can't choose Agent) and back on, with a required reason only Admins see | SPEC-003, AC-003-55 to AC-003-63, and AC-003-7, -29, -30, -33, -35, -36, -39, -41, -45 and -46 (modified); SPEC-002, AC-002-9 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-048](#chg-048-a-state-stepper-on-ticket-detail) | A state stepper on Ticket Detail: New, Triaged, In Progress, the waiting step and Resolved, with the current step marked, for every reader | SPEC-006, AC-006-109 to AC-006-111, and AC-006-9 and -36 (modified) | Shipped |
| [CHG-049](#chg-049-global-search-with-the-ctrl-k-palette) | Global search with the Ctrl/⌘ K palette: the top bar's search field and a mobile search icon open a palette of pages, tickets, Knowledge Base articles and bots, from the routes each reader already uses | SPEC-002, AC-002-22 to AC-002-27 | Shipped |
| [CHG-050](#chg-050-state-actions-on-ticket-detail) | State actions on Ticket Detail: Agents move other people's tickets through the states and resolve them (or resolve them allegedly), requesters mark their own resolved or reopen them, and each change shows in Activity | SPEC-006, AC-006-112 to AC-006-121, and AC-006-9, -13, -33 to -37 (modified); SPEC-003, AC-003-41, -45 and -46 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-051](#chg-051-in-app-notifications) | In-app notifications: a top bar bell with an unread count and a Notifications page, telling requesters when an Agent replies to or changes the state of their ticket, and authors when a Moderator decides on what they wrote | SPEC-014 (new), AC-014-1 to AC-014-10; SPEC-003, AC-003-41 and -45 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-052](#chg-052-wont-do-on-ticket-detail) | "Won't Do" on Ticket Detail: Agents close a ticket without fixing it as "Won't Do · Lovingly", the SLA stops, and the requester or an Agent can reopen it | SPEC-006, AC-006-122 to AC-006-126, and AC-006-113, -115, -117, -119, -120 and -121 (modified) | Shipped |
| [CHG-053](#chg-053-recent-activity-on-bot-profile) | Recent activity on Bot Profile: each persona's newest public tickets and replies, linked to the tickets | SPEC-008, AC-008-16 to AC-008-21, and AC-008-1, -9 and -12 (modified) | Shipped |
| [CHG-054](#chg-054-type-and-priority-filters-on-the-ticket-queue) | Type and Priority filters on the Ticket Queue: two menus, signed in and out, that narrow the list and its counts to one type or one priority, kept in the URL | SPEC-006, AC-006-127 to AC-006-131, and AC-006-13, -15, -16, -17, -85, -89, -91, -105 and -107 (modified) | Shipped |
| [CHG-055](#chg-055-a-theme-toggle-in-the-top-bar) | A theme toggle in the top bar: "Dark theme" overrides the system setting, remembered on the device, in the top bar from 1280 px and in the nav drawer below | SPEC-002, AC-002-28 to AC-002-32; SPEC-011, AC-011-5 and AC-011-12 (modified) | Shipped |
| [CHG-056](#chg-056-agents-assign-tickets-to-themselves) | Self-assignment: an Agent assigns a ticket to themself, takes it over or unassigns it from Details, and filters the queue by Assignee | SPEC-006, AC-006-132 to AC-006-140 (and modified criteria); SPEC-003, AC-003-41, -45, -46; SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-057](#chg-057-the-account-menu-and-a-settings-page) | The account menu and a Settings page: an initials avatar in the top bar opens the name, role, "Your account", "Settings" and "Sign out"; Settings chooses the theme ("Match my device", Light or Dark) and links to the account type | SPEC-003, AC-003-65 to AC-003-68, and AC-003-10, -12, -35, -38 and -63 (modified); SPEC-002, AC-002-28 (modified) | Shipped |
| [CHG-058](#chg-058-notifications-for-the-assignee) | Notifications for the assignee: an Agent hears when the requester or another Agent replies to or changes the state of a ticket assigned to them, and when another Agent takes it over | SPEC-014, AC-014-11 to AC-014-16, and AC-014-1, -2, -4, -6, -8 and -9 (modified); SPEC-006, AC-006-134 and -135 (modified); SPEC-003, AC-003-41 and -45 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-059](#chg-059-the-assignee-in-queue-rows-and-cards) | The assignee in queue rows and cards: an "Assignee" column (cards: an "Assignee:" line) reading "You", the name (Moderators and Admins), "An Agent" or "Unassigned", for every reader, as on Ticket Detail | SPEC-006, AC-006-141 to AC-006-143, and AC-006-12, -15, -87 and -136 (modified) | Shipped |
| [CHG-060](#chg-060-assigned-to-you-on-home-for-agents) | "Assigned to you" on Home for Agents: the 5 newest open tickets assigned to the Agent, an open count, and a link to the queue's "Assigned to me" | SPEC-004, AC-004-32 to AC-004-35, and AC-004-15 and AC-004-20 to AC-004-23 (modified) | Shipped |
| [CHG-061](#chg-061-the-moderation-edit-action) | The Moderation "Edit" action: a Moderator removes parts of a held ticket or reply (each reads `[removed]`) and publishes the rest; readers see "Edited by a moderator", the author sees why and their original for 30 days and can appeal the edit once | SPEC-009, AC-009-71 to AC-009-82, and AC-009-5, -11, -12, -13, -15, -28, -31, -34 and -40 to -49 (modified); SPEC-003, AC-003-41 and -45 (modified); SPEC-011, AC-011-5 to -7 (modified); SPEC-014, AC-014-2 and -8 (modified) | Shipped |
| [CHG-062](#chg-062-page-titles-focus-and-scroll-when-the-page-changes) | Page titles, focus and scroll when the page changes: every route sets its own browser title ("<page> · Human Help Desk") from the route table, never from loaded text; a page change scrolls to the top, is announced politely, and moves focus to `main` if it was lost | SPEC-002, AC-002-33 to AC-002-37 | Shipped |
| [CHG-063](#chg-063-the-contacting-the-human-loading-line) | The "Contacting the human…" loading line: a page whose main content is still loading after 1 s shows the mascot and "Contacting the human…", then "Waiting for the human to finish their thought…" at 5 s; not announced, no motion; four waiting states gain a status line | SPEC-002, AC-002-38 to AC-002-42 | Shipped |
| [CHG-064](#chg-064-a-real-404-for-unknown-pages) | A real `404` for unknown pages: a path that matches none of the SPA's routes gets `index.html` with `404` and `no-store` instead of `200`, from a route list in `config/spa-routes.json` that a test keeps equal to `App.tsx`; pages, their own "not found" cards and `/api` answers are unchanged | SPEC-002, AC-002-43 to AC-002-46, and AC-002-10 and AC-002-11 (modified) | Shipped |
| [CHG-065](#chg-065-badges-on-the-search-palettes-ticket-options) | Badges on the search palette's ticket options: each ticket option shows the queue's priority chip (`P2 High`) and, signed in, the queue's one badge after its state ("Public", or "Checking", "Pending review", "Not approved"), from the response the palette already reads | SPEC-002, AC-002-47 to AC-002-49, and AC-002-23 and AC-002-25 (modified) | Shipped |
| [CHG-066](#chg-066-security-headers-on-every-response) | Security headers on every response: a strict `'self'` Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: same-origin`, a Permissions-Policy and `same-origin` COOP and CORP on every response the server sends, from one outermost layer | SPEC-002, AC-002-50 to AC-002-52, and AC-002-45 (modified) | Shipped |
| [CHG-067](#chg-067-knowledge-base-matches-in-the-chat) | Knowledge Base matches in the chat: under the latest agent reply, "Ask an Agent" shows up to 3 published articles that match the bot's message, found on the server by Submit a Ticket's rule from the stored message; nothing new is stored or sent anywhere | SPEC-010, AC-010-49 to AC-010-52, and AC-010-7, -10, -16 and -21 (modified) | Shipped |
| [CHG-068](#chg-068-actions-in-the-search-palette) | Actions in the search palette: an "Actions" group after "Pages" runs "Ask an Agent" (the chat panel, from every page at every width) and "Switch to dark theme" or "Switch to light theme" (the toggle's switch); no request and no new stored value | SPEC-002, AC-002-53 to AC-002-56, and AC-002-23 to AC-002-26 (modified); SPEC-010, AC-010-18 (modified) | Shipped |
| [CHG-069](#chg-069-the-knowledge-base-full-text-index) | The Knowledge Base full-text index: stored `match_doc` and `search_doc` documents with partial `GIN` indexes and a trigram index on title and summary, so Submit a Ticket's matches, the chat's matches and `/kb` search read an index instead of building every article's document per request; same results, same order | SPEC-001, AC-001-76 to AC-001-78, and AC-001-60 and AC-001-69 (modified) | Shipped |
| [CHG-070](#chg-070-chat-replies-that-use-the-knowledge-base) | Chat replies that use the Knowledge Base: before the model is called, the chat's Knowledge Base lookup (CHG-067) runs and its articles' titles, summaries and resolutions go into the prompt as reference text, so the agent bases its step on the article and names it; the card shows the same articles; nothing new is stored, and no route or web code changes | SPEC-010, AC-010-53 to AC-010-56, and AC-010-2, -5, -13, -16 and -49 (modified) | Shipped |
| [CHG-071](#chg-071-the-unread-count-in-the-browser-tabs-title) | The unread count in the browser tab's title: signed in with unread notifications, every page's title starts with the bell's count ("(3) Ticket Queue · Human Help Desk", `99+` from 100), and a hidden tab fetches the count every 5 minutes so its title follows; no new route, field or stored value | SPEC-002, AC-002-57 to AC-002-59, and AC-002-33 and AC-002-34 (modified); SPEC-014, AC-014-7 (modified) | Shipped |
| [CHG-072](#chg-072-the--shortcut-for-search-with-an-off-switch) | The "/" shortcut for search, with an off switch: "/" outside text fields and dialogs opens the search palette as Ctrl/⌘ K does; "Turn off the / shortcut" in the palette (every reader) and a "Keyboard shortcuts" checkbox in Settings turn it off, remembered in the browser and listed in the Privacy Policy | SPEC-002, AC-002-60 to AC-002-63, and AC-002-22, -23, -26 and -53 to -55 (modified); SPEC-003, AC-003-69, and AC-003-67 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-073](#chg-073-this-fixed-it-in-the-chats-knowledge-base-card) | "This fixed it" in the chat's Knowledge Base card: each article in the card under the latest reply gets "This fixed it", a yes on the article's anonymous "Was this helpful?" count once per device (the same memory as the article page and Submit a Ticket, sent without credentials and with nothing from the chat), and the card confirms with a focused line | SPEC-010, AC-010-57 to AC-010-60, and AC-010-51 (modified); SPEC-001, AC-001-28 (modified); SPEC-011, AC-011-5 (modified) | Shipped |
| [CHG-074](#chg-074-whos-signed-in-at-the-foot-of-the-desktop-sidebar) | Who's signed in, at the foot of the desktop sidebar: from 1280 px, signed in, the sidebar ends with one link to `/account` showing the initials, display name and role label (design-spec §4's identity); no new request, nothing stored, never the email | SPEC-003, AC-003-70 to AC-003-72 | Shipped |
| [CHG-075](#chg-075-each-pages-code-loads-when-its-first-opened) | Each page's code loads when it's first opened: every route but Home loads its page from its own file, the first page of a visit waits with "Loading the page…" and the loading line, a page change keeps the current page until the next one's code arrives, a file that fails shows "Something went wrong", and the build fails over 500 kB per JavaScript file (the entry went from 618.5 kB to 434.9 kB) | SPEC-002, AC-002-64 to AC-002-68; modifies AC-002-39 | Shipped |
| [CHG-076](#chg-076-how-long-browsers-keep-the-apps-files) | How long browsers keep the app's files: the hashed files in `/assets/` are cached for a year (`public, max-age=31536000, immutable`), and `index.html` and every other static file are checked on each use (`no-cache`), so a stale `index.html` can't name files a deploy removed; `404`s and `/api` answers are unchanged | SPEC-002, AC-002-69 to AC-002-71; modifies AC-002-45 | Shipped |
| [CHG-077](#chg-077-clear-filters-on-the-ticket-queue) | "Clear filters" on the Ticket Queue: while the filter text, Show, Assignee (Agents), Type or Priority is applied, the menu row ends with "Clear filters", and a filtered empty panel offers it before "Submit a Ticket"; a press keeps the tab and Sort, drops the rest in one list load, and moves focus to the first menu; web only, nothing stored | SPEC-006, AC-006-144 to AC-006-146; modifies AC-006-17, AC-006-44 and AC-006-129 | Shipped |
| [CHG-078](#chg-078-clear-filter-on-agent-access) | "Clear filter" on Agent access: while a name filter is applied, `/admin/agents` shows "Clear filter" after "Filter"; a press keeps the list (Agents or Agent turned off), drops `q` and `page` in one list load, empties the field and focuses it, so a revocation from a filtered view no longer ends in an empty list with nothing to press; web only, nothing stored | SPEC-003, AC-003-73 and AC-003-74; modifies AC-003-60 | Shipped |
| [CHG-079](#chg-079-a-warning-before-leaving-with-an-unsent-ticket-or-reply) | A warning before leaving with an unsent ticket or reply: while Submit a Ticket's form, or the reply or internal-note form on Ticket Detail, holds text, a reload, a closed tab, another address or a full-page link shows the browser's own "Leave site?" dialog; it stops once the ticket or reply is sent, and in-app navigation asks nothing; the KB editor's existing confirmation moves onto the same hook; web only, nothing stored | SPEC-006, AC-006-147 to AC-006-149; modifies AC-006-7, AC-006-27 and AC-006-103 | Specced |
| [CHG-080](#chg-080-a-copy-link-button-on-knowledge-base-articles) | A "Copy Link" button on Knowledge Base articles: on a loaded article, "Copy Link" (before "Edit Article", for every reader) copies the article's clean link, the page's own origin plus `/kb/` and the number, with no `#section` or query; it says "Link copied.", or shows the link to copy by hand when the browser refuses; web only, nothing sent or stored | SPEC-001, AC-001-79 to AC-001-81; modifies AC-001-26 | Shipped |
| [CHG-081](#chg-081-finding-a-knowledge-base-article-by-its-number) | Finding a Knowledge Base article by its number: when the search is a whole article number in any letter case ("KB0000001", "kb0000001"), `GET /api/kb/articles` puts that published article first, then the usual matches (such as the articles that cite it) without it again, so `/kb`, Home's search and the palette find a cited number; API only, no new parameter, no web code change, nothing stored | SPEC-001, AC-001-82 to AC-001-84; modifies AC-001-3, AC-001-19, AC-001-69, AC-001-70 and AC-001-78 | Shipped |
| [CHG-082](#chg-082-article-numbers-in-an-articles-text-link-to-the-article) | Article numbers in an article's text link to the article: on a loaded article, each `KB` + 7-digit number in Symptoms, Cause, Resolution or the Note (such as `KB0000003`'s "apply KB0000001") becomes an in-app link to `/kb/<number>`; the rest stays plain text, the article's own number isn't linked, and nothing is checked or sent; web only, no API change, nothing stored | SPEC-001, AC-001-85 and AC-001-86; modifies AC-001-26 and AC-001-44 | Shipped |
| [CHG-083](#chg-083-the-status-page-refreshes-itself) | The Status page refreshes itself: while `/status` is open, visible and online, it loads `GET /api/status` again every minute (and at once when the tab comes back or the browser goes online), updates the banner, rows and incidents in place, announces a change of the overall state, and on a failed refresh keeps the last status with "Couldn’t refresh. Showing the status from <time>."; web only, no API change, nothing stored | SPEC-005, AC-005-9 and AC-005-10; modifies AC-005-7 | Specced |
| [CHG-084](#chg-084-the-chat-shows-how-many-characters-a-message-has) | The chat shows how many characters a message has: under the chat panel's message field, "642 of 1,000 characters" follows the text as it's typed, and over the limit it reads "1,024 of 1,000 characters, 24 too many" and announces "Over the 1,000-character limit." once; the panel's Send check counts the same way as the API (code points of the trimmed text), so an emoji counts as 1; web only, no API change, nothing sent or stored | SPEC-010, AC-010-61 and AC-010-62; modifies AC-010-20 and AC-010-21 | Specced |

AC-004-3 was retired before release. Its behavior is the extension of AC-001-9.

Shared pieces that most features touch: the router in `main.rs`, the routes in `App.tsx`, the nav, account area, search palette, notifications bell and footer in `components/app/AppShell.tsx` (the nav items are `nav-items.ts`, the palette `SearchPalette.tsx`, the bell `NotificationBell.tsx` and the footer `SiteFooter.tsx`), and the axe matrix in `apps/web/e2e/a11y.spec.ts`.

## CHG-001: Knowledge Base list

- **Spec:** `specs/SPEC-001-knowledge-base.md`, AC-001-1 to AC-001-15
- **Change:** `changes/archive/CHG-001-kb-list/`
- **API:** `GET /api/kb/articles` (`q`, `category`; ordered by views), `GET /api/kb/categories`
- **Backend:** `kb.rs`: `KbRepository`, `CATEGORIES`, `list_articles`, `list_categories`, `router`
- **Frontend:** `/kb` route, `pages/KnowledgeBasePage.tsx` (`CategoryCard`, `ArticleRow`, `SkeletonRows`, `EmptyState`, `ErrorState`), `lib/kb-api.ts` (`fetchArticles`, `fetchCategories`)
- **Data:** none at first. The in-memory seed is now test-only. The tables came with CHG-002.
- **Tests:** `kb.rs` tests (`ac_001_1` to `ac_001_7`), `main.rs` (`ac_001_1_kb_articles_route_is_mounted`), `pages/KnowledgeBasePage.test.tsx` (AC-001-8 to AC-001-15). E2E: `e2e/kb.spec.ts` (added by CHG-003).
- **Decisions:** Q150 (CMS in the database, behind a repository), Q178 (in-memory seed first), Q179 (the 6 categories), Q129

## CHG-002: Knowledge Base on Postgres

- **Spec:** SPEC-001, AC-001-16 to AC-001-20
- **Change:** `changes/archive/CHG-002-kb-postgres/`
- **API:** no new routes. Behavior unchanged.
- **Backend:** `db.rs` (`database_url`, `connect_and_migrate`, `MIGRATOR`, `test_db::TestDb`), `kb.rs` (`PgKbRepository`, `like_contains`), startup in `main.rs`, `apps/api/build.rs`
- **Frontend:** none
- **Data:** `apps/api/migrations/20261130000001_kb_schema_and_seed.sql`: tables `kb_category` and `kb_article`, and the seed
- **Tests:** `main.rs` (`ac_001_16`, `ac_001_17`), `apps/api/tests/startup.rs` (runs the real binary), `kb.rs` (`ac_001_18` to `ac_001_20`, the same HTTP tests over both repositories)
- **Decisions:** Q82 (integration tests on real Postgres), Q150, Q178, Q180 (`sqlx` with runtime queries and embedded migrations), Q181 (fail fast without a database)

## CHG-003: E2E and accessibility suite

- **Spec:** `specs/SPEC-002-quality.md`, AC-002-1 to AC-002-6
- **Change:** `changes/archive/CHG-003-e2e-a11y/`
- **API:** none
- **Frontend:** `NavDrawer` in `components/app/AppShell.tsx`. Suite setup in `apps/web/playwright.config.ts` (`mobile` and `desktop` projects) and `apps/web/tsconfig.e2e.json`.
- **Data:** none
- **Tests:** `e2e/suite.spec.ts` (AC-002-1, AC-002-6), `e2e/a11y.spec.ts` (AC-002-2), `e2e/kb.spec.ts` (AC-002-3, AC-002-4), `e2e/nav-drawer.spec.ts` and `components/app/AppShell.test.tsx` (AC-002-5), and the token helper `e2e/tokens.ts`
- **Decisions:** Q82 (Playwright E2E as a merge gate), Q108 (WCAG 2.2 AA with axe), Q124 (themes follow `prefers-color-scheme`)

## CHG-004: Knowledge Base article page

- **Spec:** SPEC-001, AC-001-21 to AC-001-31; SPEC-002, AC-002-7
- **Change:** `changes/archive/CHG-004-kb-article/`
- **API:** `GET /api/kb/articles/{number}` (adds a view), `POST /api/kb/articles/{number}/feedback` (`{ "helpful": bool }`, `204`)
- **Backend:** `kb.rs`: `parse_number`, `KbRepository::view_article`, `is_published`, `record_feedback`, `get_article`, `post_feedback`, `ArticleDetailDto`, `FEEDBACK_MAX_BYTES`
- **Frontend:** `/kb/:number` route, `pages/KbArticlePage.tsx` (`Article`, `Feedback`, `RailCard`, `ArticleSkeleton`, `NotFound`, `ErrorState`; "Copy Link" in the title row since [CHG-080](#chg-080-a-copy-link-button-on-knowledge-base-articles); article numbers in the text linked by `lib/kb-number-links.tsx` since [CHG-082](#chg-082-article-numbers-in-an-articles-text-link-to-the-article)), `lib/kb-api.ts` (`fetchArticle`, `sendFeedback`). The visitor's vote is kept in `localStorage` under `hhd.kb.feedback.<number>`. The rail width token is `layout.rail-width`.
- **Data:** `apps/api/migrations/20261130000002_kb_article_body.sql`: body sections and `helpful_yes` and `helpful_no` on `kb_article`
- **Tests:** `kb.rs` (`ac_001_21` to `ac_001_25`, `ac_001_31`), `pages/KbArticlePage.test.tsx` (AC-001-26 to AC-001-30). E2E: `e2e/kb-article.spec.ts`, and `e2e/a11y.spec.ts` (AC-002-7).
- **Decisions:** Q150, Q182 (anonymous "Was this helpful?" counts, no deduplication), Q183 (bodies as structured plain-text sections)

## CHG-005: API hardening

- **Spec:** SPEC-001, AC-001-32 to AC-001-36
- **Change:** `changes/archive/CHG-005-api-hardening/`
- **API:** `HEAD /api/kb/articles/{number}` (no view). Feedback requires `Content-Type: application/json` (`415`). Every request has the 10 s timeout (`408`).
- **Backend:** `kb.rs` (`head_article`, `is_json`, `no_store`, `PathRejection` handling), `main.rs` (`timeout` middleware, `REQUEST_TIMEOUT`, `REQUEST_TIMEOUT_MS`, `app_with_timeout`)
- **Frontend:** `NotFound` in `pages/KbArticlePage.tsx` echoes the number only when it is well formed
- **Data:** none
- **Tests:** `kb.rs` (`ac_001_32`, `ac_001_33`, `ac_001_35`), `main.rs` (`ac_001_34`), `pages/KbArticlePage.test.tsx` (AC-001-36)
- **Decisions:** Q182 (anonymous counts, edge rate limiting later)

## CHG-006: Sign-in

- **Spec:** `specs/SPEC-003-identity.md`, AC-003-1 to AC-003-12. ADR: `docs/adr/0002-browser-sessions-bff.md`.
- **Change:** `changes/archive/CHG-006-sign-in/`
- **API:** `GET /api/auth/login?returnTo=`, `GET /api/auth/callback`, `POST /api/auth/logout` (same-origin, returns `logoutUrl`), `GET /api/me`
- **Backend:** `auth.rs` (`OidcSettings`, `Auth`, `CurrentUser`, `login`, `callback`, `complete_sign_in`, `logout`, `me`, `prune_expired`, `secure_cookies`, `safe_return_to`), the OIDC settings check in `main.rs`. Infra: the `keycloak` service in `compose.yaml`, `deploy/keycloak/hhd-realm.json` and `deploy/postgres/init/10-keycloak.sql`.
- **Frontend:** `/sign-in` route, `pages/SignInPage.tsx`, the `Account` area in `components/app/AppShell.tsx`, `lib/auth-api.ts` (`fetchMe`, `signOut`, `loginUrl`, `safeReturnTo`, `roleLabel`)
- **Data:** `apps/api/migrations/20261201000001_auth_sessions.sql` (`auth_login`, `auth_session`), `20261201000002_auth_expiry_indexes.sql`
- **Tests:** `auth/tests/mod.rs` (`ac_003_1`, `ac_003_3` to `ac_003_8`), `test/identity-config.test.ts` (AC-003-1, AC-003-2), `pages/SignInPage.test.tsx` (AC-003-9, AC-003-11), `components/app/AppShell.test.tsx` (AC-003-9, AC-003-10). E2E: `e2e/sign-in.spec.ts` (real Keycloak form), and `e2e/a11y.spec.ts` (AC-003-12).
- **Decisions:** Q35 and Q158 (Keycloak 26.x, self-hosted), Q43 (User and Employee accounts), Q89 (Moderator is invite-only), Q148 (GitHub, Google and passkeys later), Q184 (BFF sessions in Postgres), Q185 (local realm with seeded accounts first)

## CHG-007: Home portal

- **Spec:** `specs/SPEC-004-home.md`, AC-004-1, AC-004-2, AC-004-4 to AC-004-9; SPEC-001, AC-001-9 (extended: URL-driven `/kb` search), AC-001-37, AC-001-38
- **Change:** `changes/archive/CHG-007-home-portal/`
- **API:** `GET /api/kb/articles` rejects a `q` over 100 characters with `400` (`MAX_QUERY_CHARS` in `kb.rs`)
- **Frontend:** `/` route, `pages/HomePage.tsx` (`HeroSearch`, `ActionCard`, `TrendingArticles`), `lib/ticket-types.ts` (`TICKET_TYPES`, `ticketTypeFor`), `lib/kb-api.ts` (`cleanQuery`, `MAX_QUERY_LENGTH`), URL search in `pages/KnowledgeBasePage.tsx`. `/tickets/new` started here as a placeholder that CHG-009 replaced.
- **Data:** none
- **Tests:** `pages/HomePage.test.tsx` (AC-004-1, AC-004-2, AC-004-4, AC-004-6, AC-004-7, AC-001-37), `pages/NewTicketPage.test.tsx` (AC-004-5, AC-004-9), `pages/KnowledgeBasePage.test.tsx` (AC-001-9, AC-001-37), `kb.rs` (`ac_001_38`). E2E: `e2e/home.spec.ts`, and `e2e/a11y.spec.ts` (AC-004-8).
- **Decisions:** Q113 (the 4 ticket types), Q186 (Home ships in slices as its data arrives)

## CHG-008: Status page and checker

- **Spec:** `specs/SPEC-005-status.md`, AC-005-1 to AC-005-8
- **Change:** `changes/archive/CHG-008-status-page/`
- **API:** `GET /api/status` (`503` when the database is unreachable)
- **Backend:** `status.rs` (`StatusRepository`, `PgStatusRepository`, `state_of`, `outage_windows`, `build`, `CACHE_TTL`), `apps/checker/src/main.rs`, `config/status-services.json` (shared by both). Infra: the `checker` and `checker-role` services in `compose.yaml`, and the Dockerfile stages `checker-build` and `checker`.
- **Frontend:** `/status` route, `pages/StatusPage.tsx` (`StatusRow`, `Incidents`, `SkeletonRows`, `EmptyState`, `ErrorState`), `lib/status-api.ts`, `lib/status-display.tsx` (moved here by CHG-013)
- **Data:** `apps/api/migrations/20261201000003_status_checks.sql`: `status_check`, `status_incident` (seed history), and the `hhd_checker` role with column-level `INSERT`
- **Tests:** `status/tests.rs` (`ac_005_1`, `ac_005_2`, `ac_005_4` to `ac_005_6`), `apps/checker/src/tests.rs` (`ac_005_1` to `ac_005_3`), `main.rs` (`ac_005_4_status_route_is_mounted`), `pages/StatusPage.test.tsx` (AC-005-6, AC-005-7). E2E: `e2e/status.spec.ts`, and `e2e/a11y.spec.ts` (AC-005-8).
- **Decisions:** Q104 (status from external synthetic checks), Q187 (a separate checker container now, a cloud monitor later)

## CHG-009: Submit a Ticket and Ticket Detail

- **Spec:** `specs/SPEC-006-tickets.md`, AC-006-1 to AC-006-11; SPEC-004, AC-004-5 and AC-004-9 (modified)
- **Change:** `changes/archive/CHG-009-submit-ticket/`
- **API:** `POST /api/tickets` (`201` with `number` and `Location`), `GET /api/tickets/{number}` (author or staff, otherwise `404`)
- **Backend:** `tickets.rs` (`create_ticket`, `validate`, `priority`, `is_ticket_number`, `insert`, `get_ticket`, `no_store`, `TICKET_MAX_BYTES`), `auth.rs` (`CurrentUser::can_file_tickets`, `is_staff`, `Auth::is_same_origin`)
- **Frontend:** `/tickets/new` route, `pages/NewTicketPage.tsx` (`TicketFormView`, `Field`, `LevelSelect`); `/tickets/:number` route, `pages/TicketPage.tsx` (`TicketView`, `NotFound`, `ErrorState`); `lib/tickets-api.ts` (`validateTicket`, `priorityFor`, `createTicket`, `fetchTicket`, `MESSAGES`), `lib/use-me.ts`
- **Data:** `apps/api/migrations/20261202000001_tickets.sql`: `ticket`, `ticket_number_seq`, `ticket_author_created_idx`
- **Tests:** `tickets/tests.rs` (`ac_006_1` to `ac_006_6`, `ac_006_11`), `pages/NewTicketPage.test.tsx` (AC-006-6 to AC-006-9, AC-004-5, AC-004-9). The Ticket Detail page tests are in `NewTicketPage.test.tsx`. `TicketPage.tsx` has no test file of its own. E2E: `e2e/tickets.spec.ts`, and `e2e/a11y.spec.ts` (AC-006-10).
- **Decisions:** Q21, Q43 (Users and Employees file tickets), Q90 (spicy content is held), Q113 (types), Q114 (P1 to P4), Q115 (states), Q135 (demo-functional), Q188 (every new ticket is held until the Spicy classifier exists)

## CHG-010: Ticket Queue

- **Spec:** SPEC-006, AC-006-12 to AC-006-18
- **Change:** `changes/archive/CHG-010-ticket-queue/`
- **API:** `GET /api/tickets?tab=open|resolved|all&q=&page=` (20 per page, with per-tab `counts`); since CHG-037 also `visibility=public|private`, and each item carries `isPublic` (and, since CHG-038, `moderation`)
- **Show menu (CHG-037):** signed in, a "Show" menu (All tickets, My tickets, Public, Not public) before the filter, kept in the URL as `show`, and a "Public" badge on public rows. See [CHG-037](#chg-037-queue-show-menu-and-public-badge).
- **Backend:** `tickets.rs` (`list_tickets`, `parse_list_query`, `scope_for`, `like_pattern`, `fetch_queue`, `LIST_WHERE`, `TAB_WHERE`, `PAGE_SIZE`)
- **Frontend:** `/tickets` route, `pages/TicketQueuePage.tsx` (`TicketTable` from 1024px, `TicketCards` below it, `Pagination`, `PriorityChip`), `lib/tickets-api.ts` (`fetchTicketQueue`, `QUEUE_TABS`, `PRIORITY_BADGE`, `isoDateTime`, `stateLabel`)
- **Data:** `apps/api/migrations/20261203000001_ticket_queue.sql`: `ticket_created_idx`
- **Tests:** `tickets/tests.rs` (`ac_006_12` to `ac_006_14`), `pages/TicketQueuePage.test.tsx` (AC-006-15 to AC-006-17). E2E: `e2e/ticket-queue.spec.ts` (AC-006-18).
- **Decisions:** Q112 (Ticket Queue in the main nav), Q188, Q191 (before moderation, a User sees their own tickets and staff see every ticket)

## CHG-011: Built by Bots

Specced, not built. It waits on factory v0.6.0 (the run log on the `factory-telemetry` branch) and a gated CI change that bakes the snapshot into the image.

- **Spec:** `specs/SPEC-007-built-by-bots.md` (created by the build), AC-007-1 to AC-007-12
- **Change:** `changes/CHG-011-built-by-bots/`
- **API (planned):** `GET /api/factory/stats` (`Cache-Control: public, max-age=300`), from a `runs.jsonl` snapshot at `TELEMETRY_FILE` loaded once at startup. No database.
- **Frontend (planned):** `/built-by-bots` page. CHG-016 hid its nav item until the page ships (AC-002-9), so today `/built-by-bots` shows the Not Found page. This build adds the item back to `NAV` in `components/app/AppShell.tsx`, after Bot Directory (CHG-018).
- **Tests (planned):** a fixture snapshot under `apps/api/tests/fixtures/`, and an E2E spec with axe (AC-007-10)
- **Decisions:** Q83 (log every agent run), Q84 (the Built by Bots page), Q192 (run records on `factory-telemetry`, baked in at build time)

## CHG-012: Home: My open tickets

- **Spec:** SPEC-004, AC-004-10 to AC-004-14; SPEC-006, AC-006-19
- **Change:** `changes/archive/CHG-012-home-my-tickets/`
- **API:** `GET /api/tickets?tab=open&mine=true&page=1`. `mine` narrows to the session's own tickets for every role.
- **Backend:** `tickets.rs` (`mine` in `parse_list_query` and `scope_for`)
- **Frontend:** `MyOpenTickets` and `MyTicketsSkeleton` in `pages/HomePage.tsx`, shown only when `useMe()` returns an account; `mine` in `fetchTicketQueue`
- **Data:** none
- **Tests:** `tickets/tests.rs` (`ac_006_19`), `pages/HomePage.test.tsx` (AC-004-10 to AC-004-13). E2E: `e2e/home-my-tickets.spec.ts` (AC-004-14).
- **Decisions:** Q186, Q191, Q193 (this slice next), Q194 (`mine=true` means tickets the account filed, whatever its role), Q195 (up to 5, signed in only)

## CHG-013: Home: Human status

- **Spec:** SPEC-004, AC-004-15 to AC-004-19
- **Change:** `changes/archive/CHG-013-home-human-status/`
- **API:** reads the existing `GET /api/status`. No API change.
- **Frontend:** `pages/home/HumanStatus.tsx` (`Loaded`, `Skeleton`, `StatusLink`), `lib/status-display.tsx` (`STATE_LABEL`, `BANNER`, `DOT`, `SURFACE`, `StateLabel`, shared with `StatusPage.tsx`)
- **Data:** none
- **Tests:** `pages/home/HumanStatus.test.tsx` (AC-004-15 to AC-004-18), `pages/HomePage.test.tsx` (AC-004-15). E2E: `e2e/home.spec.ts`, and `e2e/a11y.spec.ts` (AC-004-19).
- **Decisions:** Q186, Q187, Q196 (this slice next), Q197 (what the card shows), Q198 (where it sits and how fresh it is)

## CHG-014: Home: desktop row

- **Spec:** SPEC-004, AC-004-20 to AC-004-24
- **Change:** `changes/archive/CHG-014-home-desktop-row/`
- **API:** none. Layout only.
- **Frontend:** the `data-testid="home-row"` grid in `pages/HomePage.tsx`, and `xl:only:col-span-full` on `HumanStatus`
- **Data:** none
- **Tests:** `pages/HomePage.test.tsx` (AC-004-20 to AC-004-24). E2E: `e2e/home-row.spec.ts` (AC-004-24).
- **Decisions:** Q186, Q198, Q199 (the row starts at 1280px), Q200 (column sizes, gap and alignment), Q201 (Human status takes the full width when alone)

## CHG-015: Ticket replies

Shipped.

- **Spec:** SPEC-006, AC-006-20 to AC-006-29
- **Change:** `changes/archive/CHG-015-ticket-replies/`
- **API:** `POST /api/tickets/{number}/replies` (`{ "body": "…" }`, `201`; `409` after 200 replies). `GET /api/tickets/{number}` gains `replies` and `canReply`.
- **Backend:** `tickets/replies.rs`, and `CurrentUser::can_reply_to` in `auth.rs`
- **Frontend:** `pages/ticket/TicketActivity.tsx` (the Activity section and the reply form), rendered by `pages/TicketPage.tsx`
- **Data:** `apps/api/migrations/20261204000001_ticket_replies.sql`: `ticket_reply`
- **Tests:** `tickets/tests.rs` (`ac_006_20` to `ac_006_24`), `pages/ticket/TicketActivity.test.tsx` (AC-006-25 to AC-006-28). E2E: `e2e/ticket-replies.spec.ts` (AC-006-29).
- **Decisions:** Q135 (replies are real), Q188, Q202 (this feature next), Q203 (replies are held with the ticket's audience), Q204 (who can reply), Q205 (limits), Q206 (Activity layout and order), Q207 (API shape)

## CHG-016: Not Found page and nav

- **Spec:** SPEC-002, AC-002-8 to AC-002-12
- **Change:** `changes/archive/CHG-016-not-found-and-nav/`
- **API:** `/api`, `/api/` and `/api/{*rest}` (any method) that match no API route return a JSON `404` with `no-store` instead of `index.html` (`api_not_found` in `main.rs`). Known routes keep their `405` for a wrong method.
- **Frontend:** `pages/NotFoundPage.tsx` on a `path="*"` route in `App.tsx`. `App.tsx` keeps a `ROUTES` table, and the current nav item comes from the matched route (`matchRoutes`), not a path prefix. `NAV` in `components/app/AppShell.tsx` dropped Bot Directory and Built by Bots until their pages ship. CHG-018 added Bot Directory back, after Status.
- **Data:** none
- **Since CHG-064:** the server answers an unknown page path with `index.html` and `404` (not `200`); see [CHG-064](#chg-064-a-real-404-for-unknown-pages).
- **Tests:** `pages/NotFoundPage.test.tsx` (AC-002-8), `components/app/AppShell.test.tsx` (AC-002-9), the `ac_002_10_*` tests in `main.rs` (AC-002-10). E2E: `e2e/not-found.spec.ts` (AC-002-11), and `e2e/a11y.spec.ts` (AC-002-12).
- **Decisions:** Q132, Q208 (hide nav items for unbuilt pages), Q209 (the Not Found page), Q210 (JSON `404` for unknown `/api` paths)

## CHG-017: Scripted ticket life events

- **Spec:** SPEC-006, AC-006-30 to AC-006-38
- **Change:** `changes/archive/CHG-017-scripted-ticket-events/`
- **API:** no new routes. `GET /api/tickets/{number}` gains `events` (due scripted events) and `sla` (`targetSeconds`, `elapsedSeconds`, `pausedNote`). `state` in the detail and in `GET /api/tickets` items is the scripted state while the stored state is `new`.
- **Backend:** `tickets/script.rs` (new: `fnv1a64`, `SplitMix64`, `script`, `due_events`, `sla_at`, `effective_state`, `iso_utc`, and the copy pools), called from `get_ticket` and the queue's row query in `tickets.rs`
- **Frontend:** `pages/ticket/TicketActivity.tsx` (system entries merged with replies), `pages/ticket/SlaMeter.tsx` (new), placed by `pages/TicketPage.tsx`; types and SLA helpers in `lib/tickets-api.ts`
- **Data:** none. Events are computed on read, with no table, job or migration.
- **Tests:** `tickets/tests/mod.rs` (`ac_006_30` to `ac_006_34`), `pages/ticket/TicketActivity.test.tsx` (AC-006-35), `pages/ticket/SlaMeter.test.tsx` (AC-006-36, AC-006-37). Unit tests for the pure script live in `tickets/script.rs`. E2E: `e2e/ticket-events.spec.ts` (AC-006-38).
- **Decisions:** Q114, Q115, Q135 (scripted SLA, states and escalations), Q206, Q211 (this feature next), Q212 (computed on read, seeded from the number), Q213 (the script), Q214 (the scripted state everywhere), Q215 (system entry look), Q216 (the SLA meter)

## CHG-018: Bot Directory and Bot Profile

- **Spec:** `specs/SPEC-008-bot-directory.md`, AC-008-1 to AC-008-15; SPEC-002, AC-002-9 and AC-002-11 (modified)
- **Change:** `changes/archive/CHG-018-bot-directory/`
- **API:** none. The server answers `/bots…` like any SPA path (`index.html`, `200`).
- **Frontend:** `{ path: '/bots', nav: '/bots' }` and `{ path: '/bots/:handle', nav: '/bots' }` in `ROUTES` (`App.tsx`). `pages/BotDirectoryPage.tsx` (`BotCard`, `RoleFilter`, `EmptyState`; `role` and `q` live in the URL) and `pages/BotProfilePage.tsx` (`IdentityCard`, `StatTile`, `Badges`, `Specialties`, `NotFound`). Shared parts (`BotAvatar`, `BotBadge`, `StatValue`, `Mascot`, `roleLine`) are in `components/app/BotParts.tsx`. `lib/bot-personas.ts` (`BOT_PERSONAS`, `BotPersona`, `ROLE_LABEL`, `readRoleFilter`, `personaByHandle`, `filterPersonas`) is the only place persona names live. The Bot Directory item is back in `NAV` in `components/app/AppShell.tsx`, after Status.
- **Data:** none in the database. The 9 personas are static content in `lib/bot-personas.ts`.
- **Tests:** `lib/bot-personas.test.ts` (AC-008-1, AC-008-2, plus the helpers for AC-008-5, AC-008-6 and AC-008-12), `pages/BotDirectoryPage.test.tsx` (AC-008-3 to AC-008-8, AC-008-13), `pages/BotProfilePage.test.tsx` (AC-008-9 to AC-008-13), `components/app/AppShell.test.tsx` (AC-002-9, AC-008-13). E2E: `e2e/bots.spec.ts` (AC-008-14), `e2e/not-found.spec.ts` (AC-002-11), and `e2e/a11y.spec.ts` (AC-008-15).
- **Decisions:** Q23, Q29, Q119, Q120, Q147 (placeholder names), Q208, Q217 (this feature next), Q218 (static persona module), Q219 (SPEC-008), Q220 (card and filters), Q221 (the profile and what it leaves out), Q222 (no real accounts yet)
- **Later:** the profile's "Recent activity" and its route shipped in [CHG-053](#chg-053-recent-activity-on-bot-profile).

## CHG-019: Moderation pipeline and the Spicy box

- **Spec:** `specs/SPEC-009-moderation.md`, AC-009-1 to AC-009-20; SPEC-006, AC-006-5, AC-006-6, AC-006-9, AC-006-12, AC-006-18, AC-006-22, AC-006-23, AC-006-26 and AC-006-29 (modified)
- **Change:** `changes/archive/CHG-019-moderation-pipeline/`
- **API:** `GET /api/moderation/queue?page=` and `POST /api/moderation/items/{kind}/{id}/decision` (Moderators only). `GET /api/tickets/:number` and its replies report `moderation` (`pending`, `published`, `held`, `rejected`) in place of `visibility`. Unpublished content is visible only to its author, Moderators and Admins; Employees see published tickets. Public visibility is a follow-up (Q229). CHG-026 adds `contentDeleted` to tickets, replies and queue items.
- **Backend:** `moderation.rs` with `moderation/classifier.rs` (`Classifier`, `FakeClassifier`), `moderation/policy.rs` (`decide`, `THRESHOLDS_VERSION`), `moderation/worker.rs` (`run_once`, `spawn_worker`), the worker spawned in `main.rs`, `MODERATION_BACKEND` (`fake` in `compose.yaml`), and `CurrentUser::sees_unpublished` and `can_moderate` in `auth.rs`
- **Frontend:** `/moderation` route, `pages/ModerationPage.tsx`, `lib/moderation-api.ts`, the Moderators-only nav item in `components/app/AppShell.tsx`, moderation notes in `pages/TicketPage.tsx`, reply badges in `pages/ticket/TicketActivity.tsx`
- **Data:** `apps/api/migrations/20261205000001_moderation.sql`: `moderation_status` and retry columns on `ticket` and `ticket_reply` (backfilled from `visibility`, which is dropped), `moderation_verdict`, `moderation_decision` CHG-026 adds `content_purged_at` (`20261210000001_rejected_text_retention.sql`).
- **Tests:** `moderation/tests.rs` (`ac_009_1` to `ac_009_13`, `ac_009_18`), `pages/ModerationPage.test.tsx` (AC-009-15 to AC-009-17), `components/app/AppShell.test.tsx` (AC-009-14). E2E: `e2e/moderation.spec.ts` (AC-009-19), and `e2e/a11y.spec.ts` (AC-009-20).
- **Decisions:** Q65, Q88, Q89, Q90, Q141, Q188, Q203, Q223 (this feature next), Q224 (SPEC-009), Q225 (trait and fake), Q226 (states and policy), Q227 (in-process worker, fail closed), Q228 (what's stored), Q229 (who sees unpublished content; public later), Q230 (the Spicy box page), Q231 (author-facing labels), Q232 (backfill)

## CHG-020: Help desk chat ("Ask an Agent")

- **Spec:** `specs/SPEC-010-chat.md`, AC-010-1 to AC-010-24; SPEC-004 Scope (the chat banner moves out of Out)
- **Change:** `changes/archive/CHG-020-llm-chat/`
- **API:** `GET /api/chat` (the caller's own conversation, `available`), `POST /api/chat/messages` (`{ "body" }`, answered with an SSE stream: `start`, `delta`, `end`), `DELETE /api/chat`. Signed-in `user` or `employee` only; no route takes an id.
- **Backend:** `llm.rs` (`LlmProvider`, `ChatRequest`, `Chunk`, `LlmError`, `provider_from_env`, `LlmConfig`), `llm/fake.rs` (`FakeProvider`, test-only `RecordingProvider`), `chat.rs` with `chat/prompt.rs` (`SYSTEM_PROMPT`, `PROMPT_VERSION`, `build`), `chat/personas.rs`, `chat/ledger.rs` (reserve, settle, four budgets), the hourly pruner spawned in `main.rs`, `CurrentUser::can_chat` in `auth.rs`, `LLM_BACKEND` (`fake` in `compose.yaml`), `config/llm.json` (models, prices, budgets; compiled in)
- **Frontend:** `components/app/ChatPanel.tsx` and `components/app/chat-panel-context.tsx` (opened from the top bar's "Ask an Agent" in `AppShell.tsx`), `pages/home/ChatBanner.tsx` (last on Home), `lib/chat-api.ts` (`readChatStream`), the `layout.sheet-width` token
- **Data:** `apps/api/migrations/20261206000001_chat.sql`: `chat_conversation`, `chat_message`, `llm_usage`; `20261206000002_chat_cleared_send.sql`: `chat_cleared_send`, send times of cleared messages (no text), so clearing the chat can't reset the rate limit (AC-010-9)
- **Tests:** `chat/tests.rs` and the `llm` tests (`ac_010_1` to `ac_010_17`), `tests/startup.rs` (AC-010-3), `lib/bot-personas.test.ts` (AC-010-6), `test/identity-config.test.ts` (AC-010-3), `ChatPanel.test.tsx`, `ChatBanner.test.tsx`, `HomePage.test.tsx`, `AppShell.test.tsx`, `lib/chat-api.test.ts` (AC-010-18 to AC-010-22). E2E: `e2e/chat.spec.ts` (AC-010-23), and `e2e/a11y.spec.ts` (AC-010-24).
- **Decisions:** Q22, Q44, Q48, Q49, Q50, Q97, Q109, Q117, Q119, Q156, Q157, Q186, Q218, Q225, Q233 (this feature next), Q234 (SPEC-010), Q235 (trait, fake, `LLM_BACKEND`), Q236 (SSE streaming), Q237 (who chats, limits), Q238 (spend cap and ledger), Q239 (private, so not moderated), Q240 (storage and retention), Q241 (prompt injection), Q242 (logging), Q243 (panel and entry points), Q244 (personas)

## CHG-021: KB Editor

- **Spec:** SPEC-001, AC-001-39 to AC-001-58; SPEC-009, AC-009-21 to AC-009-24 (built, but not yet copied into `specs/SPEC-009-moderation.md`; the CHG-022 build does that), and AC-009-1, AC-009-5, AC-009-6, AC-009-8, AC-009-9, AC-009-11, AC-009-12, AC-009-13, AC-009-15, AC-009-16 and AC-009-17 (modified)
- **Change:** `changes/archive/CHG-021-kb-editor/`
- **API:** `GET` and `PUT /api/kb/articles/{number}/draft`, `POST /api/kb/articles` (new article, `201`), `POST /api/kb/articles/{number}/draft/submit`, `GET /api/kb/articles/{number}/revisions?page=` and `GET /api/kb/articles/{number}/revisions/{rev}`. Employees and Moderators only (`can_edit_kb`); Admins read history. Moderation gains the kind `kb_revision` in `/api/moderation/queue` and `/api/moderation/items/kb_revision/{id}/decision`, and queue items gain `isOwn`.
- **Backend:** `kb/editor.rs` (+ `kb/editor/tests/mod.rs`: `validate_fields`, `REVIEW_LIMIT`, `NEW_ARTICLE_LIMIT`, `EDIT_MAX_BYTES`), `CurrentUser::can_edit_kb` in `auth.rs`, and in `moderation`: `Kind::KbRevision`, `kb_revision_text`, the worker's third kind (clean verdicts still hold, reason `kb_review`), the queue arm and the approval transaction with its stale check
- **Frontend:** `/kb/new`, `/kb/:number/edit` (`pages/KbEditorPage.tsx`: `EditorForm`, `PublishingPanel`, `RevisionHistory`, `Preview`) and `/kb/:number/revisions/:rev` (`pages/KbRevisionPage.tsx`), `lib/kb-editor-api.ts`, the shared `components/app/ArticleBody.tsx`, "Edit Article" in `KbArticlePage.tsx`, "New Article" in `KnowledgeBasePage.tsx`, and the KB edit card in `ModerationPage.tsx`
- **Data:** `apps/api/migrations/20261207000001_kb_revisions.sql`: `kb_revision`, `kb_article.live_revision_id` and `created_by_subject`, revision 1 for every seed article, the id sequence moved past the seed, and `kb_revision_id` on `moderation_verdict` and `moderation_decision`
- **Tests:** `kb/editor/tests/mod.rs` (`ac_001_39` to `ac_001_48`), `moderation/tests.rs` (`ac_009_21` to `ac_009_23`), `KbEditorPage.test.tsx` (also covers the revision page), `KbArticlePage.test.tsx`, `KnowledgeBasePage.test.tsx`, `lib/kb-editor-api.test.ts` (AC-001-44, AC-001-49 to AC-001-56), `ModerationPage.test.tsx` (AC-009-24). E2E: `e2e/kb-editor.spec.ts` (AC-001-57), and `e2e/a11y.spec.ts` (AC-001-58).
- **Decisions:** Q141, Q150, Q183, Q229, Q231, Q245 (this feature next), Q246 (who edits), Q247 (every KB edit needs another Moderator), Q248 (fields and format), Q249 (drafts and revisions), Q250 (numbers, no slugs), Q251 (optimistic locking), Q252 (history), Q253 (seed articles), Q254 (the page versus Penpot), Q255 (KB edits in the Spicy box)

## CHG-022: Public tickets

Shipped.

- **Spec:** SPEC-006, AC-006-39 to AC-006-47, and AC-006-6, -12, -17 (modified); SPEC-009, AC-009-25 to AC-009-30, and AC-009-5, -6, -9, -12, -13, -15, -18 (modified); SPEC-004, AC-004-25 to AC-004-28, and AC-004-20 to AC-004-23 (modified)
- **Change:** `changes/archive/CHG-022-public-tickets/`
- **API:** `GET /api/tickets` answers signed out with public tickets only; `GET /api/tickets/{number}` answers anyone for a public ticket, with `authorName` `null` for public readers and `isPublic` on the ticket and replies. `POST /api/moderation/items/{kind}/{id}/decision` accepts `make_public` and `take_down` for tickets and replies.
- **Backend:** `can_read(Option<&CurrentUser>, …)` and `shows_author_name` in `auth.rs`; `Scope::Public` and `Scope::OwnOrPublic` in `tickets.rs`; `fetch_replies` with an optional viewer; `public_on_publish` in `moderation/policy.rs`; the worker and `write_decision` set `is_public`
- **Frontend:** `pages/home/RecentPublicTickets.tsx`, `pages/ticket/ModerationPanel.tsx`, signed-out captions and empty state in `pages/TicketQueuePage.tsx`, role-only entries and "Not public" badges in `pages/ticket/TicketActivity.tsx`, `ModerationNote` in `pages/TicketPage.tsx`
- **Data:** `apps/api/migrations/20261208000001_public_tickets.sql`: `is_public` on `ticket` and `ticket_reply` (backfilled from approve decisions), partial indexes, and the wider `moderation_decision.decision` check
- **Tests:** `tickets/tests` (`ac_006_39` to `ac_006_42`), `tickets/tests/public.rs`, `moderation/tests/public.rs` (`ac_009_25` to `ac_009_30`), `kb/editor/tests` (`ac_009_27_kb_approval_is_unchanged`, `ac_009_28_kb_revisions_reject_the_new_decisions`), `home/RecentPublicTickets.test.tsx`, `e2e/public-tickets.spec.ts`, `TicketQueuePage.test.tsx`, `ModerationPanel.test.tsx`, `TicketActivity.test.tsx`, `RecentPublicTickets.test.tsx`, `HomePage.test.tsx`. E2E: `e2e/public-tickets.spec.ts` (AC-006-47, AC-004-28), and `e2e/a11y.spec.ts`.
- **Decisions:** Q23, Q186, Q191, Q228, Q229, Q247, Q256 (this feature next), Q257 (the public flag; never from `fake`), Q258 (no author names for public readers), Q259 (Make Public and Take Down), Q260 (queue scopes and caching), Q261 (Recent public tickets), Q262 (what's left out), Q263 (Moderator controls on Ticket Detail)

## CHG-023: Legal pages

Shipped.

- **Spec:** `specs/SPEC-011-legal.md`, AC-011-1 to AC-011-14
- **Change:** `changes/archive/CHG-023-legal-pages/`
- **API:** none. `/legal/*` is served like any SPA path.
- **Frontend:** `/legal/privacy`, `/legal/terms` and `/legal/content-policy` in `ROUTES` in `App.tsx` (no nav item), each rendering `pages/LegalPage.tsx` with its slug; `lib/legal-content.ts` (`LEGAL_DOCUMENTS`, `LEGAL_LINKS`, `documentStrings`; the only place legal text lives); `components/app/SiteFooter.tsx`, rendered by `AppShell.tsx` after `main`; one line each in `pages/SignInPage.tsx` and `pages/NewTicketPage.tsx`
- **Data:** none
- **Tests:** `lib/legal-content.test.ts` (AC-011-4 to AC-011-9), `pages/LegalPage.test.tsx` (AC-011-1 to AC-011-4, AC-011-12), the `AppShell footer` block in `components/app/AppShell.test.tsx` (AC-011-9, AC-011-12), `SignInPage.test.tsx` (AC-011-10), `NewTicketPage.test.tsx` (AC-011-11). E2E: `e2e/legal.spec.ts` (AC-011-13), and `e2e/a11y.spec.ts` (AC-011-14).
- **Decisions:** Q153, Q154, Q228, Q239, Q240, Q258, Q262, Q265 (this feature next), Q266 (one content module, kept true by PR), Q267 (the page), Q268 (footer and entry lines, no consent), Q269 (contact and governing law before launch), Q270 (promise only what exists)

## CHG-024: Demo tickets

Shipped.

- **Spec:** `specs/SPEC-006-tickets.md`, AC-006-48 to AC-006-56 (section "Demo tickets (CHG-024)")
- **Change:** `changes/archive/CHG-024-demo-tickets/`
- **API:** none new. Demo tickets are ordinary public tickets on the existing list and detail routes, and Moderators take them down through the existing decision route.
- **Backend:** `apps/api/src/tickets/demo.rs` (`DEMO_TICKETS`, the only place demo ticket text lives; `DEMO_REQUESTERS`, `persona_name`, `seed_demo_tickets`); `apps/api/src/main.rs` (`demo_content` parses `DEMO_CONTENT`; when it's `seed`, startup seeds after migrating and before binding). `compose.yaml` sets `DEMO_CONTENT: seed`.
- **Frontend:** none
- **Data:** `apps/api/migrations/20261209000001_demo_tickets.sql` adds `ticket.seed_key` (unique, nullable). Demo rows are `published` and public, authored by `system:demo:<handle>`, with `created_at` = `now()` minus the entry's age. Seeding never updates or deletes a row.
- **Tests:** `tickets/demo.rs` tests (AC-006-48 to AC-006-50), `tickets/tests/demo.rs` (AC-006-51 to AC-006-55, Postgres), `main.rs` tests (AC-006-51), `src/test/identity-config.test.ts` (AC-006-50). E2E: `e2e/demo-tickets.spec.ts` (AC-006-56), and `e2e/a11y.spec.ts` (AC-006-56).
- **Decisions:** Q44, Q51, Q141, Q144, Q151, Q213, Q218, Q229, Q253, Q257, Q258, Q262, Q271 (this feature next), Q272 (startup seeding behind `DEMO_CONTENT`), Q273 (public without a classifier), Q274 (persona authors, fixed ages), Q275 (one content file; the generator later)

## CHG-025: Error and offline states

Shipped.

- **Spec:** `specs/SPEC-002-quality.md`, AC-002-13 to AC-002-21 (section "Error and offline states (CHG-025)")
- **Change:** `changes/archive/CHG-025-error-and-offline-states/`
- **API:** none new. `catch_panic` in `apps/api/src/main.rs` (a `from_fn` middleware using `futures-util`'s `catch_unwind`) answers a handler panic with a JSON `500` and `no-store`, and logs it with method and path. `with_layers` puts it between the timeout and `TraceLayer`.
- **Frontend:** `apps/web/src/components/app/ErrorBoundary.tsx` (the one class component; `resetKey` clears the error), `apps/web/src/pages/ServerErrorPage.tsx` (fixed content; `standalone` for a broken shell), the route boundary in `App.tsx` (`resetKey` is the path) and the outer one in `main.tsx`; `apps/web/src/components/app/OfflineBanner.tsx` over `apps/web/src/lib/use-online.ts`, rendered by `AppShell` between the top bar and `main`.
- **Data:** none
- **Tests:** `src/pages/ServerErrorPage.test.tsx` (AC-002-13, AC-002-14, AC-002-16), `src/components/app/ErrorBoundary.test.tsx` (AC-002-13 to AC-002-16), `src/components/app/OfflineBanner.test.tsx` (AC-002-17, AC-002-18), `src/components/app/AppShell.test.tsx` (AC-002-17), `main.rs` tests (`ac_002_19_*`). E2E: `e2e/error-states.spec.ts` (AC-002-20, with the `e2e/break-article.ts` setup), and `e2e/a11y.spec.ts` (AC-002-21).
- **Decisions:** Q132, Q154, Q209, Q210, Q276 (this feature next), Q277 (the error page and boundaries), Q278 (the offline banner's words), Q279 (API panics)

## CHG-026: Rejected text retention

- **Spec:** SPEC-009, AC-009-31 to AC-009-39; SPEC-011, AC-011-5 and AC-011-7 (modified)
- **Change:** `changes/archive/CHG-026-rejected-text-retention/`
- **API:** no new route. `GET /api/tickets/:number` (ticket and each reply), `GET /api/tickets` items and `GET /api/kb/articles/:number/revisions[/:rev]` add `contentDeleted`; when it's true the text fields are `""` (`note` is `null`), from day 30 even before the purge runs. `q` never matches a deleted summary.
- **Backend:** `apps/api/src/moderation/retention.rs` (`REJECTED_TEXT_RETENTION_DAYS = 30`, `PURGE_INTERVAL` 1 hour, `PURGE_BATCH = 500`, `PurgeCounts`, `purge_rejected`, `run_and_log`, `spawn_purger`, `content_deleted_sql`), spawned in `main.rs` after `chat::spawn_pruner`. Masking in `tickets.rs` (`ticket_sql`, `queue_columns`, `list_where`), `tickets/replies.rs` (`fetch_replies`) and `kb/editor.rs` (`revision_select`, `load_revision`).
- **Frontend:** `DELETED_TEXT` in `lib/tickets-api.ts` and `DELETED_REVISION` in `lib/kb-editor-api.ts`; deleted states in `pages/TicketPage.tsx`, `pages/ticket/TicketActivity.tsx`, `pages/TicketQueuePage.tsx`, `pages/home/HomeTicketRow.tsx` and `pages/KbRevisionPage.tsx`; retention and appeals text in `lib/legal-content.ts`.
- **Data:** `apps/api/migrations/20261210000001_rejected_text_retention.sql`: `content_purged_at` on `ticket`, `ticket_reply` and `kb_revision`, checks that only rejected rows can be purged, the reply body check allowing `''` only when purged, partial indexes on due rows, and a decision time for rejected rows that had none.
- **Tests:** `apps/api/src/moderation/tests/retention.rs` (AC-009-31 to AC-009-37), `main.rs` (`ac_009_35_main_spawns_the_purger`), `NewTicketPage.test.tsx`, `ticket/TicketActivity.test.tsx`, `TicketQueuePage.test.tsx`, `HomePage.test.tsx`, `KbEditorPage.test.tsx` (AC-009-38, AC-009-39), `lib/legal-content.test.ts` (AC-011-5, AC-011-7)
- **Decisions:** Q228, Q240, Q262, Q266, Q270, Q280 (this feature next), Q281 (what's deleted and kept), Q282 (30 days from the decision), Q283 (the hourly purger), Q284 (what readers see; accepted risks)

## CHG-028: Real moderation classifier

Shipped. `MODERATION_BACKEND=jev` needs `TYPESAFE_API_KEY` and `OPENAI_MODERATION_API_KEY` to run against the real vendors; building and testing need neither, and `compose.yaml` and CI keep `fake`.

- **Spec:** SPEC-009, AC-009-56 to AC-009-70, and AC-009-1, -4, -6, -7 and -8 (modified); SPEC-010, AC-010-4 and AC-010-13 (modified); SPEC-011, AC-011-5 to AC-011-7 (modified)
- **Change:** `changes/archive/CHG-028-real-moderation-classifier/`
- **API:** no new route. The moderation worker calls `POST https://api.openai.com/v1/moderations` and, unless the backstop already rejects, `POST https://api.typesafe.ai/v1/systemone`
- **Backend:** `apps/api/src/moderation/jev.rs` (`JevClassifier`, `ApiKey`, `ModerationConfig`, `openai_request`, `map_openai`, `jev_request`, `map_jev`, `failure_for_status`), `moderation/classifier.rs` (`ClassifyInput.id`, `Scores.advisory`, `Verdict.usage`, `ClassifyError::OverBudget`, `Classifier::reservation`, `classifier_from_env(get)`), `moderation/worker.rs` (`reserve_budget`, settlement, stale sweep), `chat/ledger.rs` (`moderation_budget`, `moderation_over`, `settle_stale_moderation`, `reserve` with a use case), `llm.rs` (`ModerationBudget`), `main.rs` (getter)
- **Config:** `config/moderation.json` (pinned models, rubric `jev-2026-12-03`), `config/llm.json` (`useCases.moderation`, `backends.jev.moderation`), `compose.yaml` (`${MODERATION_BACKEND:-fake}`, keys passed through empty)
- **Frontend:** the Privacy Policy, Terms of Use and Content Policy text in `apps/web/src/lib/legal-content.ts`
- **Data:** `apps/api/migrations/20261212000001_moderation_ledger.sql` (`llm_usage.use_case` allows `moderation`); `advisory` inside `moderation_verdict.scores`
- **Tests:** `apps/api/src/moderation/tests/jev.rs` (mock vendor server; fixtures in `moderation/tests/fixtures/`; opt-in `ac_009_69_live_smoke` and `ac_009_70_live_eval` over `moderation/tests/eval-seed.jsonl`), `moderation/jev.rs` unit tests, `moderation/tests.rs` (AC-009-61), `llm.rs` (AC-010-4), `apps/web/src/lib/legal-content.test.ts` (AC-011-5 to AC-011-7), `apps/web/src/test/identity-config.test.ts` (AC-009-4)
- **Run it:** `docs/running-the-real-classifier.md`
- **Decisions:** Q65, Q88, Q152, Q159, Q157, Q238, Q257, Q266, Q293, Q303, Q321 to Q332

## CHG-029: Real chat backend

Shipped. Running it against the real model needs `OPENROUTER_API_KEY` plus CHG-028's `OPENAI_MODERATION_API_KEY` (Q340); building and testing it needs none.

- **Spec:** SPEC-010, AC-010-25 to AC-010-43, and AC-010-2, -3, -4, -5, -7, -10, -13, -16, -20, -21 and -23 (modified); SPEC-011, AC-011-5 and AC-011-6 (modified)
- **Change:** `changes/archive/CHG-029-real-chat-llm-backend/`
- **API:** no new route. `LLM_BACKEND=openrouter` streams `POST https://openrouter.ai/api/v1/chat/completions` (`openai/gpt-oss-120b`, four ZDR hosts) from the chat reply task, and screens each message and reply with `POST https://api.openai.com/v1/moderations`
- **Backend:** `llm/openrouter.rs` (`OpenRouterProvider`, request builder, SSE reader and mapper), `chat/screen.rs` (`ChatScreen`, `OpenAiScreen`, `FakeScreen`), `chat.rs` (screens, `screened` and `withheld` refusals), `chat/prompt.rs` (`chat-2026-12-04`), `chat/ledger.rs` (`none` settlement), `api_key.rs` (moved from CHG-028), `llm.rs` (`provider_from_env` with a getter, the `openrouter` config)
- **Config:** `config/llm.json` (`backends.openrouter.chat`), `compose.yaml` (`fake` by default, `OPENROUTER_API_KEY` passed through empty)
- **Frontend:** `lib/chat-api.ts` and `components/app/ChatPanel.tsx` (two refusal captions, `end` replaces streamed text), `lib/legal-content.ts` (Privacy Policy and Terms of Use)
- **Data:** a migration widening `chat_message.refusal` (`screened`, `withheld`) and `llm_usage.usage_source` (`none`); `20261213000002_chat_screen_in_passed.sql` adds `chat_message.screen_in_passed`, set when the provider was called, so only screened user text goes back into history (AC-010-37)
- **Tests:** `llm/tests/openrouter.rs` against a mock vendor server with SSE fixtures in `llm/tests/fixtures/` (AC-010-25 to AC-010-33, AC-010-39), `chat/screen.rs` and `chat/tests.rs` (AC-010-34 to AC-010-37), opt-in live `ac_010_41_live_smoke` and `ac_010_42_live_eval` over `chat/tests/eval-seed.jsonl`, `ChatPanel.test.tsx` (AC-010-38), `e2e/chat.spec.ts` (AC-010-40), `lib/legal-content.test.ts` (AC-011-5, AC-011-6)
- **Decisions:** Q22, Q44, Q109, Q156, Q157, Q238, Q239, Q266, Q293, Q303, Q305, Q333 (this feature next), Q334 (transport), Q335 (model and hosts), Q336 (reasoning), Q337 (the screens), Q338 (what's sent), Q339 (timeouts and errors), Q340 (spend), Q341 (legal text), Q342 (tests and eval), Q343 (what's left out)
- **Shipped notes:** migration `20261213000001_chat_real_backend.sql`; pure-function tests in `llm/openrouter/tests.rs`, the mock in `llm/tests/mock.rs`, screen tests in `chat/screen/tests.rs`, eval in `chat/tests/eval.rs`. Running it for real: `docs/running-the-real-chat.md`.

## CHG-030: AWS stack

Built, not running. Nothing starts until Jon runs `start` (README "Needs Jon" steps first). The three workflows are staged in `infra/github-workflows/` until Jon moves them into `.github/workflows/`.

- **Spec:** SPEC-012, AC-012-1 to AC-012-38
- **Change:** `changes/archive/CHG-030-aws-stack/`
- **IaC:** `infra/aws/bootstrap/` (state bucket and key, GitHub OIDC, `hhd-tofu`, `hhd-deploy`, both boundaries), `infra/aws/base/` (ECR, Parameter Store, backup bucket, log groups, budget, rate limit), `infra/aws/stack/` (VPC, instance, ECS services, tunnel, backups, budget action), `infra/aws/modules/` (`network`, `ecs_host`, `postgres_on_ec2`, `ecs_services`, `tunnel`), `infra/aws/workload-actions.json`, `infra/aws/images.lock.json`
- **Scripts:** `infra/aws/scripts/hhd-backup.sh` (dump, check, restore on the instance), `stack.sh` (the stack workflow's steps), `mirror-images.py`, `redeploy.py`
- **Workflows:** `infra-checks.yml` (PRs, no credentials), `release.yml` (arm64 images, cosign, deploy), `aws-stack.yml` (Jon only)
- **Identity:** `deploy/keycloak/hhd-realm.prod.json`, the `keycloak` Dockerfile target
- **Tests:** `infra/aws/*/tests/*.tftest.hcl` (`tofu test`, mock providers), `infra/policy/tests/test_infra_policy.py`, `infra/aws/scripts/tests/hhd-backup.bats`, Checkov custom checks in `infra/policy/checkov/`
- **Runbook:** `infra/aws/README.md`
- **Decisions:** Q320, Q344 to Q358; ADR-0003

## CHG-031: Production sign-in

Specced, not built. Until it's built, the paths below are the proposal's plan, not code on `main`. The build touches `.github/workflows/ci.yml` (and `infra/aws/` if CHG-030 is built first), so Jon merges it. Running it needs a GitHub App and a Google OAuth client that Jon registers; building and testing need neither.

- **Spec:** SPEC-003, AC-003-13 to AC-003-28; SPEC-011, AC-011-5 (modified); SPEC-012, AC-012-12, -14, -22, -29 and -30 (modified)
- **Change:** `changes/CHG-031-production-sign-in/`
- **API:** none. The app is unchanged; it already reads every host from `PUBLIC_URL`, `OIDC_ISSUER` and `OIDC_INTERNAL_URL`.
- **Identity (planned):** `deploy/keycloak/hhd-realm.prod.json` (no users, no secrets, `$(env:…)` placeholders), `deploy/keycloak/config-entrypoint.sh`, Dockerfile targets `keycloak` (`start --optimized`) and `keycloak-config` (keycloak-config-cli), `docs/production-sign-in.md` (invites, first Admin, passkey recovery, secret rotation)
- **Frontend (planned):** `lib/legal-content.ts` (Privacy Policy: GitHub, Google, passkeys, sign-in records)
- **CI (planned):** `deploy/test/compose.prod-auth.yaml`, `deploy/test/edge-nginx.conf`, `deploy/test/upstream-realm.json`, the `prod-auth` job in `.github/workflows/ci.yml`
- **Data:** none in the app. Keycloak's own database holds accounts, passkeys and 7 days of login events.
- **Tests (planned):** `src/test/prod-realm.test.ts`, `e2e-prod-auth/` (`sign-in`, `sign-up`, `staff-passkey`, `edge`, `config`), `deploy/keycloak/tests/config-entrypoint.bats`, `lib/legal-content.test.ts` (AC-011-5)
- **Decisions:** Q45, Q89, Q148, Q149, Q288, Q292, Q303, Q355, Q359 (this change next), Q360 (keycloak-config-cli), Q361 (a GitHub App), Q362 (sign-up and email), Q363 (staff passkeys), Q364 (Moderator invites), Q365 (relying-party ID), Q366 (production settings), Q367 (hostnames), Q368 (the CI proof), Q369 (what's left out)

## CHG-032: Onboarding account type

Shipped. It touches no gated path and needs no keys or cloud.

- **Spec:** SPEC-003, AC-003-29 to AC-003-38, and AC-003-4, AC-003-7 and AC-003-10 (modified); SPEC-009, AC-009-30 (modified); SPEC-006, AC-006-41 (modified); SPEC-001, AC-001-47, -53 and -55 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/archive/CHG-032-onboarding-account-type/`
- **API:** `POST /api/me/account-type` (same-origin, `{ "accountType": "user" | "employee" }`); `GET /api/me` adds `accountType` and `accountTypeLocked`; the callback redirects a first-time account to `/account-type?returnTo=`
- **Backend:** `auth/account_type.rs` (the route, `effective_roles`, the 5-a-day limit), `auth.rs` (`session_user` reads the choice, the callback redirect, `shows_author_name` for Moderators and Admins only), `tickets.rs` and `tickets/replies.rs` (the reply query's own staff argument), `kb/editor.rs` (revision history names by the same rule)
- **Frontend:** `/account-type` route, `pages/AccountTypePage.tsx`, the role link in `components/app/AppShell.tsx` ("Agent" for `employee`), `lib/auth-api.ts` (`Me`, `roleLabel`, `setAccountType`), `lib/legal-content.ts` (Privacy Policy)
- **Data:** `apps/api/migrations/20261214000001_account_type.sql` adds `account_type` and the append-only `account_type_change` (trigger, 90-day retention)
- **E2E:** `e2e/account-type.spec.ts` (with `e2e/keycloak-admin.ts`, test-only), `e2e/global-setup.ts` (the seeded `user` chooses User once), `/account-type` in `e2e/a11y.spec.ts`
- **Identity:** none. Neither Keycloak realm nor `compose.yaml` changes; the app holds no Keycloak admin credential.
- **Tests:** `auth/tests/mod.rs` (`ac_003_29` to `ac_003_34`, `ac_009_30`), the tickets tests (`ac_006_41`), `pages/AccountTypePage.test.tsx`, `AppShell.test.tsx`, `lib/auth-api.test.ts`, `lib/legal-content.test.ts`, `e2e/account-type.spec.ts` with `e2e/global-setup.ts`, and `/account-type` in `e2e/a11y.spec.ts`
- **Decisions:** Q43, Q45, Q89, Q204, Q229, Q258, Q290, Q362, Q369, Q370 (this change next), Q371 (Agent is self-serve), Q372 (stored in the app, not Keycloak), Q373 (when it's asked), Q374 (changes and limits), Q375 (every session at once), Q376 (audit), Q377 (the page and tests), Q378 (Agents don't see author names), Q379 (what's left out)

## CHG-033: Account deletion and data export

Shipped, with its E2E suite (AC-003-54). It touches no gated path and needs no keys, cloud or Keycloak change. An Admin completes each deletion in Keycloak and then in the app (`docs/account-deletion.md`).

- **Spec:** SPEC-003, AC-003-39 to AC-003-54, and AC-003-3, -4, -6, -7, -10 and -11 (modified); SPEC-009, AC-009-30 (modified); SPEC-011, AC-011-5 and AC-011-6 (modified)
- **Change:** `changes/archive/CHG-033-account-deletion-and-export/`
- **API:** `POST /api/me/export` (same-origin, JSON attachment, 3 an hour), `POST /api/me/deletion` (same-origin, `{ "confirm": "delete my account" }`, recent sign-in, no staff), `GET /api/auth/login?reauth=1` (`prompt=login`, `max_age=0`), `signedInRecently` on `GET /api/me`; the callback sends an account being deleted to `/sign-in?error=deleted` and refuses `system:` subjects
- **CLI:** `hhd-api account-deletions list` and `hhd-api account-deletions complete <id>` (`account/cli.rs`, dispatched at the top of `main.rs`)
- **Backend:** `account.rs` (routes, `DELETED_SUBJECT`, the shared advisory lock, `warn_waiting`), `account/registry.rs` (`SUBJECT_COLUMNS`), `account/export.rs` (one SQL `json_build_object`, `REPEATABLE READ READ ONLY`), `account/erase.rs` (ordered statements, per-table counts), `auth.rs` (`authenticated_at`, `signed_in_recently`, `is_author` and its SQL form `is_author_sql`, which every author grant in tickets, replies, appeals and the KB editor goes through, `shows_author_name` false for `system:deleted`, `end_session_url_for`), `moderation/retention.rs` (calls `warn_waiting` hourly); deleted authors show no name in `moderation.rs`, `moderation/appeals.rs`, `tickets/replies.rs` and `kb/editor.rs`
- **Frontend:** `/account`, `/account/delete`, `/account/deleted` (`pages/AccountPages.tsx`), `lib/auth-api.ts` (`exportData`, `deleteAccount`, `Me.signedInRecently`), the display-name link to `/account` in `components/app/AppShell.tsx`, `/sign-in?error=deleted` in `pages/SignInPage.tsx`, `lib/legal-content.ts` (Privacy Policy and Terms)
- **Data:** `apps/api/migrations/20261215000001_account_deletion_and_export.sql` adds `account_deletion` (one open row per subject), `account_export`, `auth_session.authenticated_at` and `auth_login.reauth`
- **Tests:** `auth/tests/account.rs` (`ac_003_39` to `ac_003_48`), `pages/AccountPages.test.tsx` (AC-003-50 to AC-003-53, AC-003-11, with axe), `lib/auth-api.test.ts`, `lib/legal-content.test.ts` (AC-011-5, AC-011-6), `test/account-deletion-runbook.test.ts` (AC-003-49). E2E: `e2e/account.spec.ts` (AC-003-54, and axe on every account page in both themes at both viewports for AC-003-53), which ages the session in Postgres to reach the sign-in-again state and runs the Admin's `account-deletions` commands through `docker compose exec`

## CHG-034: Observability: a cloud-neutral contract, built on AWS first

Specced, not built. Until it's built, the paths below are the proposal's plan, not code on `main`. SPEC-013 is a contract every stack meets (Q658); this change realizes it on AWS, and GCP and Azure realize it with their own stack changes. It builds after CHG-030's build (PR #72) merges. The build touches `infra/aws/`, so Jon merges it, then re-applies the bootstrap once. It costs nothing inside CloudWatch's free tier.

- **Spec:** SPEC-013 (new, cloud-neutral), AC-013-1 to AC-013-14; SPEC-012, AC-012-39 to AC-012-44 (new, the AWS realization), AC-012-8, AC-012-34 and AC-012-35 (modified); SPEC-002, AC-002-19 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/CHG-034-observability/`
- **API (planned):** no new route. Every response gets an `x-request-id` header.
- **Backend (planned):** `observe.rs` (request IDs and the one `request` line per request, replacing `TraceLayer` in `main.rs`), the checker's structured `probe` line (`apps/checker/src/main.rs`)
- **Frontend (planned):** `lib/legal-content.ts` (Privacy Policy: server logs, 14 days on every cloud)
- **AWS (planned):** `infra/aws/stack/observability.tf` (four metric filters, five alarms, two saved Logs Insights queries), the base layer's SNS topic policy, `hhd-tofu`'s policy and boundary in the bootstrap, the "When an alarm fires" section of `infra/aws/README.md`
- **GCP and Azure:** nothing yet; each stack's change adds its own realization of AC-013-6 to AC-013-11 and AC-013-14
- **Data:** none
- **Tests (planned):** `observe/tests.rs` (`ac_013_1` to `ac_013_4`, `ac_013_6`, `ac_013_13`, `ac_002_19`), the checker's tests (`ac_013_5`, `ac_013_13`), `infra/aws/stack/tests/observability.tftest.hcl` (`ac_012_39` to `ac_012_41`, `ac_012_43`), `stack/tests/services.tftest.hcl` (`ac_012_34`), `base/tests/budget.tftest.hcl` (`ac_012_42`), `bootstrap/tests/identity.tftest.hcl` (`ac_012_8`), the runbook policy tests (`ac_013_11` for every `infra/<cloud>/README.md`, `ac_012_44`), `lib/legal-content.test.ts`
- **Decisions:** Q14, Q38 to Q40, Q102, Q103, Q104, Q105, Q242, Q266, Q340, Q353, Q354, Q366, Q397 (this change next), Q398 (CloudWatch on AWS), Q399 (request logs and IDs), Q400 (what never reaches the logs), Q401 (signals), Q402 (alarms and delivery), Q403 (health checks), Q404 (Privacy Policy), Q405 (what's left out), Q658 (a cloud-neutral contract), Q659 (14 days on every stack), Q660 (the AWS part in SPEC-012, and the name)

## CHG-035: Scheduled seed generator

Shipped, off by default. `SEED_GENERATOR=on` (with `LLM_BACKEND` set) starts it; turning it on in AWS is a later gated change after CHG-030.

- **Spec:** `specs/SPEC-006-tickets.md`, AC-006-57 to AC-006-69 (section "Scheduled seed generator (CHG-035)"); SPEC-010, AC-010-2, AC-010-4 and AC-010-13 (modified); SPEC-011, AC-011-6 (modified)
- **Change:** `changes/archive/CHG-035-scheduled-seed-generator/`
- **API:** none new. Generated tickets and replies are ordinary tickets on the existing routes, moderated by the existing worker.
- **Backend:** `apps/api/src/tickets/generator.rs` (`seed_generator`, `slot_start`, `plan`, `user_turn`, `request`, `SEED_PROMPT_VERSION`, `parse`, `Generator::check`, `spawn_generator`), `tickets/generator/topics.rs` (`TOPICS`), `llm.rs` (`SeedConfig`), `llm/fake.rs` (`SEED_POOL`, `seed_reply`), `chat/ledger.rs` (`seed_budget`, `settle_stale_seed`), `chat.rs` (`prune_expired` prunes `seed_run`), `main.rs` (parses `SEED_GENERATOR`, spawns after the purger)
- **Config:** `config/llm.json` (`useCases.seed`), `compose.yaml` (`SEED_GENERATOR: ${SEED_GENERATOR:-}`)
- **Frontend:** the Terms of Use's `about` paragraph in `lib/legal-content.ts`
- **Data:** `apps/api/migrations/20261216000001_seed_generator.sql` (`seed_run`, one row per slot; `llm_usage.use_case` allows `seed`), `20261218000001_seed_run_ticket_delete.sql` (a finished `generated` run may lose its ticket number, so deleting a generated ticket works). Generated rows are authored by `system:gen:<handle>` and start `pending`.
- **Tests:** `tickets/generator/tests.rs` (pure), `tickets/tests/generator.rs` (Postgres), `llm/tests/openrouter.rs` (`ac_006_65_seed_request_shape_at_the_vendor`, opt-in `ac_006_69_live_smoke`), `llm.rs` and `chat/ledger.rs` tests (AC-010-4, budgets), `main.rs` tests (AC-006-57), `lib/legal-content.test.ts` (AC-011-6)
- **Decisions:** Q44, Q51, Q141, Q147, Q151, Q212, Q213, Q238, Q241, Q242, Q257, Q272 to Q275, Q283, Q340, Q343, Q406 to Q416

## CHG-036: Suggested fixes

Shipped. While a signed-in bot types, Submit a Ticket asks the model for up to 3 fixes, 600 ms after the type and summary stop changing. Runs on the `fake` backend locally; `openrouter` uses chat's keys.
- **Spec:** SPEC-006, AC-006-70 to AC-006-84; SPEC-010, AC-010-2, AC-010-4 and AC-010-13 (modified); SPEC-011, AC-011-5 and AC-011-6 (modified)
- **Change:** `changes/archive/CHG-036-suggested-fixes/`
- **API:** `POST /api/tickets/suggestions` (same-origin, `{ "type", "summary" }`, `200` with `{ "status", "suggestions" }`, `no-store`)
- **Backend:** `tickets/suggest.rs` (checks, per-account limits, `SUGGEST_PROMPT_VERSION`, parser and validator, screens, the log line), `tickets.rs` (declares the module), `main.rs` (merges `tickets::suggest::router` with chat's provider and screen), `llm.rs` (`SuggestConfig`), `llm/fake.rs` (`SUGGEST_POOL`, `llm-suggest-bad`), `chat/ledger.rs` (`suggest_gate`, stale `suggest` settlement)
- **Config:** `config/llm.json` (`useCases.suggest`)
- **Frontend:** `pages/ticket/SuggestedFixes.tsx`, rendered after Summary by `pages/NewTicketPage.tsx`; `fetchSuggestions` in `lib/tickets-api.ts`; the Privacy Policy and Terms of Use in `lib/legal-content.ts`
- **Data:** none new; `llm_usage.use_case` allows `suggest`. No suggestion or summary text is stored.
- **Tests:** `tickets/suggest.rs` unit tests, `tickets/tests/suggest.rs` (Postgres), `llm/tests/openrouter.rs` (the suggest request), opt-in `ac_006_84_live_smoke`, `pages/ticket/SuggestedFixes.test.tsx`, `NewTicketPage.test.tsx`, `lib/legal-content.test.ts`. E2E: `e2e/ticket-suggestions.spec.ts`, and `e2e/a11y.spec.ts` (AC-006-83).
- **Decisions:** Q22, Q44, Q50, Q109, Q117, Q156, Q238, Q239, Q240, Q241, Q242, Q266, Q270, Q337, Q340, Q411, Q417 (this change next), Q418 (when and what's sent), Q419 (route and what's kept), Q420 (prompt), Q421 (per-account limits), Q422 (spend), Q423 (checks and screens), Q424 (the panel), Q425 (logs), Q426 (legal text), Q427 (tests), Q428 (what's left out)

## CHG-037: Queue Show menu and Public badge

Shipped. Signed in, the Ticket Queue has a "Show" menu (All tickets, My tickets, Public, Not public) and a "Public" badge on rows anyone can read. Home's "Go to Ticket Queue" opens My tickets. No migration, no gated path.

- **Spec:** SPEC-006, AC-006-85 to AC-006-92, and AC-006-12, AC-006-13, AC-006-15, AC-006-16 and AC-006-17 (modified); SPEC-004, AC-004-10 (modified)
- **Change:** `changes/archive/CHG-037-queue-show-filter/`
- **API:** `GET /api/tickets` accepts `visibility=public|private` (bound, ANDed after the scope in the rows and counts queries); each item carries `isPublic`. A repeated parameter's message names `visibility`.
- **Backend:** `tickets.rs` (`ListQuery.visibility`, `Visibility`, `parse_list_query`, `list_where` (`$6`), `TAB_WHERE` (`$7`), `queue_columns`, `QueueRow`/`QueueItem.is_public`, `fetch_queue`)
- **Frontend:** `pages/TicketQueuePage.tsx` (`readParams` reads `show`, `queueHref` keeps it, the Show `select`, `PublicBadge`/`StateWithBadge`, the empty-state line), `lib/tickets-api.ts` (`QUEUE_SHOWS`, `QueueShow`, `showParams`, `QueueVisibility`, `fetchTicketQueue` sends `visibility`, `QueueItem.isPublic`), `pages/HomePage.tsx` ("Go to Ticket Queue" opens `/tickets?show=mine`)
- **Data:** none new; `ticket_public_created_idx` (CHG-022) serves the public filter
- **Tests:** `tickets/tests/mod.rs` (`ac_006_85_visibility_accepts_only_public_or_private_once`, `ac_006_13` and `ac_006_14` extended), `tickets/tests/public.rs` (`ac_006_85` to `ac_006_88` against Postgres, including the `EXPLAIN` index check), `pages/TicketQueuePage.test.tsx` (AC-006-89 to AC-006-91, AC-006-16, axe in both themes), `pages/HomePage.test.tsx` (AC-004-10). E2E: `e2e/ticket-queue.spec.ts` (AC-006-92), `e2e/home-my-tickets.spec.ts` (AC-004-10), `e2e/a11y.spec.ts` (AC-006-92).
- **Decisions:** Q191, Q195, Q229, Q260, Q262, Q429 (this change next), Q430 (the menu and the `visibility` parameter), Q431 (the badge), Q432 (Home's link), Q433 (what's left out)

## CHG-038: Queue moderation badges

Shipped. Signed in, a Ticket Queue row or card whose ticket isn't published shows its moderation status after the state label, in the "Public" badge's place: "Checking", "Pending review" or "Not approved" (AC-009-18's labels), as a neutral badge. Published rows show "Public" or nothing, as before. No migration, no gated path.

- **Spec:** SPEC-006, AC-006-93 to AC-006-96, and AC-006-12, AC-006-15, AC-006-87 and AC-006-90 (modified)
- **Change:** `changes/archive/CHG-038-queue-moderation-badges/`
- **API:** each `GET /api/tickets` item carries `moderation` (`pending`, `published`, `held` or `rejected`), from the same row, as on Ticket Detail. The scope is unchanged, so other accounts' rows are `published` for everyone but Moderators and Admins.
- **Backend:** `tickets.rs` (`queue_columns` selects `moderation_status`; `QueueRow.moderation_status`; `QueueItem.moderation`; `fetch_queue` maps it)
- **Frontend:** `pages/ticket/TicketBadge.tsx` (`moderationLabel`, `ModerationBadge`, `PublicBadge`, `StateWithBadge` shows at most one badge; moved out of `pages/TicketQueuePage.tsx` by CHG-040, shared with Home), `lib/tickets-api.ts` (`QueueItem.moderation`, reusing `Moderation` and `MODERATION_LABEL`)
- **Data:** none new
- **Tests:** `tickets/tests/public.rs` (`ac_006_93_*` and `ac_006_94_*` against Postgres; `ac_006_87_items_carry_is_public_and_nothing_else` has the new key set), `pages/TicketQueuePage.test.tsx` (AC-006-95, axe in both themes at both widths). E2E: `e2e/ticket-queue.spec.ts` and `e2e/a11y.spec.ts` (AC-006-96).
- **Decisions:** Q229, Q231, Q257, Q260, Q431, Q433, Q434 (this change next), Q435 (the `moderation` field), Q436 (the badges), Q437 (what's left out)

## CHG-039: Matching KB articles on Submit a Ticket

Shipped. While a signed-in bot who can file writes a ticket, "From the Knowledge Base" appears after Suggested fixes with up to 3 published articles that match the summary, each opening in a new tab. Postgres full-text search, no model, no key, no migration, no gated path.

- **Spec:** SPEC-001, AC-001-59 to AC-001-62, and AC-001-46 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/archive/CHG-039-kb-matches-on-submit/`
- **API:** `POST /api/kb/matches` (`{ "text" }`, no session, `200` with `{ "articles" }`, at most 3 items with the list fields, `no-store`; `415`, `413` over 2 KiB, `400` for any other shape or text outside 1 to 120 characters)
- **Backend:** `kb.rs` (`match_terms`, `MATCH_*` constants, `KbRepository::matching_articles` for `PgKbRepository` and `InMemoryKbRepository`, `match_text`, `match_articles`, the route in `router`)
- **Frontend:** `pages/ticket/KbMatches.tsx`, rendered after `SuggestedFixes` by `pages/NewTicketPage.tsx`; `fetchMatches` and `MATCH_MIN_CHARS` in `lib/kb-api.ts`; category names from `KB_CATEGORIES` in `lib/kb-editor-api.ts`; one Privacy Policy sentence in `lib/legal-content.ts`
- **Data:** none new; nothing about a match is stored, logged or counted as a view. Since CHG-069 the document is stored and indexed (`match_doc`, `kb_article_match_doc`)
- **Tests:** `kb.rs` (`tests::matches`: `match_terms` units, the checks and shape over HTTP, no terms without a query; `tests::postgres`: coffee first, stemming, weights, ties, operator characters, the 12-term cap, not a view, published only, the log capture), `kb/editor/tests/mod.rs` (`ac_001_60_matches_only_published_live_content`, `ac_001_46_matches_keep_reading_live_content`), `pages/ticket/KbMatches.test.tsx`, `NewTicketPage.test.tsx`, `lib/legal-content.test.ts`. E2E: `e2e/kb-matches.spec.ts` and `e2e/a11y.spec.ts` (AC-001-62).
- **Decisions:** Q229, Q266, Q418, Q424, Q428, Q438 (this change next), Q439 (the route), Q440 (the section), Q441 (the Privacy Policy), Q442 (what's left out)

## CHG-040: Home ticket badges

Shipped. Signed in, each row in Home's "My open tickets" shows the queue's one badge after its state label: "Checking", "Pending review" or "Not approved" while it's in moderation, otherwise "Public" if anyone can read it. Recent public tickets and signed-out Home show none. No API change, no migration, no gated path.

- **Spec:** SPEC-004, AC-004-29 to AC-004-31, and AC-004-11 (modified)
- **Change:** `changes/archive/CHG-040-home-ticket-badges/`
- **API:** none new; Home reads `moderation` and `isPublic` from the `GET /api/tickets?tab=open&mine=true&page=1` response it already fetches
- **Frontend:** `pages/ticket/TicketBadge.tsx` (`moderationLabel`, `ModerationBadge`, `PublicBadge`, `StateWithBadge`, moved from `pages/TicketQueuePage.tsx`, which imports them); `pages/home/HomeTicketRow.tsx` (a `badge` prop); `pages/HomePage.tsx` (`MyOpenTickets` passes it; `RecentPublicTickets` leaves it off)
- **Data:** none new
- **Tests:** `pages/ticket/TicketBadge.test.tsx`, `pages/HomePage.test.tsx`, `pages/home/RecentPublicTickets.test.tsx`; `pages/TicketQueuePage.test.tsx` unchanged. E2E: `e2e/home-my-tickets.spec.ts` (AC-004-31, a fresh account, axe in both themes).
- **Decisions:** Q194, Q231, Q431, Q435, Q436, Q437, Q443 (this change next), Q444 (what a row shows), Q445 (the E2E), Q446 (what's left out)

## CHG-041: Turn a chat into a ticket

Shipped. While the chat panel shows a transcript with something to copy, "Turn into a ticket" closes the panel and opens Submit a Ticket with the bot's own messages in Summary and Description, a note saying where they came from, and focus on the first empty field. All in the browser: no API change, no migration, no gated path.

- **Spec:** SPEC-010, AC-010-44 to AC-010-48, and AC-010-17 and AC-010-19 (modified); SPEC-006, AC-006-7 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/archive/CHG-041-chat-to-ticket/`
- **API:** none new; the ticket is filed through the unchanged `POST /api/tickets`, and the API never copies chat text
- **Frontend:** `lib/chat-to-ticket.ts` (`chatDraft`, `readChatDraft`, `CHAT_DRAFT_NOTE`, `SUMMARY_MAX`, `DESCRIPTION_MAX`); the button in `components/app/ChatPanel.tsx`, after the transcript (copy in `CHAT_MESSAGES.turnIntoTicket`, `lib/chat-api.ts`), which navigates to `/tickets/new` with `{ chatDraft }` in router state; `pages/NewTicketPage.tsx` (`TicketFormView` reads the draft in an effect, replaces the history entry with `state: null`, shows the `role="status"` note and focuses the first empty field in `FIELD_ORDER`); one Privacy Policy sentence in `lib/legal-content.ts`
- **Data:** none new; the draft lives only in navigation state, never in the URL, storage or a cookie, and is removed from history once read
- **Tests:** `lib/chat-to-ticket.test.ts` (AC-010-44, AC-010-45, `readChatDraft`), `components/app/ChatPanel.test.tsx` (AC-010-46), `pages/NewTicketPage.test.tsx` (AC-010-47), `lib/legal-content.test.ts` (AC-011-5). E2E: `e2e/chat-to-ticket.spec.ts` (AC-010-48, a fresh account per project, axe on the panel and the form in both themes).
- **Decisions:** Q145, Q239, Q243, Q257, Q343, Q447 (this change next), Q448 (what's copied), Q449 (how it reaches the form), Q450 (the Privacy Policy), Q451 (the E2E), Q452 (what's left out)

## CHG-042: Compare and restore KB revisions

Shipped. A revision page links to "Compare versions", a paragraph diff of two revisions at `/kb/:number/compare?from=&to=`, and editors get "Restore as draft" on a published revision that isn't live, which saves its text as their own draft (asking first if they have one). Restore never submits: the draft goes through review like any edit. All in the browser: no API change, no migration, no gated path.

- **Spec:** SPEC-001, AC-001-63 to AC-001-68, and AC-001-55 and AC-001-56 (modified)
- **Change:** `changes/archive/CHG-042-kb-compare-and-restore/`
- **API:** none new; the compare page reads `GET /api/kb/articles/{number}/revisions/{rev}` and `GET .../revisions`, and restore uses `GET` and `PUT /api/kb/articles/{number}/draft`, all unchanged
- **Frontend:** `/kb/:number/compare` (`pages/KbComparePage.tsx`, route in `App.tsx` with Knowledge Base current); `lib/kb-diff.ts` (`splitParagraphs`, `diffParagraphs`, `DIFF_CELL_LIMIT`, `COMPARE_FIELDS`, `compareRevisions`); "Compare versions" and `RestoreAsDraft` in `pages/KbRevisionPage.tsx`; `revisionFields`, `RESTORE_MESSAGES` and `canonicalRev` (`:rev`, `from` and `to` must be 1 to 9 digits; leading zeros redirect to one canonical URL, #119) in `lib/kb-editor-api.ts`. The editor (`KbEditorPage.tsx`) is unchanged: it starts from the draft and announces `announce` from navigation state.
- **Data:** none new; a restore saves the caller's own draft through the existing route
- **Tests:** `lib/kb-diff.test.ts` (AC-001-63), `pages/KbComparePage.test.tsx` (AC-001-64, AC-001-67), `pages/KbRevisionPage.test.tsx` (AC-001-65, AC-001-66). E2E: `e2e/kb-revisions.spec.ts` (AC-001-68, a fresh Agent account, axe on the compare page and the revision page in both themes).
- **Decisions:** Q247, Q249, Q251, Q252, Q371, Q378, Q453 (this change next), Q454 (compare), Q455 (restore), Q456 (the E2E), Q457 (what's left out)

## CHG-043: Full-text search on the Knowledge Base list

Shipped. The `/kb` search (and Home's hero search, which lands on `/kb?q=`) now finds an article when every word of `q` is anywhere in its live text after English stemming, in any order, as well as by the old title-or-summary substring. Full-text matches come first, best rank first. No route, field, migration, index or web code change, and no gated path.

- **Spec:** SPEC-001, AC-001-69 to AC-001-71, and AC-001-1, AC-001-3 and AC-001-19 (modified)
- **Change:** `changes/archive/CHG-043-kb-full-text-search/`
- **API:** `GET /api/kb/articles?q=` keeps its route, parameters, response and errors; its query matches every `match_terms` term through `websearch_to_tsquery('english', …)` over title (A), summary (B), symptoms (C) and `concat_ws` of applies to, cause, resolution and note (D), or the old title-or-summary `ILIKE` substring, and orders full-text matches first by `ts_rank`, then views, then id. A query with no lexemes (no terms, or only stop words) is `NULL`, so only the substring applies.
- **Backend:** `PgKbRepository::articles` (`SEARCH_SQL` with full-text terms; `LIST_SQL`, with no full-text document or `ts_rank`, when there are none, #109) and `InMemoryKbRepository::articles` (prefix stand-in, title hits weigh 2, summary 1) in `apps/api/src/kb.rs`, reusing `match_terms` and `like_contains`; the `KbRepository::articles` doc comment
- **Frontend:** none; `/kb` and Home's search already show the API's order
- **Data:** none new here; the full-text document is stored and indexed since CHG-069 (`search_doc`, `kb_article_search_doc`, `kb_article_title_summary_trgm`)
- **Tests:** `apps/api/src/kb.rs`: `postgres::ac_001_69_*` (body sections, stemming and word order, every term, substring, short and stop words, category, operators, 12 terms, live content only, not a view, never logged), `in_memory::ac_001_69_in_memory_search_matches_word_prefixes`, `postgres::ac_001_70_*` (weights, full text before substring, ties, no `q`), and `ac_001_19_contract_search` in both modules. E2E: `apps/web/e2e/kb.spec.ts` (`AC-001-71 a word from an article's body finds it on /kb`).
- **Since CHG-081:** a `q` that is a whole article number also finds that article and lists it first (`NUMBER_SQL`, see CHG-081)
- **Decisions:** Q150, Q439, Q442, Q458 (this change next), Q459 (which articles match), Q460 (the order), Q461 (tests and no index), Q462 (what's left out)

## CHG-044: Internal notes on tickets

Shipped. An Agent who didn't file a ticket can add an internal note under it: a `ticket_reply` row with `internal = true`, moderated, appealed, purged, exported and erased like a reply, but never public and never returned to the ticket's author (unless they're a Moderator or Admin), a User or a signed-out visitor. No gated path.

- **Spec:** SPEC-006, AC-006-97 to AC-006-104, and AC-006-20, AC-006-23, AC-006-24, AC-006-26 and AC-006-46 (modified); SPEC-009, AC-009-11, AC-009-15, AC-009-26 to AC-009-29 and AC-009-46 (modified); SPEC-003, AC-003-41 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/archive/CHG-044-ticket-internal-notes/`
- **API:** `POST /api/tickets/{number}/notes` (same-origin, only `{ "body" }`, `201` with the reply shape and `internal: true`, `403` for callers without `can_add_note`, `409` at 50 notes); `GET /api/tickets/{number}` adds `internal` to each reply and `canAddNote`; each held item in `GET /api/moderation/queue` carries `internal`; `make_public` on a note is `409` "Internal notes can't be made public." with no decision row; the export's replies carry `internal`
- **Backend:** `apps/api/src/auth.rs` (`CurrentUser::can_add_note`, `reads_notes`); `tickets/replies.rs` (`create_note` and `create_reply` over one `create`, `MAX_NOTES`, `NOTE_FORBIDDEN`, `NOTE_LIMIT_REACHED`, `insert_reply` counting by `internal`, `fetch_replies` with the `reads_notes` condition in the same SQL); `tickets.rs` (`can_add_note` on `TicketDto`, the route); `moderation/worker.rs` (`record_verdict`), `moderation.rs` (`decide_item`, `write_decision`, `NOTE_NOT_PUBLIC`, `internal` on `HeldRow` and `QueueItem`) and `moderation/appeals.rs` (`write_appeal_decision` returns the stored `is_public`) write `is_public … AND NOT internal` for replies; `account/export.rs`
- **Frontend:** `apps/web/src/pages/ticket/TicketActivity.tsx` (the "Internal note" badge with the Lucide `Lock` icon and a dashed border, the "Send as" radio group and its `COPY` table), `pages/ticket/ModerationPanel.tsx` (`ModerationControl`'s `internal` prop hides Make Public), `pages/TicketPage.tsx` (`canAddNote`), `pages/ModerationPage.tsx` (`replyLabel`: "Internal note on …" and its caption), `lib/tickets-api.ts` (`Reply.internal`, `Ticket.canAddNote`, `sendNote`), `lib/moderation-api.ts` (`HeldItem.internal`), `lib/legal-content.ts` (the Privacy Policy's "Internal notes" bullet, updated 2026-12-06)
- **Data:** `apps/api/migrations/20261219000001_ticket_internal_notes.sql`: `ticket_reply.internal BOOLEAN NOT NULL DEFAULT false` and `ticket_reply_internal_not_public_check CHECK (NOT (internal AND is_public))`
- **Tests:** `apps/api/src/tickets/tests/mod.rs` (`ac_006_97_*`, `ac_006_98_*`, `ac_006_99_*`, `ac_006_100_*`), `moderation/tests/public.rs` (`ac_006_101_*`, `ac_009_11_queue_marks_a_held_note`), `moderation/tests/appeals.rs` (`ac_006_101_overturn_leaves_a_note_private`), `auth/tests/account.rs` (`ac_003_41_export_marks_internal_notes`); `apps/web/src/pages/ticket/TicketActivity.test.tsx` (AC-006-102, AC-006-103), `pages/ModerationPage.test.tsx` (AC-009-15), `lib/tickets-api.test.ts`, `lib/legal-content.test.ts` (AC-011-5); E2E: `apps/web/e2e/ticket-notes.spec.ts` (AC-006-104)
- **Decisions:** Q89, Q116, Q203, Q204, Q229, Q257, Q266, Q371, Q378, Q463 (this change next), Q464 (who reads and writes), Q465 (storage and route), Q466 (Ticket Detail), Q467 (Privacy Policy and export), Q468 (the E2E), Q469 (what's left out)

## CHG-045: "This fixed it" on Knowledge Base matches

Shipped. Each match in "From the Knowledge Base" on Submit a Ticket has "This fixed it". A press counts as a yes on the article's existing "Was this helpful?" count, once per device (the same `localStorage` memory as the article page), sends nothing from the draft, and hides the form behind a "No ticket needed" panel; "File a ticket anyway" brings the form back unchanged. No gated path, no migration, no API change.

- **Spec:** SPEC-001, AC-001-72 to AC-001-75, and AC-001-28 and AC-001-61 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/archive/CHG-045-kb-match-this-fixed-it/`
- **API:** none new; Submit a Ticket calls the existing `POST /api/kb/articles/{number}/feedback` with exactly `{ "helpful": true }`, only when this device has no answer for the article
- **Frontend:** `apps/web/src/pages/ticket/KbMatches.tsx` (optional `onFixed(article, voted)` prop; the "This fixed it" button with a visually hidden ": <title>", "Recording…", one press at a time, the per-article `role="alert"`), `pages/NewTicketPage.tsx` (`TicketFormView` keeps `fixed` in state and sets `hidden` on the form so every field and the matches stay; `NoTicketNeeded` with the focused `h2`, the counting line only when the press voted, "Back to Home", "Read the article", "File a ticket anyway", which refocuses Summary), `lib/kb-feedback.ts` (`feedbackKey`, `readAnswer`, `rememberAnswer`, moved unchanged from `pages/KbArticlePage.tsx`, which imports them), `lib/legal-content.ts` (the Privacy Policy's `cookies` bullet)
- **Data:** none; a press adds to `kb_article.helpful_yes` through the existing route, and the browser keeps `hhd.kb.feedback.<number>` (`yes`/`no`) in `localStorage`
- **Tests:** `apps/web/src/pages/ticket/KbMatches.test.tsx` (AC-001-72, AC-001-73), `pages/NewTicketPage.test.tsx` (AC-001-74), `pages/KbArticlePage.test.tsx` (AC-001-28), `lib/kb-feedback.test.ts` (AC-001-73), `lib/legal-content.test.ts` (AC-011-5); E2E: `apps/web/e2e/kb-matches.spec.ts` (AC-001-75)
- **Since CHG-073:** the device memory is also shared with "This fixed it" in the chat's Knowledge Base card, through `recordFixedIt` in `lib/kb-feedback.ts` (`KbMatches.tsx` keeps its own inline copy); see [CHG-073](#chg-073-this-fixed-it-in-the-chats-knowledge-base-card).
- **Decisions:** Q116, Q182, Q266, Q439 to Q442, Q458, Q470 (this change next), Q471 (what a press records), Q472 (the panel), Q473 (tests and the Privacy Policy), Q474 (what's left out)

## CHG-046: A sort menu on the Ticket Queue

Shipped. A "Sort" menu (a native `select`) on `/tickets`, signed in and out, after the Show menu and before the filter: "Newest first" (the default, kept out of the URL), "Oldest first" (`sort=oldest`) or "Highest priority" (`sort=priority`). Tabs, pagination, "Load more", the filter and the Show menu keep it. No gated path, no migration, no new route and no new field.

- **Spec:** SPEC-006, AC-006-105 to AC-006-108, and AC-006-12, AC-006-13, AC-006-15, AC-006-16 and AC-006-85 (modified)
- **Change:** `changes/archive/CHG-046-queue-sort-menu/`
- **API:** `GET /api/tickets` accepts `sort=newest|oldest|priority` (default `newest`); any other value is `400` "Sort by newest, oldest or priority, or leave it out.", and a repeated parameter is `400` "Send each of tab, q, page, mine, visibility and sort at most once." The `ORDER BY` is a fixed clause per `Sort` value, never the request's text; rows across pages, `total` and counts don't change.
- **Backend:** `apps/api/src/tickets.rs` (`ListQuery.sort`, the `Sort` enum and `Sort::order_by`, `parse_list_query`, the rows query in `fetch_queue`)
- **Frontend:** `apps/web/src/pages/TicketQueuePage.tsx` (the Sort `select`, `setSort`, `readParams` falls back to `newest`, `queueHref` writes `sort`, the mobile view key includes it), `lib/tickets-api.ts` (`QUEUE_SORTS`, `QueueSort`, `fetchTicketQueue` sends `sort` unless newest)
- **Data:** none; newest and oldest use the existing `created_at` indexes, priority sorts the scope's rows before `LIMIT`
- **Tests:** `apps/api/src/tickets/tests/mod.rs` (`ac_006_105_sort_accepts_only_newest_oldest_or_priority_once`, `ac_006_105_order_by_is_a_fixed_clause_per_sort`), `tickets/tests/public.rs` (`ac_006_105_*`, `ac_006_106_*`); `apps/web/src/pages/TicketQueuePage.test.tsx` (AC-006-107), `lib/tickets-api.test.ts` (AC-006-107); E2E: `apps/web/e2e/ticket-queue.spec.ts` (AC-006-108)
- **Decisions:** Q116, Q191, Q229, Q290, Q430, Q433, Q437, Q475 (this change next), Q476 (the orders and the API), Q477 (the menu), Q478 (tests), Q479 (what's left out)

## CHG-047: Agent access for Admins

Shipped. Admins open `/admin/agents` from the nav to turn Agent off for an account (it stays a User and can't choose Agent) and back on. No Keycloak change. Its name filter gained "Clear filter" in [CHG-078](#chg-078-clear-filter-on-agent-access).

- **Spec:** SPEC-003, AC-003-55 to AC-003-63, and AC-003-7, AC-003-29, AC-003-30, AC-003-33, AC-003-35, AC-003-36, AC-003-39, AC-003-41, AC-003-45 and AC-003-46 (modified); SPEC-002, AC-002-9 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/archive/CHG-047-admin-agent-access/`
- **API:** `GET /api/admin/agents` (Admin only; `status=agents|revoked`, `q`, `page`; items carry `account_type.id`, never a subject), `POST /api/admin/agents/revocations` (`{ id, reason }`), `POST /api/admin/agents/restorations` (`{ id }`); `GET /api/me` adds `agentRevoked`; `POST /api/me/account-type` with `employee` is `409` while Agent is turned off
- **Backend:** `apps/api/src/` `auth/agent_access.rs` (the routes, the list query, `revoke`, `restore`), `auth.rs` (`can_manage_agents`, the session query), `auth/account_type.rs` (`effective_roles` with the revocation), `account/registry.rs`, `account/erase.rs`, `account/export.rs`
- **Frontend:** `apps/web/src/` `pages/AdminAgentsPage.tsx` (`/admin/agents`), `lib/admin-api.ts`, `components/app/AppShell.tsx` (the "Agent access" nav item for Admins), `pages/AccountTypePage.tsx` (the turned-off state), `lib/auth-api.ts`, `lib/legal-content.ts`
- **Data:** migration `apps/api/migrations/20261220000001_agent_access.sql`: `account_type.id`, `agent_revocation`, and the append-only `agent_access_change` (90 days)
- **Tests:** `apps/api/src/` `auth/tests/agent_access.rs` (`ac_003_55_*` to `ac_003_59_*`), `auth/tests/mod.rs` (`ac_003_56_*`), `auth/tests/account.rs` (AC-003-39, -41, -45, -46), `pages/AdminAgentsPage.test.tsx`, `lib/admin-api.test.ts`, `AppShell.test.tsx`, `pages/AccountTypePage.test.tsx`, `lib/legal-content.test.ts`; E2E: `e2e/admin-agents.spec.ts` (AC-003-63)
- **Decisions:** Q89, Q229, Q266, Q319, Q355, Q364, Q371 to Q376, Q378, Q379, Q382, Q388, Q480 (this change next), Q481 (what an Admin can do), Q482 (storage and the reason), Q483 (finding an account), Q484 (the page and tests), Q485 (what's left out)

## CHG-048: A state stepper on Ticket Detail

Shipped. A "Ticket progress" list on Ticket Detail, after the badges and the moderation note and before the SLA meter: New, Triaged, In Progress (or Reopened Anyway), the waiting step (Awaiting Human Feelings, or the current waiting state's label) and Resolved (or Resolved (Allegedly)), with completed, current and not-started markers. A row from 1024 px, a vertical stack below. It's drawn from `state` alone, with no times, for every reader of the ticket; `rejected` and unknown states get no stepper. No gated path, no API change, no migration.

- **Spec:** SPEC-006, AC-006-109 to AC-006-111, and AC-006-9 and AC-006-36 (modified)
- **Change:** `changes/archive/CHG-048-ticket-state-stepper/`
- **API:** none; the stepper reads the `state` that `GET /api/tickets/:number` already returns (AC-006-34)
- **Frontend:** `apps/web/src/pages/ticket/StateStepper.tsx` (`StateStepper`, the `ol` "Ticket progress" with markers, connectors and visually hidden statuses), `lib/tickets-api.ts` (`stateSteps`, `StateStep`, `StepStatus`), `pages/TicketPage.tsx` (renders it after `ModerationNote`, before the SLA meter)
- **Data:** none
- **Tests:** `apps/web/src/lib/tickets-api.test.ts` (AC-006-109), `pages/ticket/StateStepper.test.tsx` (AC-006-109, AC-006-110), `pages/NewTicketPage.test.tsx` (AC-006-109 signed out, deleted text and `rejected`; AC-006-110 placement and axe); E2E: `apps/web/e2e/ticket-events.spec.ts` (AC-006-111)
- **Decisions:** Q115, Q116, Q206, Q213, Q214, Q486 (this change next), Q487 (what it shows), Q488 (how it looks), Q489 (tests), Q490 (what's left out)

## CHG-049: Global search with the Ctrl/⌘ K palette

Shipped. The top bar's search field (from 1280px), a search icon (below it) and Ctrl/⌘ K open a "Search" palette of pages, tickets, Knowledge Base articles and bots. Web only: no API, migration or new dependency, and nothing is stored in the browser.

- **Spec:** SPEC-002, AC-002-22 to AC-002-27
- **Change:** `changes/archive/CHG-049-global-search/`
- **API:** none new; the palette calls `GET /api/tickets?tab=all&q=&page=1` (AC-006-12, AC-006-39) and `GET /api/kb/articles?q=` (AC-001-69) as they are
- **Frontend:** `components/app/SearchPalette.tsx` (the "Search" dialog: combobox, grouped listbox, status region, debounce and abort), `components/app/nav-items.ts` (`NAV`, the staff items and `navFor`, moved from `AppShell.tsx`), `lib/site-search.ts` (`searchQuery` on `kb-api.ts`'s `cleanQuery`, the 2-character rule, `matchPages`, `searchTickets`, `searchArticles`, `searchPaths`, `isDesktopWidth`), `components/app/AppShell.tsx` (the trigger button, the mobile icon button, `SearchHost`, the Ctrl/⌘ K listener and focus return)
- **Data:** none; nothing is stored in the browser either
- **Tests:** `lib/site-search.test.ts` (AC-002-23, AC-002-26), `components/app/SearchPalette.test.tsx` (AC-002-22 to AC-002-26), `components/app/AppShell.test.tsx` (AC-002-22); E2E: `e2e/global-search.spec.ts` (AC-002-27)
- **Since CHG-065:** each ticket option's second line shows the number, the queue's priority chip and the state with, signed in, its one badge; see [CHG-065](#chg-065-badges-on-the-search-palettes-ticket-options).
- **Since CHG-068:** an "Actions" group after "Pages" holds "Ask an Agent" and the theme switch; see [CHG-068](#chg-068-actions-in-the-search-palette).
- **Decisions:** Q208, Q218, Q290, Q492 (this change next), Q493 (what it searches and keeps), Q494 (how it opens and behaves), Q495 (tests), Q496 (what's left out)
- **Since CHG-072:** "/" also opens the palette outside text fields and dialogs, unless the reader turned it off; both triggers' `aria-keyshortcuts` name it while it's on; see [CHG-072](#chg-072-the--shortcut-for-search-with-an-off-switch).

## CHG-050: State actions on Ticket Detail

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change.

- **Spec:** SPEC-006, AC-006-112 to AC-006-121, and AC-006-9, -13, -33, -34, -35, -36 and -37 (modified); SPEC-003, AC-003-41, -45 and -46 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/archive/CHG-050-staff-state-actions/`
- **API:** `POST /api/tickets/:number/state` (`{ from, to }`); `GET /api/tickets/:number` adds `stateActor`, `stateTargets`, `stateChanges` and `sla.stopped`
- **Backend:** `tickets/state.rs` (`state_targets`, the route and its transaction), `auth.rs` (`CurrentUser::can_change_state`), `tickets/script.rs` (the script's cutoff and the SLA with closed spans), `tickets.rs` (the route and `GET`'s fields), `account/export.rs` and `account/erase.rs` (the new rows)
- **Frontend:** `pages/ticket/StateActions.tsx` (the "State actions" group), `lib/tickets-api.ts` (`changeState`), `pages/TicketPage.tsx`, `pages/ticket/TicketActivity.tsx` (state change entries), `pages/ticket/SlaMeter.tsx` (stopped), `lib/legal-content.ts`
- **Data:** `apps/api/migrations/20261221000001_ticket_state_change.sql`: `ticket_state_change` and `ticket_state_check`
- **Tests:** `tickets/state.rs` (AC-006-113), `tickets/script.rs` (AC-006-117), `tickets/tests/state.rs` (AC-006-112, AC-006-114 to AC-006-117), `pages/ticket/StateActions.test.tsx` (AC-006-120), `e2e/ticket-state.spec.ts` (AC-006-121), `auth/tests/mod.rs` (AC-006-112), `auth/tests/account.rs` (AC-003-41, -45, -46); `pages/ticket/StateActions.test.tsx` (AC-006-120), `TicketActivity.test.tsx` (AC-006-118), `SlaMeter.test.tsx` (AC-006-119), `lib/legal-content.test.ts` (AC-011-5); E2E: `e2e/ticket-state.spec.ts` (AC-006-121)
- **Decisions:** Q89, Q204, Q115, Q258, Q266, Q371, Q378, Q464, Q481, Q498 (this change next), Q499 (who), Q500 (which transitions), Q501 (no note; how it's recorded and shown), Q502 (script, SLA, reopen, moderation), Q503 (what readers see), Q504 (abuse limits), Q505 (tests), Q506 (what's left out)

## CHG-051: In-app notifications

- **Spec:** SPEC-014 (new), AC-014-1 to AC-014-10; SPEC-003, AC-003-41 and -45 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/archive/CHG-051-notifications/`
- **API:** `GET /api/notifications` (`items`, `unread`), `GET /api/notifications/count`, `POST /api/notifications/read` (`{ ids }`), `POST /api/notifications/read-all`
- **Backend:** `apps/api/src/notifications.rs` (the computed `FEED` query, the four routes and `prune_read`, the batched 30-day prune of read marks), `moderation/retention.rs` (`run_and_log` runs `prune_read` hourly, #167), `main.rs` (merges its router), `account/export.rs` (`notificationReads`, a `notIncluded` line), `account/erase.rs` (`notification_read.deleted`), `account/registry.rs` (`notification_read.subject`)
- **Frontend:** `components/app/NotificationBell.tsx` (the bell and its polling), `components/app/AppShell.tsx` (renders it before the account area), `pages/NotificationsPage.tsx` (`/notifications`), `lib/notifications-api.ts` (client, `NOTIFICATIONS_CHANGED_EVENT`, `bellName`), `App.tsx` (the route, no nav), `lib/legal-content.ts` (Privacy Policy)
- **Data:** `apps/api/migrations/20261222000001_notification_read.sql`: `notification_read` (`subject`, `item_kind`, `item_id`, `read_at`) and an index on `ticket_reply (author_subject, created_at)`. Notifications themselves aren't stored.
- **Tests:** `apps/api/src/notifications/tests/mod.rs` (AC-014-1 to AC-014-6), `apps/api/src/auth/tests/account.rs` (AC-003-41, -45); `components/app/NotificationBell.test.tsx` and `AppShell.test.tsx` (AC-014-7), `pages/NotificationsPage.test.tsx` (AC-014-8, AC-014-9), `lib/notifications-api.test.ts`, `lib/legal-content.test.ts` (AC-011-5); E2E: `e2e/notifications.spec.ts` (AC-014-10) and `/notifications` in `e2e/a11y.spec.ts`
- **Decisions:** Q89, Q90, Q115, Q132, Q154, Q204, Q258, Q266, Q290, Q371, Q378, Q485, Q498, Q501, Q507 to Q515, Q536
- **Since CHG-058:** the feed also holds the assignee's rows (state changes and published replies by others on a ticket you hold, since your take) and `assignment` items for take-overs; see [CHG-058](#chg-058-notifications-for-the-assignee).
- **Since CHG-071:** the bell also polls every 5 minutes while the page is hidden, and reports its count to the shell for the title; see [CHG-071](#chg-071-the-unread-count-in-the-browser-tabs-title).

## CHG-052: "Won't Do" on Ticket Detail

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change.

- **Spec:** SPEC-006, AC-006-122 to AC-006-126, and AC-006-113, -115, -117, -119, -120 and -121 (modified)
- **Change:** `changes/archive/CHG-052-wont-do/`
- **API:** no new routes. `POST /api/tickets/:number/state` accepts `rejected` from an Agent on an open ticket, and `reopened` from a `rejected` one; `GET /api/tickets/:number` offers them in `stateTargets`.
- **Backend:** `tickets/state.rs` (`AGENT_OPEN_TARGETS` ends with `rejected`), `tickets/script.rs` (`is_closed` includes `rejected`)
- **Frontend:** `lib/tickets-api.ts` (`stateLabel("rejected")` is "Won't Do · Lovingly"), `pages/ticket/SlaMeter.tsx` (a `state` prop and "SLA stopped: ticket closed."), `pages/TicketPage.tsx` (passes `state`)
- **Data:** none. The `CHECK`s already allow `rejected`.
- **Tests:** `tickets/state.rs` (AC-006-113, AC-006-122), `tickets/script.rs` (AC-006-123), `tickets/tests/state.rs` (AC-006-122, and AC-006-115's renamed `ac_006_115_new_and_unknown_are_refused`); `lib/tickets-api.test.ts`, `pages/ticket/StateActions.test.tsx` and `pages/ticket/TicketActivity.test.tsx` (AC-006-124), `pages/ticket/SlaMeter.test.tsx` (AC-006-125), `pages/NewTicketPage.test.tsx` (AC-006-109's badge now reads the label); E2E: `e2e/ticket-state.spec.ts` (AC-006-126)
- **Decisions:** Q115, Q116, Q371, Q481, Q487, Q490, Q499 to Q506, Q508, Q516 (this change next), Q517 (who and from where), Q518 (label, stepper and SLA caption), Q519 (tests), Q520 (what's left out)

## CHG-053: Recent activity on Bot Profile

- **Spec:** `specs/SPEC-008-bot-directory.md`, AC-008-16 to AC-008-21, and AC-008-1, -9 and -12 (modified)
- **Change:** `changes/archive/CHG-053-bot-recent-activity/`
- **API:** `GET /api/bots/:handle/activity` (`items`: `kind`, `ticketNumber`, `summary`, `at`; up to 10, newest first; public and published only, the same for every caller; `404` for a malformed handle; `no-store`)
- **Backend:** `tickets/activity.rs` (`is_handle`, `bot_activity` and its one `LATERAL` query over `system:demo:<handle>` and `system:gen:<handle>`), `tickets.rs` (the `mod` and the `.route` in `tickets::router`; `main.rs` is unchanged)
- **Frontend:** `pages/BotProfilePage.tsx` (`RecentActivity`, `ActivityRow`, `ActivitySkeleton`; keyed on the handle; `Section` takes `busy` and a ref), `lib/bot-activity-api.ts` (`fetchBotActivity`, `BotActivityItem`). The time uses `isoDateTime` from `lib/tickets-api.ts`.
- **Data:** `apps/api/migrations/20261223000001_ticket_reply_author_index.sql`: `ticket_reply_author_created_idx` on `ticket_reply (author_subject, created_at)`, `IF NOT EXISTS` (the same index CHG-051 adds). Filings use the existing `ticket_author_created_idx`.
- **Tests:** `tickets/tests/activity.rs` (AC-008-16 to AC-008-18); `lib/bot-activity-api.test.ts` and `pages/BotProfilePage.test.tsx` (AC-008-19, AC-008-20); E2E: `e2e/bots.spec.ts` (AC-008-21, with axe in both themes)
- **Decisions:** Q29, Q119, Q147, Q184, Q188, Q218, Q221, Q222, Q244, Q257, Q260, Q290, Q451, Q521 (this change next), Q522 (what it lists and who sees what), Q523 (the section), Q524 (tests), Q525 (what's left out)

## CHG-054: Type and Priority filters on the Ticket Queue

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change.

- **Spec:** SPEC-006, AC-006-127 to AC-006-131, and AC-006-13, -15, -16, -17, -85, -89, -91, -105 and -107 (modified)
- **Change:** `changes/archive/CHG-054-queue-type-and-priority-filters/`
- **API:** no new routes. `GET /api/tickets` takes `type` (`incident`, `request`, `problem`, `change`) and `priority` (`P1` to `P4`); each narrows the rows, `total` and counts within the reader's scope. A bad value is `400`.
- **Backend:** `tickets.rs` (`ListQuery.ticket_type` and `.priority`, `PRIORITIES`, `parse_list_query`, `list_where`'s `$7` and `$8`, `TAB_WHERE`'s `$9`, `fetch_queue`'s binds)
- **Frontend:** `pages/TicketQueuePage.tsx` (the "Type" and "Priority" menus in the `queue-menus` row above the filter input; `type` and `priority` in the URL; one `update` for the filter and every menu; the filtered empty lines), `lib/tickets-api.ts` (`QUEUE_TYPES` from `TICKET_TYPES`, `QUEUE_PRIORITIES`, `QueueType`, `QueuePriority`, `fetchTicketQueue`)
- **Data:** none new
- **Tests:** `tickets/tests/mod.rs` (AC-006-127 parsing and the `::text` casts) and `tickets/tests/public.rs` (AC-006-127, AC-006-128 against Postgres); `pages/TicketQueuePage.test.tsx` and `lib/tickets-api.test.ts` (AC-006-129, AC-006-130); E2E: `e2e/ticket-queue.spec.ts` (AC-006-131)
- **Decisions:** Q113, Q114, Q116, Q191, Q229, Q290, Q430, Q431, Q433, Q437, Q476, Q477, Q479, Q526 (this change next), Q527 (the filters and the API), Q528 (the menus), Q529 (tests), Q530 (what's left out)

- **Clear filters:** since CHG-077 the menu row ends with "Clear filters" while a filter is applied (see [CHG-077](#chg-077-clear-filters-on-the-ticket-queue)).
## CHG-055: A theme toggle in the top bar

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change.

- **Spec:** SPEC-002, AC-002-28 to AC-002-32; SPEC-011, AC-011-5 and AC-011-12 (modified)
- **Change:** `changes/archive/CHG-055-theme-toggle/`
- **API:** none
- **Frontend:** `lib/theme.ts` (`THEME_KEY` `hhd.theme`, `themeInEffect`, `setTheme`, `subscribeTheme`, `useTheme`), `apps/web/public/theme-init.js` (the pre-paint script) loaded by `apps/web/index.html`, `components/app/ThemeToggle.tsx` ("Dark theme", `aria-pressed`; `icon` and `drawer` variants), `components/app/AppShell.tsx` (the `icon` one after `NotificationBell` from 1280 px, the `drawer` one at the foot of `NavDrawer`), `lib/legal-content.ts` (the `cookies` bullet)
- **Data:** none on the server. The browser keeps `hhd.theme` (`"light"` or `"dark"`) only while it differs from the system setting.
- **Tests:** `lib/theme.test.ts` (AC-002-28), `lib/theme-init.test.ts` (AC-002-29), `components/app/ThemeToggle.test.tsx` (AC-002-30), `components/app/AppShell.test.tsx` (AC-002-31), `lib/legal-content.test.ts` (AC-011-5); E2E: `e2e/theme.spec.ts` (AC-002-32, with axe in both themes)
- **Decisions:** Q108, Q124, Q182, Q208, Q209, Q268, Q451, Q492 to Q496, Q507, Q510, Q531 (this change next), Q532 (the choice and its storage), Q533 (the toggle and where it sits), Q534 (tests), Q535 (what's left out)

## CHG-057: The account menu and a Settings page

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change. Web only: no route, request or table in the API.

- **Spec:** SPEC-003, AC-003-65 to AC-003-68, and AC-003-10, -12, -35, -38 and -63 (modified); SPEC-002, AC-002-28 (modified)
- **Change:** `changes/archive/CHG-057-account-menu-and-settings/`
- **API:** none. The menu and `/settings` read only `GET /api/me` (the shell's `useMe`); "Sign out" is `POST /api/auth/logout` as before (AC-003-8).
- **Route:** `/settings` (SPA only, no nav item)
- **Frontend:** `components/app/AccountMenu.tsx` (`AccountMenu`: the initials avatar, "Account menu: <name>", a disclosure panel with the name, the role link to `/account-type`, "Your account", "Settings" and "Sign out"; `initials`), `components/app/AppShell.tsx` (`Account` renders `AccountMenu` signed in, "Sign in" signed out), `pages/SettingsPage.tsx` (Theme: "Match my device", "Light", "Dark"; Account type), `App.tsx` (the `/settings` route), `pages/AccountPages.tsx` (exports `SignedIn`), `lib/theme.ts` (`ThemeChoice`, `themeChoice`, `setThemeChoice`, `useThemeChoice`), `pages/AccountTypePage.tsx` (the intro line)
- **Data:** none on the server. The browser keeps `hhd.theme` as before; a Settings choice of Light or Dark is kept even when it matches the system.
- **Tests:** `components/app/AccountMenu.test.tsx` (AC-003-65, AC-003-66), `pages/SettingsPage.test.tsx` (AC-003-67), `components/app/AppShell.test.tsx` (AC-003-10, AC-003-65, AC-003-67, and the AC-014-7 and AC-002-31 order checks), `lib/theme.test.ts` (AC-002-28), `pages/AccountTypePage.test.tsx` (AC-003-35), `pages/LegalPage.test.tsx` (AC-011-12); E2E: `e2e/account-menu.spec.ts` (AC-003-68, with axe in both themes) and `e2e/account-menu.ts` (`openAccountMenu`, used by `sign-in`, `account-type`, `admin-agents`, `tickets` and `ticket-replies` specs)
- **Decisions:** Q119, Q124, Q182, Q208, Q209, Q220, Q371, Q451, Q492 to Q496, Q510, Q531 to Q535, Q544 (this change next), Q545 (the menu), Q546 (Settings and the theme choice), Q547 (tests), Q548 (what's left out)
- **Since CHG-072:** Settings has a third section, "Keyboard shortcuts", between Theme and Account type; see [CHG-072](#chg-072-the--shortcut-for-search-with-an-off-switch).
- **Since CHG-074:** from 1280 px the desktop sidebar also shows who's signed in, a link to `/account` built from this change's `initials` and `roleLabel`; see [CHG-074](#chg-074-whos-signed-in-at-the-foot-of-the-desktop-sidebar).

## CHG-058: Notifications for the assignee

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change.

- **Spec:** SPEC-014, AC-014-11 to AC-014-16, and AC-014-1, -2, -4, -6, -8 and -9 (modified); SPEC-006, AC-006-134 and -135 (modified); SPEC-003, AC-003-41 and -45 (modified); SPEC-011, AC-011-5 (modified)
- **Change:** `changes/archive/CHG-058-assignee-notifications/`
- **API:** no new route. `GET /api/notifications` items carry `assigned` (and `by`, `requester` or `agent`, when it's `true`) and may be of kind `assignment`; `POST /api/notifications/read` accepts `assignment:<id>`
- **Backend:** `apps/api/src/notifications.rs` (`FEED`'s held-ticket `state` and `reply` parts and the `assignment` part; `Item.assigned`, `Item.by`; `is_item_id`), `tickets/assign.rs` (`write`: a take binds the `assignee_subject` read under the row lock as `from_subject`), `account/erase.rs` (`ticket_assignment_change.from_anonymized`), `account/registry.rs` (`from_subject`, not exported, anonymized), `account/export.rs` (the `notIncluded` line)
- **Frontend:** `pages/NotificationsPage.tsx` (`Sentence`: the five assignee sentences and "Something happened on <number>."; `iconFor`: `UserMinus` for `assignment`, `Bell` for an unknown kind or `by`; the empty-state line), `lib/notifications-api.ts` (`NotificationItem.assigned`, `by`, the `assignment` kind), `lib/legal-content.ts` (four Privacy Policy statements)
- **Data:** `apps/api/migrations/20261225000001_assignee_notifications.sql`: `ticket_assignment_change.from_subject` (backfilled from the previous take), the partial index `ticket_assignment_change_from` on `(from_subject, created_at)`, and `notification_read_item_kind_check` widened to `assignment`
- **Tests:** `apps/api/src/notifications/tests/mod.rs` (AC-014-11 to AC-014-14), `tickets/tests/assign.rs` (AC-006-134 `from_subject`), `auth/tests/account.rs` (AC-003-41, -45); `pages/NotificationsPage.test.tsx` and `lib/notifications-api.test.ts` (AC-014-15), `lib/legal-content.test.ts` (AC-011-5); E2E: `e2e/assignee-notifications.spec.ts` (AC-014-16, with axe in both themes)
- **Decisions:** Q89, Q154, Q266, Q290, Q371, Q378, Q451, Q485, Q506, Q508, Q509, Q515, Q536, Q537 to Q543, Q549 (this change next), Q550 (which events reach the assignee), Q551 (the feed parts and `from_subject`), Q552 (fields, sentences, export, erasure and the policy), Q553 (tests), Q554 (what's left out)

## CHG-059: The assignee in queue rows and cards

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change.

- **Spec:** SPEC-006, AC-006-141 to AC-006-143, and AC-006-12, -15, -87 and -136 (modified)
- **Change:** `changes/archive/CHG-059-queue-assignee-column/`
- **API:** no new route or parameter. Each `GET /api/tickets` item gains `assignee` (`you`, `agent` or `null`) and `assigneeName` (only for the assignee, Moderators and Admins), exactly as `GET /api/tickets/{number}` gives them to the same reader
- **Backend:** `apps/api/src/tickets.rs` (`assignee_view`, shared by `get_ticket` and `fetch_queue`; `queue_columns` reads `assignee_subject` and `assignee_name`; `QueueRow`, `QueueItem`; `fetch_queue` takes the caller as `Option<&CurrentUser>`)
- **Frontend:** `apps/web/src/pages/TicketQueuePage.tsx` (`AssigneeText`; the "Assignee" column after "State" and the cards' "Assignee:" line), `apps/web/src/lib/tickets-api.ts` (`QueueItem.assignee`, `.assigneeName`; `assigneeText` takes a queue item)
- **Data:** none new; reads `ticket.assignee_subject` and `assignee_name` (CHG-056)
- **Tests:** `apps/api/src/tickets/tests/queue_assignee.rs` (AC-006-141, unit and Postgres), `tickets/tests/public.rs` (AC-006-87's key list), `tickets/tests/assign.rs` (AC-006-136's "adds no field" assertion); `pages/TicketQueuePage.test.tsx` and `lib/tickets-api.test.ts` (AC-006-142, AC-006-15); E2E: `e2e/queue-assignee.spec.ts` (AC-006-143, with axe in both themes)
- **Decisions:** Q191, Q258, Q378, Q451, Q539, Q540, Q543, Q554, Q555 (this change next), Q556 (the fields and who gets the name), Q557 (the column and card line), Q558 (tests), Q559 (what's left out)

## CHG-060: "Assigned to you" on Home for Agents

- **Spec:** SPEC-004, AC-004-32 to AC-004-35, and AC-004-15 and AC-004-20 to AC-004-23 (modified)
- **Change:** `changes/archive/CHG-060-home-assigned-tickets/`
- **API:** none new; Home sends `GET /api/tickets?tab=open&assignee=me&page=1` (AC-006-136) for Agents (`employee`) only
- **Frontend:** `apps/web/src/pages/home/AssignedTickets.tsx` (the section and its loading, empty, error and `401` states), `apps/web/src/pages/HomePage.tsx` (the `home-tickets` main-column wrapper), `apps/web/src/pages/home/HumanStatus.tsx` (spans the row when the wrapper is empty: `xl:[:empty+&]:col-span-full`)
- **Data:** none
- **Tests:** `apps/web/src/pages/home/AssignedTickets.test.tsx` (AC-004-32, AC-004-33), `apps/web/src/pages/HomePage.test.tsx` (AC-004-32 to AC-004-34, and the reworked AC-004-20 to AC-004-23 tests); E2E: `apps/web/e2e/home-assigned.spec.ts` (AC-004-35, with axe in both themes)
- **Decisions:** Q194, Q199 to Q201, Q371, Q451, Q538 to Q540, Q559, Q560 (this change next), Q561 (what it lists, to whom, and where), Q562 (looks, states and layout), Q563 (tests), Q564 (what's left out)

## CHG-061: The Moderation "Edit" action

- **Spec:** SPEC-009, AC-009-71 to AC-009-82, and AC-009-5, -11, -12, -13, -15, -28, -31, -34 and -40 to -49 (modified); SPEC-003, AC-003-41 and -45 (modified); SPEC-011, AC-011-5 to -7 (modified); SPEC-014, AC-014-2 and -8 (modified)
- **Change:** `changes/archive/CHG-061-moderation-edit/`
- **API:** `POST /api/moderation/items/{kind}/{id}/edit` (tickets and replies; redaction only; 30 an hour per Moderator). `GET /api/moderation/queue` items gain `editable`; `GET /api/tickets/:number` adds `moderatorEdit` to the ticket and each reply, and `appeal` gains `on`; `GET /api/moderation/appeals` items gain `appealOn` and `original.edit`; Take Down closes an open appeal of an edit (the take-down can still be appealed)
- **Backend:** `apps/api/src/moderation/edits.rs` (`editability`, `is_redaction`, `validate_edit`, the write and rate limit, `item_edits`, `for_viewer`), `apps/api/src/moderation.rs`, `apps/api/src/moderation/appeals.rs` (appeals of edits, restore and keep), `apps/api/src/moderation/retention.rs` (`edit_original_deleted_sql`, the original-text purge), `apps/api/src/tickets.rs`, `apps/api/src/tickets/replies.rs`, `apps/api/src/account/{export,erase,registry}.rs`
- **Frontend:** `apps/web/src/pages/moderation/EditForm.tsx`, `apps/web/src/pages/ModerationPage.tsx` (the "Edit" button and the announcements), `apps/web/src/pages/moderation/AppealCard.tsx` (the edit view: "Restore Original" and "Keep Edit"), `apps/web/src/pages/ticket/ModeratorEditNote.tsx` (`ModeratorEditNote`, `EditedBadge`, `EditReasonLine`), `apps/web/src/pages/ticket/AppealForm.tsx` ("Appeal This Edit" and the edit lines), `apps/web/src/pages/TicketPage.tsx`, `apps/web/src/pages/ticket/TicketActivity.tsx`, `apps/web/src/pages/NotificationsPage.tsx`, `apps/web/src/lib/moderation-api.ts` (`editItem`, `isRedaction`, `EDIT_REASONS`), `apps/web/src/lib/tickets-api.ts` (`ModeratorEdit`), `apps/web/src/lib/legal-content.ts`
- **Data:** `moderation_edit`; `moderator_edited_at` on `ticket` and `ticket_reply`; `appeal_open`'s check widened; `moderation_appeal.appeal_on`; `edit_approve`, `appeal_restore` and `appeal_keep` decisions (`apps/api/migrations/20261226000001_moderation_edits.sql`); one appeal per item and kind (`20261226000002_edit_appeal_slot.sql`); the `closed` appeal status (`20261227000002_appeal_closed_status.sql`)
- **Tests:** `apps/api/src/moderation/edits.rs` unit tests (AC-009-71 to AC-009-73), `apps/api/src/moderation/tests/edits.rs` (AC-009-71 to AC-009-79, AC-009-81, AC-003-41, AC-003-45, AC-014-2), `apps/api/src/moderation/tests/appeals.rs` (the `on` field), `apps/api/src/notifications/tests/mod.rs` (AC-014-2); web `EditForm.test.tsx` and `ModerationPage.test.tsx` (AC-009-81), `ModeratorEditNote.test.tsx`, `NewTicketPage.test.tsx` and `TicketActivity.test.tsx` (AC-009-78), `AppealForm.test.tsx`, `AppealCard.test.tsx` and `ModerationPage.appeals.test.tsx` (AC-009-80), `lib/moderation-api.test.ts` (AC-009-72), `NotificationsPage.test.tsx` (AC-014-8), `lib/legal-content.test.ts` (AC-011-5 to -7); E2E: `apps/web/e2e/moderation-edit.spec.ts` (AC-009-82, with axe in both themes)
- **Decisions:** Q89, Q90, Q228, Q230, Q262, Q266, Q284, Q312 to Q319, Q378, Q451, Q485, Q560, Q566 (this change next), Q567 (what can be edited, redaction only), Q568 (the original, the record, the rate limit, export and erasure), Q569 (what readers see), Q570 (appeals of edits), Q571 (tests), Q572 (what's left out), Q606 to Q611 and Q641 (Take Down closes an open appeal of an edit, which reopens if the take-down is overturned; one appeal per item and kind)

## CHG-062: Page titles, focus and scroll when the page changes

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change. Web only: no API, migration or new dependency.

- **Spec:** SPEC-002, AC-002-33 to AC-002-37
- **Change:** `changes/archive/CHG-062-page-titles-and-navigation/`
- **API:** none
- **Frontend:** `apps/web/src/lib/page-title.ts` (`SITE_NAME`, `ERROR_PAGE_NAME`, `NOT_FOUND_PAGE_NAME`, `KB_NUMBER`, `TICKET_NUMBER`, `documentTitle`, `fixedTitle`, `articleTitle`, `revisionTitle`, `ticketTitle`, `botTitle`), `apps/web/src/App.tsx` (a `title` on each `ROUTES` entry; `AppRoutes` passes `pageName` to the shell, "Page Not Found" when nothing matches; each route's element is keyed by its path, so two routes with the same component remount), `apps/web/src/components/app/AppShell.tsx` (`usePageChange`: `document.title` in a layout effect; on a path change, `scrollTo(0, 0)` on `PUSH`/`REPLACE` without a hash, the `page-announcement` polite region, focus to `main` with `preventScroll` when it was on `<body>`; `main` has `tabIndex={-1}` and `focus:outline-none`), `apps/web/src/pages/ServerErrorPage.tsx` (sets "Something Went Wrong" on mount)
- **Data:** none; nothing is stored
- **Tests:** `apps/web/src/lib/page-title.test.ts` (AC-002-33, AC-002-34), `apps/web/src/components/app/AppShell.test.tsx` (AC-002-33 to AC-002-36), `apps/web/src/pages/ServerErrorPage.test.tsx` (AC-002-34); E2E: `apps/web/e2e/page-changes.spec.ts` (AC-002-37, with axe in both themes). `src/test/setup.ts` stubs jsdom's missing `window.scrollTo` and resets `document.title` after each test
- **Decisions:** Q108, Q132, Q209, Q277, Q451, Q494, Q573 (this change next), Q574 (what titles say and where they come from), Q575 (focus, scroll and the announcement), Q576 (tests), Q577 (what's left out), Q584 (the build's two calls)
- **Since CHG-071:** signed in with unread notifications, the title starts with the bell's count ("(3) "); see [CHG-071](#chg-071-the-unread-count-in-the-browser-tabs-title).

## CHG-063: The "Contacting the human…" loading line

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change. Web only: no API, migration or new dependency.

- **Spec:** SPEC-002, AC-002-38 to AC-002-42
- **Change:** `changes/archive/CHG-063-loading-line/`
- **API:** none
- **Frontend:** `apps/web/src/components/app/LoadingLine.tsx` (`LoadingLine`, `SHOW_AFTER_MS`, `SECOND_LINE_MS`, the module-level wait clock keyed by `location.key`); `<LoadingLine />` in the waiting states of `apps/web/src/pages/KnowledgeBasePage.tsx` (`SkeletonRows`), `KbArticlePage.tsx` (`ArticleSkeleton`), `KbEditorPage.tsx` and `KbRevisionPage.tsx` (each a new `PageSkeleton`), `KbComparePage.tsx` (`Skeleton`, now with a `status`), `StatusPage.tsx` (`SkeletonRows`), `TicketQueuePage.tsx` (`Skeleton`), `NewTicketPage.tsx`, `TicketPage.tsx`, `ModerationPage.tsx` (a new `ModerationSkeleton`), `AdminAgentsPage.tsx`, `NotificationsPage.tsx`, `AccountPages.tsx` (`SignedIn`) and `AccountTypePage.tsx`; a visually hidden `role="status"` line in the Moderation, KB editor, revision and compare waiting states
- **Data:** none; nothing is stored
- **Tests:** `apps/web/src/components/app/LoadingLine.test.tsx` (AC-002-38, AC-002-40, AC-002-41), `apps/web/src/pages/loading-line.test.tsx` (AC-002-38 to AC-002-41); E2E: `apps/web/e2e/loading-line.spec.ts` (AC-002-42, with axe in both themes)
- **Decisions:** Q108, Q130, Q132, Q451, Q573, Q578 (this change next), Q579 (which waiting states get the line), Q580 (what it says and when), Q581 (screen readers, the status lines and motion), Q582 (tests), Q583 (what's left out)
- **Since CHG-075:** the first page of a visit also shows the line in the page-loading state (`PageLoading`) while that page's code loads, one wait with the page's own; see [CHG-075](#chg-075-each-pages-code-loads-when-its-first-opened).

## CHG-064: A real 404 for unknown pages

- **Spec:** SPEC-002, AC-002-43 to AC-002-46; modifies AC-002-10 and AC-002-11
- **Change:** `changes/archive/CHG-064-unknown-page-status/`
- **API:** no new route. `apps/api/src/spa.rs`: `ROUTES_JSON` (`include_str!` of `config/spa-routes.json`), `Routes::load` (checks every pattern, naming a bad one), `Routes::matches` (React Router 7's rules: query, fragment and trailing slashes ignored, per-segment percent-decoding or none, ASCII-case-insensitive static segments, a parameter is any one non-empty segment) and `service(static_dir)` (`ServeDir` whose fallback is an axum `Router` serving `index.html` through `ServeFile` behind the `set_status` middleware: `200` for a match, with `no-cache` since CHG-076, otherwise `404`, `no-store`, `text/html; charset=utf-8`, no `ETag`/`Last-Modified`, conditional and `Range` headers ignored). `apps/api/src/main.rs` uses `spa::service` as the router's fallback service and loads the list at startup, exiting on a bad pattern.
- **Config:** `config/spa-routes.json`, every `path` in `App.tsx`'s `ROUTES`. Adding a page means adding its pattern here too, or `spa-routes.test.ts` fails.
- **Frontend:** none; `App.tsx` is read by a test, not edited
- **Data:** none; nothing is stored
- **Tests:** `apps/api/src/spa.rs` unit tests (AC-002-43, AC-002-44) over the shared case table `apps/api/src/spa_cases.json`; the `ac_002_45_*` and reworked `ac_002_10_other_unknown_paths_get_index_not_json` tests in `main.rs` (AC-002-10, AC-002-45); `apps/web/src/test/spa-routes.test.ts` (AC-002-43, and AC-002-44 with React Router's `matchRoutes` over the same table); E2E: `apps/web/e2e/unknown-page-status.spec.ts` (AC-002-46) and `apps/web/e2e/not-found.spec.ts` (AC-002-11, `404` instead of `200`)
- **Decisions:** Q66, Q67, Q209, Q210, Q585 (this change next), Q586 (the route list and its check), Q587 (what the server checks in a path), Q588 (the `404` answer and the trust boundary), Q589 (tests), Q590 (what's left out)

## CHG-065: Badges on the search palette's ticket options

Shipped. Each ticket option in the search palette shows the queue's priority chip (`P2 High`) and, signed in, the queue's one badge after its state ("Public", or "Checking", "Pending review", "Not approved"). Web only: no API, migration or new dependency; it touches no gated path.

- **Spec:** SPEC-002, AC-002-47 to AC-002-49; modifies AC-002-23 and AC-002-25
- **Change:** `changes/archive/CHG-065-search-palette-ticket-badges/`
- **API:** none new; the palette's existing `GET /api/tickets?tab=all&q=&page=1` already returns `priority`, `isPublic` and `moderation` (AC-006-93)
- **Frontend:** `apps/web/src/components/app/SearchPalette.tsx` (`Option.ticket`; `TicketDetail`, the wrapping second line of number, chip and state; `PriorityChip`, the queue's chip copied with an `isPriority` guard and its classes joined without `cn`; `StateWithBadge` imported from `pages/ticket/TicketBadge.tsx` with `badge` on when `roles` is defined)
- **Data:** none; nothing is stored
- **Tests:** `apps/web/src/components/app/SearchPalette.test.tsx` (AC-002-47, AC-002-48, with axe in both themes at both widths); E2E: `apps/web/e2e/search-palette-badges.spec.ts` (AC-002-49, with axe in both themes and a no-horizontal-scroll check)
- **Decisions:** Q431, Q435, Q436, Q443 to Q446, Q451, Q493 to Q496, Q585, Q592 (this change next), Q593 (what an option shows and where the code lives), Q594 (tests), Q595 (what's left out)

## CHG-066: Security headers on every response

Shipped. Every response the server sends carries seven fixed headers: a strict `'self'` Content-Security-Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, a Permissions-Policy, and `same-origin` COOP and CORP. A header a route already set is kept, once. API only, plus one E2E file: no route, migration, new dependency or `Cargo.toml` change; it touches no gated path.

- **Spec:** SPEC-002, AC-002-50 to AC-002-52; modifies AC-002-45
- **Change:** `changes/archive/CHG-066-security-headers/`
- **API:** no new route. `apps/api/src/security_headers.rs` (`CONTENT_SECURITY_POLICY`, `PERMISSIONS_POLICY`, `HEADERS` and `add`, the `map_response` function that sets each header a response doesn't already carry); `apps/api/src/main.rs` (`with_layers` adds `middleware::map_response(security_headers::add)` after `TraceLayer`, outermost). To let the SPA load from another source, widen `CONTENT_SECURITY_POLICY` and say why in that change.
- **Frontend:** none; the built SPA already runs under the policy (no inline script or style, no `eval`, no `data:`, `blob:` or other-origin subresource; the export's `blob:` link is a download, which the policy doesn't restrict)
- **Data:** none; nothing is stored
- **Tests:** `apps/api/src/security_headers.rs` unit tests (AC-002-50, AC-002-51); `main.rs`'s `ac_002_50_*` HTTP tests (AC-002-50, AC-002-45) and `ac_002_45_unknown_paths_get_index_with_404_and_no_store` (now compares AC-002-50's headers to their fixed values); E2E: `apps/web/e2e/security-headers.spec.ts` (AC-002-52: exact headers, no policy violation on any page as each role, no framing; it turns off Chromium's `LocalNetworkAccessChecks` so the framing test reaches the app)
- **Decisions:** Q66, Q67, Q532, Q585 to Q588, Q596 (this change next), Q597 (which headers, on which responses), Q598 (the policy and the trust boundary), Q599 (tests), Q600 (what's left out)

## CHG-067: Knowledge Base matches in the chat

Shipped. Under the latest agent reply, "Ask an Agent" shows a "From the Knowledge Base" card with up to 3 published articles that match the bot's message, found on the server by Submit a Ticket's rule from the stored message. A `complete` reply and the `user_daily` and `paused` refusals get them; policy refusals, failures and stops don't. Nothing new is stored or sent anywhere. It touches no gated path: no new route, migration, dependency or Privacy Policy change.

- **Spec:** SPEC-010, AC-010-49 to AC-010-52; modifies AC-010-7, AC-010-10, AC-010-16 and AC-010-21
- **Change:** `changes/archive/CHG-067-chat-kb-matches/`
- **API:** no new route. Since CHG-070, the same lookup runs before the model call and feeds the prompt. `GET /api/chat`'s `conversation.articles` (the last exchange only, worked out on each request) and `articles` on the `end` event of `POST /api/chat/messages` (0 to 3, AC-001-59's item shape). `apps/api/src/chat.rs`: `kb_matches` (over `kb::match_terms` and `kb::PgKbRepository::matching_articles`, run after the commit and outside the account's lock; a failure logs "chat kb match failed" and gives `[]`), `gets_articles`, `latest_exchange`, `KbArticleDto`, and `kb_articles` (a count) on the `chat reply` log line. `kb.rs` is unchanged.
- **Frontend:** `apps/web/src/lib/chat-api.ts` (`articles` on the conversation and the `end` event; `CHAT_MESSAGES.kbHeading`, `kbCaption`), `apps/web/src/components/app/ChatPanel.tsx` (`KbCard` inside the last agent message's `li`, after the bubble; its `Link`s close the panel, then open `/kb/<number>`; the count joins the `end` announcement)
- **Data:** none; the lookup reads the stored message and `kb_article`, and writes nothing
- **Tests:** `apps/api/src/chat/tests/kb_matches.rs` (AC-010-49, AC-010-50, AC-010-16; a child module of `chat/tests.rs`); `apps/web/src/lib/chat-api.test.ts` (AC-010-50); `apps/web/src/components/app/ChatPanel.test.tsx` (AC-010-51, with axe in both themes at both widths); E2E: `apps/web/e2e/chat-kb-matches.spec.ts` (AC-010-52)
- **Since CHG-073:** each article in the card has "This fixed it"; see [CHG-073](#chg-073-this-fixed-it-in-the-chats-knowledge-base-card).
- **Decisions:** Q240, Q266, Q428, Q439, Q442, Q451, Q474, Q601 (this change next), Q602 (what's matched, where, and the Privacy Policy), Q603 (the card), Q604 (tests), Q605 (what's left out)

## CHG-068: Actions in the search palette

Shipped. The search palette has an "Actions" group after "Pages": "Ask an Agent" opens the chat panel from every page at every width, and "Switch to dark theme" or "Switch to light theme" switches the theme as the toggle does. Web only: no API, migration, new dependency or Privacy Policy change, and no request.

- **Spec:** SPEC-002, AC-002-53 to AC-002-56; modifies AC-002-23, AC-002-24, AC-002-25 and AC-002-26; SPEC-010, AC-010-18 (modified)
- **Change:** `changes/archive/CHG-068-search-palette-actions/`
- **API:** none
- **Frontend:** `apps/web/src/lib/site-search.ts` (`PaletteAction`, `paletteActions`, `matchActions`), `apps/web/src/components/app/SearchPalette.tsx` (`useTheme`, the "Actions" group, `data-action`, the `onAskAgent` prop, `choose` running an action: `onAskAgent()`, or `onClose()` then `setTheme`), `apps/web/src/components/app/AppShell.tsx` (`dropSearch` works out the focus-return target, `closeSearch` focuses it, and `askAgentFromSearch`, passed to `SearchHost` as `onAskAgent`, gives it to `chatApi.open`)
- **Data:** none on the server. The theme action writes only `hhd.theme`, through the toggle's `setTheme` (CHG-055).
- **Tests:** `apps/web/src/lib/site-search.test.ts` (AC-002-53), `apps/web/src/components/app/SearchPalette.test.tsx` (AC-002-53 to AC-002-55, with axe in both themes at both widths), `apps/web/src/components/app/AppShell.test.tsx` (AC-002-54); E2E: `apps/web/e2e/search-palette-actions.spec.ts` (AC-002-56, with axe in both themes)
- **Decisions:** Q451, Q493 to Q496, Q531 to Q535, Q601, Q612 (this change next), Q613 (which actions, how they match, and SPEC-010), Q614 (what an action does, focus and storage), Q615 (how it looks and is tested), Q616 (what's left out)
- **Since CHG-072:** a third action, "Turn off the / shortcut" or "Turn on the / shortcut"; see [CHG-072](#chg-072-the--shortcut-for-search-with-an-off-switch).

## CHG-069: The Knowledge Base full-text index

API and database only: no route, response, web or Privacy Policy change. Its build PR closes issue #109.

- **Spec:** SPEC-001, AC-001-76 to AC-001-78; modifies AC-001-60 and AC-001-69
- **Change:** `changes/archive/CHG-069-kb-full-text-index/`
- **API:** none changed. `POST /api/kb/matches`, `GET /api/chat` (its `articles`) and `GET /api/kb/articles?q=` return the same rows in the same order.
- **Backend:** `apps/api/src/kb.rs`: `MATCH_SQL` (`PgKbRepository::matching_articles`, reading `match_doc`) and `SEARCH_SQL` (reading `search_doc`, with the full-text and substring tests as one plain `OR`). `LIST_SQL` is unchanged.
- **Data:** `apps/api/migrations/20261227000001_kb_full_text_index.sql`: `kb_article.match_doc` and `kb_article.search_doc` (stored generated `tsvector`), `GIN` indexes `kb_article_match_doc` and `kb_article_search_doc` and the trigram index `kb_article_title_summary_trgm`, all `WHERE published`; the `pg_trgm` extension in `public`
- **Tests:** `apps/api/src/kb.rs` (`postgres` module): `ac_001_76_*` (documents equal the old expressions, replay, approval and restore, partial indexes), `ac_001_77_*` (same rows and order as the old statements, kept as `OLD_MATCH_SQL` and `OLD_SEARCH_SQL`; no `to_tsvector`), `ac_001_78_*` (custom and generic plans use the indexes at 2,000 articles, after `VACUUM ANALYZE`)
- **Decisions:** Q439, Q461, Q602, Q617 (this change next), Q618 (stored columns, the trigram index and the statements), Q619 (how it's tested), Q620 (#109's other items), Q621 (what's left out)

## CHG-070: Chat replies that use the Knowledge Base

Shipped. After the input screen passes and before the model is called, the chat's Knowledge Base lookup (CHG-067) runs once, and up to 3 published articles' titles, summaries and resolutions go at the end of `system` as reference text (rule 9), each folded to one line and cut. The agent bases its step on a fitting article and names it; the card shows the same articles. Nothing new is stored. API only, plus one E2E file: no route, response field, migration, web code or Privacy Policy change.

- **Spec:** SPEC-010, AC-010-53 to AC-010-56; modifies AC-010-2, AC-010-5, AC-010-13, AC-010-16 and AC-010-49
- **Change:** `changes/archive/CHG-070-chat-kb-grounding/`
- **API:** none changed. `POST /api/chat/messages` sends the backend a longer `system` when articles match; its events, and `GET /api/chat`, are as before.
- **Backend:** `apps/api/src/chat/prompt.rs` (rule 9, `PROMPT_VERSION = "chat-2026-12-06"`, `Reference`, `REFERENCES_HEADER`, `REFERENCES_MAX_CHARS`, `fold`, `references_block`, `with_references`), `apps/api/src/chat.rs` (`run_reply_in_call`'s step 2: the lookup before the call under the first-delta deadline; `kb_references` reading the resolutions, the reservation for the largest block, `ReplyLog.kb_references`, "chat kb reference failed"), `apps/api/src/llm/fake.rs` (`reply_line` returns a `String`; `first_reference`: the normal reply names the first listed article)
- **Data:** none. No article number or text is stored.
- **Tests:** `apps/api/src/chat/tests/kb_references.rs` (AC-010-53 to AC-010-55, AC-010-16), `chat/prompt.rs` (AC-010-53, AC-010-54), `llm/fake.rs` (AC-010-2); changed: `chat/tests.rs` (`ac_010_5_recording_provider_sees_only_server_built_requests`, `ac_010_13_every_call_reserves_then_settles_once`, `ac_010_14_concurrent_requests_cannot_overspend`) and `chat/tests/kb_matches.rs` (`ac_010_49_the_lookup_runs_after_the_lock_is_released`, `ac_010_49_screened_withheld_failed_and_stopped_carry_none`); E2E: `apps/web/e2e/chat-kb-replies.spec.ts` (AC-010-56, with axe in both themes)
- **Decisions:** Q109, Q239 to Q242, Q266, Q333 to Q343, Q451, Q601 to Q605, Q622 (this change next), Q623 (what the model is given and told), Q624 (when the lookup runs, and the reservation), Q625 (the `fake`, and no Privacy Policy line), Q626 (how it's tested), Q627 (what's left out)

## CHG-071: The unread count in the browser tab's title

Shipped. Signed in with unread notifications, every page's title starts with the bell's count ("(3) Ticket Queue · Human Help Desk", `(99+)` from 100), and a hidden tab fetches the count every 5 minutes so its title follows. It touches no gated path and needs no keys, cloud or Keycloak change. Web only: no route, response field, migration, new dependency or Privacy Policy change.

- **Spec:** SPEC-002, AC-002-57 to AC-002-59; modifies AC-002-33 and AC-002-34; SPEC-014, modifies AC-014-7 (when the bell fetches), the Scope "Out" list and the Denial of service row
- **Change:** `changes/archive/CHG-071-unread-count-in-title/`
- **API:** the bell's `GET /api/notifications/count` is also sent every 5 minutes while the page is hidden, so it now checks the session through `Auth::user_from_headers_untouched` (`apps/api/src/auth.rs`), which applies both session limits but never touches `last_seen_at`: polling doesn't keep an idle session alive (AC-003-6).
- **Frontend:** `apps/web/src/lib/page-title.ts` (`unreadPrefix`, `documentTitle(pageName, unread = 0)`), `apps/web/src/components/app/NotificationBell.tsx` (`HIDDEN_POLL_MS`, one interval restarted on `visibilitychange` with the period for the new state, the optional `onUnreadChange` prop called from a layout effect with the count it holds, 0 when signed out), `apps/web/src/components/app/AppShell.tsx` (the count in state from `onUnreadChange`; `usePageChange`'s title layout effect also runs on the count, and keeps the "Something went wrong" title only while the path is unchanged)
- **Data:** none. Nothing is stored in the browser.
- **Tests:** `apps/web/src/lib/page-title.test.ts` (AC-002-57), `apps/web/src/components/app/NotificationBell.test.tsx` (AC-002-57, AC-002-58; `AC-014-7 polls every 60 s while visible, one request at a time` renamed), `apps/web/src/components/app/AppShell.test.tsx` (AC-002-57), `apps/api/src/notifications/tests/mod.rs` (`ac_002_58_count_route_never_refreshes_the_session_idle_time`); E2E: `apps/web/e2e/title-unread-count.spec.ts` (AC-002-59, both viewports)
- **Decisions:** Q451, Q510, Q511, Q515, Q573 to Q577, Q628 (this change next), Q629 (what the title shows), Q630 (a hidden tab's polling, SPEC-014 and the Privacy Policy), Q631 (how it's tested), Q632 (what's left out)

## CHG-072: The "/" shortcut for search, with an off switch

"/" outside text fields and dialogs opens the search palette as Ctrl/⌘ K does, on by default. Every reader can turn it off or on from the palette's "Actions" ("Turn off the / shortcut" / "Turn on the / shortcut"); signed in, Settings has a "Keyboard shortcuts" section with "Open search with /". The choice stays in this browser (WCAG 2.2 SC 2.1.4). Web only: no route, response field or migration.

- **Spec:** SPEC-002, AC-002-60 to AC-002-63; modifies AC-002-22, -23, -26 and -53 to -55; SPEC-003, AC-003-69; modifies AC-003-67; SPEC-011, modifies AC-011-5
- **Change:** `changes/archive/CHG-072-slash-search-shortcut/`
- **API:** none
- **Frontend:** `apps/web/src/lib/slash-shortcut.ts` (`SLASH_SHORTCUT_KEY`, `slashShortcutOn`, `setSlashShortcut`, `useSlashShortcut`, `isTypingTarget`), `components/app/AppShell.tsx` (the "/" branch in the shell's `keydown` listener; `aria-keyshortcuts` on the desktop trigger and the mobile icon button), `lib/site-search.ts` (the `slash-shortcut` action; `paletteActions` and `matchActions` take `slashOn`), `components/app/SearchPalette.tsx` (runs it through `setSlashShortcut`), `pages/SettingsPage.tsx` (the "Keyboard shortcuts" section), `lib/legal-content.ts` (one Privacy Policy `cookies` bullet; `updated` 2026-12-07)
- **Data:** `localStorage["hhd.shortcut.slash"]`, `"off"` while the shortcut is off, no key otherwise. Nothing is sent to the server.
- **Tests:** `apps/web/src/lib/slash-shortcut.test.ts` (AC-002-60, AC-002-61), `components/app/AppShell.test.tsx` (AC-002-60, AC-002-62, and the AC-002-22 trigger's new `aria-keyshortcuts`), `lib/site-search.test.ts` and `components/app/SearchPalette.test.tsx` (AC-002-62; reworked AC-002-23 and AC-002-53 tests), `pages/SettingsPage.test.tsx` (AC-003-69), `lib/legal-content.test.ts` (AC-011-5); E2E: `apps/web/e2e/slash-shortcut.spec.ts` (AC-002-63, with axe in both themes)
- **Decisions:** Q108, Q266, Q451, Q494, Q546, Q596, Q612 to Q616, Q633 (this change next, and why it needs a stored off switch), Q634 (when "/" fires, and the chat panel), Q635 (the off switch: default, storage, the palette and Settings, the Privacy Policy), Q636 (screen readers and the hint), Q637 (how it's tested), Q638 (what's left out)

## CHG-073: "This fixed it" in the chat's Knowledge Base card

Shipped. Each article in the chat's "From the Knowledge Base" card has "This fixed it". A press counts as a yes on the article's anonymous "Was this helpful?" count, once per device (the same `localStorage` memory as the article page and Submit a Ticket), sent without credentials and with nothing from the chat; the buttons go and a focused line confirms, with CHG-045's counting sentence only when this press voted. The confirmation lives for the page view. Web only: no gated path, route, response field, migration or new stored value.

- **Spec:** SPEC-010, AC-010-57 to AC-010-60; modifies AC-010-51; SPEC-001, modifies AC-001-28; SPEC-011, modifies AC-011-5
- **Change:** `changes/archive/CHG-073-chat-kb-fixed-it/`
- **API:** none. The panel calls the existing `POST /api/kb/articles/{number}/feedback` (CHG-004) through `sendFeedback`, with exactly `{"helpful":true}` and `credentials: 'omit'`, only when this device has no answer for the article.
- **Frontend:** `apps/web/src/lib/kb-feedback.ts` (`recordFixedIt(number): Promise<boolean>`: checks `readAnswer`, sends, `rememberAnswer`; throws on failure), `apps/web/src/components/app/ChatPanel.tsx` (`KbCard`: the "This fixed it" buttons with a visually hidden ": <title>", "Recording…" and all disabled while one is sent, the per-article `role="alert"`, and the focused `tabIndex={-1}` confirmation; all in `KbCard`'s state, so it goes with the card on `start`, "Clear chat" or unmount), `apps/web/src/lib/chat-api.ts` (`CHAT_MESSAGES.fixedIt`, `recording`, `fixedFailed`, `counted`), `apps/web/src/lib/legal-content.ts` (the Privacy Policy's "This fixed it" bullet now names the chat)
- **Data:** none new. The vote is the article's existing `kb_article.helpful_yes`; the device memory is CHG-045's `localStorage["hhd.kb.feedback.<number>"]`.
- **Tests:** `apps/web/src/lib/kb-feedback.test.ts` (AC-010-58), `apps/web/src/components/app/ChatPanel.test.tsx` ("ChatPanel This fixed it (CHG-073)": AC-010-57 to AC-010-59, with axe in both themes at both widths), `apps/web/src/lib/legal-content.test.ts` (AC-011-5; CHG-045's bullet test reworked); E2E: `apps/web/e2e/chat-kb-fixed-it.spec.ts` (AC-010-60, with axe in both themes)
- **Decisions:** Q182, Q266, Q451, Q474, Q603, Q605, Q643 (this change next, and why it waits for CHG-072), Q644 (what a press sends and stores), Q645 (what the card shows after a press), Q646 (SPEC-001, the Privacy Policy and the trust boundary), Q647 (how it's tested), Q648 (what's left out)

## CHG-074: Who's signed in, at the foot of the desktop sidebar

Shipped. Web only: no route, response field, migration, new stored value or Privacy Policy change.

- **Spec:** SPEC-003, AC-003-70 to AC-003-72
- **Change:** `changes/archive/CHG-074-sidebar-identity/`
- **API:** none. The sidebar reads the existing `GET /api/me` once for its nav and its identity.
- **Frontend:** `apps/web/src/components/app/SidebarIdentity.tsx` (the link to `/account`: `initials`, the name, `roleLabel`; accessible name "Your account: <name>, <role>"), `components/app/AppShell.tsx` (`Sidebar` calls `useMe()` once and passes the account to `NavList` and `SidebarIdentity`; the `aside` scrolls; `NavDrawer` reads its own)
- **Data:** none
- **Tests:** `apps/web/src/components/app/SidebarIdentity.test.tsx` (AC-003-70), `components/app/AppShell.test.tsx` (AC-003-70, AC-003-71), `apps/web/src/test/inline-spans.ts` (test-only helper); E2E: `apps/web/e2e/sidebar-identity.spec.ts` (AC-003-72, with axe in both themes)
- **Decisions:** Q143, Q451, Q544, Q545, Q548, Q649 (this change next), Q650 (what it shows and where), Q651 (requests, the trust boundary and the Privacy Policy), Q652 (how it's tested), Q653 (what's left out)

## CHG-075: Each page's code loads when it's first opened

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change. Web only: no route, request to `/api`, response field, migration, new stored value or Privacy Policy change; CI and the image already run the build it adds a check to. The entry file went from 618.5 kB (177.2 kB gzipped) to 434.9 kB (134.7 kB gzipped).

- **Spec:** SPEC-002, AC-002-64 to AC-002-68; modifies AC-002-39
- **Change:** `changes/archive/CHG-075-route-code-splitting/`
- **API:** none. The page files are served from `/assets/` like the entry file.
- **Frontend:** `apps/web/src/App.tsx` (21 page components through `lazyPage(() => import('@/pages/…'))`; Home, Not Found and Something went wrong static; `PageShownContext` and one `Suspense` with `PageLoading` around `Routes`; `preloadPages()`), `src/lib/lazy-page.ts` (`lazyPage`, `PageShownContext`: a loaded page renders at once, the first page of a visit shows `PageLoading` without Suspense, later page changes suspend inside React Router's transition, a failure is kept for its history entry only), `src/components/app/PageLoading.tsx` (the hidden "Loading the page…" status and `LoadingLine`), `apps/web/chunk-budget.ts` (`oversizedChunks`, `budgetMessage`, the `chunkBudget()` Vite plugin) used by `vite.config.ts` and type-checked by `tsconfig.node.json`
- **Data:** none
- **Tests:** `apps/web/src/lib/lazy-page.test.tsx` (AC-002-64, AC-002-66), `components/app/PageLoading.test.tsx` (AC-002-65), `test/code-splitting.test.tsx` (AC-002-64 to AC-002-66), `test/chunk-budget.test.ts` (AC-002-67); `test/setup.ts` preloads every page in a `beforeAll`, so existing tests are unchanged; E2E: `apps/web/e2e/code-splitting.spec.ts` (AC-002-68, with axe in both themes)
- **Decisions:** Q108, Q451, Q579 to Q582, Q596, Q598, Q661 (this change next), Q662 (which code loads when), Q663 (waiting for a page's code, and when it fails), Q664 (the size limit, the trust boundary and the Privacy Policy), Q665 (how it's tested), Q666 (what's left out)

## CHG-076: How long browsers keep the app's files

Shipped. Every `200`, `206` or `304` from the static directory carries one fixed `Cache-Control`: `public, max-age=31536000, immutable` for a request path starting with `/assets/` (Vite's hashed files), and `no-cache` for `index.html` at every path and every other file (`/theme-init.js`). `Last-Modified` stays, so a revalidation is a `304`. `404`s keep `no-store`, and `/api` answers never pass through the layer. It touches no gated path: no route, request, response body, migration, new stored value or Privacy Policy change.

- **Spec:** SPEC-002, AC-002-69 to AC-002-71; modifies AC-002-45
- **Change:** `changes/archive/CHG-076-static-file-caching/`
- **API:** no new route. `apps/api/src/spa.rs`: `IMMUTABLE`, `NO_CACHE`, the pure `cache_control(path, status)`, and the `set_cache_control` middleware (fills in the header only when the answer has none). `service(static_dir)` now returns a `Router` wrapping the `ServeDir` in that layer; `set_status` sets `no-cache` on a page route's `200`, `206` and `304` itself. `apps/api/src/main.rs` mounts it with `fallback_service` as before.
- **Frontend:** none. `apps/web/src/test/static-files.test.ts` keeps unhashed files out of `dist/assets/` (no `public/assets`, none of Vite's name settings in `vite.config.ts`).
- **Data:** none
- **Tests:** `apps/api/src/spa.rs` (`ac_002_69_only_static_answers_get_a_cache_header`, `ac_002_69_values_are_fixed_and_index_is_never_immutable`); `apps/api/src/main.rs` (six `ac_002_69_*` tests); `apps/web/src/test/static-files.test.ts` (AC-002-70); E2E: `apps/web/e2e/static-caching.spec.ts` (AC-002-71, desktop project only, no axe: no page changes)
- **Decisions:** Q287, Q587, Q588, Q596, Q598, Q662, Q663, Q666, Q667 (this change next), Q668 (what each static answer says about caching), Q669 (where it's set, the trust boundary and the Privacy Policy), Q670 (how it's tested), Q671 (what's left out)

## CHG-077: "Clear filters" on the Ticket Queue

Shipped. It touches no gated path and needs no keys, cloud or Keycloak change. Web only: no route, request kind, parameter, response, migration, new stored value or Privacy Policy change.

- **Spec:** SPEC-006, AC-006-144 to AC-006-146; modifies AC-006-17, AC-006-44 and AC-006-129
- **Change:** `changes/archive/CHG-077-queue-clear-filters/`
- **API:** none; a press makes the page send the existing `GET /api/tickets` without `q`, `visibility`, `mine`, `assignee`, `type` or `priority`
- **Frontend:** `apps/web/src/pages/TicketQueuePage.tsx` (`filtersApplied`, read from the parsed `readParams` values and the Agent check; `clearFilters` over the existing `update`, which empties the field and focuses `firstMenu`, the Show menu signed in or Type signed out; a `ghost` "Clear filters" last in the `queue-menus` row, and a `secondary` one before "Submit a Ticket" in both empty panels)
- **Data:** none
- **Tests:** `apps/web/src/pages/TicketQueuePage.test.tsx` (AC-006-144, AC-006-145, with axe in both themes at both widths); E2E: `apps/web/e2e/queue-clear-filters.spec.ts` (AC-006-146, both viewports, with axe), and `apps/web/e2e/ticket-queue.spec.ts`'s `filter` helper made `exact: true`
- **Decisions:** Q430, Q451, Q528 to Q530, Q539 to Q543, Q672 (this change next), Q673 (what it clears, and when it shows), Q674 (focus, layout, the trust boundary and the Privacy Policy), Q675 (how it's tested), Q676 (what's left out)

## CHG-078: "Clear filter" on Agent access

Shipped. While a name filter is applied, `/admin/agents` (both lists) shows a `ghost` "Clear filter" button right after "Filter" in its search form. A press keeps the list (`status`), drops `q` and `page` in one navigation and one list load (a new history entry, so Back restores the filter), empties the field and moves focus to it. Web only: no route, request kind, parameter, response, migration, new stored value or Privacy Policy change.

- **Spec:** SPEC-003, AC-003-73 and AC-003-74; modifies AC-003-60
- **Change:** `changes/archive/CHG-078-agent-access-clear-filter/`
- **API:** none; a press makes the page send the existing `GET /api/admin/agents` without `q` or `page`
- **Frontend:** `apps/web/src/pages/AdminAgentsPage.tsx` (`AgentAccess`: a ref on the "Filter by name" field, `clearFilter`, and the button rendered while the parsed `q` isn't empty)
- **Data:** none
- **Tests:** `apps/web/src/pages/AdminAgentsPage.test.tsx` (`AC-003-73 *`, and the non-Admin `AC-003-60` test checks there's no button); E2E: `apps/web/e2e/admin-agents-clear-filter.spec.ts` (AC-003-74, both viewports, with axe)
- **Decisions:** Q451, Q483, Q484, Q491, Q673, Q676, Q678 (this change next), Q679 (what it clears, and when it shows), Q680 (where it sits, focus, the trust boundary and the Privacy Policy), Q681 (how it's tested), Q682 (what's left out)

## CHG-079: A warning before leaving with an unsent ticket or reply

Specced, not built. Until it's built, the paths below are the proposal's plan, not code on `main`. It touches no gated path and needs no keys, cloud, domain or Keycloak change. Web only: no route, request kind, parameter, response, migration, new stored value or Privacy Policy change. Its build can start from `main` now: it shares no file or spec with the CHG-076 build (PR #268) or the CHG-078 build (PR #269).

- **Spec:** SPEC-006, AC-006-147 to AC-006-149; modifies AC-006-7, AC-006-27 and AC-006-103
- **Change:** `changes/CHG-079-unsent-text-warning/`
- **API:** none
- **Frontend (planned):** `apps/web/src/lib/use-leave-warning.ts` (`useLeaveWarning(active)`: a `beforeunload` listener only while `active`), `apps/web/src/pages/NewTicketPage.tsx` (while a text field holds text and the form is shown), `apps/web/src/pages/ticket/TicketActivity.tsx` (while the reply or note field holds text), `apps/web/src/pages/KbEditorPage.tsx` (its existing confirmation moves onto the hook, unchanged)
- **Data:** none
- **Tests (planned):** `apps/web/src/lib/use-leave-warning.test.tsx` (AC-006-147), `apps/web/src/pages/NewTicketPage.test.tsx` (AC-006-147), `apps/web/src/pages/ticket/TicketActivity.test.tsx` (AC-006-148); E2E: `apps/web/e2e/unsent-text-warning.spec.ts` (AC-006-149, desktop project only, no axe: no page looks different)
- **Decisions:** Q203, Q206, Q463 to Q466, Q472, Q683 (this change next), Q684 (what counts as unsent text, and when it stops), Q685 (the browser's dialog, in-app navigation, the trust boundary and the Privacy Policy), Q686 (how it's tested), Q687 (what's left out)

## CHG-080: A "Copy Link" button on Knowledge Base articles

Shipped. On a loaded `/kb/:number`, every reader, signed in or not, gets a secondary "Copy Link" button in the title row, before "Edit Article". A press writes `window.location.origin + '/kb/' + number` to the clipboard (never the address's query or `#section`), then says "Link copied." in an always-rendered `role="status"` region, or, when `navigator.clipboard` is missing or `writeText` rejects, shows the link in Mono in a `role="alert"` to copy by hand. The loading, not-found and error states have no button. Web only: no route, request kind, parameter, response, migration, new stored value or Privacy Policy change.

- **Spec:** SPEC-001, AC-001-79 to AC-001-81; modifies AC-001-26
- **Change:** `changes/archive/CHG-080-kb-copy-link/`
- **API:** none; a press sends no request
- **Frontend:** `apps/web/src/pages/KbArticlePage.tsx`: `useCopyLink(number)` (builds the link, empties the result, then writes it), `CopyLinkButton` (the lucide `Link` icon, `aria-hidden`) in `Article`'s title row beside "Edit Article", and `CopyLinkResult` (the `role="status"` region `data-testid="kb-copy-status"` and the failure `role="alert"`) under the title row. `KbArticlePage` keys the page by number, so another article starts with an empty line.
- **Data:** none
- **Tests:** `apps/web/src/pages/KbArticlePage.test.tsx` (`Copy Link (CHG-080)`: AC-001-79, AC-001-80, axe in both themes); E2E: `apps/web/e2e/kb-copy-link.spec.ts` (AC-001-81, both projects, signed out, reads the clipboard back, with axe in both themes)
- **Decisions:** Q108, Q182, Q183, Q688 (this change next), Q689 (what's copied, and where the button sits), Q690 (saying what happened, failures, the trust boundary and the Privacy Policy), Q691 (how it's tested), Q692 (what's left out)

## CHG-081: Finding a Knowledge Base article by its number

Shipped. When the search is a whole article number in any letter case ("KB0000001", "kb0000001", " Kb0000001 "), `GET /api/kb/articles` puts that published article first, then the usual full-text and substring matches (such as the articles that cite it) without it again. `/kb`, Home's hero search and the palette's "Knowledge Base" group gain it with no web code change. No gated path, route, parameter, response field, migration, stored value or Privacy Policy change.

- **Spec:** SPEC-001, AC-001-82 to AC-001-84; modifies AC-001-3, AC-001-19, AC-001-69, AC-001-70 and AC-001-78
- **Change:** `changes/archive/CHG-081-kb-search-by-number/`
- **API:** `GET /api/kb/articles?q=` keeps its route, parameters, response, errors and 100-character cap; a `q` that is a whole article number also runs `NUMBER_SQL` (primary-key lookup of the published article, in the category when given), whose row comes first. An unpublished, missing or out-of-category number adds nothing. Not a view; `q` never logged.
- **Backend:** `apps/api/src/kb.rs`: `number_in_query` (trim, ASCII uppercase, `parse_number`), `number_first`, the `NUMBER_SQL` constant, `PgKbRepository::articles` and `InMemoryKbRepository::articles`, and the `KbRepository::articles` doc comment; `SEARCH_SQL`, `LIST_SQL` and `MATCH_SQL` unchanged
- **Frontend:** none; `/kb`, Home's search and the palette show the API's order
- **Data:** none; the lookup reads `kb_article` by its primary key (`kb_article_pkey`)
- **Tests:** `apps/api/src/kb.rs`: `ac_001_82_only_a_whole_number_matches` (unit), `postgres::ac_001_82_*` (first place and the citing articles, any case and whitespace, not-a-number gets today's answer, category, unpublished or missing, not a view), `postgres::ac_001_83_the_article_is_never_listed_twice`, `postgres::ac_001_78_number_plan_uses_the_primary_key` (custom and generic), `in_memory::ac_001_82_in_memory_finds_by_number`, number cases in `ac_001_19_contract_search` (both modules) and a number `q` in `postgres::ac_001_69_search_text_is_never_logged`. E2E: `apps/web/e2e/kb-search-by-number.spec.ts` (AC-001-84, both viewports, `/kb` and the palette)
- **Decisions:** Q150, Q459 to Q461, Q618, Q619, Q693 (this change next), Q694 (which searches count as a number, and where the article goes), Q695 (how it's built, the trust boundary and the Privacy Policy), Q696 (how it's tested), Q697 (what's left out)

## CHG-082: Article numbers in an article's text link to the article

Shipped. On a loaded `/kb/:number`, each `KB` + 7-digit number in the Symptoms, Cause, Resolution or Note text (such as `KB0000003`'s "Next morning, apply KB0000001.") is an in-app link to `/kb/<number>`, underlined in `text-primary`, with the number as its only text. Everything else stays React text; the article's own number isn't linked, and nothing is checked or sent for a cited number, so a missing or unpublished one opens the not-found page. Web only: no route, API change, migration, stored value, change to stored text or Privacy Policy change.

- **Spec:** SPEC-001, AC-001-85 and AC-001-86; modifies AC-001-26 and AC-001-44
- **Change:** `changes/archive/CHG-082-kb-number-links/`
- **API:** none; `GET /api/kb/articles/:number` and the stored text are unchanged, and a cited number sends no request
- **Frontend:** `apps/web/src/lib/kb-number-links.tsx` (`linkArticleNumbers(text, self)`: splits with `/\b(KB\d{7})\b/` and returns strings and react-router `Link`s, `text-primary underline`, merging `self` back into the text), called by `apps/web/src/pages/KbArticlePage.tsx` inside each Symptoms, Cause, Resolution and Note paragraph. The revision and compare pages stay plain.
- **Data:** none
- **Tests:** `apps/web/src/lib/kb-number-links.test.tsx` (AC-001-85: matches and non-matches, punctuation, markup and addresses, 400 numbers) and `apps/web/src/pages/KbArticlePage.test.tsx` (`Article number links (CHG-082)`: AC-001-85, axe in both themes); E2E: `apps/web/e2e/kb-number-links.spec.ts` (AC-001-86, both projects, signed out, `KB0000003` and `KB0000014` link `KB0000001`, with axe in both themes)
- **Decisions:** Q183, Q248, Q699 (this change next), Q700 (what's linked, and how it looks), Q701 (where the code goes, the trust boundary and the Privacy Policy), Q702 (how it's tested), Q703 (what's left out)

## CHG-083: The Status page refreshes itself

Specced, not built. Until it's built, the paths below are the proposal's plan, not code on `main`. It touches no gated path and needs no keys, cloud, domain or Keycloak change. Web only: no route, API change, migration, stored value or Privacy Policy change. Its build can start from `main` now: it shares no code file or spec with the CHG-079 build (PR #272), the merged CHG-081 build (PR #278), the CHG-082 build (PR #284) or the flaky-test fix (PR #279).

- **Spec:** SPEC-005, AC-005-9 and AC-005-10; modifies AC-005-7
- **Change:** `changes/CHG-083-status-auto-refresh/`
- **API:** none; the page repeats `GET /api/status`, whose 30-second cache and `no-store` are unchanged
- **Frontend (planned):** `apps/web/src/pages/StatusPage.tsx` (`REFRESH_MS = 60_000`; a refresh while visible and online, at once on `visibilitychange` to visible and on `online`, one in flight with the old aborted; the data replaced in place; the caption "Updates every minute while this page is open." or the stale note "Couldn’t refresh. Showing the status from <time>. Trying again every minute."; a visually hidden polite `role="status"` region for "Status changed: <banner text>." and "Couldn’t refresh the status.")
- **Data:** none
- **Tests (planned):** `apps/web/src/pages/StatusPage.test.tsx` (AC-005-9, fake timers, axe in both themes with the caption and the note); E2E: `apps/web/e2e/status-refresh.spec.ts` (AC-005-10, both viewports, signed out, Playwright's clock and a routed `GET /api/status`: an outage after a minute, a `503` showing the note with axe in both themes, then recovery)
- **Decisions:** Q104, Q187, Q630, Q704 (this change next), Q705 (when it refreshes), Q706 (what the reader sees and hears, the trust boundary and the Privacy Policy), Q707 (how it's tested), Q708 (what's left out)

## CHG-084: The chat shows how many characters a message has

Specced, not built. Until it's built, the paths below are the proposal's plan, not code on `main`. It touches no gated path and needs no keys, cloud, domain, Keycloak change or LLM call. Web only: no route, API change, migration, stored value or Privacy Policy change. Its build can start from `main` now: it shares no code file or spec with the CHG-079 build (PR #272), the merged CHG-082 build (PR #284), the CHG-083 build (PR #288) or the flaky-test fix (PR #279).

- **Spec:** SPEC-010, AC-010-61 and AC-010-62; modifies AC-010-20 and AC-010-21
- **Change:** `changes/CHG-084-chat-character-count/`
- **API:** none; `POST /api/chat/messages` and its 1,000-scalar limit (AC-010-8) are unchanged and still decide
- **Frontend (planned):** `apps/web/src/lib/chat-api.ts` (`chatLength`, code points of the trimmed text, beside `MAX_CHARS`); `apps/web/src/components/app/ChatPanel.tsx` (the count line "<n> of 1,000 characters" under the field, "<n> of 1,000 characters, <n − 1,000> too many" in `text-destructive` over the limit, in the field's `aria-describedby`; "Over the 1,000-character limit." once in the panel's existing polite live region on crossing; the Send check through `chatLength`)
- **Data:** none
- **Tests (planned):** `apps/web/src/lib/chat-api.test.ts` and `apps/web/src/components/app/ChatPanel.test.tsx` (AC-010-61, axe in both themes under and over the limit); E2E: `apps/web/e2e/chat-character-count.spec.ts` (AC-010-62, both viewports, a fresh User account, no message sent: 0, 1,000 with emoji, 1,001 with the announcement and axe in both themes, Send refused with no request)
- **Decisions:** Q237, Q243, Q709 (this change next), Q710 (what the count shows and how it's heard), Q711 (how it counts, the trust boundary and the Privacy Policy), Q712 (how it's tested), Q713 (what's left out)

## How to keep this current

Every builder PR that adds or changes a feature updates this file in the same PR:

- A new change gets a row in the table and its own section. A changed feature gets its section updated: routes, files, tables, migrations, tests and Q-numbers.
- When a change moves from `changes/` to `changes/archive/`, update its folder path and status.
- If the structure changes (a new component or service, a new module in `apps/api/src`, a new top-level folder in `apps/web/src`, or a new convention for errors, caching, auth or tests), update [architecture.md](architecture.md) too.
- Check every path and route against the code. Don't copy them from the proposal.

## CHG-027: Moderation appeals

- **Spec:** SPEC-009 (AC-009-40 to AC-009-55; modifies AC-009-5, -9, -13, -14, -17, -31, -34, -37), SPEC-011 (AC-011-5 to AC-011-7).
- **Routes:** `POST /api/moderation/items/{kind}/{id}/appeal`, `GET /api/moderation/appeals?page=N`, `POST /api/moderation/appeals/{appealId}/decision`; `appeal` on `GET /api/tickets/:number` and its replies; `/moderation?view=appeals`.
- **Files:** `apps/api/src/moderation/appeals.rs`, `moderation/retention.rs`, `auth.rs` (`can_decide_appeals`), `tickets.rs`; `apps/web/src/pages/ticket/AppealForm.tsx`, `pages/moderation/AppealCard.tsx`, `pages/ModerationPage.tsx`, `lib/moderation-api.ts`, `lib/legal-content.ts`.
- **Data:** `moderation_appeal`; `appeal_open` on `ticket` and `ticket_reply`; `appeal_overturn` and `appeal_uphold` decisions (`20261211000001_moderation_appeals.sql`).
- **Tests:** `moderation/tests/appeals.rs`, `AppealForm.test.tsx`, `AppealCard.test.tsx`, `ModerationPage.appeals.test.tsx`, `legal-content.test.ts`, `e2e/appeals.spec.ts`.

## CHG-056: Agents assign tickets to themselves

- **Spec:** SPEC-006, AC-006-132 to AC-006-140; modifies SPEC-003 (AC-003-41, -45, -46) and SPEC-011 (AC-011-5).
- **Change:** `changes/archive/CHG-056-staff-assignment/`
- **Routes:** `POST /api/tickets/{number}/assignee`; `GET /api/tickets?assignee=me|none`; `GET /api/tickets/{number}` adds `assignee`, `assigneeName`, `assignmentId`, `assignTargets`, `assignmentChanges`.
- **API files:** `apps/api/src/tickets/assign.rs` (route, `assign_targets`), `apps/api/src/tickets.rs` (detail fields, `AssigneeFilter`, `list_where`), `apps/api/src/account/{export,erase,registry}.rs`.
- **Web files:** `apps/web/src/pages/ticket/AssignmentControl.tsx`, `apps/web/src/pages/TicketPage.tsx` (Assignee row), `apps/web/src/pages/ticket/TicketActivity.tsx` (assignment entries), `apps/web/src/pages/TicketQueuePage.tsx` (Assignee menu), `apps/web/src/lib/tickets-api.ts`, `apps/web/src/lib/legal-content.ts`.
- **Tables:** `ticket.assignee_subject`, `ticket.assignee_name`, `ticket_assignment_change` (migration `20261224000001_ticket_assignment.sql`).
- **Queue:** since CHG-059 the queue's rows and cards also show the assignee (see [CHG-059](#chg-059-the-assignee-in-queue-rows-and-cards)).
- **Tests:** `apps/api/src/tickets/assign.rs` (unit), `apps/api/src/tickets/tests/assign.rs`, `apps/api/src/tickets/tests/mod.rs`, `apps/api/src/auth/tests/account.rs`; `AssignmentControl.test.tsx`, `TicketActivity.test.tsx`, `TicketQueuePage.test.tsx`, `lib/tickets-api.test.ts`, `lib/legal-content.test.ts`; `e2e/ticket-assignment.spec.ts`.

