# CHG-035: The scheduled seed generator: new public tickets, written by the model, four times a day

- Spec: SPEC-006 (Tickets), `touches: [api, web]`, `trust-boundary: true` (set since CHG-009; this change sits on it because model-written text becomes public without a person writing it, and it spends money on a timer). Adds AC-006-57 to AC-006-69. Modifies AC-010-2, AC-010-4 and AC-010-13 in SPEC-010 (Chat), because the generator is a new `llm_usage` use case with its own envelope in `config/llm.json` and the `fake` backend must answer it. Modifies AC-011-6 in SPEC-011 (Legal), because the Terms of Use say only the agents' chat replies are written by an AI model.
- Status: proposed. Touches no gated path (no `infra/`, no `.github/`, no IAM or secrets config, no Keycloak realm), so the proposal and the build PR merge themselves once their checks pass. The build changes `compose.yaml` (a `securityPaths` file, so the security review runs) only to pass `SEED_GENERATOR` through, off by default.
- Depends on: CHG-024 (demo tickets, the personas as authors), CHG-028 (the real classifier, which makes a publish public) and CHG-029 (the OpenRouter backend), all merged. **Independent of CHG-030** (PR #72, open), **CHG-031** (specced, waits on #72), **CHG-033** (PR #76, open) and **CHG-034** (PR #78, open): it needs no cloud, no Keycloak change and no new subject column, and it's built and tested in Docker against the `fake` backend and a mock vendor server. Textual overlaps only: `lib/legal-content.ts` (CHG-031, CHG-033 and CHG-034 edit other paragraphs; whichever builds later rebases), and the decision log and `docs/features.md`. **Turning it on in AWS** is one environment variable on the `web` task definition in `infra/aws/`, a gated change that can only follow PR #72; it's left out here (Q416).
- Decisions: Q44 (seed conversations between a "user" and a "help desk agent"), Q51 (every stack gets the same demo content), Q141 (our own content is PG-13), Q144 and Q146 (content workstream, style guide), Q147 (GPT-ish 7 stays out), Q151 (live, at runtime, on a schedule, through the style guide and the Spicy check), Q212 and Q213 (seeded scripts, ticket aging), Q229 and Q257 (public content needs a real classifier, never `fake`), Q238 and Q340 (the ledger, the $15 cap, $6 unassigned), Q241 (the server builds every prompt), Q242 (what LLM lines log), Q272 to Q275 (demo tickets and "the generator later"), Q283 (in-process periodic tasks), Q343 (the generator left out of CHG-029), and Q406 to Q416 (this change).

## Why
Q151 chose seed conversations that are created "live, at runtime, on a schedule" so the site keeps changing, with the cost counted in the LLM cap and every item passing the style guide and the Spicy check before it's published. CHG-024 shipped 12 hand-written demo tickets and left the generator for later (Q275), and CHG-029 left it out again once a real model existed (Q343). Both of its preconditions now exist on `main`: a real model behind `LlmProvider` (CHG-029) and a real classifier whose `publish` makes content public (CHG-028, Q257).

Today the public queue is the same 12 tickets forever, and within a week every one of them shows its scripted breach (Q274). A visitor who comes back sees nothing new, and the joke that bots keep filing tickets about their humans has no bots filing anything. This change adds a small, bounded generator: four times a day it asks the model for one new ticket and its short conversation, checks the text itself, and hands it to the existing moderation pipeline like any other ticket. Only a real classifier's `publish`, or a Moderator, puts it in front of the public.

It's chosen over the other candidate, the app-side `acr`/`amr` check on staff routes (Q369), because that check reads claims that only CHG-031's production realm sets, so it can't be built or proved until CHG-031 is, and CHG-031 waits on PR #72. The generator depends on nothing unmerged (Q406).

**Trust boundary.** Model output is untrusted text. This change lets it reach the public audience without a person writing it, so it decides what the model may be given (nothing a visitor wrote), what the server checks before inserting anything, which pipeline it goes through, and what bounds its spend and volume.

## What changes and what doesn't
- **New:** `apps/api/src/tickets/generator.rs` (config, schedule, plan, prompt, parse and validate, insert, the periodic task) and `tickets/generator/topics.rs` (the fixed topic pool); a `seed_run` table; Postgres tests in `tickets/tests/generator.rs`; a mock-vendor test in `llm/tests/openrouter.rs`.
- **Changed:** `main.rs` reads `SEED_GENERATOR` and spawns the task after the purger; `config/llm.json` gains `useCases.seed`; `llm.rs` loads it (`SeedConfig`); `chat/ledger.rs` gains `seed_budget` and settles stale `seed` reservations; `llm/fake.rs` answers the seed prompt; the `llm_usage_use_case_check` allows `seed`; `compose.yaml` passes `SEED_GENERATOR` through, empty by default; the Terms of Use's `about` section; `docs/running-the-real-chat.md` gains a "Seed generator" section.
- **Unchanged:** every route and response shape, the moderation worker, `decide`, `public_on_publish` and the Spicy box, the demo tickets and their seeding (AC-006-48 to AC-006-56), chat and its budgets (the generator's spend lowers what chat may spend through the shared cap, as moderation's already does), the Privacy Policy (the generator sends no visitor data anywhere), Keycloak, `infra/` and every workflow.

## Delta (ADDED: SPEC-006 Tickets)

**Turning it on (Q408)**
- **AC-006-57**: The API shall read `SEED_GENERATOR` at startup. `on` starts the generator task (AC-006-58) after the purger; unset or empty leaves it off and logs one line saying so. Any other value, or `on` while `LLM_BACKEND` is unset or empty (no backend, AC-010-3), logs the reason and exits non-zero before binding the port, as `DEMO_CONTENT` does (AC-006-51). `compose.yaml` sets `SEED_GENERATOR: ${SEED_GENERATOR:-}` on the `app` service, so it's off for local runs and CI unless a developer sets it.

**The schedule (Q407)**
- **AC-006-58**: The generator shall run at most once per **slot**, the UTC 6-hour window starting at 00:00, 06:00, 12:00 or 18:00. The task checks 30 seconds after startup and then every 5 minutes. A check claims the current slot by inserting a `seed_run` row with `slot` = the window's start (`INSERT … ON CONFLICT (slot) DO NOTHING RETURNING id`); only the check that inserted it runs, so restarts and several replicas still give one run per slot. Past slots are never backfilled: a stack stopped for a day generates nothing for that day, and starting it generates at most one run, for the current slot. A run row still `running` 15 minutes after its `started_at` is finished as `crashed` by the next check.

**When a run generates nothing (Q410, Q411)**
- **AC-006-59**: A claimed run shall end without calling the model, with its `outcome` recorded, in this order:
  - `backlog`: 3 or more generated tickets or replies (AC-006-63's subjects) are `pending` or `held`, so a broken or absent classifier, or a Moderator who's away, can't let them pile up in the Spicy box
  - `over_budget`: the reservation (AC-006-65) would pass the global monthly cap, the global daily budget or the `seed` envelope, checked under the `llm-budget` advisory lock as chat and moderation do

**What the server decides (Q409)**
- **AC-006-60**: Before calling the model, the server shall choose, as a pure function of the slot (FNV-1a 64 of the slot's RFC 3339 string into SplitMix64, as AC-006-30 seeds scripts): the ticket `type`, `impact` and `urgency`; the requester, a User persona from `DEMO_REQUESTERS`; the agent, a persona in `AGENT_PERSONAS` other than `gpt-ish-7` (Q147); a topic from `TOPICS`, a fixed pool of at least 24 one-line, PG-13 situations in `tickets/generator/topics.rs`; the number of replies, 2 to 4, alternating agent, requester, agent, requester; and the conversation's span, 30 to 180 minutes. The model never chooses an author, a role, a priority, a state, a number or a time.

**The prompt (Q409)**
- **AC-006-61**: The request shall be built only from constants and AC-006-60's choices: a fixed system prompt with a version constant `SEED_PROMPT_VERSION` (`seed-2026-12-05`) that states the style guide's rules for tickets (made-up humans only, never a real or identifiable person, PG-13, no personal details, no links, no brands, the §6 terms, the punctuation rules of AC-006-49) and the exact JSON to return; and one user turn naming the type, impact, urgency, topic, the two personas' names and briefs, and the number of replies. No visitor text, no database content (no existing ticket, reply, KB article or chat), no account data and no environment value reaches it. `max_tokens` is `useCases.seed.maxOutputTokens`.

**What the server accepts (Q409, Q410)**
- **AC-006-62**: The model's whole output shall be one JSON object with exactly `summary`, `description`, `affectedHuman` (`name`, `role`, `tenureYears`) and `replies` (an array of exactly the planned number of strings), and nothing before or after it apart from whitespace. The run inserts nothing and ends `invalid_output` unless every value passes:
  - the ticket validation (AC-006-2) built into a `NewTicketBody` with the planned type, impact and urgency, and each reply the reply validation (AC-006-21), with each reply at most 600 characters
  - a summary under 70 characters (style guide §7)
  - AC-006-49's character rules: no `!`, three dots in a row, straight double quote, `<`, `>` or `spicy-`
  - no `http`, `www.`, `@`, run of 7 or more digits, or persona handle anywhere, and an affected human's name that isn't any persona's name

  Text is never repaired or trimmed beyond AC-006-2's whitespace rule: the run accepts the output whole or rejects it.

**Inserting it (Q412)**
- **AC-006-63**: An accepted conversation shall be inserted in one transaction: the ticket, numbered from its type prefix and `ticket_number_seq` as `insert` does, `priority` from `priority(impact, urgency)`, `state` `new`, `moderation_status` `pending`, `is_public` false, `author_subject` `system:gen:<requester handle>` with the persona's name, `created_at` the database's `now()` minus the span; then its replies in order, each `pending` and not public, authored `system:gen:<handle>` with the persona's name and the role AC-006-60 planned, with `created_at` spread evenly across the span and strictly increasing, the last at least 1 minute before `now()`. The same transaction sets the run's `outcome` to `generated` and its `ticket_number`. After commit it wakes the moderation worker. Nothing is ever updated or deleted by the generator after that.

**Moderation and visibility (Q410)**
- **AC-006-64**: Generated tickets and replies shall go through the existing moderation pipeline unchanged (AC-009-6 onward): a `publish` from a real classifier makes each item public (AC-009-26), a `publish` from the `fake` backend publishes to the staff audience only, a `hold` puts it in the Spicy box for a Moderator, and a `reject` keeps it from everyone but staff and starts CHG-026's 30-day purge. Once published, a generated ticket behaves as AC-006-55 says a demo ticket does: public readers see "Requester" and "Agent" with no name, staff see the persona names, its scripted events come from `created_at`, a Moderator can take it down, and an Agent can reply.

**Spend (Q411)**
- **AC-006-65**: Each model call shall be recorded in `llm_usage` with use case `seed`, `owner_sub` and `message_id` null, the backend and model, reserved before the call in the same transaction as AC-006-59's budget check, using AC-010-13's worst case (with the `openrouter` reasoning allowance, Q340), and settled once after it from `Usage`, or at the reservation when there's none. The call gets 20 seconds to its first chunk and 90 seconds in all; on either timeout the stream is dropped and the run ends `llm_error`. Each check also settles at their reservations any `seed` rows still `reserved` 5 minutes after `created_at`. The run row records the `llm_usage` id.

**Logs (Q414)**
- **AC-006-66**: Each claimed run shall write exactly one `INFO` line, `seed run`, with `slot`, `outcome` (`generated`, `backlog`, `over_budget`, `llm_error`, `invalid_output`, `crashed` or `db_error`), `prompt_version`, `backend`, `model`, `ticket_number` and `replies` when generated, `tokens_in`, `tokens_out`, `reserved_micros`, `cost_micros` and `elapsed_ms` when the model was called, and for `invalid_output` the name of the first rule that failed (a fixed string such as `json_shape`, `summary_length` or `forbidden_text`). It never contains the generated text, the prompt, a vendor's error body or an error value's text. A check that finds the slot already claimed writes nothing.

**Data (Q412)**
- **AC-006-67**: A migration shall create `seed_run` (`id` bigserial, `slot` timestamptz unique not null, `status` `running` or `finished`, `outcome` from AC-006-66's set and null only while running, `prompt_version`, `ticket_number` nullable referencing `ticket` with `ON DELETE SET NULL`, `usage_id` nullable referencing `llm_usage` with `ON DELETE SET NULL`, `started_at`, `finished_at`), with checks that a finished run has an outcome and a `generated` run has a ticket number, and widen `llm_usage_use_case_check` to `chat`, `moderation` and `seed`, all guarded so it's safe to replay (AC-001-18). Rows are deleted after 400 days by the existing chat pruner's run, like `llm_usage` (AC-010-15). It has no column holding an account's subject. No API response includes a `seed_run` field or the `system:gen:` subject, and no read rule uses either.

**Fake backend (Q415)**
- **AC-006-68**: With `LLM_BACKEND=fake`, a request whose system prompt starts with the seed prompt's first line shall get one of 3 fixed, valid conversations from `llm/fake.rs`'s `SEED_POOL`, picked by FNV-1a of the user turn and cut to the planned reply count, with a `Usage` chunk, so local runs and CI exercise the whole path without a key. A user turn containing `llm-seed-bad` gets the same conversation with a `!` in its summary, so tests reach `invalid_output` through the real provider interface.

**Live check (Q415)**
- **AC-006-69**: An opt-in test, `ac_006_69_live_smoke`, run only with `HHD_LIVE_LLM=1` and `OPENROUTER_API_KEY` (as AC-010-41), shall plan 3 slots, call the real backend through the generator's own request builder and parser, and print each run's outcome and the first failed rule, never failing CI. Jon runs it on request before turning the generator on in a deployed stack.

## Delta (MODIFIED: SPEC-010 Chat)
- **AC-010-2** (modified): the `fake` also answers the seed prompt (AC-006-68), recognized by the system prompt, not by a marker in the user turn, so no chat message can reach it.
- **AC-010-4** (modified): `config/llm.json` gains `useCases.seed: { "monthlyEnvelopeUsd": 1, "maxOutputTokens": 1200 }`, loaded by `SeedConfig::load` with the same model entry as chat (`backends.<backend>.chat`); the envelope must be positive and `maxOutputTokens` 1 to 4000. The chat ($8), moderation ($1) and seed ($1) envelopes together stay under the $15 cap, and a startup check fails if they ever pass it. $5 of the cap stays unassigned (suggested fixes, Q117).
- **AC-010-13** (modified): `llm_usage.use_case` may also be `seed` (AC-006-67's migration). Chat's and moderation's budget sums already count every use case in the global cap and daily budget, so seed spend lowers what they may spend, and the reverse.

## Delta (MODIFIED: SPEC-011 Legal)
- **AC-011-6** (modified): the Terms of Use's `about` section says some public tickets and their replies are written by an AI model (the text below). Its `updated` date becomes the build's date.

### Legal text
In `apps/web/src/lib/legal-content.ts`, Terms of Use (`terms`), section `about`. Strings follow AC-011-8. The second paragraph becomes:

"The bots, help desk agents, and their stats are made up. The agents’ chat replies, and some of the tickets and replies you’ll see in the Ticket Queue, are written by an AI model and checked before they’re shown. They can be wrong, and they aren’t advice."

## Design

```mermaid
flowchart LR
  tick[every 5 min] --> claim{claim slot?}
  claim -- already claimed --> stop[nothing]
  claim -- claimed --> gate{backlog? budget?}
  gate -- no --> out1[outcome backlog or over_budget]
  gate -- yes, reserved --> plan[plan from slot: type, personas, topic, replies]
  plan --> llm[LlmProvider: fixed prompt, no visitor text]
  llm --> check{parse and validate}
  check -- fails --> out2[invalid_output, nothing inserted]
  check -- passes --> insert[ticket + replies, pending, system:gen authors]
  insert --> worker[moderation worker]
  worker -- real classifier publish --> public[public queue]
  worker -- fake publish --> staff[staff only]
  worker -- hold --> box[Spicy box]
```

- **Why in-process.** The purger (Q283) and the chat pruner already run this way. A scheduled GitHub workflow would need a path from Actions to the production database and the model key in Actions secrets, a gated `.github/` change, and a cloud deployment to be reachable; a cron container needs its own image and deploy on three clouds (Q227). The slot row gives exactly-once per window without a lock or leader.
- **Why the server plans.** Personas, roles and times are where a wrong value would mislabel who said what or break the scripts (Q213). Keeping them out of the model's hands leaves it only prose, which the validator and the classifier both read.
- **Why no examples from the database.** Showing the model recent public tickets would vary its output, but public tickets include visitors' text, and that would make every visitor a prompt author. The topic pool gives variety without any.
- **Cost.** gpt-oss-120b at $0.10 and $0.50 per million tokens: about 1,500 input tokens and at most 1,200 output plus 500 reasoning tokens reserve about $0.001 a run, so 4 runs a day are about $0.13 a month against a $1 envelope. The classifier adds about 4 items a run inside moderation's own $1 envelope (Q329). The backlog rule and one run per slot bound the volume whatever the model does.
- **Volume.** At most 4 tickets and 16 replies a day, about 120 tickets a month. The queue pages them (AC-006-13). Retiring old generated tickets is left out (Q416): deleting public tickets breaks links, and they age into their scripted escalations like every ticket.

## Security
`trust-boundary: true`. STRIDE for the prompt, the model's output, the schedule and the spend.

| STRIDE | Threat | Mitigation | Test |
|---|---|---|---|
| Tampering | A visitor plants instructions in a ticket, reply, KB article or chat that the generator then feeds to the model (indirect prompt injection), steering what's published under the site's personas | The request is built only from constants and the slot's plan; nothing is read from the database into it (AC-006-61) | `ac_006_61_prompt_has_no_database_or_visitor_text` (seeds public tickets, replies, a KB revision and a chat holding a canary, runs the generator against a request-recording provider, and asserts the canary is in no request field), `ac_006_61_prompt_is_constants_and_plan` |
| Information disclosure | The model writes a real person's name, personal details, a link or hateful text, and it goes public | Server checks reject links, emails, phone-like digit runs and forbidden characters before anything is stored (AC-006-62); every item is `pending` and goes through the classifier and `decide`; only a real classifier's `publish` or a Moderator makes it public; a Moderator can take it down (AC-006-64) | `ac_006_62_rejects_each_rule` (one case per rule), `ac_006_64_fake_publish_is_not_public`, `ac_006_64_real_publish_is_public` (mock classifier verdict with a non-`fake` backend), `ac_006_64_held_item_reaches_the_spicy_box`, `ac_006_64_moderator_can_take_down_a_generated_ticket` |
| Tampering | Model output carries markup or script | `<` and `>` are refused (AC-006-62); the web renders ticket text as React text only (AC-006-28) | `ac_006_62_rejects_each_rule` |
| Spoofing | The model claims to be a different persona, Moderator or staff, or a generated subject collides with a real account | Authors, roles and names come from the plan, never the output; `system:gen:` is a reserved prefix that no Keycloak subject (a UUID) can match (Q184) | `ac_006_63_authors_and_roles_come_from_the_plan`, `ac_006_63_generated_subjects_use_the_reserved_prefix` |
| Denial of service | Denial of wallet: a loop, restarts or several replicas call the model again and again | One run per slot through a unique row; no backfill; the `seed` envelope, the global daily budget and the cap under the shared lock; worst-case reservations; stale reservations settle at their full amount (AC-006-58, AC-006-59, AC-006-65) | `ac_006_58_one_run_per_slot_across_concurrent_checks`, `ac_006_58_no_backfill_after_downtime`, `ac_006_59_over_budget_calls_nothing`, `ac_006_65_reserves_and_settles_once`, `ac_006_65_stale_seed_reservation_settles` |
| Denial of service | Generated items flood the Spicy box, or pile up `pending` when no classifier runs | A run calls nothing while 3 or more generated items are pending or held (AC-006-59) | `ac_006_59_backlog_skips_the_run` |
| Denial of service | A hung vendor call holds a task forever | 20-second first chunk and 90-second total limits; a run row left `running` is finished as `crashed` (AC-006-58, AC-006-65) | `ac_006_65_timeouts_end_the_run`, `ac_006_58_crashed_run_is_finished` |
| Elevation of privilege | A typo turns the generator on where it isn't wanted, or on with no backend | Only the exact value `on` starts it; any other non-empty value, or `on` with no `LLM_BACKEND`, refuses to start (AC-006-57) | `ac_006_57_seed_generator_values` |
| Information disclosure | Logs keep generated text, the prompt or a vendor's error body | One line per run with ids, counts, cost and a fixed outcome and rule name (AC-006-66) | `ac_006_66_one_line_per_run_without_text` (captures the line for each outcome and asserts the generated summary, a prompt sentence and a mock vendor's error body appear in none) |
| Information disclosure | A response exposes `seed_run` data or the `system:gen:` subject | Neither is selected into any DTO (AC-006-67) | `ac_006_67_responses_omit_run_and_subject` |
| Repudiation | Nobody can tell which items were generated, by which prompt and model, or what they cost | `seed_run` records slot, outcome, prompt version, ticket and ledger row; authors carry the `system:gen:` prefix; the ledger records the model (AC-006-63, AC-006-65, AC-006-67) | `ac_006_63_run_records_ticket_and_usage`, `ac_006_67_migration_replays` |

**Accepted:** the classifier can miss something a person would catch, and a generated ticket can be public for minutes to hours before a Moderator sees it; that's the same exposure every visitor's ticket has (Q90), and our own content is held to the stricter prompt and checks above. A slot whose run fails isn't retried, so a bad day can produce fewer than 4 tickets.

## Test plan
- **API** (`apps/api/src/tickets/generator.rs` unit tests for the pure parts; `tickets/tests/generator.rs` against Postgres, in `docker build --target api-test`): plan, prompt, parser and validator as pure functions; the run end to end through `FakeProvider` and a request-recording provider; concurrency with two checks racing on one slot. Named `ac_006_<n>_…`.
- **Vendor shape** (`llm/tests/openrouter.rs`): the seed request through the mock OpenRouter server, so the real backend's request for the seed use case is pinned (model, `max_tokens`, reasoning, hosts, no extra fields).
- **Web** (`lib/legal-content.test.ts`): the Terms' new sentence.
- **Live** (opt-in, never in CI): `ac_006_69_live_smoke`.

| AC | Tests |
|---|---|
| AC-006-57 | `ac_006_57_seed_generator_values` (in `main.rs` tests: `on`, unset, empty, other values, `on` without `LLM_BACKEND`), `ac_006_57_main_spawns_the_generator_after_the_purger`, `ac_006_57_compose_passes_it_through_off` |
| AC-006-58 | `ac_006_58_slot_boundaries` (pure), `ac_006_58_one_run_per_slot_across_concurrent_checks`, `ac_006_58_no_backfill_after_downtime`, `ac_006_58_crashed_run_is_finished` |
| AC-006-59 | `ac_006_59_backlog_skips_the_run`, `ac_006_59_over_budget_calls_nothing` (a request-recording provider records no call) |
| AC-006-60 | `ac_006_60_plan_is_a_pure_function_of_the_slot` (golden vectors), `ac_006_60_plan_never_picks_gpt_ish_7`, `ac_006_60_topics_pass_the_character_rules` |
| AC-006-61 | `ac_006_61_prompt_is_constants_and_plan`, `ac_006_61_prompt_has_no_database_or_visitor_text`, `ac_006_61_prompt_version_pinned` |
| AC-006-62 | `ac_006_62_accepts_a_valid_conversation`, `ac_006_62_rejects_each_rule` (wrong shape, extra field, text around the JSON, wrong reply count, each AC-006-2 limit, summary length, each forbidden string, persona name as affected human), `ac_006_62_never_repairs_text` |
| AC-006-63 | `ac_006_63_inserts_pending_ticket_and_replies`, `ac_006_63_authors_and_roles_come_from_the_plan`, `ac_006_63_generated_subjects_use_the_reserved_prefix`, `ac_006_63_times_strictly_increase_before_now`, `ac_006_63_run_records_ticket_and_usage`, `ac_006_63_wakes_the_worker` |
| AC-006-64 | `ac_006_64_fake_publish_is_not_public`, `ac_006_64_real_publish_is_public`, `ac_006_64_held_item_reaches_the_spicy_box`, `ac_006_64_moderator_can_take_down_a_generated_ticket`, `ac_006_64_public_reader_sees_no_persona_name` |
| AC-006-65 | `ac_006_65_reserves_and_settles_once`, `ac_006_65_settles_at_reservation_without_usage`, `ac_006_65_timeouts_end_the_run`, `ac_006_65_stale_seed_reservation_settles`, `ac_010_4_seed_envelope_loads` |
| AC-006-66 | `ac_006_66_one_line_per_run_without_text`, `ac_006_66_claimed_slot_writes_nothing` |
| AC-006-67 | `ac_006_67_migration_replays`, `ac_006_67_responses_omit_run_and_subject`, `ac_006_67_old_runs_are_pruned` |
| AC-006-68 | `ac_006_68_fake_answers_the_seed_prompt`, `ac_006_68_fake_bad_marker_is_invalid_output`, `ac_006_68_chat_message_cannot_reach_the_seed_pool` |
| AC-006-69 | `ac_006_69_live_smoke` (opt-in) |
| AC-010-2 | `ac_006_68_chat_message_cannot_reach_the_seed_pool`, the existing `ac_010_2_*` tests unchanged |
| AC-010-4 | `ac_010_4_seed_envelope_loads`, `ac_010_4_envelopes_stay_under_the_cap` |
| AC-010-13 | `ac_006_67_migration_replays` (the widened check accepts `seed`), `ac_010_14_seed_spend_counts_toward_chat_budgets` |
| AC-011-6 | `lib/legal-content.test.ts`: `CHG-035 the Terms say some tickets are written by an AI model` |

## Delta notes
- **SPEC-006:** a new section "Scheduled seed generator (CHG-035)" after "Demo tickets (CHG-024)", with these criteria, the Security rows and the test map; Scope's In list adds the generator, and Out drops nothing. `decisions` adds Q151 and Q406 to Q416.
- **New:** `apps/api/src/tickets/generator.rs`, `tickets/generator/topics.rs`, `tickets/tests/generator.rs`, a migration `2026121600000x_seed_generator.sql`. **Changed:** `main.rs`, `config/llm.json`, `llm.rs`, `llm/fake.rs`, `chat/ledger.rs`, `chat.rs` (the pruner also prunes `seed_run`), `llm/tests/openrouter.rs`, `compose.yaml`, `lib/legal-content.ts`, `docs/running-the-real-chat.md`, `specs/SPEC-010-chat.md`, `specs/SPEC-011-legal.md`.
- **Topics** are our own content (Q141), written in the style guide's voice; the content workstream (Q144) may rewrite them there, as it may `demo.rs`.
- **`docs/architecture.md`:** the generator joins the list of in-process tasks. **`docs/features.md`:** CHG-035 moves to Shipped. **`docs/build-journal.md`:** the milestone.

## What this leaves out (Q416)
Turning it on in AWS (`SEED_GENERATOR=on` on the `web` task definition, a gated `infra/aws/` change after PR #72); retiring or archiving old generated tickets; generated replies that arrive over time instead of with the ticket; generated replies on visitors' tickets; generated KB edits or chats; a per-ticket "written by AI" badge; an Admin page or controls for the generator; feeding recent tickets to the model to avoid repeats; a stricter "our own content" policy inside `decide` (a hold goes to a Moderator, as for any ticket); and suggested fixes (Q117). Each is its own change.

## Needs Jon
Nothing to build, test or merge: this proposal and its build PR touch no gated path, so they merge themselves once their checks pass.

To have it **running on the public site** later:
1. After PR #72 (CHG-030) merges, a follow-up gated change sets `SEED_GENERATOR=on` on the `web` task definition; Jon merges that one.
2. The OpenRouter key chat already needs (CHG-029) is the only secret; nothing new to register.
3. Optionally, ask for `ac_006_69_live_smoke` to be run with your key first.

Q406 to Q416 are logged 🟡 for you to override, in particular Q407 (four in-process runs a day), Q410 (held generated items go to the Spicy box, and the generator pauses at 3) and Q413 (a Terms sentence instead of a per-ticket badge).
