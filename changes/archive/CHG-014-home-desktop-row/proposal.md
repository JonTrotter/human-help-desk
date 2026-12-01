# CHG-014: Home: desktop row for My open tickets and Human status

- Spec: SPEC-004 (Home), `trust-boundary: false`
- Status: implemented
- Depends on: CHG-012 (My open tickets, merged in #76) and CHG-013 (Human status, merged in #78). Both sections are on main, which is what Q198 waited for.
- Decisions: Q186 (no empty slots on Home), Q198 (the two-column row is a follow-up once both slices are on main), Q199 (the row starts at 1280px), Q200 (column sizes, gap and alignment), Q201 (Human status takes the full width when My open tickets doesn't show)

## Why
The Penpot `A · Home Portal` board puts "My open tickets" and "Human status" side by side at desktop width. CHG-013 shipped Human status full width (Q198), because CHG-012 was still building and signed out there's nothing to pair it with. Both slices are now on main, so this change finishes the desktop layout Penpot shows. It's layout only: no new copy, data, API or state.

## Delta (ADDED to SPEC-004)

- **AC-004-20**: While the viewport is at least 1280px wide and "My open tickets" shows, Home shall lay out "My open tickets" and "Human status" as one row of two columns:
  - "My open tickets" in the main column, on the left, taking the remaining width
  - "Human status" in a right column `--layout-rail-width` wide (352px)
  - a 20px gap between the columns, and both sections aligned to the top of the row, each at its own height
  - "Trending articles" full width below the row
- **AC-004-21**: While the viewport is narrower than 1280px, Home shall stack the sections in one column, each full width, in the mobile order Penpot shows: "My open tickets" (when it shows), "Human status", then "Trending articles".
- **AC-004-22**: While "My open tickets" doesn't show (sign-in status is loading, the visitor is signed out, or a `401` has hidden it, AC-004-13), "Human status" shall span the full content width at every viewport. Home shall render no empty column, placeholder or gap where "My open tickets" would be.
- **AC-004-23**: At every width, the DOM order of the sections shall be the visual order ("My open tickets", "Human status", "Trending articles"), so reading order and focus order match the layout. The layout shall not move a section out of DOM order with CSS (`order`, `row-reverse`, or grid row or column placement). `/` shall have no horizontal scroll at 390px or 1440px, signed in or signed out.
- **AC-004-24** (E2E): The Playwright suite shall, in both the mobile (390) and desktop (1440) projects:
  - sign in as `user`, file a ticket, open `/`, and check the layout against the running stack. At 1440: "Human status" starts at or right of the right edge of "My open tickets", their tops are within 1px, "Human status" is 352px wide (±1), and "Trending articles" starts below both. At 390: "Human status" starts below "My open tickets", with the same left edge and width.
  - open `/` signed out, and check that "Human status" is as wide as "Trending articles" (±1px) and that no "My open tickets" section shows
  - check that the page's `scrollWidth` is no wider than the viewport, signed in and signed out
  - run axe on `/` with both sections loaded, signed in and signed out, in both themes: 2 states × 2 themes × 2 viewports, 8 runs

## Design
- **Layout and components:** design-spec §3 (Layout and breakpoints) and §5 (Home Portal row), and the Penpot boards `A · Home Portal` (1440, signed in) and `M · Home Portal` (390). Checked in Penpot on 2026-12-01:
  - `A · Home Portal`: My Open Tickets is 720 wide at x 288 and Human Status is 372 wide at x 1028, a 20px gap. Both tops are at y 536, and their heights differ (376 and 268), so they're top-aligned, not stretched. Trending spans the full 1112 width below.
  - `M · Home Portal`: My open tickets, Human Status, Trending, then Chat, each 358 wide (the full column).
  - Penpot has no signed-out desktop Home board, so Q201 decides the signed-out row.
  - The right column uses the existing `--layout-rail-width` token (352px), the "≈352" right rail of design-spec §3, rather than Penpot's 372 (Q200). The 20px gap is the `space-5` token.
- **Breakpoint (Q199):** the row starts at the desktop breakpoint, 1280px (Tailwind `xl`), the same as the KB article and Ticket Detail rails (AC-001-27). Below it, the sections stack. At tablet widths, design-spec §3 allows a side rail, but the main column would be about 370px, too narrow for a ticket row's number, chip, summary, state and time on one line, so tablet keeps the single column like the other rail pages.
- **Signed out (Q201):** Human status takes the full width, the layout CHG-013 shipped. Design-spec §5 puts "Recent public tickets" in that slot when signed out, but it waits for moderation (Q186, Q188), and Home never renders an empty slot. When Recent public tickets arrives, its change can pair it with Human status the same way.
- **Copy:** no new or changed copy. Headings, captions, links and states stay as AC-004-10 to AC-004-18 define them.
- **Web (`apps/web/src/pages/HomePage.tsx`):**
  - Wrap `{me && <MyOpenTickets />}` and `<HumanStatus />` in one row container: a single-column grid with the current 40px vertical spacing (`gap-10`), which becomes `xl:grid-cols-[minmax(0,1fr)_var(--layout-rail-width)] xl:gap-5 xl:items-start` at 1280px. The two sections drop their own `mt-10`, and the container carries it, so mobile spacing is unchanged.
  - "Human status" spans both columns when it's the only child (`xl:only:col-span-full`, `:only-child`). That covers every case in AC-004-22, including the `401` case where `MyOpenTickets` returns `null` after mounting, with no new state passed between sections.
  - `HumanStatus.tsx` and `MyOpenTickets` keep their data fetching, states and tests. Long service names and ticket summaries wrap (`min-w-0` on the main column through `minmax(0,1fr)`), so nothing overflows the 352px column.
- **Tests:** layout can't be measured in jsdom, so the unit tests (`HomePage.test.tsx`) check the row's classes and DOM order (AC-004-20 to AC-004-23), and the geometry is checked in Playwright (AC-004-24), the same split as AC-001-27.
- **Known trade-off:** signed in, Home first renders with Human status full width while sign-in status loads, then moves it into the right column when `useMe()` resolves. Reserving the column would mean a placeholder, which AC-004-13 rules out. The shift happens once, before the visitor has scrolled, and only at desktop width.
- **Out of scope:** the chat banner (Penpot's Live Chat Promo under Human Status waits for chat), Recent public tickets, a tablet two-column layout, Penpot's table header row and SLA column in My Open Tickets, and any change to either section's content, data or states.

## Security
No new trust boundary. The change moves two existing sections with CSS and changes no data, request, endpoint or rendering path, so `trust-boundary` stays `false`. SPEC-006 keeps the threat model for the `mine=true` list (CHG-012), and AC-004-18 keeps Human status's text-only rendering and one-request-per-load rule.

## Delta notes
- SPEC-004 gains AC-004-20 to AC-004-24. In its Out list, drop "two-column desktop row" from the Human status sentence. Add Q199, Q200 and Q201 to its `decisions`. Its `touches` stays `[web, api]`, since this change adds no API code. Its `trust-boundary` stays `false`.
- Update the "Implementation" notes in SPEC-004's Design with the row container and the `only:` span.
