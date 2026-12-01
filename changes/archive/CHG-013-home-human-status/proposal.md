# CHG-013: Home: Human status

- Spec: SPEC-004 (Home), `trust-boundary: false`
- Status: implemented
- Depends on: CHG-008 (Status page, merged in #43). Independent of CHG-012 (My open tickets), so it can build in parallel. Both add one section to `HomePage.tsx`, and this change keeps its own edit there to a single line (see Design).
- Decisions: Q186 (Home is built in slices as its data arrives), Q187 (synthetic checks locally), Q196 (this slice is next), Q197 (what the card shows), Q198 (where it sits and how fresh it is)

## Why
The design spec puts Human Status on Home, for every visitor (design-spec §5). Q186 planned it as the slice that arrives with the Status page, and CHG-008 has now merged. It reads the public `GET /api/status` that already exists, so it needs no new data, no API change and no external keys. It's also the most in-character thing on the front page: a status page for humans.

The other candidates still wait on something:
- Recent public tickets and the chat banner need moderation and an LLM, and both wait on API keys.
- Staff actions on Ticket Detail and the KB Editor wait on workflow and moderation decisions (Q135, Q150).

## Delta (ADDED to SPEC-004)

- **AC-004-15**: When a visitor opens `/`, signed in or signed out, Home shall show a "Human status" section after "My open tickets" (when that section shows) and before "Trending articles". It contains:
  - the overall state from `GET /api/status`, as a banner with a status dot and the same text the Status page uses ("All systems operational", "Some systems degraded" or "Major outage in progress")
  - a caption under the banner, "Last checked 2026-12-01 11:59 UTC", with the most recent `lastCheckedAt` across services
  - up to 5 service rows (AC-004-16)
  - a "Go to System Status" link to `/status`
- **AC-004-16**: Each service row shall show a status dot, the service's display name, and its state label ("Operational", "Degraded" or "Outage"). The dot is decorative, so the state is always in text, never color alone (design-spec §8). The rows are ordered worst state first (outage, then degraded, then operational), and in config order within a state. When there are more than 5 services, only the first 5 in that order show, so a failing service is never the one left off.
- **AC-004-17**: The section shall have its own states (§7):
  - **Loading:** a skeleton banner and 4 skeleton rows, with no shimmer under `prefers-reduced-motion`.
  - **Empty:** if no service has been checked yet (every `lastCheckedAt` is `null`), the section shows "No checks have run yet." and "The checker probes every service once a minute. Check back shortly.", with the "Go to System Status" link. It shows no banner and no rows, so it never claims "All systems operational" before any check has run.
  - **Error:** if the request fails, including `503` (AC-005-6), the section shows "We couldn't load the system status." and "Check your connection and try again.", with a Retry button that refetches only this section. The rest of Home is unchanged.
- **AC-004-18**: Service names and the overall text shall render as React text only, never as HTML. Home shall request `GET /api/status` once per page load, with no polling.
- **AC-004-19** (E2E): The Playwright suite shall:
  - open `/` signed out against the running stack, see "Human status" with the name of every configured service (there are 4, so all of them show), and follow "Go to System Status" to `/status`
  - open `/` signed in as `user` and see "Human status" after "My open tickets" (once CHG-012 has merged; until then, just see it before "Trending articles")
  - run axe on `/` with the section loaded, in both themes at both viewports

## Design
- **Layout and components:** design-spec §5 (Home Portal row) and the A · Clarity Home screens in Penpot (`Human Status` on `A · Home Portal` and `M · Home Portal`). The card has the heading, the banner, then rows of dot, name and state label, as in Penpot. The banner and dots use the Status page's tones (`success`, `warning`, `danger` with their `-subtle` surfaces). Tokens only.
- **Placement (Q198):** a full-width section at every width, in the mobile order Penpot shows (My open tickets, Human status, Trending articles). Penpot's desktop row puts My open tickets and Human Status side by side, but signed out there's no My open tickets to pair with, and CHG-012 is building that section now. The two-column desktop row is a small layout change once both slices are on main.
- **Copy:** the section heading is sentence case, "Human status" (style guide §7). The banner text and state labels are the Status page's own, so the two pages always agree. The timestamp uses the style guide format (`2026-12-01 11:59 UTC`, Mono). The link is Title Case and verb first, and names the page's title ("System Status"). The empty state's fact and next step come from the Status page. Its dry line stays on `/status`, because a Home card has room for the fact and the next step only. The error copy is the Status page's.
- **Web:**
  - Move `STATE_LABEL`, `BANNER`, `DOT`, `SURFACE` and `StateLabel` out of `StatusPage.tsx` into `apps/web/src/lib/status-display.tsx`, and import them from both pages. The Status page's behavior and AC-005-7 tests don't change.
  - The section lives in its own file, `apps/web/src/pages/home/HumanStatus.tsx`, with `HumanStatus.test.tsx`. It fetches with `fetchStatus` from `src/lib/status-api.ts` inside the section, so Retry refetches only it, and it aborts on unmount. It reuses `isoDateTime` from `src/lib/tickets-api.ts` for the caption.
  - `HomePage.tsx` gains one line, `<HumanStatus />`, directly before `<TrendingArticles />`. CHG-012's section goes earlier in the page, so whichever change merges second has at most a one-line merge.
- **API:** no change. `GET /api/status` is public, carries `Cache-Control: no-store`, and keeps the last good response for 30 s behind a single-flight lock (SPEC-005), so a Home load adds at most one status load per 30 s window however many visitors arrive.
- **Out of scope:** uptime bars, uptime percentages and incidents on Home (they stay on `/status`), the two-column desktop row, polling or live updates, a "Subscribe to updates" control, and any change to `GET /api/status` or the checker.

## Security
No new trust boundary. Home reads an existing public, read-only endpoint, and signed-in and signed-out visitors get the same data, so `trust-boundary` stays `false`. Two properties are still worth a test:

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | A service name or state from the API injects markup on Home | Names render as React text only. Unknown state values aren't rendered as text, because the labels come from a fixed map. | `HumanStatus.test.tsx` (AC-004-18: a service name with markup renders as text) |
| Denial of service | Every Home load, signed out, adds a status request | One request per page load, no polling (AC-004-18), and the API's 30 s single-flight cache (SPEC-005) caps the database cost at one load per window. | `HumanStatus.test.tsx` (AC-004-18: one `GET /api/status` per mount, none after) |

## Delta notes
- SPEC-004 gains AC-004-15 to AC-004-19. "Human Status" moves from Out to In, and "status data" leaves the Out list. Add Q187, Q196, Q197 and Q198 to its `decisions`. Its `touches` stays as it is after CHG-012 (`web`, plus `api` from CHG-012), since this change adds no API code. Its `trust-boundary` stays `false`.
- SPEC-005 is unchanged except its Out list: replace "the Home "Human Status" panel (a later Home slice, Q186)" with a pointer to SPEC-004 (AC-004-15 to AC-004-19).
