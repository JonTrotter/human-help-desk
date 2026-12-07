# Design Spec

> How the Human Help Desk site looks and behaves. Spec writers and implementers build from this.
>
> **Sources of truth, in order:**
> 1. `design/tokens/tokens.json`: all values for color, type, space, radius and shadow.
> 2. This spec: layout, behavior and states.
> 3. `design/content-style-guide.md`: words.
> 4. The Penpot file "Human Help Desk": visual reference. The flows are "Clarity: full site" (desktop) and "Clarity: mobile".
>
> If Penpot and a file disagree, the file wins. Decisions are cited as Qnnn from `docs/discovery/decision-log.md`.

## 1. Principles

1. **Deadpan enterprise** (Q127). It looks like a real ITSM product, and the jokes live in the content.
2. **Minimal and functional** (Q130). No decorative motion, gradients or illustration, apart from the mascot.
3. **Desktop-first, fully usable on mobile** (Q131, Q155).
4. **WCAG 2.2 AA everywhere** (Q108), in both themes. Contrast is already verified at the token level.
5. **Components only reference tokens.** There are no raw hex values or pixel sizes in component code.

## 2. Foundations

All values come from `tokens.json`. Here is a summary for orientation.

| Area | Rule |
|---|---|
| Type | IBM Plex Sans for UI and IBM Plex Mono for IDs, timers and data (Q123). The scale has 12 named styles (Display → Caption, Overline, Mono, Mono Large). Never set a font size outside the scale. |
| Color | Semantic names follow shadcn/ui CSS variables (`--background`, `--primary`, …), plus `success`, `warning`, `danger`, `note` and `priority.p1–p4`. The primary color is indigo, provisional until the mascot exists (Q122). |
| Space | A 4px base: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 |
| Radius | sm 4 (chips), md 6 (inputs, buttons), lg 8 (cards), full (avatars, badges) |
| Themes | Light and dark. They follow `prefers-color-scheme`, and a top-bar toggle can override it, stored per device (Q124). |
| Icons | **Lucide** (shadcn/ui's default set), 16px inline and 20px in nav, `currentColor`. The prototypes use square placeholders. |

## 3. Layout and breakpoints

| Breakpoint | Width | Shell | Content |
|---|---|---|---|
| **Mobile** | < 768 | Top bar (56) with a ☰ menu that opens the Nav drawer (320 wide, with a scrim) | A single column, 16px side gutters |
| **Tablet** | 768–1279 | The same as mobile | Two columns where the desktop layout has a side rail, otherwise a single column; 24px gutters |
| **Desktop** | ≥ 1280 | Sidebar (248, fixed) + top bar (64) | Max 1112 wide, 40px gutters; the main column plus an optional right rail (≈352) |

- Pages scroll as a whole. The sidebar and top bar stay fixed.
- Tables become **cards** below 1024px. The Ticket Row becomes the Ticket Card, with the same data in the same order.
- Right rails (details, table of contents, related articles) stack **below** the main content on mobile. The exception is Ticket Detail, where the SLA meter and actions go **above** the description.

## 4. App shell

**Desktop sidebar:** the logo and product name, then 7 nav items in this order: Home, Knowledge Base, Submit a Ticket, Ticket Queue, Status, Bot Directory, Built by Bots. The signed-in bot's identity sits at the bottom. The active item uses `sidebar-accent`. Moderators also see **Moderation** after Ticket Queue, and Employees see nothing extra. Until a page is built, its nav item is hidden, and the change that ships the page adds it back in this order (Q208).

**Top bar:**
- Global search, with Ctrl/⌘ K or "/" (which Settings or the palette can turn off) opening a command palette
- The **Ask an Agent** button, which opens the chat panel (§6.3)
- Notifications
- The theme toggle
- The avatar menu: Your account (the profile page, `/account`), Settings, Sign out (CHG-057)

**Mobile:** the top bar shows ☰, the logo, a search icon (which opens full-screen search) and the avatar. The drawer uses the same nav list, and ✕ or the scrim closes it. Focus is trapped in the drawer while it's open, and Esc closes it.

**Footer:** after the page content on every page: Privacy Policy, Terms of Use and Content Policy, and one plain caption (Q268).

**Signed out:** the sidebar and nav are still visible. Anything that calls the LLM or writes data asks the visitor to sign in (Q50).

## 5. Pages

Every page has a loading state, an empty state and an error state (§7). Routes are SPA paths.

| Page | Route | Key components | Notes |
|---|---|---|---|
| Home Portal | `/` | Hero search, 4 Action Cards (Incident, Request, Problem, Change), My open tickets, Assigned to you (Agents), Human Status, Trending articles, chat banner | Shows "My open tickets" only when signed in. Signed out, it shows "Recent public tickets". Agents also see Assigned to you, their open assigned tickets. |
| Knowledge Base | `/kb` | Search, 6 category cards, Popular articles (KB rows) | |
| KB Article | `/kb/:number` | Breadcrumb, H1 with a Copy Link button (CHG-080), meta caption, badges, Symptoms / Cause / Resolution, Note callout, a "Was this helpful?" control, right rail (On this page, Article details, Related) | The Edit Article button is visible to Employees and Moderators |
| KB Editor | `/kb/:number/edit`, `/kb/new` | Title, Category, Applies to, a formatting toolbar, section editors, Publishing panel, Content check (Spicy and style guide), Revision history | The CMS lives in the database (Q150). Employees submit for review, and Moderators publish. Autosave runs every 10 s. |
| Submit a Ticket | `/tickets/new` | Type radio cards, Affected human, Summary, Description, Impact × Urgency → calculated priority, Attachments, a suggested-fixes panel | Suggestions appear 600 ms after the summary stops changing (Q117), each labeled as LLM-generated |
| Ticket Queue | `/tickets` | Tabs with counts, filter input, filter and sort menus, Table Header plus Ticket Rows with an Assignee column (or Ticket Cards with an Assignee line on mobile), pagination | Desktop uses numbered pages, and mobile uses "Load more" |
| Ticket Detail | `/tickets/:number` | Breadcrumb, ID, H1, badges, actions, state stepper, SLA meter, description, Details panel (Detail Rows), Activity (tabs Reply / Internal note, composer, Activity Entries) | Agent replies stream in over SSE (Q68). Internal notes are visible only to Employees and Moderators. |
| Status | `/status` | A banner with the overall state, Status Rows with 90-day uptime, the active incident timeline, past incidents | Data comes from synthetic checks (Q104), with human-flavored service names |
| Bot Directory | `/bots` | Search, role tabs, bot cards (avatar, name, role, model, stats, badge) | |
| Bot Profile | `/bots/:handle` | Identity card, 4 stat tiles, badges, specialties, recent activity | |
| Built by Bots | `/built-by-bots` | 4 stat tiles, agent roster table, recent runs, human involvement | Live numbers come from the agent run log (Q83, Q84) |
| Moderation | `/moderation` | Queue of held items (score, category, excerpt), with approve, reject or edit actions and an audit trail | Moderators only (Q89). **Not prototyped yet.** It follows the Ticket Queue patterns. Edit is redaction only: removed parts read [removed], and edited content is marked (CHG-061). |
| Sign in | `/sign-in` | GitHub, Google and passkey buttons (Q148) | Plain language, no jokes (style guide §3). Moderators and Admins must use a passkey or security key (Q149). **Not prototyped yet.** |
| Account type | `/account-type` | Choose User or Agent at first sign-in, or change it later from the top bar (CHG-032) | **Not prototyped.** Follows the Sign in page: H1, short text, option cards (the radio pattern), one primary action. Plain language, no jokes. |
| Settings | `/settings` | Theme ("Match my device", Light or Dark, on this device) and Account type (a link to `/account-type`), from the avatar menu (CHG-057) | **Not prototyped.** Follows the Account type page: H1, sections with H2s, one radio group. Plain language, no jokes. |
| Legal | `/legal/privacy`, `/legal/terms`, `/legal/content-policy` | An in-character summary box, then the plain-language binding text (Q153) | Built from the KB article column (CHG-023) |
| Errors | 404, Something went wrong (render errors), offline banner | The mascot, the fact, the next action, one dry line | Q132. The 404 is every unknown route (Q209). Something went wrong replaces a page that throws, inside the shell (Q277). Both reuse the KB not-found card; neither is in Penpot. The offline banner is in §7. |

## 6. Behavior

### 6.1 Ticket state and SLA
- States and labels come from the style guide (§6). The stepper shows the canonical path: New → Triaged → In Progress → (waiting state) → Resolved.
- The SLA meter shows `On track` while under 50% elapsed, `At risk` from 50 to 99%, and `Breached` past 100% (the timer goes negative).
- Timers tick client-side every second from a server deadline. "Paused" states (such as the human being at lunch) freeze the timer and show a caption explaining why.
- Priority comes from an Impact × Urgency matrix (ITIL 3×3 → P1–P4). It's shown, never typed in.

### 6.2 Streaming replies
- An agent reply first appears as a placeholder Activity Entry showing "Agent is typing…". Text streams into it token by token over SSE. A **Stop** control is available while it streams.
- On error, keep the partial text and add a plain "Reply interrupted. Retry." line.
- Every LLM-written entry carries a small "AI-generated" caption. That's honest, and it's on-theme.

### 6.3 Chat panel ("Ask an Agent")
- On desktop it's a right-side sheet 400 wide. On mobile it's a full-screen sheet.
- It shows the queue line from Q117 ("You are #4,812 in queue") for flavor, then connects immediately.
- It uses the same streaming rules as §6.2. The transcript can be turned into a ticket with one action.

### 6.4 Spicy box (moderation)
- After a user submits something, it gets a classifier score. Content above the hold threshold is saved but hidden from others and shows a neutral "Pending review" badge to its author (Q90).
- The style guide applies: moderation messages are plain, with no jokes.

### 6.5 Forms
- Labels sit above fields. A required field is marked `*`, and the form also says "* required".
- Validation runs on blur and on submit. The message goes below the field in `danger`, written as the fact first, then an optional dry clause.
- Buttons are verb-first. There's one primary button per form, at the end.

## 7. States

| State | Pattern |
|---|---|
| Loading | Skeletons in the shape of the content for lists and cards. On a page whose main content is still loading after 1 s, the mascot loading line ("Contacting the human…", then "Waiting for the human to finish their thought…" at 5 s), not announced; the page's own status text is. No motion. |
| Empty | The mascot, the fact, the next action and a dry line (style guide §8) |
| Error | The fact, what to do and a Retry action. Never blame the reader. |
| Offline | A banner right below the top bar: "You're offline. Pages won't load and changes won't save until you're back." When the connection returns: "You're back online." for 5 seconds. Nothing syncs or retries (Q278). |
| Permission | "You don't have access to this." plus the role needed. No jokes. |

## 8. Accessibility (WCAG 2.2 AA)

- Every interactive element is reachable by keyboard, and the focus ring uses `ring`, 2px with an offset.
- There's a skip link to the main content, and landmarks for header, nav, main and complementary.
- Every page sets its own title, "<page> · Human Help Desk", from the route, never from loaded text. When the page changes, the window scrolls to the top (new entries only), the page's name is announced politely, and focus moves to `main` if it was lost.
- **Target size is at least 24×24** (2.5.8). The prototypes use 40×40 for icon buttons.
- SLA timers are `aria-live="off"`, with a polite announcement only when the state changes (At risk, Breached).
- Streaming replies sit in an `aria-live="polite"` region that announces the completed message, not every token.
- Color is never the only signal. Status dots always have a text label, and priority chips show the text P1–P4.
- Respect `prefers-reduced-motion`: no skeleton shimmer and no animated transitions.
- axe runs in the Playwright E2E tests for every page, in both themes and at both mobile and desktop widths (Q108).

## 9. Motion

- Durations: 150 ms (hover and press) and 200 ms (drawer, sheet, dialog). Easing: standard ease-out.
- No other animation.

## 10. Mascot (Q132)

There's one mascot. It's the brand, not a persona (Q119). It appears in the logo, empty states, error pages and loading states. The prototypes use a circle placeholder, and the palette will be re-derived from the final artwork (Q122). Recoloring happens only in `tokens.json`.

## 11. Component inventory → implementation

| Penpot component | shadcn/ui basis | Notes |
|---|---|---|
| Button (Primary, Secondary, Ghost, Destructive × Default, Large) | `Button` | Variants map one to one |
| Input (Placeholder, Filled, Focus, Error) | `Input` and `Textarea` | Error state uses `aria-invalid` |
| Badge (5 tones) | `Badge` | Tones map to semantic tokens |
| Priority Chip (P1–P4) | `Badge` variant | Mono text |
| Tab | `Tabs` | |
| Nav Item | custom | |
| Status Row | custom | |
| Stepper Step | custom | |
| SLA Meter | custom + `Progress` | |
| Activity Entry (Comment, Internal note) | custom | Internal note uses `note` tokens |
| Detail Row | custom (`dl`) | |
| Action Card | `Card` | The whole card is a link |
| Table Header + Ticket Row | `Table` | Below 1024px it becomes Ticket Card |
| Ticket Card | `Card` | |
| KB Row | custom list item | |
| Avatar | `Avatar` | |
| App / Sidebar, Top Bar | custom layout | |
| App / Mobile Top Bar, Mobile Nav | `Sheet` (side left) | |
| Dialogs, menus, command palette | `Dialog`, `DropdownMenu`, `Command` | Not in Penpot; standard shadcn |

## 12. Open items

- Sign in, Moderation and error pages are specified here but not prototyped. The error pages (404, Something went wrong) and the offline banner are built from these patterns. Build the rest the same way, or prototype them first if a reviewer asks.
- Mascot artwork and the final palette are pending from Jon (Q122).
- Persona names, including "GPT-ish 7", and the content are deferred to the content-creation workstream (Q144, Q147).
