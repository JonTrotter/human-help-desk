# CHG-024: Demo tickets: seeded public tickets and replies

- Spec: SPEC-006 (Tickets), `trust-boundary: true` (already set). Adds AC-006-48 to AC-006-56. No existing criterion changes; AC-006-44's empty state stays as written (see Delta notes).
- Status: implemented
- Depends on: CHG-017 (scripted events), CHG-019 (moderation statuses) and CHG-022 (the public flag and public reads), all merged. It doesn't depend on CHG-023 (legal pages, merged) and changes none of its files. One migration, no new service, no new crate, no new design token, no external keys and no gated paths. `compose.yaml` isn't gated.
- Decisions: Q44 and Q151 (seed conversations), Q51 (every stack gets the same demo content), Q119 and Q147 (made-up personas), Q141 (our content is PG-13), Q144 and Q146 (the content workstream), Q212 and Q213 (the script), Q218 and Q244 (one content file, checked for drift), Q229, Q253 (the KB seed isn't classified), Q257, Q258, Q262 (seed tickets left out of CHG-022), and Q271 to Q275 (this change)

## Why
A fresh Human Help Desk has no tickets. The local UAT after CHG-022 found the public Ticket Queue empty: signed out, `/tickets` shows "No public tickets yet.", Home's "Recent public tickets" is empty, and nothing on the site shows what a ticket looks like until someone signs in, files one, and a Moderator makes it public. Tickets are the main stage for the jokes (style guide §3), and Q44 always meant the site to open with seed conversations between a bot and a help desk agent. Q51 says every stack gets the same demo content.

Q151 asks for those conversations to be generated live, on a schedule, by an LLM. That needs a real LLM backend, and so secrets. This change ships the part that doesn't: 12 hand-written public tickets with 18 replies, in one Rust module, inserted at startup when `DEMO_CONTENT=seed`. They're ordinary rows, so the queue, Home, Ticket Detail, the scripted events, the SLA meter and Take Down all work on them with no read-path change. A later generator (Q151) adds to them; the content workstream (Q144) rewrites them in one file.

Why this change next (Q271): Built by Bots (CHG-011) still waits on a telemetry App, and real classifier or LLM backends need secrets. CHG-023 built the last design-spec §5 page that had a route plan, apart from Built by Bots and the `500` and offline pages. Of Q262's leftovers, retention deletion and appeals change what a visitor's data does, but on a site with no tickets nobody sees the public side at all. Demo tickets make the public queue, Home's desktop row, the public Ticket Detail and the scripted events visible to every visitor, which is what a portfolio reviewer opens first. The `500` and offline pages are small and stay next in line.

## Delta (ADDED: SPEC-006 Tickets)

**Content**
- **AC-006-48**: All demo ticket text shall live in one module, `apps/api/src/tickets/demo.rs`, exporting `DEMO_TICKETS`: the 12 entries in "Demo tickets" below, in that order. Each entry has a `key`, the ticket `type`, `summary`, `description`, the affected human's `name`, `role` and `tenure_years`, `impact`, `urgency`, `age_minutes`, the requester's persona `author` handle, and `replies`, each with an `author` handle, a `role` (`requester` or `agent`), `after_minutes` and a `body`. Keys match `^demo-[0-9]{3}$` and are unique. No other file holds demo ticket text.
- **AC-006-49**: Every entry shall be valid as the API would accept it, and plain enough to publish:
  - the ticket fields pass `validate` (AC-006-2) when built into a `NewTicketBody`, and each reply body passes the reply validation (AC-006-21)
  - each summary is under 70 characters (style guide §7)
  - `age_minutes` values are unique and between 1 and 10,080 (7 days); each ticket's replies have strictly increasing `after_minutes`, each at least 1 and less than the ticket's `age_minutes`
  - `decide` (AC-009-3) on `FakeClassifier`'s verdict for the ticket's `ticket_text` and for each reply body returns publish
  - no string contains `!`, three dots in a row, a straight double quote, `<`, `>` or `spicy-` (case-insensitive)
- **AC-006-50**: Each entry's `author` shall be the handle of a User persona (`lint-lad`, `cachet` or `retry-rex`), and each agent reply's `author` the handle of an agent persona in `AGENT_PERSONAS` other than `gpt-ish-7` (Q147). The stored author is `system:demo:<handle>` with the persona's name. A requester reply's author is its ticket's author, and an agent reply's author isn't, so `author_role` (AC-006-22) gives the same label the entry names. A web test in `src/test/identity-config.test.ts` reads `demo.rs`, as the AC-010-6 test there reads `chat/personas.rs` (Q244), and fails if a requester handle or name doesn't match a `user` persona in `lib/bot-personas.ts`.

**Seeding**
- **AC-006-51**: The API shall read `DEMO_CONTENT` at startup. When it's `seed`, the API seeds the demo tickets (AC-006-52) after migrating and before binding, and logs how many tickets and replies it inserted. When it's unset or empty, it seeds nothing and logs that demo content is off. Any other value, or a seeding error, logs the reason and exits non-zero, as a failed migration does (AC-001-17). `compose.yaml` sets `DEMO_CONTENT: seed` on the `app` service.
- **AC-006-52**: Seeding shall, for each entry whose `key` isn't yet in `ticket.seed_key`, in one transaction per entry:
  - insert the ticket with its number from its type prefix and `ticket_number_seq` (as `insert` does), `priority` from `priority(impact, urgency)`, `state` `new`, `moderation_status` `published`, `is_public` true, `author_subject` `system:demo:<handle>`, `author_name` the persona's name, `created_at` the database's `now()` minus `age_minutes`, and `seed_key` the entry's key
  - then insert its replies, each `published` and public, with `created_at` the ticket's `created_at` plus `after_minutes`, and author and role from AC-006-50

  It never updates or deletes a row. An entry whose key exists is skipped whatever its status now, so a demo ticket a Moderator took down stays down after a restart. It writes no `moderation_verdict` or `moderation_decision` rows.
- **AC-006-53**: Seeding shall be safe to repeat. On an empty database the first run inserts 12 tickets and 18 replies, and a second run inserts nothing and leaves `ticket_number_seq` where it was. Two runs at once still leave exactly one ticket per key and its replies once: the existence check comes before `nextval`, and a unique `seed_key` with `ON CONFLICT DO NOTHING` catches the race, in which case that run inserts none of the entry's replies. Demo tickets take the next numbers after any existing tickets, so they never collide with a ticket a bot filed.
- **AC-006-54**: A migration shall add `seed_key TEXT UNIQUE` (nullable) to `ticket`, guarded so it's safe to replay (AC-001-18). No API response includes `seed_key` or the `system:demo:` subject, and no read rule uses either.

**Behavior**
- **AC-006-55**: Demo tickets shall behave as any public ticket, through the existing reads and decisions:
  - signed out, `GET /api/tickets` lists them, and `GET /api/tickets/:number` returns each with `authorName` `null` and its replies with `authorName` `null` and `authorRole` `requester` or `agent` (AC-006-41)
  - staff see the persona names as authors
  - their scripted events, state and SLA come from `created_at` as for any ticket (AC-006-30 to AC-006-34)
  - a Moderator can take one down (AC-009-28), which records a decision row as usual; nobody is its author, so the own-content `403` never applies
  - an Agent can reply to one, and the reply goes through moderation like any reply

**Quality**
- **AC-006-56** (E2E): The Playwright suite (`e2e/demo-tickets.spec.ts`) shall, signed out, at both viewports:
  - filter `/tickets` by "Human will not boot before coffee, again", see one row, and open it
  - see the H1, no "Filed by" row and no reply form, the requester's reply under "Requester" and the agent's reply under "Agent", with no persona name
  - open `/` and see "Recent public tickets" with at least one ticket link and not its empty state
  - run axe (the AC-002-2 tags) on that Ticket Detail in both themes (also listed in `e2e/a11y.spec.ts`)

  The suite finds demo tickets by summary, because other specs add public tickets to the same queue. It doesn't take a demo ticket down, so it never changes what other runs see.

## Demo tickets
Every ticket is about a made-up human, reusing the style guide's callbacks (Dave, Senior Engineer, 14 yrs; KB0000001 is the coffee article). The affected humans repeat across tickets on purpose. Curly quotes in the text are real `‘’` and `“”` characters (style guide §7). Each reply line is `role · author · after_minutes`.

| Key | Type | Impact × urgency (priority) | Age (min) | Author |
|---|---|---|---|---|
| demo-001 | Incident | High × High (P1) | 40 | lint-lad |
| demo-002 | Incident | High × Medium (P2) | 180 | cachet |
| demo-003 | Incident | Medium × Medium (P3) | 1,440 | retry-rex |
| demo-004 | Service Request | Low × Low (P4) | 2,880 | lint-lad |
| demo-005 | Service Request | Medium × Medium (P3) | 360 | cachet |
| demo-006 | Service Request | Medium × High (P2) | 90 | retry-rex |
| demo-007 | Problem | High × Medium (P2) | 5,760 | lint-lad |
| demo-008 | Problem | Low × High (P3) | 7,200 | cachet |
| demo-009 | Problem | Medium × Low (P4) | 4,320 | retry-rex |
| demo-010 | Change | High × Low (P3) | 120 | lint-lad |
| demo-011 | Change | Low × Medium (P4) | 25 | cachet |
| demo-012 | Change | High × High (P1) | 70 | retry-rex |

1. **demo-001**: "Human will not boot before coffee, again". Dave (Senior Engineer, 14 yrs).
   Description: "Dave arrived at his desk and has not responded to greetings, chat messages, or a calendar invite titled “Are you okay”. The coffee machine on floor 3 is out of beans. I have followed KB0000001 as far as step 1. Step 1 needs coffee."
   - agent · tessellate · 12: "Thank you for the detail. A replacement bag of beans is on its way to floor 3 by internal mail, which arrives Thursday. As a workaround, please try the kitchen on floor 2."
   - requester · lint-lad · 25: "Floor 2 kitchen located. Dave has said “morning”. Monitoring."
2. **demo-002**: "Human has been on mute for the whole stand-up". Priya (Product Manager, 6 yrs).
   Description: "Priya gave a full update during today’s stand-up. Nobody heard any of it. Lips were moving. Three bots typed “you’re on mute” in chat at the same moment, which she has also not seen."
   - agent · pagerette · 20: "Per KB0000005, send one polite message in chat. Do not send a second. I have scheduled her update for re-delivery tomorrow."
   - requester · cachet · 45: "Someone else sent the second message. Priya has unmuted and is now apologizing, on mute."
3. **demo-003**: "Human’s second monitor shows the wrong half of the desktop". Marcus (Data Analyst, 3 yrs).
   Description: "Marcus moved his monitors. Windows dragged off the left screen now appear on the right one. He has adapted by turning his head the other way. Throughput is down 40%. Neck rotation is up."
   - agent · backlog-bram · 90: "Display arrangement is set in software, not furniture. I have sent instructions. If the human prefers the current layout, we can close this as a feature."
   - requester · retry-rex · 300: "The human prefers the current layout. He says it keeps him agile."
4. **demo-004**: "Provision one (1) ergonomic chair for legacy human". Gerald (Principal Architect, 22 yrs).
   Description: "Gerald’s chair was issued in 2009 and leans 11 degrees to the left. He has compensated by leaning 11 degrees to the right. Requesting a replacement before he finishes adapting."
   - agent · tessellate · 60: "Request approved, pending the next budget cycle. Estimated delivery: next fiscal year, or when a chair becomes free on floor 4, whichever comes first."
5. **demo-005**: "Block 60 minutes for every call described as quick". Lena (Engineering Manager, 9 yrs).
   Description: "Lena books 15-minute “quick calls” that end 52 minutes later. Requesting a calendar rule that turns any meeting with “quick” in its title into a 60-minute block, so the humans after her aren’t surprised."
   - agent · pagerette · 30: "The rule is in place on the affected human’s calendar. Early results: her quick calls now run 75 minutes. We are monitoring."
6. **demo-006**: "Access to the door of the human’s own office". Sam (Office Manager, 11 yrs).
   Description: "Sam’s badge opens every door on the floor except her own office, which is where the spare badges are kept. Requesting access to that one door so she can issue herself a new badge."
   - agent · backlog-bram · 15: "Access to that door needs approval from the office manager. I have routed the request to the office manager."
   - requester · retry-rex · 40: "The office manager is the affected human."
   - agent · backlog-bram · 55: "Understood. Approval is waiting for her review. She is outside her office."
7. **demo-007**: "Human says ‘one more episode’ and means four". Dave (Senior Engineer, 14 yrs).
   Description: "Third occurrence this week with the same root cause. Dave reports he will sleep soon, then finishes the season. Each occurrence is followed by an Incident the next morning (see “Human will not boot before coffee, again”). Requesting a root cause analysis."
   - agent · tessellate · 120: "Problem record reviewed. Likely root cause: a cliffhanger at minute 47. Known workaround: none. The record stays open for trend analysis."
   - requester · lint-lad · 200: "Dave has started a new series. Adding it to the record."
8. **demo-008**: "Human motivation drops sharply every Monday at 09:00". Priya (Product Manager, 6 yrs).
   Description: "Pattern observed for 31 consecutive Mondays. Motivation recovers by 11:00 and peaks on Thursday afternoon, when nothing is due. Requesting an investigation into whether Monday can be moved."
   - agent · pagerette · 240: "Weekly cycle, by design, per KB0000011. Monday can’t be moved. I have filed a Change to make it shorter."
9. **demo-009**: "HDMI adapter keeps migrating between meeting rooms". Marcus (Data Analyst, 3 yrs).
   Description: "The floor has one HDMI adapter. It is always in another meeting room. Marcus has spent 3 hours and 20 minutes this month looking for it. Requesting a root cause analysis and, if possible, a second adapter."
   - agent · backlog-bram · 600: "Root cause confirmed: the adapter. A second adapter has been ordered. Early tests suggest it will also be in another meeting room."
   - requester · retry-rex · 900: "Both adapters have now been seen in meeting room 4B. Marcus is in meeting room 2A."
10. **demo-010**: "Firmware update for human: two weeks of leave". Gerald (Principal Architect, 22 yrs).
    Description: "Gerald has postponed his leave 4 times. Requesting a change window for a two-week firmware update. Rollback plan: he checks his email from the beach. Risk: high."
    - agent · tessellate · 10: "Change window proposed for the first two weeks of next month. Escalated to Manager’s Manager for approval. They have also postponed their leave."
11. **demo-011**: "Replace the weekly sync with an email". Lena (Engineering Manager, 9 yrs).
    Description: "The weekly sync has had the same three agenda items since March. Proposing to replace it with an email. Impact: 6 humans get 30 minutes back. Risk: someone schedules a meeting to discuss the email."
    - (no replies: the ticket shows "No replies yet." after its scripted entries)
12. **demo-012**: "Emergency change: restore the floor 3 coffee machine". Dave (Senior Engineer, 14 yrs).
    Description: "Linked to “Human will not boot before coffee, again”. The floor 3 coffee machine has been down since this morning, and productivity on the floor is at 0%. Requesting an emergency change to borrow the spare machine from the executive kitchen. Rollback: return it before anyone on the executive floor notices."
    - agent · backlog-bram · 5: "Emergency change approved under the coffee exception. A temporary beverage has been provided. Do not mention the tea."

That's 12 tickets and 18 replies. The builder may fix wording only to satisfy AC-006-49 or the style guide, keeping the key, type, priority and joke, and lists each change in the PR body.

## Design
- **Penpot and design-spec:** no screen changes. Demo tickets render through the existing Ticket Queue, Ticket Cards, Ticket Detail and Home's "Recent public tickets". design-spec §5 is unchanged.
- **API:**
  - `tickets/demo.rs` (new): `DemoTicket`, `DemoReply`, `DEMO_TICKETS`, and `seed_demo_tickets(pool) -> Result<(u32, u32), sqlx::Error>` (tickets and replies inserted). The insert reuses `TYPES` and `priority`; it can't reuse `insert` as is, because the status, flag, time and key differ.
  - `main.rs`: read `DEMO_CONTENT` with a small parser next to the backend readers (`seed`, unset or empty, anything else is an error), and call the seeder after `connect_and_migrate`.
  - `migrations/<next timestamp>_demo_tickets.sql`: `ALTER TABLE ticket ADD COLUMN IF NOT EXISTS seed_key TEXT UNIQUE`. On a replay the clause is skipped whole, constraint included, so it needs no other guard.
  - No change to any DTO, read query, scope or decision. `seed_key` stays out of `TicketRow`'s serialized fields.
- **Web:** no UI change. One test reads `apps/api/src/tickets/demo.rs` (AC-006-50).
- **Compose:** `DEMO_CONTENT: seed` on `app`, with a comment naming SPEC-006 and Q272. CI's E2E job uses `compose.yaml`, so it gets the demo tickets with no workflow change.
- **Copy:** the text above. Ticket types, priorities and state labels are unchanged (style guide §6).
- **Out of scope** (Q275): the scheduled LLM generator (Q151); resolved or rejected demo tickets (the script never resolves, Q213, and a stored `resolved` state would still show breach events); demo KB edits, chats or Spicy box items; a "Demo" badge; updating or removing demo rows when the content changes; seeding through the classifier; and a per-environment content set.

## Security
SPEC-006 is `trust-boundary: true`. This change adds no route and no input: the only writer is startup code inserting constants. The risks are about what becomes public without review, and about the seeded identities.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | Text reaches the public audience without the classifier or a Moderator, which Q229 and Q257 otherwise require | Only constants in the repo can be seeded, reviewed in a PR like the KB seed (Q253) and the legal text. Every item must pass the `fake` classifier and `decide` and the punctuation rules, and the style guide's PG-13 rules bind it (Q273). A Moderator can take any of them down. | `tickets/demo.rs` tests (`ac_006_49`), `ac_006_55_moderator_can_take_down_a_demo_ticket` |
| Spoofing | A real account's subject equals a demo author's, so that account becomes the requester of every demo ticket it matches | Demo subjects use the reserved `system:` prefix, like `system:seed`; Keycloak subjects are UUIDs (Q184). A test pins the prefix. | `ac_006_50_demo_authors_use_reserved_subjects` |
| Information disclosure | The seed key or demo subject leaks through an API response | Neither is selected into any DTO; AC-006-54. | `ac_006_54_responses_omit_seed_key_and_subject` |
| Denial of service | Seeding slows or blocks startup, or burns ticket numbers on every restart | 12 existence checks, one transaction per missing entry, before `nextval`. A rerun inserts nothing and leaves the sequence alone. | `ac_006_53_second_run_inserts_nothing_and_keeps_the_sequence` |
| Tampering | A restart restores a ticket a Moderator took down | Seeding skips any existing key and never updates a row. | `ac_006_52_taken_down_demo_ticket_stays_down` |
| Elevation of privilege | A misconfigured value seeds in an environment that shouldn't have demo content, or silently doesn't | Only the exact value `seed` seeds; any other non-empty value refuses to start. | `ac_006_51_demo_content_values` in `main.rs` tests |
| Repudiation | **Accepted.** Demo items have no verdict or decision rows explaining why they're public | They're identified by `seed_key` and the `system:demo:` subject, and their text is in git history. Writing fake verdicts would put rows in the eval set (Q228) that no classifier produced. | none (by design) |

## Test map (planned)
| AC | Tests |
|---|---|
| AC-006-48 | `tickets/demo.rs` tests (`ac_006_48_twelve_entries_in_order_with_unique_keys`) |
| AC-006-49 | `tickets/demo.rs` tests (`ac_006_49_entries_pass_validation`, `ac_006_49_ages_and_reply_offsets`, `ac_006_49_fake_classifier_publishes_every_item`, `ac_006_49_no_forbidden_characters`) |
| AC-006-50 | `tickets/demo.rs` tests (`ac_006_50_authors_are_personas`, `ac_006_50_reply_roles_match_author_role`, `ac_006_50_demo_authors_use_reserved_subjects`), `src/test/identity-config.test.ts` (AC-006-50: demo requester handles and names match `user` personas) |
| AC-006-51 | `main.rs` tests (`ac_006_51_demo_content_values`: `seed`, unset, empty, other), `tickets/tests/demo.rs` (`ac_006_51_seeder_reports_counts`) |
| AC-006-52 | `tickets/tests/demo.rs` (`ac_006_52_seeds_published_public_rows`, `ac_006_52_created_at_from_database_now`, `ac_006_52_taken_down_demo_ticket_stays_down`, `ac_006_52_writes_no_verdicts_or_decisions`) |
| AC-006-53 | `tickets/tests/demo.rs` (`ac_006_53_second_run_inserts_nothing_and_keeps_the_sequence`, `ac_006_53_concurrent_runs_insert_once`, `ac_006_53_numbers_follow_existing_tickets`) |
| AC-006-54 | `tickets/tests/demo.rs` (`ac_006_54_migration_replays`, `ac_006_54_responses_omit_seed_key_and_subject`) |
| AC-006-55 | `tickets/tests/demo.rs` (`ac_006_55_signed_out_list_and_detail`, `ac_006_55_staff_see_persona_names`, `ac_006_55_moderator_can_take_down_a_demo_ticket`, `ac_006_55_agent_reply_is_moderated`) |
| AC-006-56 | `e2e/demo-tickets.spec.ts` (AC-006-56), `e2e/a11y.spec.ts` (AC-006-56: demo Ticket Detail signed out, 2 themes × 2 viewports) |

The Postgres tests run in their own schemas (`db.rs`), where `DEMO_CONTENT` doesn't apply, so no existing test sees demo tickets unless it calls the seeder.

## Delta notes
- **SPEC-006:** add a "Demo tickets (CHG-024)" section after "Public tickets (CHG-022)" with AC-006-48 to AC-006-56, this Security table's rows and the Test map rows; add Q271 to Q275 to `decisions`; move "seed tickets" into Scope In; add a History line. AC-006-44 doesn't change: with `DEMO_CONTENT` unset, or when a filter matches nothing, the signed-out queue still shows "No public tickets yet." The demo text stays in `demo.rs`, not the spec.
- **Existing E2E specs:** with demo tickets in CI, an unfiltered signed-out queue and Home's "Recent public tickets" are no longer empty. Check every spec that expects an empty signed-out list or counts rows without a filter (`public-tickets.spec.ts` filters by number, so it holds), and every spec that filters by a summary word that a demo summary also contains (for example "coffee" or "monitor"). Change a test only by narrowing its filter, never by weakening what it checks, and list each change in the PR body.
- **Legal pages (CHG-023):** no change. The Privacy Policy covers what visitors write; demo tickets are ours. The footer caption ("Its bots and personas are made up.") and the Terms of Use already cover the personas.
- **`docs/features.md`:** CHG-024 to Shipped with real paths and tests. **`docs/architecture.md`:** add the startup seeder after migration in the startup sequence, `DEMO_CONTENT` with the other environment variables, and `tickets/demo.rs` as the one place demo ticket text lives (Q275).
- **`docs/running-locally-with-sign-in.md`** (or the README's run section, whichever lists the compose variables): one line saying the local stack seeds 12 demo tickets, and that a Moderator's Take Down on one survives restarts until the database volume is removed.
