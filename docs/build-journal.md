# Human Help Desk: Build Journal

> Running notes on how this project is being built: the process, the tools, the decisions and what went wrong along the way. It's raw material for a later presentation. Newest entries go at the bottom of the timeline, and each entry says what we did, how we did it, and what's worth telling.

## The pitch in one paragraph

Human Help Desk is a satirical enterprise IT help desk where AI bots file tickets about their malfunctioning humans. It's a portfolio piece built to show end-to-end delivery. The same containerized Rust/Axum app is deployed through IaC to AWS, GCP and Azure, with full CI/CD and professional DevSecOps. The twist is that the build process itself is the satire's subject: the code is 100% AI-generated through spec-driven development, and AI agents write, review and merge it. Jon approves only the changes that touch infrastructure.

## Working principles (useful as a slide)

- **"Not an enterprise app, but built like one."** Use ADRs, gated CI/CD, threat models, SLOs and WCAG AA.
- **Discovery before design, design before code.** Don't talk about phases until the full picture is clear (Q34).
- **Tech choices are judged on AI fluency** (Q53): Rust and Axum, React with Vite and TypeScript, shadcn/ui, OpenTofu.
- **The human gates the gate.** Jon approves IaC, CI/CD, IAM, CODEOWNERS and the agents' own instructions (Q77). Everything else is agent-reviewed.
- **Single sources of truth live in the repo:** the decision log, the design tokens file, and ADRs (to come).

---

## Timeline

### 2026-11-23: Discovery interview (Q1–Q142)

**What:** A structured requirements interview that runs from general to precise. So far it covers 144 questions in 9 rounds, including vision, scope, cloud topology, auth, data, agent orchestration, security standards, testing, observability and website design.

**How:**
- Questions aren't asked in the terminal. Claude builds an **intake form as a claude.ai artifact**, and each round is a document in the artifact's database. Jon answers in the browser, and Claude reads the answers back.
- Every question comes with context and a recommended option, so Jon can accept defaults quickly and spend time where he disagrees.
- Each answer is logged in `docs/discovery/decision-log.md` with its decision, rationale and status (✅ decided, 🟡 tentative, ⏭️ deferred). Significant decisions will become MADR ADRs.
- Anything that needs real research becomes a research spike: a research agent writes a comparison, Jon decides, and the result is recorded as an ADR (Q87).

**Worth telling:**
- An early round was rejected for asking questions in the terminal ("why are you asking in the terminal?"). After that, the rule became that every question goes in the form, even a single follow-up.
- Some answers came back truncated (Q4 and Q5 were cut off mid-sentence), so the interview re-asks rather than guesses (Q24 and Q25).
- The interview deliberately pushes back. Q128 ("anything goes") got a follow-up, Q141, which split the rule: content we write is PG-13, and user content is caught by an automated "Spicy box" moderation flow.

### 2026-11-23: Design tool and prototyping setup (Q133–Q142)

**What:** Chose a free, AI-friendly design tool and decided how to build the prototypes.

**How:** Claude offered the options (a Claude Design canvas, Penpot, Figma's free plan). Jon chose **Penpot**, then chose to **self-host it**: Penpot plus its MCP server run in Docker Compose (`tools/penpot/docker-compose.yaml`), and Claude Code connects to it over MCP. That makes the design environment itself code.

**Worth telling:**
- Claude drives Penpot by running JavaScript against Penpot's plugin API through MCP. It creates boards, text and components, applies tokens, and exports PNGs so it can visually check its own work.
- The MCP link needs a live browser tab running the Penpot MCP plugin. Chrome suspends background tabs, which silently drops the link, and a reconnect wipes the plugin's script state. That cost a few round trips with Jon to diagnose. The server logs (`docker logs penpot-penpot-mcp-1`) showed which side had dropped.
- Jon saved the Penpot page with the browser's "Save Page As", expecting a design file. It was a scrape of the editor UI. Real Penpot designs live in its Postgres database, and the portable file is a `.penpot` export.

### 2026-11-23: Three visual directions (Q137–Q140)

**What:** Built three "modern enterprise" directions, each with a home portal and a ticket detail page, plus a clickable flow (home → ticket → back).

| Direction | Character |
|---|---|
| **A · Clarity** | Light, left sidebar, IBM Plex, indigo. The classic big-vendor ITSM portal. |
| B · Console | Dark top bar, KPI tiles, dense queue table, Inter and JetBrains Mono, teal |
| C · Concierge | Warm, rounded, centered search, chat-bubble tickets, Plus Jakarta Sans, orange |

**How:** All three share identical seed content, so Jon judged only the look. The jokes are in the content and the interface stays deadpan (Q127). Examples: ticket state "Awaiting Human Feelings", "SLA paused: affected human is at lunch", "You are #4,812 in queue", and the button "Resolve (Optimistically)".

**Worth telling:** Claude exported each screen, reviewed the render, and fixed its own layout bugs before showing anything. The bugs included overlapping text, a mascot circle colliding with filter chips, and miscalculated nav spacing.

### 2026-11-23/24: Direction picked, design system built (Q143)

**What:** Jon picked **A · Clarity**. Claude built the design system from it.

**How:**
1. **Tokens first, in the repo.** `design/tokens/tokens.json` is in W3C Design Tokens (DTCG) format. It has primitive color scales, type styles, spacing, radii, shadows, layout sizes, and light and dark themes. The theme color names match shadcn/ui's CSS variables, so code generation maps them one to one.
2. **Automated accessibility check.** A script computed WCAG contrast for every text/background pair in both themes. Two pairs failed: success text on its subtle background was 4.47:1, and input borders were under the 3:1 non-text minimum. The palette was adjusted until everything passed.
3. **Mirrored into Penpot.** That means three token sets with Light and Dark themes, 124 library colors, 12 type styles and 17 components with variants. Every fill, stroke and text color is bound to a token.
4. **Verified theming.** Switching Penpot's Mode theme to Dark re-colored every component from tokens alone. That proves the bindings are real, not hard-coded.

**Worth telling:**
- The repo file is the source of truth. If Penpot and `tokens.json` disagree, the file wins.
- The palette is still provisional until it's recolored from Jon's mascot artwork (Q122). Because components only reference tokens, recoloring is a token change.

### 2026-11-24: Local-first, and the remaining pages

**What:** Jon restated a direction he'd given earlier: finish the website locally before any cloud work. It had never been captured in the decision log, so Claude had proposed the parked cloud round as the next step. It's now decision D1. Then the remaining key pages were prototyped in A · Clarity: Knowledge Base, KB Article, Submit a Ticket, Ticket Queue, Status, Bot Directory, Bot Profile and Built by Bots.

**How:**
- The app shell (sidebar and top bar) became a component. Each page is an instance, with its active nav item switched through a component variant.
- Every page is built from design-system component instances: buttons, inputs, badges, priority chips, tabs, table rows, KB rows, status rows, activity entries and detail rows. Changing the design system changes every page.
- The Ticket Row and Table Header components were extended with an Assignee column and a stretchy Summary column, so the full-width queue reuses them.
- The whole site is clickable in Penpot Play mode through one flow, "Clarity: full site". It covers sidebar navigation on every page, queue → ticket, KB → article, directory → bot profile, and KB → Submit a Ticket.

**Worth telling:**
- **A decision that only lived in conversation got lost.** Writing every decision down is the fix, and it's the same reason the agents will work from specs.
- **A design-tool bug was caught by looking.** Penpot's type styles weren't carrying their line height (body text rendered at 1.2 instead of 1.55). It showed up in an exported render, not in any data check. Claude patched the text helper and fixed 426 existing text layers.
- Submit a Ticket includes the "suggested fixes while you type" panel from Q117. Its fine print reads: "Suggestions are generated by an LLM. Like humans, it is confident and sometimes wrong."
- Built by Bots shows the agent roster, recent runs and Jon's role ("He is human."). Its numbers are illustrative until the pipeline is live.

### 2026-11-24: Content style guide and the app-scope round

**What:** Wrote `design/content-style-guide.md` and posted Round 10 (Q145–Q155) to the intake form.

**How:**
- The style guide turns scattered decisions (Q1, Q27, Q113–Q119, Q127–Q129, Q141) into one binding spec for humans, agents and the LLM's system prompts. It covers:
  - voice
  - a table of where jokes are allowed and where they aren't
  - joke patterns that work
  - PG-13 boundaries
  - terminology (Human, Bot, User, Agent)
  - the canonical deadpan ticket state labels
  - formatting for IDs, timestamps and SLA timers
  - rules for LLM-written replies
  - a reviewer checklist
- Round 10 asks for review of the new pages and the guide, then the app-level questions that local-first needs: sign-in, MFA, KB production, seed content, legal pages and mobile.

**Worth telling:**
- Writing the guide surfaced a conflict in our own prototypes. The persona "GPT-ish 7" leans on a real brand, which breaks the "parody the genre, never a brand" rule (Q116). It went to Jon as Q147 rather than being decided quietly.
- **The rule of utility:** a joke may never cost the reader the information they need. "Required. Humans cannot be left blank." The fact comes first, then the joke.
- The legal-pages question was re-worded from the old draft ("written in character") because the new guide says binding legal text is plain language. The guide is already constraining later decisions.

### 2026-11-24: Prototypes approved (Q145)

**What:** Jon clicked through all 10 A · Clarity screens in Penpot's Play mode and approved them: "i like it, approved."

**How:** Claude looked up the file, page and team IDs through MCP and Postgres, then opened Penpot's view-mode URL directly in Jon's browser, so there was no hunting through the editor.

**Worth telling:** It's the first sign-off on a whole clickable site, and no app code has been written yet.

### 2026-11-24: Round 10 answered (Q146–Q155)

**What:** The app scope for the local build is settled:
- **Sign-in:** GitHub, Google and passkeys, with phishing-resistant MFA for Moderators.
- **Content:** a database-backed CMS for KB articles, and seed conversations generated live on a schedule.
- **Legal pages:** privacy, terms and content policy.
- **Analytics:** cookieless.
- **Mobile:** layouts for every page.

Content and jokes became their own future design workstream, which absorbs the style guide's revision and the persona-naming question.

**Worth telling:**
- **Jon overrode the recommendation three times**: CMS over repo Markdown, live generation over pre-baked seeds, and mobile for every page over the key pages only. Each one trades cost or effort for a more "real" product. A recommended default speeds up the interview, but it's still a question.
- "jev" came back as "look on the internet bro". The answer to a vague requirement is research, and that's what the research spike is for.

### 2026-11-24/25: Mobile layouts and the KB editor (Q150, Q155)

**What:** All 10 pages now have a 390px mobile layout, plus a mobile nav menu. The new database-backed KB (Q150) got an **Edit Article** screen in both desktop and mobile, reached from the article page's "Edit Article" button. The mobile screens are clickable through a second Penpot flow, "Clarity: mobile".

**How:**
- New shell components: **Mobile Top Bar** (menu, logo, search, avatar) and **Mobile Nav** (a drawer version of the sidebar). Every mobile screen uses the same top bar instance. Its menu button opens the nav, and the nav's close button or the scrim goes back.
- A new **Ticket Card** component replaces the table row on small screens: number and priority, summary, then the state badge and SLA timer. Home, the queue and anywhere else that lists tickets use it.
- Mobile pages are built with auto-layout stacks (a 358px content column), so the content reflows instead of being positioned by hand.
- The KB editor shows what the CMS decision adds: a section editor matching the KB structure (Symptoms, Cause, Resolution), a publishing panel ("Moderators publish. Everyone else submits for review."), a content check (Spicy check and style guide) and revision history, including "Rolled back · a human 'fixed' it".

**What went wrong:**
- **Text inside auto-layout came out at 1×1 px.** Text created directly inside a Penpot flex container never got measured. The fix was to stage: create each text and instance off-canvas, wait for Penpot to lay it out, then slot it in at a placeholder's position. It was found by exporting and looking at the render, again.
- **Chrome kept suspending the Penpot tab.** Background-tab timer throttling stopped the plugin's heartbeat, so the MCP link dropped mid-build. The fix is a dedicated Chrome window launched with `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows` and its own profile.
- **That fresh profile caused an identity mix-up.** Jon signed up again instead of signing in, so the file was "not accessible". Penpot's MCP token is per account, so the plugin (new account) and Claude's config (old account) couldn't pair. The fix: add the new account to the project's team (Jon ran the SQL himself after Claude's auto-mode safety check blocked Claude from editing account access), then a new MCP token from the new account.
- **Long plugin calls ran past the 2-minute MCP timeout.** Each screen is now its own call.

**Worth telling:** "The tool is code too" includes its failure modes. Browser throttling, per-account tokens and timeouts all had to be debugged before any design work could continue. A safety check refusing to grant account access, even on a local server, is a small example of guardrails working as intended. The human stayed the one who approves access.

### 2026-11-25: Research spikes, design spec, and a walking skeleton

**What:** Jon said "keep going with minimal input from me." In one stretch, Claude:
- ran four research spikes in parallel
- finished the design spec
- posted Round 11 (spike decisions, with defaults already adopted)
- scaffolded the monorepo, which now runs locally in Docker Compose

**How:**
- **The spikes** (as Q87 specifies, a research agent writes each one, and Jon decides):
  - **LLM:** OpenRouter behind a Rust trait, about $3–5/month, with a $15 cap.
  - **Identity:** self-hosted Keycloak everywhere. It's the only free option that enforces passkeys per role.
  - **Spicy box:** "jev" was identified, at about 85% confidence, as Jev by TypeSafe AI, backed up by OpenAI Moderation.
  - **Agents:** claude-code-action with a dispatcher, a custom EARS spec format, and the repo as memory.

  Four agents ran in the background while Claude wrote the design spec.
- **Defaults, not blocking questions.** Each spike result was logged as 🟡 tentative and posted as Round 11 for Jon to override. Work continued on the defaults.
- **The walking skeleton (ADR-0001)** is the one deliberate exception to "agents write all the code," because the pipeline can't build itself. It contains:
  - an Axum API with `/api/health` and `/api/version`
  - a React shell styled from the token pipeline
  - a distroless multi-stage image
  - Docker Compose with Postgres

  Rust is never installed on the host; it builds and tests entirely in Docker.
- **The token pipeline is enforced:** `tools/tokens/build.mjs` turns `tokens.json` into shadcn-style CSS variables, Tailwind theme entries and one text utility per type style, and the web build fails if the CSS is stale.

**What went wrong:**
- Compose 2.24 on Windows failed every build with "changes out of order", while a plain `docker build` worked. The workaround is to build the image with `docker build` and have Compose run it. Updating Docker Desktop should fix it.
- The first smoke test caught deep links like `/tickets/INC0048213` serving the app with a **404 status**. A test reproduced it, and the fix was a one-line change (`fallback` instead of `not_found_service`).

**Worth telling:**
- The research found real 2026 prompt-injection attacks on coding agents in GitHub Actions. That shaped the core rule in `AGENTS.md`: agents act on merged specs, never on raw issue text.
- `AGENTS.md` lists itself as a human-gated file. The agents can't rewrite their own rules.

### 2026-11-25: The project becomes a software factory

**What happened:** Jon reframed the project: "Really, I want a software factory, and this project is just the thing we are building with it." Five research threads ran in parallel and were combined into `reports/AI software factory 2026.md` (about 3,900 words, sourced):
1. existing factories
2. architecture patterns
3. gates, security and cost
4. Claude Code packaging
5. practitioner reports

Jon created a private `SoftwareFactory` repo, and Round 12 (Q164–Q173) went into the form.

**Decisions and why:**
- **A "light factory with lit zones" (Shapiro level 4).** Agents handle application code, and Jon approves only infra, CI, IAM and agent instructions.
- **Single-writer stages on GitHub rather than a team of role agents.** Anthropic and Cognition both found that splitting one change across role agents loses context. The reviewer and security agents only read, and start from a clean context.
- **Verification is the product.** The scenarios used to accept work are kept out of the builder's reach, there's mutation testing, and AI review is only advisory. The best AI reviewer on GitHub's own benchmark scored about 40% F1.
- **Behavior is central, stubs are local.** A plugin marketplace and reusable workflows hold the behavior, and Copier keeps each project's stubs up to date.

**Worth telling:**
- The research found that being a solo developer breaks the usual approval rules: cloud agent runs commit as you, so "someone else must approve" can't be met. The fix is a GitHub App per agent role, so the human is the "someone else".
- Steve Yegge's Gas Town factory "fell apart" after a model upgrade and only ever built itself. That's why HHD stays a separate product, consuming the factory.

**Built (local only, not pushed):** a scaffold of the factory in `../SoftwareFactory`. It contains:
- a plugin marketplace with three plugins (8 skills, 3 agents, a gated-path guard hook, and the `ac-trace` check)
- three draft reusable workflows: gates, review and build
- a Copier template
- ADR-0001

Checks run:
- Claude Code's own plugin validator passes on the marketplace and all three plugins.
- The Copier template renders a working project.
- The generalized token script produces exactly HHD's `tokens.css`.
- The guard hook blocks workflows and `AGENTS.md` at any depth during agent runs, and lets app code and interactive sessions through.

**Worth telling:** the build workflow never puts issue text into the prompt. It extracts only a `CHG-<n>` ID through an env var, and it refuses unless that change folder is already merged on main.

### 2026-11-25: First push, and the first gate that stopped us

**What happened:** Round 12 came back. Jon chose his personal account and an always-private factory. Both repos were pushed: SoftwareFactory `main` (the ungated scaffold) and `human-help-desk` (everything so far, one commit).

**What went wrong:**
- Pushing the gated branch was rejected: the CLI token lacks the `workflow` scope, so GitHub refuses changes to `.github/workflows/`. Jon has to grant the scope himself, so the first gate the factory hit was a real one.
- GitHub refuses rulesets and branch protection on private repos on a free account. Without them the lit zones can't be enforced. Posted as Round 13 (Q174), recommending GitHub Pro.
- A regex escaping slip while logging Round 12 glued the new rows onto line 1 of the decision log. It was caught on the next check and repaired with a script that verified all ten rows.

**Worth telling:** the research predicted that gates have to live on the server, not in the prompt, and the first afternoon of real use showed what happens when the server can't enforce them.
### 2026-11-25: Agent identities, and the sandbox earns its keep

**What happened:**
- Jon upgraded to GitHub Pro (Q174), and both repos got a ruleset on main: PRs only, code-owner review on the lit zones.
- The factory was released as **v0.1.0**.
- Jon asked Claude to do the App setup itself. GitHub only lets a person create an App, so Claude built a one-page local helper around GitHub's **App manifest flow**: Jon clicked "Create" twice and "Install" twice. The helper stored each App's ID and private key straight into repo secrets, and the key never appeared in the chat.
- A private `factory-sandbox` repo was set up from the Copier template, and the factory was tested there before touching HHD.

**What the sandbox caught (all fixed in factory PR #4):**
1. **The reviewer couldn't load the private plugin marketplace.** claude-code-action's clone has no credentials. The fix is to check out the factory at the pinned version with a read-only App token and load the plugins locally. That also fixed a second problem: the URL form always used `main` and ignored the pinned version.
2. **Removing a test case from inside a file passed the test-integrity gate,** which only looked at deleted files. The check now compares test cases removed against test cases added.
3. **A failing gate didn't block a merge.** The sandbox ruleset now requires `ac-trace`, `test-integrity` and the tests to pass.

**Worth telling:**
- On its first real run, the AI reviewer flagged **Claude's own temporary test hack** as a blocking supply-chain risk: the sandbox was pointing at a branch, which can change at any time, with `secrets: inherit`. It was right.
- The deterministic gate and the AI reviewer independently rejected the same bad PR. That redundancy is the design.
### 2026-11-30: The factory ships code with no human involved

**What happened:** Between v0.1.0 and v0.3.3, the sandbox found a problem, Claude fixed it, and Jon approved only the gated PRs. On the second end-to-end run, factory-sandbox issue #13 (CHG-003, `truncate`) became PR #14, written test-first by the builder App, reviewed green, and **merged by the builder App** with no clicks from Jon. The two agent runs cost about $0.31 combined, billed to the subscription. Factory PR #13 was the first factory change to merge itself. HHD then adopted the factory through `copier copy`.

**What the sandbox caught (each one fixed and released):**
- **v0.1.1:** the reviewer couldn't load the private plugin marketplace, and test integrity missed a test removed from inside a file.
- **v0.2.0:** review findings were never answered or resolved. Jon asked whether that was planned or a miss, and it was a miss. Out of that came the respond loop and the no-AI settle job, and unresolved threads now block merging.
- The reviewer would write "Verified" but never resolve the thread, so a script resolves verified threads instead. GitHub needs contents:write to resolve a thread, so settle uses the builder's token (Q175).
- **v0.2.1:** claude-code-action refuses to run when a bot starts the workflow. Each workflow now allows exactly one named bot, never `*`.
- **v0.2.2:** the review job went green while posting nothing (5 silent permission denials). The model's final message is now posted by a script, and a missing summary fails the job.
- **v0.3.0 to v0.3.1:** after a green run, nothing merged the PR. Auto-merge now covers every ungated PR (Q177), and the factory reviews its own PRs.
- **v0.3.2 to v0.3.3:** builder PRs close their issue, and project-owned files are never overwritten by the template.

**Worth telling:**
- The AI reviewer flagged Claude's own temporary test hacks as supply-chain risks every time, and it was right every time.
- The pattern that kept working was "the model judges, scripts act": resolving threads, posting summaries, merging and archiving all moved out of the model and into plain steps.
- GitHub's release tags are now immutable (a ruleset with no bypass), because the reviewer pointed out that the builder App could have moved one.
---

### 2026-11-30: CHG-001, the first feature through the factory (Knowledge Base list)

**What happened:** The builder implemented CHG-001 test-first on `factory/CHG-001`. The API side is `GET /api/kb/articles` (search, category filter and popularity order) and `GET /api/kb/categories`, behind a `KbRepository` trait with an in-memory seed of 14 articles (Q150, Q178). KB0000001 is about coffee (Q129). The web side adds React Router, the `/kb` page with search, 6 category cards and Popular articles, and the loading, empty and error states. It also adds the first web test suite: Vitest, Testing Library and vitest-axe, all pinned. The tests were written first and failed (10 of 10 red) before the page existed. All 15 criteria are traced to tagged tests: 9 Rust tests and 10 web tests.

**Decisions made in the build (inside the spec):**
- Selecting a selected category card again clears the filter. A search and a category can combine, and the heading says both.
- "Clear search" in the empty state clears the search and the category, so it always returns to Popular articles.
- Committed `apps/api/Cargo.lock` so the API image builds reproducibly. It builds and tests on the pinned Rust 1.88 image.

**What went wrong:**
- `@testing-library/jest-dom@8` needs Vitest 5, which doesn't support this project's Vite 6. Pinned jest-dom 6 with Vitest 3 instead.
- axe can't check color contrast in jsdom (there's no canvas), so AC-001-15 covers structure, names and ARIA in both themes, but not contrast. Contrast gets real coverage when Playwright and axe arrive with the E2E change.

---

### 2026-11-30: The first feature merges itself, after the factory fixes its own gate

**What happened:** The ac-trace gate held CHG-001's PR #5 at 10 of 15 criteria traced. The builder had named its Rust tests `ac_001_1_…`, because Rust identifiers can't contain hyphens, and the gate only knew `AC-001-1`. So a bug in the gate blocked the merge, and the gate still did its job.

**The fix went through the factory itself:**
1. Factory PR #14 taught ac-trace the snake_case form.
2. The AI reviewer caught a real flaw in the first attempt: a `\b` would still have missed `test_ac_001_1`.
3. The fix gained 6 fixture tests, and the reviewer verified it.
4. Settle resolved the thread, and the builder App merged it. It was released as v0.3.4.

HHD took the update in gated PR #6, which Jon merged.

**Result:** PR #5 re-ran on v0.3.4. It traced 15 of 15 criteria, CI and review passed, and no threads were open. The builder App merged it, closed issue #4, marked SPEC-001 `implemented` and archived the change folder. Jon's only click was merging the gated factory update. The build cost about $1.45 notional over 34 turns.

---

### 2026-11-30: CHG-002, the Knowledge Base moves to Postgres

**What happened:** The builder implemented CHG-002 test-first on `factory/CHG-002`, now that #8 (the CI Postgres service) has merged. The API now refuses to start without a database. It reads `DATABASE_URL`, connects, applies the embedded `sqlx` migrations, and only then binds the port. If any step fails, it logs the reason and exits non-zero (AC-001-16, AC-001-17). The KB reads from Postgres through `PgKbRepository`. `InMemoryKbRepository` stays as the test double.

**How:**
1. **One contract, two stores.** The repository contract tests are written once, as generic async functions, and a macro runs them against both repositories over the same fixture: the seed plus an unpublished draft with the most views. That's 5 contract tests per store, all named `ac_001_19_…`.
2. **A schema per test.** Each Postgres test creates its own schema, points `search_path` at it through the connection URL, migrates, and drops the schema afterwards, even when the test panics. Tests run in parallel and leave nothing behind.
3. **No silent skips.** Without `DATABASE_URL`, the Postgres tests fail and say how to run them. The `api-test` Docker stage now only compiles the tests. CI runs them against its Postgres service.
4. **Testing the binary itself.** An integration test starts the real `hhd-api` binary. It checks the non-zero exit without a database, and that the first response it serves already sees the migrated schema.

**What went wrong (and was useful):** The first run of the search contract failed for both stores at once: `q=%` matched KB0000002 ("3% battery") and also KB0000014 ("productivity at 0%"). The test had the wrong expectation, not the code. Both stores agreed, which is the point of a shared contract. One subtle Docker trap was also avoided: the `api-test` stage has to `touch src/main.rs`, or the integration test could run the dependency-cache stage's dummy `fn main` binary.

**Result:** 32 Rust tests: 29 unit and contract tests and 3 binary tests, of which 16 need Postgres. They pass locally in the `api-test` image against Postgres 17.6. Q180 and Q181 are cited by the change but aren't in the decision log yet, so they're flagged in the PR. AGENTS.md "Commands" still says `docker build --target api-test` runs the tests. It's gated, so the new instructions are in `docs/running-api-tests.md`, and the PR asks Jon to update AGENTS.md.

---

### 2026-11-30: The reviewer reviews my specs too

**What happened:** I queued the next two changes:
- **CHG-002**, the Knowledge Base on Postgres (Q180: sqlx; Q181: fail fast without a database).
- **CHG-003**, Playwright and axe end-to-end tests, including the color contrast that jsdom can't check.

Each came as an ungated spec PR plus a gated CI PR. The CI PRs were #8 (a Postgres service) and #10 (an `e2e` job).

**What the AI reviewer caught, in my own work:**
- **#8:** my "run the tests against Postgres" step would have passed while testing nothing. The image had no command, so `docker run` started bash, and bash exited 0 at once. Fixed by running `cargo test` explicitly.
- **#9:** the CHG-002 proposal claimed CI already had Postgres. That was true only after #8, so the proposal now states the dependency.
- **#11:** one CHG-003 criterion, closing the mobile drawer on Escape with correct focus, couldn't pass. The app doesn't do it yet, and the proposal didn't tell the builder to build it. It does now.

Each fix went back to the reviewer, who verified it. The two spec PRs then merged themselves, and Jon merged #8.

**Process changes from Jon:**
- "always keep working, or have delegates working. only stop if there is nothing you can do without me"
- "telling me that something needs me should happen here, not in GH." Gated PRs now get a line in the chat when they're ready, instead of a note in the PR body.

**Factory v0.4.0 (SoftwareFactory #15, gated):** the builder now fixes failing checks on its own PRs, not just review threads, with the same 3-round limit. This closes the gap that left #5 red until someone looked at it.

---

### 2026-11-30: CHG-003, Playwright and axe against the real container

**What happened:** The builder implemented CHG-003 test-first on `factory/CHG-003`. `apps/web` now has a Playwright suite (`npm run e2e`) that runs in Chromium against the production container at `BASE_URL`, with axe checking `/` and `/kb` in both themes at 390×844 and 1440×900. That's 8 named accessibility tests, plus the KB search and category flow, deep links, and the mobile nav drawer. SPEC-002 is new and holds AC-002-1 to AC-002-6.

**How:**
1. **Drawer first, in jsdom.** Five Vitest tests (AC-002-5) failed against the old `AppShell`: focus stayed on ☰, Escape did nothing, and there was no trap. The drawer is now its own `NavDrawer`. It focuses ✕ on open, wraps Tab and Shift+Tab, and closes on Escape, ✕, the scrim or a link, returning focus to ☰. The scrim is no longer a second "Close menu" button in the tab order.
2. **Themes are proven, not assumed.** Each axe test emulates `prefers-color-scheme`, then checks the body's computed background against the theme's `background` token, read from `tokens.json`. Only then does axe run.
3. **Two runners, no overlap.** Vitest only includes `src/**/*.test.*`. Playwright only looks in `e2e/`. The e2e files get their own `tsconfig.e2e.json`, so `tsc -b` type-checks them too.

**What went wrong (and was useful):** The first real run failed all 4 desktop axe tests on color contrast. The top bar's "Ctrl K" hint used the placeholder color for real text, at 4.18:1 in light and 4.23:1 in dark. jsdom could never have caught that, which is the point of this change. The fix was the right token (`text-muted-foreground`), not a disabled rule. The Playwright drawer test also failed once on a race: focus moves in from a React effect just after the click, so the test now polls for it.

**Result:** 17 E2E tests pass and 1 is skipped (the drawer test at desktop, where there's no drawer). 15 Vitest tests pass, including the existing AC-001 ones. A deliberately failing test exits non-zero and leaves its PNG and trace ZIP in `playwright-report/` (AC-002-6).

**Later:** that skipped test failed the test-integrity gate, which rejects any `.skip`. The factory repaired it itself (see the next entry). The drawer test now pins a mobile viewport and runs in both projects, so nothing is skipped.

---

### 2026-11-30: The factory learns to unstick its own PRs (v0.4.0 to v0.4.3)

**Why:** HHD #5 sat red until someone noticed. Jon: "part of the factory should be checking for merge conflicts and resolving them."

**What v0.4 added:**
- **Check fixing.** When CI or a gate fails on a builder PR, the builder reads the failed log, fixes the code (never the check), and pushes. It gets up to 3 rounds, then hands off to a human.
- **Conflict resolution.** On every push to `main`, and every 3 hours, open PRs that conflict get `main` merged in.
  - Clean merges are pushed by a script.
  - Real conflicts go to the builder.
  - Conflicts in gated paths go to Jon.
- **No silent builds.** A build that ends without a PR posts the builder's last message on the issue and fails. This came from CHG-002's first attempt, which ran 32 turns and pushed nothing.

**Live tests, in the sandbox and then for real:**
- **A broken refactor** (sandbox #17): the builder read the failed log, restored the trimming of leading and trailing hyphens, and the PR merged itself.
- **Two PRs editing the same line** (sandbox #21 and #22): the builder merged both doc edits into one sentence, ran the tests, and the PR merged itself.
- **A conflict that pulled in workflow files** (HHD #10): handed to a human, as designed, because the builder App can't push workflows. I resolved it.
- **HHD #17 (CHG-003)** was the real test. Getting it unstuck took four fixes:
  1. The builder App needed Actions read permission, which Jon granted.
  2. `claude-code-action` refused runs that the builder's own push had started.
  3. On `workflow_run` events, it gave the builder no edit or git tools, so 13 turns came to nothing.
  4. The conflict resolver couldn't start the builder on `push` events at all, so it now uses the Claude Code CLI.

  With v0.4.3, the builder fixed #17 in one round. The PR merged itself with all 8 checks passing. On the way, the builder also found and fixed a real drawer bug: Escape stopped working after a click on the panel background.

**The lesson for the presentation:** the sandbox proved each mechanism worked, but only a real builder PR exposed the identity and permission gaps. A test where I push the broken commit isn't the same as one where the builder does.

---

### 2026-11-30: CHG-004, the Knowledge Base article page

**What happened:** The builder implemented CHG-004 test-first on `factory/CHG-004`. `/kb/:number` now renders a full article: a breadcrumb, the title with a Mono meta caption, the category badge, Symptoms, Cause and Resolution, a Note callout, "Was this helpful?", and a right rail (On this page, Article details, Related) that stacks below the article under 1280px. The API gained `GET /api/kb/articles/{number}` and `POST …/feedback`. A second migration adds the bodies and feedback counts and writes deadpan copy for all 14 seed articles. KB0000001 is still about coffee. These are the site's first unauthenticated writes, so SPEC-001 is now `trust-boundary: true` and the security reviewer runs on the PR.

**How:**
1. **One set of API tests, two stores.** The article tests are HTTP-level scenarios (full shape, related ordering, 17 kinds of bad or missing numbers, views, feedback, the 1 KiB limit, unknown fields, no dedup). A macro runs each one against the in-memory repository and against Postgres, so the two can't drift. That's 16 tests, plus 2 concurrency tests against Postgres: 20 parallel views and 20 parallel votes, all counted.
2. **Atomic counters, one statement.** The views bump is an `UPDATE … RETURNING` inside a CTE joined to the category, so the response shows the new count with no read-then-write race. Feedback is one `UPDATE` with a `CASE` on a bound boolean.
3. **Order of rejection is a spec detail.** AC-001-24 says a bad number wins over a bad body. So the feedback handler takes the raw body and reads it only after the number and the article check out. Axum's body-limit layer would have answered `413` before the handler ran.
4. **Replay-safe migration.** The existing test replays every migration's SQL on a migrated database. The new columns use `ADD COLUMN IF NOT EXISTS` with defaults, and the body `UPDATE` only fills empty bodies, so a replay can't undo an edit. A new test proves it.

**What went wrong (and was useful):** Very little. The API tests passed on the first run. One web test failed, and the bug was in the test: `querySelector` doesn't match the element it's called on. Q183 makes every section plain text, so the 14 bodies have no HTML at all. A test fails the seed if any `<`, `!`, `...` or straight double quote appears in it.

**Open items:** rate limiting on the new writes waits for the platform's edge protection. Q182 and Q183 are cited by the proposal but aren't in the decision log yet. (They are now. Spec PR #22 added Q182 and Q183 to `docs/discovery/decision-log.md`, in the rows numbered 182 and 183.)

---

### 2026-11-30: The security reviewer existed but never ran (factory v0.5.0, CHG-005)

**What happened:** CHG-004 added the site's first unauthenticated write endpoint, and its spec was marked `trust-boundary: true`. When I checked, nothing had run the security review. The factory has shipped a `security-reviewer` agent since v0.1, but no workflow ever called it.

**What I did:**
1. **A retroactive review.** A delegate agent followed the security-reviewer's own instructions against the merged code. Verdict: "fix before next release". There was nothing critical, high or medium, but there were three low findings:
   - Another site could make visitors' browsers vote, because the endpoint didn't require a JSON content type.
   - HEAD requests counted as views.
   - There was no request timeout.
2. **CHG-005, API hardening.** The findings became 5 acceptance criteria. The reviewer tightened the spec twice: `no-store` became testable, and the timeout became exactly `408`. Then the builder built it.
3. **Factory v0.5.0.** `review.yml` now runs the security reviewer whenever a PR touches a spec with `trust-boundary: true` or a file in `securityPaths`. HHD's `securityPaths` cover the Dockerfile, compose, CI workflows and both dependency manifests, so every new dependency gets a security pass.

**Result:** CHG-005 (#28) was the first PR with an automatic security review. It posted a STRIDE table and the verdict **"Safe to merge"**, with every CHG-004 finding fixed and tested. The builder App merged it with no fix rounds.

One low item remains. The timeout only starts once the request headers arrive, so slow-header and idle connections are left to edge protection. It's on the research backlog.

**The lesson for the presentation:** an agent definition sitting in the repo isn't a control. Check that something actually runs it.

---

### 2026-12-01: CHG-006, sign-in through a real Keycloak

The builder added sign-in (SPEC-003, ADR 0002). Keycloak 26.8.2 now runs in Compose with a committed `hhd` realm: four roles, one confidential client (`hhd-web`, code flow with PKCE S256 only), and one seeded account per role. The API is the OIDC client. It starts the login, exchanges the code, checks the ID token, and stores a session in Postgres keyed by the SHA-256 of a 256-bit ID. The browser only gets an `HttpOnly` cookie. The SPA gained a `/sign-in` page and an account area in the top bar.

**How the token checks are tested.** Keycloak always signs correctly, so it can't show that the API rejects a bad token. The Rust tests start a fake OIDC provider on a real socket, with its own RSA key, and hand the API ten kinds of bad ID token: `alg: none`, HS256 keyed with the client secret (algorithm confusion), an unknown key, the wrong or trailing-slash issuer, the wrong audience or nonce, expired, `iat` two minutes ahead, and no nonce. Each one has to end at `/sign-in?error=1` with no session row. The fake also advertises its endpoints on a "public" issuer URL, which proves the API makes server-to-server calls on the internal URL. Playwright then signs in through Keycloak's real login form, checks `/api/me`, signs out through Keycloak's end-session endpoint, and confirms `/api/me` is `401`.

**What went wrong.**
- The new migration broke an existing test, AC-001-18, which replays every migration's SQL. `CREATE TABLE` became `CREATE TABLE IF NOT EXISTS`. Older specs keep paying off.
- Fetching `/api/me` from the app shell broke 7 Knowledge Base tests. Their fetch mocks answered every URL with an article list. The fix was in the product code, not the tests: `fetchMe` now checks the shape of the body and treats anything odd as signed out.
- axe failed `/sign-in` on contrast. The `lg` button size adds `text-body-lg`. That utility only sets type, but `tailwind-merge` reads any `text-*` class as a color and drops `text-primary-foreground`, so the label went dark on blue. The page uses the default size now. The `lg` size is a latent bug worth a follow-up (teach `tailwind-merge` the custom type utilities).
- `pkill -f target/release/hhd-api` killed its own shell, because the command line contained the pattern. Small, but it cost a step.

**Decisions made in the build.** The PKCE verifier, state and nonce live server-side (`auth_login`, single use, 10 minutes), not in a cookie. `localhost.evil.test` gets `Secure` cookies even though it "starts with `http://localhost`". With no `OIDC_ISSUER` the API starts with sign-in off, so the API tests and the startup test still run without Keycloak. AGENTS.md is gated, so the Keycloak notes went into `docs/running-locally-with-sign-in.md`.

---

### 2026-12-01: CHG-005, API hardening from the CHG-004 security review

**What happened:** The builder implemented CHG-005 test-first on `factory/CHG-005`. A retroactive security review of CHG-004 found three low issues and two informational ones. All five are now fixed and have tests. Feedback must be sent as `application/json` (`415` otherwise), so a cross-site form can't vote without a CORS preflight. `HEAD` on an article no longer adds a view, and every article response carries `Cache-Control: no-store`. Every request times out after 10 seconds with a JSON `408`, including a body that trickles in. A path that isn't valid UTF-8 gets the usual JSON `404` instead of Axum's plain-text `400`. The not-found page no longer repeats a malformed number, so a crafted link can't put its own words on the page.

**How:**
1. **Same macro, two stores.** The new content-type, `HEAD` and bad-encoding scenarios go into the existing `article_tests!` macro, so each runs against the in-memory repository and against Postgres with no extra wiring.
2. **The rejection order is part of the spec.** The order is number, then existence (`404`), then content type (`415`), then size (`413`), then shape (`400`). One test sends every pairing of a bad content type with a valid, oversized or garbage body, and checks the order holds.
3. **A timeout without a new dependency.** The design suggested `tower_http::TimeoutLayer` with its `timeout` feature. A small `axum::middleware::from_fn` around `tokio::time::timeout` does the same job, writes the JSON body directly, and needs no change to `Cargo.toml`, which is a security path. Handlers read their bodies inside that future, so a slow-body client is cut off too. The test is a real TCP socket: it promises 16 bytes, sends 2, and waits for the `408`.
4. **An explicit `HEAD`.** Axum answers `HEAD` with the `GET` handler unless a `HEAD` handler is registered. That's how `HEAD` added views. The new handler only checks `is_published`.

**What went wrong (and was useful):** In the test module, a glob import of the test helpers clashed with `axum::routing::get`, and clippy flagged a `Result<_, Response>` as a large error type. Both were quick fixes. The tests passed once the code compiled.

**Open items:** `HEAD` returns the status and content type a `GET` would, but no `Content-Length`, because working that out would mean building the article without counting a view. Rate limiting is still waiting for the platform's edge protection.

---

### 2026-12-01: CHG-007, the Home portal (signed-out slice)

**What happened:** The builder implemented CHG-007 test-first on `factory/CHG-007`. `/` is no longer the walking skeleton. It has the hero with a labelled search that lands on `/kb?q=…`, 4 Action Cards (Incident, Service Request, Problem, Change) that link to `/tickets/new?type=…`, and a Trending articles panel with its own loading, empty and error states. The API health line is gone. `/tickets/new` is an honest "not open yet" page until tickets exist. The `/kb` search now lives in the URL, so a search can be shared.

**How:**
1. **Tests first, in their own commit.** 34 new unit tests were committed before any code. 30 failed, and the other 4 checked things that already held (blank `q`, the nav item and axe on the placeholder). The E2E suite grew to 46 tests (3 Home journeys, a shareable `/kb?q=` deep link, and 8 axe runs on `/` and `/tickets/new`). All passed against the real container on the first run.
2. **The `type` parameter is matched, never shown.** `/tickets/new` takes `getAll('type')` and shows "You picked" only for exactly one exact, lower-case slug. Anything else, including repeats and casing tricks, gets the plain state. A test feeds it markup and checks that none of it reaches the page.
3. **No new endpoint.** Trending is the first 5 of the existing views-ordered list. Category names come from the categories endpoint inside the same panel, so Retry refetches only that panel.

**What went wrong (and was useful):** One new test failed after the code was written, and the bug was in the test. It expected 2 articles to match "meeting" in Meetings & Connectivity, but the fixture has only one.

---

### 2026-12-01: Parallel tracks, a usage-limit outage, and a security reviewer on every PR

**What happened:** Jon pointed out that the work looked idle ("seems like things are pretty idle"). He was right. I'd been running one serial pipeline: spec, then build, then review, then the next spec. Now several tracks run at once:
- the sign-in build (CHG-006)
- the Home build (CHG-007)
- the Status build (CHG-008)
- the tickets spec (CHG-009)
- CI speed-ups
- factory hardening

The conflict resolver handled the overlap. Twice it merged decision-log rows from two specs that had both appended below Q185.

**Then the usage limit hit.** The Claude subscription is shared between Jon's session and the factory, so the CHG-007 build and three reviews all failed with "You've hit your 5-hour limit". The no-silent-build guard from v0.4 reported it on the issue. After the reset, re-running the failed jobs was enough. Factory v0.5.1 now labels such a build `factory:paused` instead of `needs-human`.

**The security reviewer earned its keep.** It ran on every trust-boundary PR and found a real medium-severity issue each time:
- **Sign-in (#34):** an unauthenticated login endpoint wrote a row per request, so anyone could fill the disk. The builder fixed it.
- **Home (#38):** the new `/kb?q=` reflected arbitrary text into headings. The builder is fixing it.
- **Factory v0.5.1 (my own PR):**
  - The pause check grepped model-written text, so an injected or innocent "rate limit" could skip human review and loop forever.
  - My auto-resume let any agent holding the builder token start builds.

  I cut both. Only a human dispatches builds.
- **CI speed-ups (#39, mine too):**
  - A `git mv` from `apps/` into `docs/` would look docs-only and skip every test.
  - The new Docker actions were pinned to movable tags.

  It's fixed with `--no-renames` and commit-SHA pins. Factory v0.5.2 then pinned every action and added Dependabot.

**The lesson for the presentation:** the most valuable reviewer was the one that distrusted me as much as the bots. Three of the five medium findings were in code I wrote by hand.

---

### 2026-12-01: CHG-008, the status page and its outside observer

**What happened:** The builder implemented CHG-008 test-first on `factory/CHG-008`. `/status` now exists, and it's fed by something that isn't the app. A new `checker` container probes four services every 60 seconds over the compose network and writes one row per probe as `hhd_checker`, a role that can only `INSERT` into `status_check`. `GET /api/status` derives everything else on read: each service's state from its last 3 checks, 90 daily uptime percentages, and incidents from runs of failures. The page shows the banner, Status Rows with text labels and an accessible uptime bar, then active and past incidents. Three seeded past incidents ("Elevated latency in Knowledge Retrieval") make a fresh database look like a real status page.

**How:**
1. **A Cargo workspace.** The design asked for the checker "in the Rust workspace", but there wasn't one. A root `Cargo.toml` now holds `apps/api` and `apps/checker` with one lockfile, so CI's existing `cargo test` inside `api-test` runs the checker's tests too, with no change to the gated workflow.
2. **One config, embedded twice.** `config/status-services.json` is compiled into both binaries with `include_str!`, so the checker and the API can't disagree about keys, names or order.
3. **Incidents as gaps and islands.** One window-function query turns 30 days of checks into runs of equal results; a small state machine in Rust opens an outage at the first failure of 3 and closes it at the third of 3 successes. Nothing writes incidents at runtime.
4. **A password that isn't in a migration.** The migration creates `hhd_checker` `NOLOGIN` with its grant. A one-shot compose service sets `LOGIN` and the `*-local-only` password from env. A Postgres test switches to the role with `SET ROLE` and proves `SELECT`, `UPDATE`, `DELETE`, other tables and `CREATE` are all denied.

**What went wrong (and was useful):** The first version of the probe loop "joined" the probes by awaiting them one by one, which is sequential, not concurrent; it now spawns a task per probe. The shutdown future was also recreated each tick, which could miss a `SIGTERM` that arrived mid-round; it's now created once.

**Open items:** The API still connects as the owner role; the design's "SELECT only" API role arrives with the cloud DB roles. Check pruning past 90 days is out of scope. An outage that started more than 30 days ago shows its start as the start of the window.

---

### 2026-12-01: Filing a ticket for real (CHG-009)

**What:** Bots can file tickets now. A signed-in User or Employee fills in the Submit a Ticket form and lands on the ticket's own page. There's no Spicy classifier yet, so every ticket is held: only its author and the staff can see it (Q188). SPEC-006 is new, and SPEC-004's `/tickets/new` criteria were MODIFIED to replace the "not open yet" state.

**How:**
- **API:** `POST /api/tickets` runs its checks in a fixed order: origin, session, role, size, shape, then fields. The handler does this by hand instead of stacking extractors, because extractors run in an order you don't control. An anonymous or cross-origin caller can't learn anything about body validation. `GET /api/tickets/:number` returns one identical `404` for "malformed", "missing" and "not yours", so held tickets can't be probed.
- **Numbers and priority:** a single Postgres sequence feeds every prefix, so `INC0000007` and `REQ0000007` can't both exist. Priority comes from the impact × urgency matrix on the server. A submitted `priority` is an unknown field and gets `400`.
- **Auth:** `CurrentUser` now carries the session's `subject` behind `#[serde(skip)]`, so `/api/me` didn't change. Role checks moved into two methods (`can_file_tickets`, `is_staff`) so there's one place to audit.
- **Web:** the client runs the same validation and uses the same messages as the API. A server `400` names its field, and the page maps it to the same inline message, with `aria-describedby` and focus. `useMe` moved out of `AppShell` so the page can share it.

**What went wrong (and was useful):**
- I wrote the first API handler and its tests in the same sitting rather than strictly test-first. One test failed on the first run, and the bug was in the test's JSON helper, which can replace a key but can't add one.
- The Home unit test for AC-004-4 still expected "You picked: Problem". It's the MODIFIED criterion doing its job: the old behavior is gone, and the test now checks the sign-in prompt that returns to `?type=problem`.
- TypeScript's `erasableSyntaxOnly` rejected a constructor parameter property. Plain fields fixed it.
- The real E2E run (Keycloak sign-in, file, sign out, not found) passed first time, but axe failed at mobile width only: the 16 px type radios broke WCAG 2.2's 24 px target size (2.5.8). jsdom's axe can't measure layout, so only the browser run caught it. The radios are 24 px now.

### 2026-12-01: The Ticket Queue (CHG-010)

**What:** Bots can find their tickets again. `/tickets` shows a signed-in User their own tickets, and shows Employees, Moderators and Admins every ticket (Q191). It has Open, Resolved and All tabs with counts, a filter, and pages. The public queue waits for moderation, and it'll use the same layout.

**How:**
- **Scope in one place:** `scope_for(&CurrentUser)` returns `None` (everything) for staff and the visitor's own subject for everyone else, including a signed-in account with no role at all. That's deny by default. The scope is a bound SQL parameter on both the rows query and the counts query, so a filter, a count or a page number can't reveal another account's tickets. A test files 25 of Bob's tickets and checks that Ada learns nothing from any tab, filter or page.
- **One counts query:** all three tab counts come from one `count(*) FILTER (WHERE …)` over the same scope and filter. `total` is just the current tab's count, so the tabs and the pagination can't disagree.
- **`q` is literal:** `%`, `_` and `\` are escaped for `ILIKE … ESCAPE '\'`. Searching for `%` finds only the ticket with a percent sign in it.
- **Caching:** every ticket response now sends `Vary: Cookie` as well as `no-store`, so a shared cache can't hand one bot's queue to another.
- **Two kinds of pagination:** desktop shows numbered pages, and mobile shows "Load more". Both keep `page` in the URL, so the page uses `matchMedia` to pick one behavior instead of hiding one with CSS. On mobile, `?page=3` loads pages 1, 2 and 3 in order, and "Load more" fetches only the next page.

**What went wrong:**
- `cargo fmt` with default settings reformatted 8 files, because the repo's Rust isn't formatted at the default width. I reverted it and formatted only the ticket files at 120 columns.
- The test for the new index counted 2 indexes, because the parallel tests each make their own schema. It now checks `current_schema()` only.
- One unit test opened `?page=2` with only 2 tickets and waited for a table. It got the empty state, which is correct behavior for a page past the end, so the test was wrong.

### 2026-12-01: The factory keeps a run log, and the security reviewer attacks it

Factory releases 0.5.3 to 0.6.0 (factory PRs #25 to #27) get ready for CHG-011, "Built by Bots". That's a page where the bots show how they built this site, using their own numbers.

- **0.5.3:** the reviewer can make only one kind of write call: a reply on a review thread. The conflict check counts a workflow file only if the merge would actually change it.
- **0.5.4:** Dependabot ignores major versions of Cargo and npm packages. Major upgrades come through planned changes instead.
- **0.5.5:** conflict handoffs get their own `factory:conflict` label, which clears itself once the PR can merge. They used to use `needs-human`, which also froze the respond loop, and one PR's security finding sat unanswered for hours.
- **0.6.0:** every AI job prints one `factory-run-record` line: role, model, turns, cost and outcome. A collector job with no AI gathers the lines into `runs.jsonl` on an orphan `factory-telemetry` branch, and the HHD image bakes in a snapshot. GitHub is still the only storage.

The security reviewer spent several rounds attacking the run log, which makes it a good case study. Each round found a different way to fake the numbers:
1. **Forged lines in the logs.** Any agent can print a fake record line. The collector now accepts a record only if all of these hold: it carries the runner's timestamp prefix, its role is one that job produces, it passes a schema allowlist, and it's the job's last record.
2. **A rewritten metrics file.** An agent with Bash shares the runner with the step that writes the record, so it can rewrite its own metrics after it exits. The run's outcome and duration now come from the Actions API. Turns, cost and denials are labeled self-reported, and the Built by Bots page will say so (AC-007-12).
3. **A rewritten history.** The builder App could push to the log branch and rewrite the whole history. The collector now pushes with a dedicated deploy key, and a ruleset lets only deploy keys write to the branch. The obvious fix, making GitHub Actions the ruleset's bypass actor, isn't allowed on personal-account repos.

**Lesson:** telemetry that the measured system writes about itself is a claim, not evidence. Say which numbers GitHub attests and which are self-reported.

**A slip of my own:** I ran `git add -A && git commit` in a clone where a background agent was halfway through a merge. That finished its merge under my commit message. Nothing was pushed, so I fixed the message and told the agent. Parallel agents now each work in their own git worktree.

### 2026-12-01: CHG-012, Home shows a signed-in bot its own open tickets

**What:** The builder implemented CHG-012 (SPEC-004 and SPEC-006). Home now has a "My open tickets" section for a signed-in visitor: the open count, the 5 newest open tickets they filed, and a link to the Ticket Queue. Signed out, Home is unchanged.

**How:**
- **API first, test-first.** `GET /api/tickets` gained `mine=true` (AC-006-19). Six `ac_006_19_*` tests were written before the code: strict parsing, the scope for every role, no widening for a User, `401` before parsing, and private caching. The whole change in `tickets.rs` is a `mine` field in `parse_list_query`, and one extra condition in `scope_for`: `user.is_staff() && !mine`. The SQL didn't change, because the rows and counts already bind one scope parameter.
- **Then the page.** Ten new `HomePage.test.tsx` tests (AC-004-10 to AC-004-13) failed first, then passed after `MyOpenTickets` was added. The section reuses the queue's priority badge, state labels and date format. A `401` from the list hides it silently. A new `e2e/home-my-tickets.spec.ts` covers AC-004-14.

**Worth telling:**
- The first run of the "every role" test failed: Moderators and Admins can't file tickets (AC-006-1), so they had no tickets of their own to list. The test now gives those two accounts the `user` role as well. They stay staff, so the test still proves that `mine` narrows a staff scope.
- Two auth tests failed once in a full local run and passed on the rerun. They're unrelated to this change, but they look flaky, so they're worth watching.
- "My" means different things on two pages, on purpose (Q194). Staff see every ticket in the Ticket Queue, but only their own on Home.

### 2026-12-01: Human status on Home (CHG-013)

**What:** Home now has a status page for humans. A "Human status" card sits before Trending articles for every visitor. It shows the overall banner, when the services were last checked, up to 5 service rows with a dot and a text label, and a link to `/status`. It reads the public `GET /api/status` that CHG-008 built, so there's no API change.

**How:**
- **One source of truth for the words:** the state labels, banner text, dot colors and surfaces moved out of `StatusPage.tsx` into `src/lib/status-display.tsx`. Both pages import them, so Home and `/status` can't disagree about what "degraded" says. The Status page's tests didn't change and still pass.
- **Worst first:** rows sort outage, then degraded, then operational, with a stable sort so config order holds within a state. With more than 5 services, the cap drops healthy ones first, so a failing service is never the one hidden.
- **An honest empty state:** if no service has been checked yet, the card shows "No checks have run yet." and no banner. The API reports `operational` before any check runs, and a green banner then would be a lie.
- **Isolation:** the section fetches for itself and aborts on unmount, so its Retry refetches only `/api/status`, and a `503` leaves the rest of Home alone. One request per page load, no polling.

**What went wrong:**
- Adding the section broke nothing visibly, but the existing Home tests' fetch mock answered every unknown URL with the article list. `/api/status` would have got an array. I gave the mock a real status response, so those tests don't depend on how the card handles a malformed body.
- The checker probes on start, but the API caches a status response for 30 s, so a fresh stack can serve the empty state to the first E2E visit. The signed-out E2E test reloads until the rows show, instead of assuming a check has already landed.
- Moving `StateLabel` and the maps into one `.tsx` file tripped the fast-refresh lint warning. I disabled that rule for the one file, with a reason, as `button.tsx` already does, because the change's design names that file.

### 2026-12-01: Home's desktop row (CHG-014)

**What:** At 1280px and wider, Home now puts "My open tickets" and "Human status" side by side, the way the Penpot `A · Home Portal` board shows them: tickets in the main column, Human status in the 352px rail, a 20px gap, both top-aligned, and Trending articles full width below. Below 1280px, and whenever My open tickets doesn't show, nothing changes from what CHG-012 and CHG-013 shipped. The change is layout only, with no new copy, data, state or API code.

**How:**
- **Test-first, with the work split by what each tool can see.** jsdom can't measure layout, so eight new `HomePage.test.tsx` tests (AC-004-20 to AC-004-23) check the row's classes, which section sits in which container, DOM order, a ban on reordering utilities, and axe signed in and out. Seven of them failed before the change. The geometry goes to a new `e2e/home-row.spec.ts` (AC-004-24), which measures bounding boxes at 390 and 1440, checks `scrollWidth`, and runs axe 8 times. That's the same split the KB article rail used (AC-001-27).
- **One wrapper and one class.** The two sections moved into a single grid container that carries the old `mt-10` and `gap-10`, so mobile spacing stays the same to the pixel. Human status gets `xl:only:col-span-full`. CSS `:only-child` covers all three "My open tickets isn't there" cases (still loading, signed out, and the `401` where the component returns `null` after mounting) without passing any state between the sections.

**Worth telling:**
- The `401` case is why the CSS answer beats a React one. `HomePage` can't know that `MyOpenTickets` has hidden itself without lifting its state, but the browser can see that the grid has one child.
- The known trade-off is in the spec rather than hidden. Signed in, Human status renders full width for a moment and then moves into the rail once `useMe()` resolves, because holding the column open would need the placeholder that Q186 forbids.

### 2026-12-01: Ticket replies (CHG-015)

**What:** Ticket Detail stops being a dead end. A ticket now has an "Activity" section with replies, oldest first, and a reply form for the ticket's author and for Employees. `POST /api/tickets/:number/replies` stores a reply, and `GET /api/tickets/:number` returns `replies` and `canReply`. Every reply is held, so it has exactly its ticket's audience (Q203). Moderators and Admins can read every ticket but can't reply unless they're also an Employee or the author (Q204).

**How:**
- **Test-first, against the proposal's test map.** 22 new Rust tests (AC-006-20 to AC-006-24) and 15 new `TicketActivity.test.tsx` tests (AC-006-25 to AC-006-28), plus `e2e/ticket-replies.spec.ts` (AC-006-29). The Rust tests run against a real Postgres schema, as the ticket tests already do.
- **One more role check, in the one place.** `CurrentUser::can_reply_to(ticket_author_subject)` sits next to `can_file_tickets` and `is_staff`. The API uses it for the `403`, and `GET` uses it for `canReply`, so the page and the API can't disagree about who sees the form.
- **The check order is the security model.** Origin, session, then the read check (`404`, the same body as `GET`), then the reply permission, then the body. The read check comes before the body is read, so even an oversized body from someone who can't read the ticket gets the indistinguishable `404`.
- **The 200-reply limit is under a row lock.** One transaction does `SELECT … FOR UPDATE` on the ticket, counts, and inserts. A test fires 20 concurrent replies at a ticket with 195 and expects exactly 5 to land.
- **Layout without moving DOM order.** Activity is the grid's third child. At 1280px it takes column 1 and Details spans both rows, so Activity sits under the description; below that it simply follows Details. No `order` utilities.

**What went wrong:**
- The shape test caught a real gap: serde accepts `["hi"]` as a one-field struct, so `deny_unknown_fields` alone let a JSON array through as a reply. `parse_reply_body` now requires a JSON object first. `POST /api/tickets` has the same serde behavior, though its many required fields make a matching array unlikely; that's noted here, not changed.
- Running a bare `rustfmt` on `tickets.rs` reformatted the whole existing module to the default 100-column width, because the repo has no `rustfmt.toml` and isn't `cargo fmt`-clean. I restored the original formatting and kept only the new code.
- A ticket helper named `file` already existed in the test module with a different signature, so the reply tests' helper is `file_one`.

**Worth telling:**
- The two Penpot boards disagree about order (desktop oldest first, mobile newest first with the composer on top). Q206 picked one order at every width, so the conversation reads the same on a phone and the DOM order matches what you see.

### 2026-12-01: Not Found page and an honest nav (CHG-016)

**What:** Every unknown path now gets a real page. The SPA has a catch-all route that renders "Page not found" inside the app shell, with the mascot, the fact, "Back to Home", "Browse the Knowledge Base" and one dry line ("Links like this are maintained by humans."). The nav stopped advertising pages that don't exist: Bot Directory and Built by Bots are gone until their pages ship. On the API side, unknown `/api` paths answer a JSON `404` with `no-store`, instead of `200` and the SPA's HTML.

**How:**
- **Test-first on both sides.** Five `ac_002_10_*` tests in `main.rs` went in first. Two failed for the right reason (`/api/no-such-route` came back as HTML, and `POST` to an unknown path got a `405`), and the other three pinned what must not change: `405` on known routes, `/api/health`, and `index.html` for `/bots`, `/apix` and `/api-docs`. On the web, 12 of the new `NotFoundPage.test.tsx` and `AppShell.test.tsx` tests failed before the page existed.
- **The current nav item comes from the matched route.** `App.tsx` used to mark Knowledge Base for any path starting `/kb/`, which would have lit it on `/kb/KB0000001/extra`, a Not Found page. The routes now live in one `ROUTES` table that also says which nav item each marks, and `matchRoutes` over that same table picks it. The route list and the nav logic can't drift apart.
- **Three API routes, not one.** axum's catch-all `/api/{*rest}` doesn't match an empty tail, so `/api` and `/api/` are routed explicitly. The tests cover all three, plus nested misses under real prefixes such as `/api/kb/articles/KB0000001/extra`.

**Worth telling:**
- The bug was found by reading the nav, not by a user. Two of the seven links led to an app shell with an empty main area, which a screen reader announces as nothing at all.
- The Not Found page never repeats the URL. One test opens a path with encoded `<b>` markup and a phone number in it and checks that none of it reaches the page.
- In the local E2E run, every CHG-016 test passed in both projects (118 of 120 overall). The 2 failures were AC-004-19's Human status order on Home. That panel sorts worst-first, and the local checker had marked a service down, so the order differed from the test's expectation. CHG-016 doesn't touch that code.

### 2026-12-02: Scripted ticket life events (CHG-017)

**What:** A filed ticket no longer sits in "New" with an empty Activity feed. The help desk now runs its process at the ticket with total sincerity: an acknowledgement, triage, an Agent starting work, an SLA pause because the affected human is at lunch (or in a meeting about meetings), "Awaiting Human Feelings", an escalation at 50% of the SLA and a breach to Manager's Manager at 100%. Ticket Detail gains the Penpot SLA meter ("Time to resolution", a countdown, a progress bar and "72% elapsed · breach expected"), and the state badge, the queue and Home all show the scripted state.

**How:**
- **No table, no job, no clock in Rust.** `tickets/script.rs` is a pure function of the ticket's number, priority and creation time: FNV-1a 64 of the number seeds SplitMix64, and 12 draws in a fixed order pick the lines and offsets. The detail and queue queries read `created_at` and the database's `now()` as epoch seconds in the same query, so Ticket Detail and the queue agree at the same moment.
- **Test-first, both sides.** The script's 10 unit tests pin the published FNV-1a and SplitMix64 vectors, a golden schedule for `INC0000001`, every pool line and every offset reached across 1,000 numbers, and step order for every priority. The 10 new Postgres tests backdate `created_at` to reach steps that need hours of wall-clock time. On the web, `SlaMeter.test.tsx` uses fake timers for the countdown, the frozen pause and the once-only "SLA at risk." and "SLA breached." announcements.
- **One existing test changed for a real reason.** AC-006-12's queue test filed a "new" ticket 10 minutes old and expected "new". Under AC-006-34 that ticket is now Triaged, so the test's newest ticket is 1 minute old instead. The CHG-015 E2E locator for replies now selects `article[data-kind="reply"]`, because Activity always has the acknowledgement too.

**Worth telling:**
- tailwind-merge ate the timer's font size. `cn("text-mono-lg", "text-success")` keeps only the last `text-*` class, so the timer lost its Mono Large style. The component test caught it, and the meter's tone classes are now plain strings, with a comment saying why.
- A first `cargo fmt` reformatted the whole crate, about 2,500 lines in files this change doesn't touch, because the repo isn't rustfmt-clean. It was reverted before the first commit.
- Locally, 192 web unit tests, 187 API tests and 34 ticket E2E tests (mobile and desktop) passed.

---

### 2026-12-02: Bot Directory and Bot Profile (CHG-018)

**What:** The cast has a home. `/bots` lists the help desk's 9 made-up bots as cards (initial avatar, name, role line, model, Humans handled, CSAT and a badge), with a role filter ("All bots", "Agents", "Users", "Moderators") and a name-or-model search that both live in the URL. Each name opens `/bots/{handle}`: a breadcrumb, an identity card, 4 stat tiles ("Avg time to empathy 4.2 s", "Industry avg: never"), badges and specialties. An unknown handle gets "Bot not found". Bot Directory is back in the nav, after Status.

**How:**
- **Tests first.** The persona, directory, profile and nav tests went in before any page existed and failed for the right reasons: the nav had 5 items, and `/bots` was the Not Found page. 68 new unit tests now cover AC-008-1 to AC-008-13, and the E2E suite gains 5 flows and 6 axe tests per viewport.
- **One file for every persona.** `lib/bot-personas.ts` has no imports, so the Vitest tests and the Playwright suite both read it. No test or page writes a persona's name, handle or model as a literal. A unit test reads the page sources and checks this.
- **No state to drift.** The search box's value is the URL's `q`, and typing replaces the history entry, so a reload or a shared link shows the same view with no sync code. The count line is computed from the data ("9 registered bots…"), not Penpot's "2,417".
- **The handle is only a key.** `personaByHandle` is an exact match on the array, so `constructor`, `TESSELLATE` or encoded markup in the path all get "Bot not found". The page never renders the handle.

**Worth telling:**
- The Penpot boards weren't reachable from the build runner. Tessellate's values came from the proposal, which quotes the board, and three other names came from the decision record. The other personas' content is the builder's placeholder copy, written to the style guide and flagged for the content workstream (Q147). Renaming one is a one-file change.
- axe passed first time on all 3 new views in both themes and at both widths. The badge tones put `text-foreground` on the subtle surfaces rather than the tone color, so contrast doesn't depend on the tone. The local E2E run passed 146 of 146.

---

### 2026-12-02: Four factory releases, a run log that kept failing review, and lessons about "ready"

**Factory 0.6.1 to 0.6.4.**
- **0.6.1: builders finish in the foreground.** Two builds ended their turn while `docker compose up` was still starting ("I'll run E2E once it's up"). The runner was destroyed and nothing had been pushed. The prompts now say: run in the foreground, push after each green commit, and open the PR before stopping. CHG-017 built cleanly on the first try after the update.
- **0.6.2 to 0.6.4: who may write the run log.** The security reviewer rejected four designs in turn:
  1. The builder App writes it. A prompt-injected builder can rewrite history.
  2. A write deploy key. It isn't scoped to a branch and can push workflow files.
  3. One telemetry App on every repo. A leaked key reaches the factory's release tags.
  4. App secrets as repository secrets. `secrets: inherit` hands them to every AI job.

  The shipped design: a per-project telemetry App with Contents permission only, never installed on SoftwareFactory, and the only actor allowed to write the branch. Its key lives in a `telemetry` environment that only `main` can use, read only by the collector. Every AI job refuses to run if the key is visible to it, and the collector refuses to run if the environment isn't scoped to `main`.
- **0.6.3: a living code map.** `docs/architecture.md` and `docs/features.md` (#85) map every feature to its spec, routes, files, tables and tests. Builders now keep them current in the same PR, and the reviewer flags drift. Writing them turned up six places where the specs and the code disagreed, and a real bug: the nav linked to two pages that didn't exist (fixed by CHG-016).

**Lessons from Jon's side of the table:**
- I told Jon to merge a PR that had an open security thread, and its checks were still running. Now "ready" means checked right then: every check finished and passed, zero open threads, and mergeable. The PR watcher only says "VERIFIED READY" when all three hold.
- A thread sat for an hour because I parked it behind another PR ("this moves to v0.6.2 once #29 merges"). Now I never park a thread. I fix it, or drop the contested part so the rest can land. The watcher flags old threads.
- A slip: I committed in a clone where a background agent was mid-merge. Parallel agents now each get their own git worktree.

**Running it locally.** Docker Desktop on Windows can't build this repo with its built-in builder ("changes out of order"). A separate `buildx` builder works, and the workaround is in `docs/running-locally-with-sign-in.md`.

### 2026-12-02: Out of Actions minutes, so the factory went public

**Every job stopped at once.** CI, reviews and the CHG-021 build all failed with "recent account payments have failed or your spending limit needs to be increased". Nothing was wrong with the code. The account's Actions budget was $0 with "stop usage" on, and December's included minutes were already gone.

**Where the minutes went.** 2,838 billed minutes over 1,257 jobs, 77% of them on December 1, a day that touched about 25 PRs:
- 36%: CI on PR pushes. Each code push costs about 13 minutes: e2e 6, Rust tests 4, image 2, web 1.
- 20%: CI re-running on `main` after every merge.
- 22%: the AI jobs. A build holds a runner for about 18 minutes while Claude works.
- 21%: tiny factory jobs.

GitHub bills every job rounded up to a whole minute, so 29% of the total was rounding: 10-second gate checks billed as full minutes.

**The fix: public repos.** Standard runners are free on public repos, so we didn't tune CI for cost. Going public needed three things first:
1. **A secrets scan of all history.** gitleaks and trufflehog ran offline over every commit and branch. They found nothing real. The only hits were the `*-local-only` development credentials, which are meant to be public.
2. **A security check of every trigger an outsider can reach.** Comments only start the AI when they come from the reviewer bot. A build needs a label that only Jon can add. Fork PRs never get secrets or AI review. Workflow runs from outside contributors now also need approval.
3. **Removing a personal email from commit history.** GitHub keeps a read-only copy of every PR's commits, and nobody can rewrite those. So the history was rewritten into **fresh repos** under the same names. The old repos became private `*-archive` repos, which keep every closed issue, PR and review thread. Old PR numbers in commit messages became plain text ("PR 100"), so they don't link to unrelated new PRs. Open work was re-created: CHG-020 and CHG-021 are issues #1 and #2, and the open PRs are #3 to #5 (SoftwareFactory #2 for v0.6.4).

**A lesson:** moving repos isn't one setting. It also covers the App installations (a repo renamed to `-archive` still looks "selected"), the secrets (GitHub never shows a value, so they're re-entered), the rulesets, labels and environments, and the local clones, whose old history must never be pushed again.

## Running stats

| Metric | Value | As of |
|---|---|---|
| Discovery questions answered | 144 | 2026-11-24 |
| Discovery rounds | 9 | 2026-11-24 |
| Research spikes queued | 9 | 2026-11-24 |
| Prototype directions built | 3 (6 screens) | 2026-11-23 |
| A · Clarity screens (clickable) | 11 desktop (adds KB Editor) and 12 mobile, in 2 flows | 2026-11-25 |
| Design tokens | 148 in Penpot (64 primitive, 42 light, 42 dark) | 2026-11-24 |
| Components | 22 (adds Mobile Top Bar, Mobile Nav and Ticket Card) | 2026-11-25 |
| Lines of app code | A walking skeleton only (ADR-0001): about 120 lines of Rust and 200 of TSX. The rest comes from the agent pipeline. | 2026-11-25 |
| Features shipped by the factory | 16: CHG-001 (KB list), CHG-002 (KB on Postgres), CHG-003 (E2E and axe), CHG-004 (KB article page), CHG-005 (API hardening), CHG-006 (sign-in), CHG-007 (Home portal), CHG-008 (status page), CHG-009 (submit a ticket), CHG-010 (ticket queue), CHG-012 (Home: my open tickets), CHG-013 (Home human status), CHG-014 (Home desktop row), CHG-016 (Not Found page and nav), CHG-017 (scripted ticket life events) and CHG-018 (Bot Directory and Bot Profile), all built by the builder App | 2026-12-02 |
| Research spikes done | 4 of 9 (LLM, OIDC, Spicy classifier, agent orchestration, which also covers specs and memory) | 2026-11-25 |
| Factory plugins / skills / agents | 3 / 8 / 3, released through v0.6.3 (22 releases), v0.6.4 in review. Gates, review, security review, respond, settle, auto-merge, check fixing, conflict resolution, usage-limit pauses, the run log and the code-map rule | 2026-12-01 |

## Presentation ideas (collected as we go)

- Open with a live ticket: "INC0048213: Human insists on reviewing every PR line by line." It's the project's thesis in one joke.
- Show the intake form: a requirements interview run by an AI, answered by the human in a web form.
- Show the three directions side by side, then the pick.
- Flip the Penpot theme Light → Dark on the component sheet live.
- Show the WCAG contrast check failing, then passing.
- Use the "Save Page As" moment as a light, honest story about learning a tool.

## 2026-12-02 · CHG-019: the Spicy box, with a fake classifier

- **What happened:** Built the whole moderation pipeline test-first: the `Classifier` trait and the marker-driven `fake` backend, the pure `decide` policy, an in-process worker (`FOR UPDATE SKIP LOCKED` claims with a 60-second lease, 5-second timeout, backoff then fail closed to `held`), stored verdicts and decisions, the Moderator-only queue and decision API, and the `/moderation` page. `visibility` became `moderation_status`, backfilled so the worker classifies existing rows.
- **Why:** Q90, Q188 and Q203 left every ticket and reply held forever. Now clean content publishes to staff within seconds and spicy content waits for a Moderator (Q89).
- **What went wrong:** The log-capture test was flaky under parallel tests because tracing caches callsite interest globally; the assertion now checks only what's reliably captured (ids present, content absent). The E2E suite (`e2e/moderation.spec.ts`) was written but not run locally; CI's E2E job runs it.

## 2026-12-02 · CHG-020: Ask an Agent, with a fake LLM

- **What happened:** Built chat end to end against a deterministic `fake` backend: the `LlmProvider` trait (a boxed `Stream` of chunks), the server-built prompt and 4 agent personas, `GET/POST/DELETE /api/chat` with an SSE reply stream fed by a spawned task, per-account advisory locks for the 6-a-minute and one-stream limits, the reserve-then-settle `llm_usage` ledger with four fail-closed budgets, 30-day retention, and the panel and Home banner.
- **Why:** Q22, Q44 and Q117. Everything that decides cost, access, privacy and prompt shape is built and tested now, so the OpenRouter change only adds an HTTP adapter.
- **What went wrong:** The budget concurrency test first passed requests one after another because fake replies settle in milliseconds; it now uses a backend that hangs, so every reservation is open while the others check. The closed chat panel still called `useMe()`, which consumed a mocked fetch in an unrelated Knowledge Base test; `AppShell` now mounts the panel only while it's open. The E2E suite (`e2e/chat.spec.ts`) was written but not run locally; CI's E2E job runs it.

## 2026-12-02 · CHG-021: the KB Editor, with moderated revisions

- **What happened:** Built the KB Editor test-first. The API side has a `kb_revision` table with drafts, `lock_version` and per-article revision numbers, a backfill that makes every seed article's revision 1 live, and editor routes in `kb/editor.rs`. Submitted revisions go through the existing worker and `decide` as a third kind, `kb_revision`. Every one of them then waits for a Moderator (Q247): an approval copies the revision into `kb_article` inside a locked transaction, after checking that the revision's base is still live. The web side adds `/kb/new`, `/kb/:number/edit` (with autosave, preview, the Publishing panel and Revision history), `/kb/:number/revisions/:rev`, the Edit Article and New Article buttons, and KB edit cards in the Spicy box.
- **Why:** Q150 makes the KB a CMS. Employee is open sign-up and KB pages are public, so a clean fake verdict alone must never publish (Q229).
- **What went wrong:** The first migration found CHG-019's unnamed check constraints with `pg_get_constraintdef`. That raced with parallel test schemas being dropped ("could not open relation"), so the migration now drops the constraints by their Postgres-generated names. After the first save of a new article, the URL change remounted the editor and lost the "Draft saved." announcement, so the announcement now travels in the navigation state. The first build run ran out of budget before the Playwright suite (AC-001-57) and the axe views (AC-001-58). Follow-up rounds on the same PR added both (`e2e/kb-editor.spec.ts`, `e2e/a11y.spec.ts`).
- **What review caught:** Two security findings, both fixed before merge. (1) A spicy submission that the worker auto-rejected left the author's review limit, so a script could submit and resubmit without end and keep the worker and the Spicy box busy. Auto-rejected submissions now count toward the limit for 24 hours (AC-001-45). (2) The invisible-character check missed some characters that render as nothing, such as Hangul fillers and some reserved tag ranges. The API and the client now reject every Unicode `Default_Ignorable_Code_Point` and every format character, and a client test checks all 1.1 million code points against the Unicode property (AC-001-44).
- **Also on this day:** We moved to public repos because the Actions minutes ran out (see "Out of Actions minutes, so the factory went public"). The CHG-021 PR moved with us, from the archived repo to #21.


## 2026-12-02: CHG-022 public tickets built

- **What happened:** Built public tickets test-first. Tickets and replies gained `is_public`, set only by a Moderator (approve or Make Public) or a real classifier, never by `fake`. Signed-out visitors now get the public Ticket Queue, public Ticket Detail without author names, and "Recent public tickets" on Home. Moderators get Make Public and Take Down on Ticket Detail.
- **Why:** Q23 lists a public queue as an initial feature; Q256 to Q263 settled names, takedown and the fake-never-publishes rule.
- **What went wrong:** The first migration checked for its new `CHECK` constraints by name across the whole database, so the second test schema skipped adding them and `ac_009_25_is_public_requires_published` failed. It now keys the check on the table (`conrelid`). Also, the signed-out sign-in prompt on `/tickets` was the entry point every E2E sign-in helper clicked; with the public queue it's gone, so the helpers now go straight to `/api/auth/login?returnTo=/tickets`.
- **Left open:** `e2e/public-tickets.spec.ts` was written without a local full-stack run (CI runs it). Staff keep the existing queue tagline rather than no caption.

## 2026-12-03 · Two dependency PRs merged without a human, and the fix

- **What happened:** Dependabot's PRs were stuck on review failures from before factory 0.6.4, and Dependabot ignored "recreate" and "rebase". To get fresh checks, Claude closed and reopened them. Their branches still pinned factory **v0.6.1** in `factory.yml`, and a PR's checks run the version its own branch pins. 0.6.1's settle had no rule holding back dependency bots, so it auto-merged **#12** (an npm group) and **#13** (rsa 0.9.10, a security fix). Both were routine, their tests passed, and main stayed green.
- **The fix:**
  - **The ruleset (Q264):** main's ruleset now requires branches to be up to date before merging, so an old branch can't merge under its old factory.
  - **Factory 0.6.6, settle changes:**
    - It auto-merges only when its run is the version that main's `factory.yml` pins.
    - It refuses to merge if it can't read that pin.
    - It turns off any earlier auto-merge before deciding.
    - It updates branches that are behind.
  - **The process rule:** never close and reopen a PR, or re-run an old workflow run, to refresh its checks. Update the branch instead.
- **Factory 0.6.5, hand-off labels:** `needs-human` now comes with a reason: `needs-human-approval` (gated paths, a code owner approves), `needs-human-merge` (a dependency bot, merge only) or `cycle-limit-reached`. The new labels caught their first real case the same day, when the 0.6.6 PR ran out of review rounds.
- **What review caught (factory 0.6.6, 4 rounds):**
  - An auto-merge enabled by an old run survived a branch update.
  - The factory repo's own `self` pin blocked its own merges.
  - The version was read from `factory.json`, which can drift from `factory.yml`.
  - An unreadable pin quietly allowed the merge.
  - One finding, re-running an old workflow run, was accepted as a documented risk.
- **Lockfiles:** the reviewer flagged that Dependabot's Rust bumps changed `Cargo.toml` but not the root `Cargo.lock`, so builds re-resolved crates nobody reviewed. Dependabot now targets the workspace root (#30). Every Docker cargo build runs `--locked` (#31).
- **A wrong diagnosis, corrected:** openidconnect 4.1.0 seemed to break sign-in (7 auth tests failed). A follow-up found the real cause: the fake identity provider generated its RSA keys lazily, which took longer than the API's 10-second timeout on a busy machine. The fixture now makes its keys up front, and 4.1.0 shipped (#34).

## 2026-12-03 · CHG-023: legal pages and a site footer

- **What shipped:** `/legal/privacy`, `/legal/terms` and `/legal/content-policy`, all from one content module (`apps/web/src/lib/legal-content.ts`), plus a footer with the three links on every page and one line each on Sign in and Submit a Ticket. Web only: no API change, no migration and no new token.
- **Checked against the code:** every Privacy Policy figure was read from `main` before it was written down: `hhd_session` and `hhd_login` and their 8 hours, 1 hour and 10 minutes in `auth.rs`, the 30 and 400 days in `chat.rs`, the name falling back to the email, the six classifier categories and the `localStorage` vote. One statement was short of the truth. The session also stores the identity provider's ID token, which sign-out needs, so `what-we-store` now says so. That's the one wording change, and it's listed in the PR.
- **Tests as guardrails for content:** the content tests fail on `!`, `<`, `>`, three dots or a straight double quote, on any link that isn't an internal, routed path, and if any Privacy Policy string outside `contact` mentions contacting us. A rendering test pushes markup through the module to prove it shows as text.
- **The footer and the E2E suite:** the footer repeats three link names on every page, so the new E2E tests find every link inside a landmark (`main`, or the `Legal` nav). The 208-test Playwright run against `docker compose up` passed unchanged, so no existing spec collided.
- **Small surprise:** a test that checks the page renders the same for every role first failed on a `useId` value, which differs between renders. The summary heading now has a fixed id.

## 2026-12-03 · CHG-024: demo tickets

- **What shipped:** 12 public demo tickets with 18 replies, all in one Rust module (`apps/api/src/tickets/demo.rs`). When `DEMO_CONTENT=seed`, which `compose.yaml` now sets, the API inserts any missing entry after migrating and before it binds. Signed out, the queue, Home's "Recent public tickets" and Ticket Detail now show real content on a fresh stack. Added one migration (`ticket.seed_key`), and no routes, DTO changes or tokens.
- **Idempotent without updates:** each entry gets one transaction. The existence check on `seed_key` runs before `nextval`, so a restart burns no ticket numbers, and a unique `seed_key` with `ON CONFLICT DO NOTHING` handles two seeders racing. The losing run skips that entry's replies. A test runs two seeders at once and counts exactly 12 and 18. Seeding never updates a row, so a ticket a Moderator took down stays down.
- **Content as tested data:** the module's tests build every entry into the API's own `NewTicketBody`, run `validate`, `validate_reply`, the fake classifier and `decide`, and check the style guide's punctuation rules, the age and reply-offset rules, and which personas wrote what. No wording had to change. A web test reads `demo.rs` the way the chat persona test reads `personas.rs`, so a renamed User persona fails CI.
- **Shared queue:** with demo tickets in CI, every existing E2E spec still passed unchanged (216 tests against `docker compose up`). They already found their own tickets by number or by unique summaries, so none needed a narrower filter.
- **Test harness:** the tickets test router now also mounts the moderation routes, so a demo ticket can be taken down through the real decision endpoint in the same test.

## 2026-12-03 · CHG-025: error and offline states

- **What shipped:** a "Something went wrong" page for render errors, an offline banner, and a JSON `500` for handler panics. A page that throws now costs that page, not the site: a boundary around `<Routes>` keeps the shell, and a second one in `main.tsx` catches the shell itself. The banner is a `status` region that's always in the DOM, so screen readers announce it when it fills. No migration, token or route, and no Cargo change.
- **A decision that didn't fit the code:** Q279 named `tower-http`'s `CatchPanicLayer`, and AC-002-19 asks for the panic to be logged with method and path. That layer's handler only gets the panic payload, and the trace span that carries method and URI is DEBUG, below the `info` filter. So `catch_panic` is a 20-line `from_fn` middleware using `catch_unwind` from `futures-util`, already a dependency. That also leaves `Cargo.toml`, a security path, untouched. A test captures the log and checks for the method and path, and that the query isn't logged.
- **The always-present status region:** two unit tests (`KbArticlePage` AC-001-29, `StatusPage` AC-005-7) used `screen.getByRole('status')` and found two regions. They're now scoped to `main`, with the same assertions. All 228 Playwright tests passed against `docker compose up`, so no E2E spec collided.
- **Branch housekeeping:** an earlier run had pushed an unfinished `factory/CHG-025` from a `main` before CHG-024, with no PR. Force-pushing over it was refused, so this branch merges it with the `ours` strategy: its commits stay in history and none of its content is kept.
- **Testing the boundary:** the E2E setup answers the article API with `200` and `null`, which the article page doesn't expect, so a real render error happens in the production build. In unit tests, the Status page and the shell are mocked to throw on demand. A render counter proves that staying on the same path doesn't re-render the broken page.

## 2026-12-03 · CHG-026: rejected text retention

- **What shipped:** rejected and taken-down tickets, replies and KB revisions lose their text 30 days after the decision. An hourly purger in the API process (`moderation/retention.rs`) blanks the text in place, in batches of 500 with `FOR UPDATE SKIP LOCKED`, and sets `content_purged_at`; rows, verdicts and decisions are kept. Reads mask the text from day 30 even before the purge runs, and the web shows "Ticket text deleted", "Deleted" and the "deleted 30 days later" lines. The Privacy Policy and Content Policy changed in the same PR (Q266).
- **Defence in depth:** a database check refuses `content_purged_at` on any row that isn't rejected, so a bad purge query fails instead of deleting published text. A test drives every non-rejected state with a 400-day-old decision and proves nothing moves.
- **A surprise from old tests:** rejected items with no decision time (test fixtures that set the status directly) made the `content_deleted` expression `NULL`, which failed to decode as a bool and turned Ticket Detail into a `500`. The expression is now wrapped in `coalesce(…, false)`, matching the migration's rule that a missing clock starts late, never early.
- **Tooling slip:** running `cargo fmt` reformatted the whole crate, because the repo isn't rustfmt-formatted. The unrelated files were restored and the edits re-applied, so the diff holds only this change.

## 2026-12-04: CHG-027 moderation appeals built

Authors can now appeal a rejected or taken-down ticket or reply once; a Moderator who didn't make the decision, or an Admin, overturns or upholds it. An open appeal pauses CHG-026's purge via an `appeal_open` flag that both the purge guard and the masking expression check, and a table check forbids it on purged rows, so the filing/purge race resolves on the row lock. The decision-row insert was pulled out of `write_decision` so appeals share it. Snags: two existing tests pinned the old rules (an Admin seeing no Moderation item, the reply key set without `appeal`), and the CHG-026 legal pin; all changed because the spec changed them. The E2E file is a thin smoke test and wasn't run locally (no Keycloak stack in this runner); the full AC-009-54 journey is still to write.

## 2026-12-04 · CHG-028: the real Spicy box classifier

- **What shipped:** `MODERATION_BACKEND=jev` (`moderation/jev.rs`): OpenAI's Moderation API as the backstop, then TypeSafe's Jev with the `jev-2026-12-03` rubric from `config/moderation.json`. It returns raw scores; `decide` is unchanged. Jev spend is reserved and settled in `llm_usage` under a new `moderation` use case, behind chat's budget lock. The Privacy Policy, Terms and Content Policy now name both companies and say that checked content is public at once. Compose and CI still run `fake`.
- **No network in tests:** every HTTP test talks to a small Axum mock on `127.0.0.1:0` that records headers and bodies, so the tests can prove each key only reaches its own vendor, that a `302` is never followed, and that a vendor error body quoting the text never reaches the logs. `with_endpoints` accepts plain `http` for `127.0.0.1` only.
- **Rubric pinning:** a test hashes the canonical JSON of the questions and pins it to `rubricVersion`, so changing the rubric's text without a new version fails the build.
- **Small deviations:** the migration is `20261212000001_moderation_ledger.sql`, not the proposal's `20261210000001` (CHG-026 already took that prefix). The ledger row's backend and model come from `config/llm.json`'s `backends.jev.moderation`, which startup checks equals `jevModel`, so the trait gained only `reservation`. Two existing assertions changed because the spec changed them: compose's `MODERATION_BACKEND: fake` pin (now `${MODERATION_BACKEND:-fake}`) and the legal "no text you write is sent to another company" pin.
- **Not run:** the live smoke test and eval need real keys, which this runner doesn't have; they skip with a printed line.

## 2026-12-04 · CHG-029: the real chat backend

Chat now has a real backend: `LLM_BACKEND=openrouter` streams `openai/gpt-oss-120b` through OpenRouter, pinned to four US zero-data-retention hosts with `max_price` equal to the ledger's prices. OpenAI's free Moderation API screens every message before it leaves and every reply before it's stored. A flagged message gets a "forwarded to Compliance" refusal and never reaches OpenRouter, and a flagged reply is replaced by "recalled by Compliance". Both settle the ledger correctly: `none` at $0 when no call was made, and from usage when a call was made.

- **What worked:** keeping the request, the SSE line splitter and the event mapper as pure functions. The split-point test feeds the fixture in every piece size from 1 to 64 bytes. A small Axum mock on loopback covers the HTTP edges (statuses, redirects, size limits, the log lines) without touching the network.
- **What went wrong:** the planned migration version `20261211000001` was already used by CHG-027, so this one is `20261213000001`. The provider can't see the agent message id, so a tokio task-local (`CallContext`) carries the id in for the vendor log line and carries OpenRouter's own cost back out for the reply line. Rule 8 of the prompt says "email addresses", which tripped an older test that checked the prompt never contains "email". That test now looks for an `email:` field.
- **Still open:** running it live needs Jon's OpenRouter key and account settings (`docs/running-the-real-chat.md`). The eval output goes in `docs/research/chat-eval.md` after the first live run.

## 2026-12-04: CHG-032, choosing User or Agent at first sign-in

After a first sign-in, an account with no staff role now lands on `/account-type` and picks User or Agent. It can change that later from the role link in the top bar. The choice lives in a new `account_type` table, not in Keycloak (Q372). `session_user` reads it in the same query that checks the session, and `effective_roles` merges it in. That function can only add `user` or `employee`, and the table's `CHECK` constraint and the request parser refuse every other value, so no request can reach `moderator` or `admin`. Every change is written to the append-only `account_type_change` table: a trigger blocks every update and any delete before 90 days. Changes are capped at 5 a day. Because anyone can now become an Agent, Agents no longer see authors' names on tickets, replies or KB history (Q378).

- **What worked:** the code that checks roles didn't change at all. Every check still runs through `impl CurrentUser` and simply sees the merged roles. The fresh-account E2E test creates its user through the local Keycloak admin API, using a test-only helper. The app itself has no admin credential, and a static test checks that.
- **What went wrong:** the first test run with the log check failed under parallel tests. tracing caches callsite interest for the whole process, so the test now checks every line it captures instead of expecting an exact count, the same way the chat tests do. Two existing tests assumed staff see names, or that the callback goes straight to `returnTo`, and needed updating. Splitting "which replies a reader gets" from "who sees names" also means a ticket's author no longer sees the replying Agent's name, as AC-006-41 now says.
- **Still open:** revoking a self-chosen Agent in the app (Q379), and bot bearer tokens, which must go through `effective_roles` when they arrive.

## 2026-12-04 · AWS first: hosting research and the CHG-030 proposal

- **The direction:** Jon answered Round 17 (Q320): build AWS first, as cost-effectively as possible, low traffic, "with scaling in mind, but it will likely never be scaled up". GCP and Azure are deferred, not cancelled.
- **Better numbers:** the Round 16 study leaned on third-party price trackers. This time every AWS price came from AWS's own Price List API (`docs/research/aws-hosting.md`). Two surprises: App Runner closed to new customers on 30 April 2026, and the t4g.small free trial still runs to 31 December 2026 for existing accounts.
- **The pick:** ECS on one standalone EC2 t4g.small, Postgres 17 as an ECS service on its own volume, behind a Cloudflare Tunnel, about $20.24 a month on-demand (about $16.81 with a 1-year Compute Savings Plan). It costs the same as a plain VM running Compose, but the task definitions are what moves to Fargate later, and RDS is a module swap (ADR-0003, Q345–Q346).
- **A networking trap avoided:** ECS's `awsvpc` mode on EC2 gives tasks no public IP, so it would have needed a $33 NAT gateway. Bridge mode shares the instance's address, and an IMDS hop limit plus a firewall rule keep containers away from the instance's credentials.
- **The proposal:** CHG-030 (new SPEC-012, 38 criteria) covers bootstrap, base and stack, keyless GitHub OIDC roles behind two environments, signed arm64 images, secrets that never enter OpenTofu state, a $34 budget whose action stops the instance, and pull-request checks that never hold cloud credentials. It's gated: Jon approves the spec and does the account, Cloudflare and bootstrap steps by hand.

## 2026-12-04 · CHG-033: account deletion and data export

People can now download everything the site stores about them and delete their account themselves, from `/account`. Deletion asks for a fresh sign-in (`prompt=login`, `max_age=0`, then `auth_time` within 10 minutes), erases in one transaction under the account's advisory lock, and leaves published content under one shared `system:deleted` subject that shows no name to anyone.

- **What worked:** one registry of every subject column, checked against `information_schema` by a test, so a future table can't hold an account ID that export and erasure don't know about. Building the export as one Postgres `json_build_object` kept it to one query in one read-only snapshot, and made "nothing from other accounts" easy to prove by searching the serialized file.
- **What went wrong:** the first test run hit constraints the fixtures didn't know about (`moderation_decision.content_sha256`, `llm_usage`'s reserved/settled check), and the existing `GET /api/me` tests pinned the old body shape, so they gained `signedInRecently`.
- **Deviation:** the three pages share one file, `pages/AccountPages.tsx`, and the API calls live in `lib/auth-api.ts` next to `setAccountType`, instead of separate files.
- **Still open:** the `account` Playwright suite (AC-003-54) isn't written yet, so the ac-trace gate should hold this PR for it. The runbook (`docs/account-deletion.md`) covers the Admin's side.

## 2026-12-05 · CHG-035: the scheduled seed generator

The public queue can now grow on its own. With `SEED_GENERATOR=on`, the API claims each 6-hour UTC slot with a unique `seed_run` row, plans a ticket from the slot alone (type, levels, personas, topic, reply count and timing), asks the model only for prose, and checks the JSON it returns against fixed rules before inserting anything `pending`. The moderation pipeline then decides who sees it, exactly as for a visitor's ticket.

- **What worked:** keeping the prompt a pure function of the slot made the prompt-injection test simple: seed canaries in tickets, replies and the KB, then assert the recorded request equals `request(plan(slot))`. The `fake` backend recognizes the seed prompt by its system prompt, so a chat message can't reach the seed pool.
- **What went wrong:** the first validator ran the handle check before the name check, so an affected human named after a bot failed as `persona_handle`; the test now uses a two-word name to reach `persona_name`. The mock-vendor test showed the OpenRouter request's `max_tokens` is 1,700, not 1,200: the backend adds the reasoning allowance, as it does for chat, and the reservation already counts it.
- **Still open:** turning it on in AWS (a gated `infra/aws/` change after PR #72), and the live smoke run with Jon's key.


## 2026-12-05 · CHG-036: suggested fixes on Submit a Ticket

The help desk now answers before you've finished asking. While a signed-in bot types, a panel under Summary sends the type and trimmed summary to `POST /api/tickets/suggestions` 600 ms after they stop changing. The API takes the shared budget lock, sweeps stale `suggest` rows, enforces 3 seconds and 40 a day per account and four budgets, reserves one ledger row, screens the summary, calls the model with a fixed prompt, validates the whole JSON answer without repairing it, screens the suggestions in one call, and returns one of seven statuses. Nothing but the ledger row is kept.

- **What worked:** reusing CHG-035's shape (a use case that borrows chat's model entry, a fake recognized by its system prompt) kept the provider, config and ledger changes small. The request-recording provider and screen made "nothing else reaches the model" and "a flagged summary calls nothing" direct assertions.
- **What went wrong:** the panel's first retry after the 4-second spacing waited another 600 ms debounce, which the fake-timer test caught. The first e2e run asserted the loading caption while other specs, signed in as the same seeded `user`, made the request `busy`; the e2e now retypes until the answer it needs arrives, and the slow-submit test waits for the request to leave rather than for a caption.
- **Still open:** the live smoke test (`ac_006_84_live_smoke`) with Jon's keys before `openrouter` is on in a deployed stack, and Q417 to Q428 for Jon to override.

## 2026-12-05 · CHG-037: the queue's Show menu and the Public badge

The Ticket Queue now says which tickets are out in the open. Signed in, a native "Show" menu before the filter picks All tickets, My tickets (`mine=true`), Public or Not public (a new `visibility` parameter), and keeps the choice in the URL as `show`. Rows and cards anyone can read carry a "Public" pill after the state, and Home's "Go to Ticket Queue" now opens on My tickets. The filter is one bound predicate ANDed after `scope_for`'s scope in the shared `WHERE`, so the rows, `total` and tab counts can only narrow, never widen.

- **What worked:** testing "only narrows" against the real SQL instead of a model of it: `ac_006_85_visibility_only_narrows_every_scope` calls `fetch_queue` with every `Scope` and checks that public and private split each unfiltered page exactly. The `EXPLAIN` test needed `enable_seqscan = off` and custom plans, since a handful of rows always seq-scans; with the bound `public` folded in, the planner picks `ticket_public_created_idx`.
- **What went wrong:** the first Rust edit script failed twice because `QueueRow` and the detail row share field runs, so the anchors weren't unique. Running Prettier on the queue page reformatted the whole file to Prettier's defaults (the repo has no Prettier config); the unrelated hunks were put back by hand.
- **Still open:** Q429 to Q433 for Jon to override; a sort menu and the other filters Q433 leaves out.

## 2026-12-05 · CHG-038: moderation badges in the Ticket Queue

The queue now says which tickets are still in moderation. Each `GET /api/tickets` item carries `moderation`, read from the same row as everything else, and, signed in, a row that isn't published shows "Checking", "Pending review" or "Not approved" after its state label, in the "Public" badge's slot. An author no longer has to open each ticket to learn it was held or rejected, and a Moderator browsing "Not public" can tell Make Public candidates from tickets waiting in the Spicy box.

- **What worked:** the field needed no new rule to stay inside the trust boundary, because the scope already only lists other accounts' tickets when they're published (or the reader is staff who can see the status on Ticket Detail). `ac_006_94_moderation_never_shows_another_accounts_unpublished_status` checks that against Postgres for two Users, an Agent and a Moderator across every `visibility` × `mine` × `tab` combination, with `q` set to each ticket's number.
- **What went wrong:** the first page test guessed the scripted state label ("Waiting on Human" instead of "Awaiting Human Feelings"). `Object.hasOwn` isn't in the web app's TypeScript `lib`, so the own-key guard that keeps `constructor` from reading through to `Object.prototype` uses `hasOwnProperty.call`.
- **Deviation:** the E2E tests narrow `show=mine` with `q` set to the run's unique summary, so tickets other specs file as the shared `user` can't push the run's rows off page 1.
- **Still open:** Q434 to Q437 for Jon to override; a "Staff only" badge and a moderation-status filter stay out (Q437).

## 2026-12-05 · CHG-039: matching Knowledge Base articles on Submit a Ticket

The help desk finally asks "have you tried this article?" While a signed-in bot types a summary, Submit a Ticket sends the trimmed summary, without cookies, to `POST /api/kb/matches` 600 ms after it stops changing. The API turns it into at most 12 letter-and-digit terms, runs one Postgres full-text query (`websearch_to_tsquery` over title, summary and symptoms, weighted A, B and C) against published live content, and returns up to 3 articles. "From the Knowledge Base" appears after Suggested fixes only when there's a match, with links that open in a new tab so the unsaved form survives. No model, no key, no migration.

- **What worked:** building the terms in Rust from letters and digits only, then handing them to `websearch_to_tsquery` as one bound parameter, made the injection tests boring: every operator, quote and SQL fragment returns `200`. Capturing logs at `TRACE` with span events, through a real `TraceLayer` and a real Postgres query, showed the marker text reaches no log line or span on success, on each error or on a failed query.
- **What went wrong:** the shape test caught that serde happily reads `["coffee"]` as `{ "text": "coffee" }`, since a struct also deserializes from a sequence. The handler now requires a JSON object with exactly one string field. A full API run hit an unrelated timing flake in `ac_009_5_status_never_changes_ticket_fields` (an SLA second ticked between two reads); it passed alone.
- **Still open:** Q438 to Q442 for Jon to override; a `GIN` index once the KB reaches about a thousand articles; the items Q442 leaves out.

## 2026-12-05 · CHG-040: moderation and "Public" badges on Home

Home now tells an author what the queue already does. Signed in, each row in "My open tickets" shows at most one badge after its state label: "Checking", "Pending review" or "Not approved" while the ticket is in moderation, otherwise "Public" if anyone can read it. Recent public tickets, the loading state and signed-out Home show none. Nothing on the API moved: Home reads `moderation` and `isPublic` from the `tab=open&mine=true&page=1` response it already fetched.

- **What worked:** moving `StateWithBadge` and its parts out of `TicketQueuePage.tsx` into `pages/ticket/TicketBadge.tsx` unchanged, so there's one rule and not two copies. The queue's AC-006-90 and AC-006-95 tests (and its E2E) passed untouched, which is the proof the move was behavior-neutral. `HomeTicketRow` takes a `badge` prop instead of calling `useMe()`, since `MyOpenTickets` only renders once the visitor is known to be signed in.
- **What went wrong:** the first 390px layout test expected the badge group to be a direct child of the row, but the row keeps its `text-small md:shrink-0` wrapper around the state, so the test now checks that wrapper too. Exporting `moderationLabel` beside components tripped the `react-refresh/only-export-components` lint warning; it carries a one-line disable with a reason, as `BotParts.tsx` does.
- **E2E:** a fresh Keycloak account per test (as `account-type.spec.ts` does) so the 5-row limit can't be filled by other specs' `user` tickets. It ran green at both viewports against `docker compose up`, as did the queue's AC-006-92 and AC-006-96.
- **Still open:** Q443 to Q446 for Jon to override; everything Q446 leaves out (badges in Recent public tickets, a "Staff only" badge, an appeal link on Home) is its own change.

## 2026-12-05 · CHG-041: turn a chat into a ticket

The design's "The transcript can be turned into a ticket with one action" (Q145), left out twice, is in. While the chat panel shows a transcript with something to copy, "Turn into a ticket" closes the panel and opens Submit a Ticket with the bot's own messages in Summary and Description, a plain note that the agent's replies weren't copied, and focus on the first empty field (usually the first type card). Suggested fixes and KB matches start from the copied summary with nothing new built for them. All in the browser: the API, its routes and the database don't change, and nothing is filed until the bot submits.

- **What worked:** keeping the copy rules in one pure function (`chatDraft`) made the edge cases cheap to pin: screened messages, agent replies of every status, the 120-scalar summary cut at a word, the 4,000-scalar description that stops at a whole message, and emoji counted as one. The draft travels in router state and the form replaces the history entry with `state: null` as soon as it reads it, so Back and reload never refill the form.
- **What went wrong:** the history replace happens a tick after the form fills, so two unit tests passed alone and failed under the full suite's load until they waited for it. Formatting with a bare `npx prettier` reflowed whole files to its defaults; the repo has no Prettier config, so the edits were redone by hand on the original files. The new E2E ran against `docker compose up` at both viewports, alongside the chat, tickets, legal, a11y, suggestions and KB-matches specs (138 passed).
- **Still open:** Q447 to Q452 for Jon to override, in particular Q448 (only the bot's own messages are copied); the items Q452 leaves out.

## 2026-12-05 · CHG-042: compare and restore Knowledge Base revisions

Q252's "both easy to add on snapshots" is now true. Every revision page links to "Compare versions", a page at `/kb/:number/compare?from=&to=` that fetches both revisions through the existing revision route and diffs them by paragraph in the browser: each changed field gets an `h2`, removed paragraphs sit in `del` with a "−" and a hidden "Removed:", added ones in `ins` with a "+" and a hidden "Added:". Editors also get "Restore as draft" on a published revision that isn't live: it saves the revision's 8 fields as their own draft through the existing `PUT .../draft` (asking first, in place, if they already have one) and opens the editor. It never submits, so a restore still needs a Moderator. No API change, no migration, no gated path.

- **What worked:** keeping the diff a pure function (`lib/kb-diff.ts`) with the common ends stripped before the LCS made the 250,000-cell fallback easy to pin with a 600-by-600 paragraph test. Fetching both sides through `GET .../revisions/:rev` meant the compare page needed no new visibility rule: a `404` on either side shows only "Revision not found". The existing `danger-subtle` and `success-subtle` tokens passed axe in both themes, so no `destructive-subtle` token was added.
- **What went wrong:** returning focus to "Restore as draft" after Cancel with `requestAnimationFrame` raced the re-render in jsdom, so focus moves in an effect once the question is gone. The breadcrumb's `li`s have no whitespace between them in `textContent`, so that assertion uses a pattern.
- **E2E:** `e2e/kb-revisions.spec.ts` uses a fresh Agent (as `account-type.spec.ts` does), so no shared draft or new-article limit gets in the way. It ran green at both viewports against `docker compose up`, and so did `e2e/kb-editor.spec.ts`.
- **Still open:** Q453 to Q457 for Jon to override, in particular Q455; the items Q457 leaves out (word-level highlighting, side by side, comparing a draft, a compare link on the moderation card).

## 2026-12-05 · CHG-043: full-text search on the Knowledge Base list

The `/kb` search box, the one every visitor uses, now searches as well as the ticket form's matches do. `GET /api/kb/articles?q=` turns `q` into `match_terms` terms and asks `websearch_to_tsquery` for an article holding every one of them, stemmed, anywhere in its live text (title A, summary B, symptoms C, the rest D), while still finding anything the old title-or-summary substring found. "caffeine", "booting" and "coffee human" now find `KB0000001`; "eeting roo", "3%" and "P1" still work. Full-text hits come first by `ts_rank`, then the substring-only hits, each by views. One Rust function changed; no route, migration, index or web code.

- **What worked:** reusing CHG-039's tokenizer meant the injection side needed no new thinking, only the same operator list pointed at a new route. Turning an empty tsquery into `NULL` (`numnode = 0`) in the CTE kept a stop-word-only search on the substring path with no Postgres notice and no special case in Rust.
- **What went wrong:** the first ranking test expected `KB0000001` above `KB0000014` for "coffee human", since it's the coffee article. Postgres ranks `KB0000014` higher (both words in a shorter title), and the spec only fixes the order between weights, not between two title hits, so the tests now pin membership there and the weight order on fixtures built for it. Prettier would rewrite all of `e2e/kb.spec.ts`, which was never Prettier-formatted, so the new test follows the file's existing style instead.
- **E2E:** `AC-001-71` in `e2e/kb.spec.ts` ran green at both viewports against `docker compose up --build`.
- **Still open:** Q458 to Q462 for Jon to override, in particular Q459 (every term must match, and the substring rule stays alongside); the `GIN` index near 1,000 articles (issue #109); the items Q462 leaves out.

## 2026-12-06 · CHG-044: internal notes on tickets

Every help desk the site parodies has internal notes, and now this one does. An Agent who didn't file a ticket picks "Internal note" under "Send as" and writes something the requester never sees; it renders with a lock badge, the words "Internal note" and a dashed border. A note is a `ticket_reply` row with `internal = true`, so moderation, held review, appeals, the 30-day purge, export and erasure needed no new code paths, only one more condition each where they touch `is_public`.

- **What worked:** the column-not-table choice paid off. The read rule is one extra `AND (NOT internal OR $5 OR own)` in `fetch_replies`, and the four `is_public` writers each gained `AND NOT internal`. The 23 new API tests passed on their first run against Postgres, and the separate count for notes and replies keeps the requester from inferring hidden notes from the reply limit (a ticket with 199 replies and 50 notes still takes a 200th reply).
- **What went wrong:** the appeal overturn's response hard-coded `isPublic: overturn`, which would have told a Moderator an overturned note was public. It now returns the value the guarded update stored (`RETURNING is_public`). The Privacy Policy's `updated` date is pinned in five legal-content tests, so changing the policy meant touching each; and one older API test lists every reply key, so it now includes `internal`.
- **E2E:** `e2e/ticket-notes.spec.ts` (AC-006-104) ran green at both viewports against `docker compose up --build`, axe included in both themes.
- **Still open:** Q463 to Q469 for Jon to override, in particular Q464 (a note is hidden from the requester and the public, not confidential, since anyone can be an Agent); the items Q469 leaves out (editing or deleting notes, notes by Moderators without `employee`, notes on the appeal card).

## 2026-12-06 · CHG-045: "This fixed it" on Knowledge Base matches

The suggested-articles box gets its genre ending. Each "From the Knowledge Base" match on Submit a Ticket now has "This fixed it". A press counts as a yes on the article's existing "Was this helpful?" count, hides the form behind "No ticket needed" ("Ticket deflected. Somewhere, a dashboard improved."), and "File a ticket anyway" brings the draft back untouched. No table, no route, no migration: the vote goes through the article page's `sendFeedback`, and the device memory (`hhd.kb.feedback.<number>`) moved into `lib/kb-feedback.ts` so both pages share one guard.

- **What worked:** hiding the form with the `hidden` attribute instead of unmounting it. Every field, and the matches' cached answers, survive the panel for free, so "File a ticket anyway" sends no new match request. Tailwind v4's preflight makes `[hidden]` `display: none !important`, so the form's `flex` class doesn't fight it.
- **What went wrong:** the spec names the button "This fixed it: <title>" with the title in visually hidden text, but Chrome computes "This fixed it : <title>". The `sr-only` span is absolutely positioned, and Chrome puts whitespace around it when it builds the name (jsdom does the same). Screen readers read it the same way, so the markup stays as specced and the tests match an optional space. The E2E's first axe pass also failed in dark mode on colours caught mid-transition, including the header's "Ask an Agent", which this change doesn't touch. Emulating `reducedMotion: 'reduce'` (which turns transitions off in `index.css`) and waiting for the theme's background fixed it.
- **E2E:** `e2e/kb-matches.spec.ts` (AC-001-75) ran green at both viewports against `docker compose up --build`, and the other KB and legal specs (40 tests) stayed green.
- **Still open:** Q470 to Q474 for Jon to override, in particular Q471 (a press is a yes on the existing count, one per device, rather than a separate deflection table).

## 2026-12-06 · CHG-046: a sort menu on the Ticket Queue

The last missing piece of the approved queue design. `/tickets` now has a "Sort" menu beside the Show menu: "Newest first", "Oldest first" or "Highest priority", signed in and signed out, kept in the URL and by every queue link. On the API, `sort` parses to a `Sort` enum whose `order_by` returns one of three fixed `ORDER BY` strings; SQL can't bind a column or direction, so the request's text is only used to pick the enum and never reaches the query. Every order ends with the unique `number`, so pages never repeat or skip a ticket.

- **What worked:** the existing `wanted` ref in `TicketQueuePage` (added for the Show menu so two quick changes don't undo each other) took `sort` with no new mechanism, and adding `sort` to the mobile view key made "Load more" restart from page 1 on a new order for free. The heaviest new API test fetches pages 1 to 3 for every scope, tab, filter and order and checks the same tickets, page sizes, `total` and counts as without `sort`.
- **What went wrong:** one of my own API test expectations had a priority tie in the wrong order (`number DESC` puts the later ticket first). In the E2E, Playwright's `selectOption` doesn't move focus to the `select`, so "focus stays on the menu" failed until the test focused it first, as a keyboard or mouse user would.
- **E2E:** `e2e/ticket-queue.spec.ts` (AC-006-108) ran green at both viewports against `docker compose up --build`, axe included in both themes, and the full suite (306 tests) stayed green.
- **Still open:** Q475 to Q479 for Jon to override. The staff caption still says "newest first" whatever the sort; the spec doesn't change it, so it's left for a later copy pass. A `(priority, created_at)` index waits until the queue grows (Q479).

## 2026-12-06 · CHG-047: Agent access for Admins

- **What shipped:** the site's first Admin-only screen. `/admin/agents` lists self-chosen Agents and accounts with Agent turned off; an Admin turns Agent off with a reason only Admins see, and back on. The account stays a User, keeps its tickets, and can't choose Agent until it's lifted. One migration (`account_type.id`, `agent_revocation`, the append-only 90-day `agent_access_change`), three routes, a new input to `effective_roles`, and the Privacy Policy lines in the same PR (Q266).
- **Why this way:** the routes name accounts by `account_type.id`, never a subject. The revoke takes the same advisory lock as the account's own switch, and the switch re-checks the revocation under that lock, so a race always ends revoked (a test runs the race four times).
- **What worked:** the session lookup already read the account type in the same query, so the revocation joined it and applies to every session's next request without new plumbing. The registry's schema test caught the four new subject columns as intended.
- **What went wrong:** two existing `/api/me` shape tests and two Privacy Policy assertions pinned exact text that this change modifies (AC-003-7, AC-011-5); they were updated to the modified criteria. Capturing the log line needed a thread-local `tracing` subscriber, which works because the test runtime is single-threaded.
- **Verified:** API suite (871 tests) and web suite (702 tests) green locally against Postgres 16. `e2e/admin-agents.spec.ts` type-checks and lints but wasn't run in this session (no `docker compose up` stack); CI's E2E job runs it.
- **Still open:** Q480 to Q485 for Jon to override. Passkey enforcement for Admin sessions stays with CHG-031.

## 2026-12-06 · CHG-048: a state stepper on Ticket Detail

The last piece of the approved Ticket Detail design. Under the badges, every ticket now shows "Ticket progress": New, Triaged, In Progress, Awaiting Human Feelings, Resolved, with the current step ringed. The script walks every ticket to Awaiting Human Feelings in two hours and stops, so on the demo tickets "Resolved" sits there, always next and never reached. That's the joke, and it needed no new copy. It's web only: `stateSteps(state)` is a pure lookup from the state to five `{ label, status }` steps, or `null` off the path, and `StateStepper` draws them.

- **What worked:** keeping the stepper to `state` alone. It can't disagree with the badge, it needs no API change, and the security story fits in one sentence. The lookup only reads the table's own keys, so a hostile state like `__proto__` or `toString` gets no stepper instead of a crash or a strange label. One `ol` does both layouts: `flex-col` with a vertical connector below 1024 px, `lg:flex-row` with a horizontal one from it, checked in screenshots at 390 px and 1440 px.
- **What went wrong:** `Object.hasOwn` passed the tests but failed `tsc`, since the app targets a lib older than ES2022, so the lookup uses `hasOwnProperty.call`. My first label-class test looked at the wrapping `p`, but `getByText` finds the inner `span`, so the classes moved onto the label's own span. The placement test's first selector for the published caption also matched the SLA caption.
- **E2E:** `e2e/ticket-events.spec.ts` (AC-006-111) ran green at both viewports against `docker compose up --build`, axe included in both themes, on a new ticket signed in and the "on mute" demo ticket signed out.
- **Still open:** Q486 to Q490 for Jon to override, in particular Q487 (the canonical path from `state` alone, no times, no stepper for `rejected`). The items Q490 leaves out (times on steps, staff state actions, the stepper on the queue) are each their own change.

## 2026-12-06 · CHG-049: global search with the Ctrl/⌘ K palette

The top bar's search field had been inert since CHG-003. It now opens a "Search" palette, and so do a new search icon in the mobile top bar and Ctrl/⌘ K on every page. The palette lists the nav's pages with an empty query. From 2 characters it adds up to 5 tickets (`GET /api/tickets?tab=all&q=`), 5 Knowledge Base articles (`GET /api/kb/articles?q=`) and 5 bots (filtered in the browser), each group with "See all" where there's a page for it. It's an ARIA combobox over a grouped listbox, hand-built like the drawer and chat panel, with no new dependency. No API, migration or stored state: each reader sees only what the Ticket Queue and Knowledge Base already show them.

- **What worked:** one effect per query owns both the 250 ms timer and the `AbortController`, and its cleanup clears both, so "debounce, abort and never show a stale answer" is one cleanup function. A test proves it by resolving the old query's requests after the new ones started. Moving `NAV` and `navFor` to `nav-items.ts` let the Pages group reuse the nav's role rules with no copy.
- **What went wrong:** the E2E caught two bugs the unit tests missed. The group headings' ids were built from the group name, so "Knowledge Base" put a space in `aria-labelledby` and the group had no name. The unit helper had looked the heading up with `getElementById`, so it never noticed; the ids now use the group's index, and the unit tests query groups by accessible name. Then axe's `label-content-name-mismatch` (WCAG 2.5.3) failed the desktop trigger: its specced name, "Search the help desk", doesn't contain its visible hint, and `aria-hidden` on the hint didn't help. The field is now a drawn box with a text-free button laid over it, so the name stays as specced and there's no visible text inside the button. Adding the icon also squeezed the 390px signed-in top bar until the brand overlapped "Open menu" (axe `target-size`, in `tickets.spec.ts` and `home-my-tickets.spec.ts`), so the mobile wordmark now truncates instead of overflowing. Putting `useMe` in `AppShell` itself made `/api/me` the last request, which broke an existing KB test that reads the last fetch call. A small `SearchHost` placed before `main` reads the roles instead, so the shell's request order is unchanged.
- **E2E:** `e2e/global-search.spec.ts` (AC-002-27) ran green at both viewports against `docker compose up --build`, axe included in both themes. The first full run (316 tests) had 3 failures, the top-bar overlap above, which are fixed. A second full run on the same database passed 295, and its 21 failures were all moderation and editor flows that found their item beyond the first page of a queue the first run had filled. After `docker compose down -v`, those 7 specs passed (60 tests), and so did the 146 tests in the tickets, Home, a11y, account and nav-drawer specs.
- **Still open:** Q492 to Q496 for Jon to override, in particular Q493 (reuse the two routes rather than a search API). The items Q496 leaves out (recent searches, commands beyond going to a page, a "/" shortcut, highlighting) are each their own change.

## 2026-12-06: CHG-050 state actions on Ticket Detail

- **What happened:** built the first route that writes `ticket.state`. Agents who didn't file a ticket move it through a fixed transition table; requesters mark it resolved or reopen it. Every change is a `ticket_state_change` row shown in Activity; the script stops at the first change and the SLA freezes while the ticket is resolved.
- **Why this shape:** the account lock and re-reads close the erasure and Agent-revoke races (the #142 lesson), and taking the change's time after the row lock, never before the last change, keeps Activity, the SLA's closed spans and the cutoff in commit order.
- **What went wrong:** the migration's "does the constraint exist" check matched `ticket_state_check` in another test schema, since `pg_constraint` is database-wide. Scoping it with `conrelid = 'ticket'::regclass` fixed it. `tsc`'s `erasableSyntaxOnly` rejected a constructor parameter property, so `StateChangeError` assigns `status` by hand.
- **Tests:** 923 Rust tests green against Postgres (one existing moderation test, `ac_009_5_status_never_changes_ticket_fields`, flaked once on the SLA's per-second clock under load and passed on rerun). The web suites for Ticket Detail are green. The new E2E spec (`e2e/ticket-state.spec.ts`) typechecks but wasn't run in this session; CI runs it.
- **Still open:** Q498 to Q506 for Jon to override, especially Q499 (who), Q500 (the table), Q501 (no note) and Q504 (demo tickets locked, 30 an hour, 100 per ticket).

## 2026-12-06 · Log-capture tests no longer lose lines to tracing's interest cache

`ac_010_31_402_is_unavailable_and_logged_as_error` failed in CI on a web-only PR: no `llm vendor call` line was captured. tracing-core 0.1.36 caches each callsite's interest for the whole process. While only one dispatcher is alive, it works out a new callsite's interest from the registering thread's own default. A parallel test with no subscriber (here `ac_010_31_each_status_maps_to_its_error`, which hits the same `error!` line) gets "never" from the no-op global dispatcher, and the line is then skipped on every thread, including the one capturing it. Calling `rebuild_interest_cache()` after `set_default`, as seven tests did, can't help with a callsite registered later.

- **Fix:** every test that captures logs now calls `crate::test_tracing::set_default`. It first installs, once, a global subscriber that answers "sometimes" for every callsite and enables nothing. That subscriber never dies, so a cached interest can't be "never", and each event asks the current thread's own subscriber. Test-only; no assertion changed.
- **Verified:** looping the `llm::` tests in the `api-test` image, 4 of 240 runs failed before the change (each failure I inspected was a capture test missing its line) and 0 of 500 after. The full suite (875 + 5 + 7 tests) passed against Postgres 17.

## 2026-12-06 · CHG-052: "Won't Do" on Ticket Detail

The last state label in the style guide is now reachable. An Agent on someone else's open ticket gets "Won't Do · Lovingly" as the last option in "New state"; the ticket closes, the SLA freezes with "SLA stopped: ticket closed.", it moves to the Resolved tab, and the requester (or an Agent) can "Reopen" it. Two lines of API (`rejected` appended to the Agent's open targets, and `is_closed` including it) and one label and one caption in the web app. No route, migration or new file.

- **What worked:** CHG-050 had put every rule in a pure table and `is_closed`, so the change was the data, and the tests could replace the old table test with an exhaustive one over every state, type and capacity. The queue's Resolved tab, the stepper's off-path rule and `StateActions`' buttons already handled `rejected`, so they needed only tests.
- **What went wrong:** nothing serious. One existing page test (AC-006-109) asserted the badge showed the raw string `rejected`, which the new label replaced, so its assertion now reads "Won't Do · Lovingly". CHG-050's `ac_006_115_new_rejected_and_unknown_are_refused` became `ac_006_115_new_and_unknown_are_refused`, as the proposal said.
- **Tests:** 936 Rust tests green against Postgres; 787 web unit tests green, with `tsc` and ESLint clean. `e2e/ticket-state.spec.ts` ran green at both viewports (6 tests) against `docker compose up --build`, axe included in both themes.
- **Still open:** Q516 to Q520 for Jon to override, in particular Q517 (Agents only, from any open state, requester can reopen) and Q518 (one label, no stepper).

## 2026-12-06 · CHG-053: Recent activity on Bot Profile

Bot Profile was the one design-spec page still missing a component: "Recent activity", left out of CHG-018 because a public page couldn't list held tickets. Since CHG-022 and CHG-024 the personas file and answer public tickets, so the profile now lists each persona's 10 newest public filings and replies, each linking to its ticket. One new route, `GET /api/bots/:handle/activity`, lives in the tickets module and reads no session; one migration adds the `ticket_reply (author_subject, created_at)` index under the same name CHG-051 uses, so whichever merges second is a no-op.

- **Why this shape:** the route's filter is fixed to what a signed-out visitor can already open (public, published, non-internal, on a public ticket), so no reader's broader rights can leak through it and the route needs no auth code at all. Matching two exact subjects (`system:demo:<handle>`, `system:gen:<handle>`) instead of a `LIKE` keeps wildcards out of SQL, and real accounts' UUID subjects can never match. A `LATERAL` scan per subject keeps the cost at 10 index rows per side, however much a persona writes.
- **What worked:** writing the API tests straight into the tables (rather than through the filing routes) made every exclusion one line: held, pending, rejected, private, taken down, internal, a reply on a private ticket, lookalike subjects. All 17 passed on the first run against Postgres. The section is keyed on the handle, so switching persona unmounts it, which aborts the old request and resets the state without a reset effect.
- **What went wrong:** the first E2E run had 2 axe failures, both in the dark theme on app-shell elements, not the new section: switching `colorScheme` mid-page left button color transitions running, and axe measured contrast halfway. Waiting out `document.getAnimations()`, as `public-tickets.spec.ts` already does, fixed it. The CHG-049 lesson about spaces in `aria-labelledby` ids applied here too: `Section` built its id from the title, so "Recent activity" would have put a space in it; it now replaces whitespace with `-`.
- **Tests:** 17 Rust tests in `tickets/tests/activity.rs`; 10 in `lib/bot-activity-api.test.ts` and 25 new in `pages/BotProfilePage.test.tsx` (811 web tests green); the 3 new E2E tests in `e2e/bots.spec.ts` ran green at both viewports, twice, against `docker compose up --build`, axe in both themes.
- **Still open:** Q521 to Q525 for Jon to override, especially Q522 (only what's already public, the same for every caller, 10 items, no reply text). The items Q525 leaves out (reply excerpts, paging, activity for real accounts, activity on directory cards) are each their own change.

## 2026-12-06 · CHG-051: in-app notifications

- **What happened:** built notifications without storing any. One `FEED` query in `notifications.rs` works out a person's items from state changes, published replies and Moderator decisions on their own tickets, replies and notes from the last 30 days; only per-item read marks (`notification_read`) are stored. A bell in the top bar polls the unread count, and `/notifications` lists the newest 50 with "Mark all as read".
- **Why this shape:** reading the rows the triggers already write needs no new writer in the reply, moderation or state code, and items go with their source rows (erasure, cascades). Per-item marks instead of a "last seen" time, because a state change's time can commit after a later-dated reply. The mark routes take `account::lock` and re-read the session, as CHG-050 does, so a mark racing erasure writes nothing.
- **What went wrong:** a test used a temp table to share one timestamp across statements, but each query can take a different pool connection; a literal timestamp fixed it. Testing Library's accessible name for a link ending in a `<span>` then "." didn't match the exact string, so one test matches by pattern. Erasure's export test pinned `notIncluded` at 4 lines; it's 5 now.
- **Tests:** 963 Rust tests green against Postgres; 805 web tests green, `tsc` and ESLint clean. The new E2E spec (`e2e/notifications.spec.ts`) and the `/notifications` a11y check typecheck but weren't run in this session; CI runs them.
- **Still open:** Q507 to Q515 for Jon to override, especially Q508 (who hears what), Q509 (computed feed, 30 days), Q510 (a page, not a panel) and Q511 (polling, not a push channel).

## 2026-12-06 · CHG-054: Type and Priority filters on the Ticket Queue

The queue now has the last two menus the design spec's §5 asked for. "Type" and "Priority" sit in one row with Show and Sort, signed in and out, and the filter input moves to its own full-width line below them. `GET /api/tickets` takes `type` and `priority`, which narrow the rows, `total` and every tab count, so "Open (3)" under Change and P1 means three open P1 Changes.

- **What worked:** `visibility` had already set the pattern: parse to the API's own `&'static str`, bind it, cast it to `text` at every use, AND it after the scope in `list_where`. The two new binds became `$7` and `$8`, so the tab and paging moved to `$9` to `$11`, and the existing `EXPLAIN` test that binds `list_where` by hand got two `NULL`s. On the page, the three near-identical `setShow`, `setSort` and `setFilter` handlers became one `update(patch)` over a `Filters` object, so every link and menu keeps the others by construction.
- **The property test:** `ac_006_128_type_and_priority_only_narrow_every_scope` seeds two accounts across every type, priority, visibility and moderation status, then checks, for every `Scope`, tab and extra parameter, that each of the 25 type and priority combinations lists exactly the unfiltered rows with that type and priority. A sibling test checks the four values of each partition the list, `total` and counts.
- **What went wrong:** `npx prettier --write` reformatted both web files with defaults the repo doesn't use (it has no Prettier config), so I reverted and re-applied the edits by script. A first `git push` timed out connecting to GitHub and was retried. Two new Rust tests failed on their first run for test-data reasons: a 4-character summary (the minimum is 5) and a ticket that was public but pending, which the schema forbids.
- **Tests:** 946 Rust tests green against Postgres 17; 814 web unit tests green, with `tsc`, ESLint and the build clean. `e2e/ticket-queue.spec.ts`'s AC-006-131 tests, and the existing Show and Sort ones, ran green at both viewports (14 tests) against `docker compose up --build`, axe included in both themes.
- **Still open:** Q526 to Q530 for Jon to override, in particular Q527 (type and priority only, one value each, narrowing the counts). Everything Q530 leaves out (state, author and moderation filters, multi-select, a Clear button, an index) is its own change.

## 2026-12-06 · CHG-055: a theme toggle in the top bar

Q124's toggle, the last top-bar control in design-spec §4 with a defined behavior. "Dark theme" sits after the bell from 1280 px and at the foot of the nav drawer below, pressed while dark is in effect. A choice is stored on the device only while it differs from the system, so pressing twice follows the system again.

- **Why this shape:** the tokens already had both themes keyed on `data-theme`, so the change is one attribute and no color. A small classic script in `public/` applies a stored choice before the first paint without an inline script, which keeps a future `script-src 'self'` policy possible. `themeInEffect` reads the attribute first, so a switch still holds for the visit when storage throws.
- **What went wrong:** one existing test, KB's AC-001-8, counted every unpressed button on the page to find the 6 category cards; the shell's toggle made it 7. It now counts inside `main`. Testing the pre-paint script with `new Function` would have hidden a leaked global, so the test runs it with indirect `eval`, as a classic script runs.
- **Tests:** 872 web unit tests green, `tsc` and ESLint clean, and the build adds no warning. Against `docker compose up --build`, `e2e/theme.spec.ts` (5 tests) ran green at both viewports, with axe in both themes, and so did `a11y`, `legal`, `global-search`, `notifications`, `home`, `kb` and `nav-drawer`.
- **Still open:** Q531 to Q535 for Jon to override, in particular Q532 (two states, cleared when it matches the system).


## 2026-12-06 · CHG-057: the account menu and a Settings page

The last unbuilt item in design-spec §4's top bar. CHG-006 put the name, role and "Sign out" side by side in the top bar. They're now one round initials avatar, "Account menu: <name>", which opens a small panel with the name, the role link to `/account-type` (same accessible name as before), "Your account", "Settings" and "Sign out". `/settings` is new: a three-way theme choice ("Match my device", Light, Dark) and a link to the account type.

- **Why this shape:** a disclosure button and a plain list, not an ARIA `menu`: three links and a button are navigation, and the panel needs no Radix dependency. The item says "Your account", not "Profile", because that's the page's name. `setThemeChoice` sits next to the toggle's `setTheme` and leaves it unchanged. Settings keeps Light or Dark even when it matches the system, while the toggle still clears a choice that matches. Both notify the same subscribers, so they always agree.
- **What went wrong:** axe passed in the unit tests, but the real-browser E2E axe run flagged `label-content-name-mismatch` on the avatar. The visible initials "TU" aren't part of "Account menu: Test User", and `aria-hidden` on the span doesn't change what axe counts as visible text. The fix copies the search trigger's approach (CHG-049): the button holds no text, and the initials are drawn over it with `pointer-events-none`. Running the new E2E against `docker compose up --build` is what caught it.
- **Tests:** 935 web unit tests green (18 in the new `AccountMenu.test.tsx`, 9 in `SettingsPage.test.tsx`, 7 new in `lib/theme.test.ts`); `tsc`, ESLint and the build are clean. The whole Playwright suite ran green at both viewports (372 tests) against `docker compose up --build`. That includes the new `e2e/account-menu.spec.ts` and the five specs that now go through `openAccountMenu`.
- **Still open:** Q544 to Q548 for Jon to override, especially Q545 ("Your account", not "Profile"). Each item Q548 leaves out (profile pictures, editing the name, settings synced across devices, more preferences) is its own change.

## 2026-12-06: CHG-056 built (Agents assign tickets to themselves)

- **What:** the first slice of staff assignment. An Agent presses "Assign to Me" or "Unassign" in Ticket Detail's Details panel, takes a ticket over from another Agent, and filters `/tickets` by "Assigned to me" or "Unassigned". Activity shows each change like a state change; Moderators and Admins see the Agent's name, everyone else "An Agent".
- **Why this shape:** the route is a copy of CHG-050's state route (account lock, re-reads, row lock, stale check, limits). The stale check uses the latest change `id`, since an assignee has no public value to compare. The queue filter is a fixed SQL clause per value, with only the session's subject bound, so the tab and paging binds moved up by one.
- **What went wrong:** nothing structural. Eight existing `fetch_queue` test calls and the EXPLAIN test needed the new bind, and two older policy tests pinned sentences this change extends.
- **Tests:** 1056 Rust tests green against Postgres 17 (unit and integration), 927 web unit tests green, `tsc` and ESLint clean. `e2e/ticket-assignment.spec.ts` was written but not run in this session (it needs the full `docker compose` stack with Keycloak); CI runs it.
- **Still open:** Q537 to Q543 for Jon to override; notifications to the assignee, queue-row marks and assigning others are later slices.

## 2026-12-06: CHG-058 built (notifications for the assignee)

- **What:** the slice Q543 left over from CHG-056. An Agent holding a ticket now hears when the requester or another Agent replies to it or changes its state ("The requester replied to INC… It's assigned to you."), and an Agent whose ticket is taken over hears "Another Agent took over INC… from you." No new route: the computed feed grew three `UNION ALL` parts, items gained `assigned` and a role-only `by`, and the mark route accepts `assignment:<id>`.
- **Why this shape:** the held-ticket parts start from CHG-056's `ticket_assignee` index and cut at the ticket's latest assignment change, so taking over a busy ticket doesn't flood you with history, and the items go when the ticket does. Take-overs needed the previous holder, so a take now stores `from_subject`, read under the row lock the route already held, and the migration backfills it from the previous take. It's registered as a subject column (not exported, anonymized on erasure), so the registry test keeps erasure honest.
- **What went wrong:** the first build failed because the subject-column registry is a fixed-size array (23 to 24). Three new tests failed on their first run for test-data reasons: `uphold` isn't a moderation decision (it's `appeal_uphold`), and `user` isn't a reply `author_role`. One older policy test pinned the notifications paragraph across the sentence this change inserts, so it now checks the two halves.
- **Tests:** 1091 Rust tests green against Postgres 16; 972 web unit tests green, with `tsc`, ESLint and the build clean. Against `docker compose up --build`, the new `e2e/assignee-notifications.spec.ts` and the existing `e2e/notifications.spec.ts` ran green at both viewports (14 tests), axe included in both themes.
- **Still open:** Q549 to Q554 for Jon to override, in particular Q550 (which events reach the assignee, and that held-ticket items leave with the ticket) and Q551 (storing `from_subject`). Everything Q554 leaves out is its own change.

## 2026-12-06 · CHG-059: the assignee in queue rows and cards

The queue now says who holds each ticket. Each `GET /api/tickets` item carries `assignee` and `assigneeName`, and `/tickets` shows an "Assignee" column after "State" (cards: an "Assignee:" line between the state and the time) reading "You", the name, "An Agent" or "Unassigned". It's shown to every reader, with names only for the assignee, Moderators and Admins, as on Ticket Detail.

- **Why this shape:** `get_ticket`'s match moved into one `assignee_view(viewer, subject, name)`, and `fetch_queue` now takes the caller as `Option<&CurrentUser>` to call it, so the queue and Ticket Detail can't disagree. The API test compares the two responses for seven readers across an unassigned, a held public and a held private ticket.
- **What went wrong:** the first `AssigneeText` built its classes with `cn`, and tailwind-merge treated `text-small` and `text-muted-foreground` as the same group, dropping the size from "Unassigned". It uses plain strings now. The first E2E draft filtered rows with `has:` on a locator rooted at `main`, which never matches inside a row. Repeated local Playwright runs then tripped the real 30-changes-per-hour limit for the seeded `employee`, failing CHG-056's assignment E2E; one full suite run makes about 16 changes, so CI isn't affected. CHG-056's `ac_006_136_filters_limit_rows_total_and_counts` asserted "no field is added to a row"; AC-006-136 is modified here, so it now checks that the filter adds no field compared with the unfiltered list.
- **Tests:** 1057 Rust tests green against Postgres 17 (10 new in `tickets/tests/queue_assignee.rs`); 982 web unit tests green, `tsc` and ESLint clean. The whole Playwright suite (380 tests) ran against `docker compose up --build` at both viewports, including the new `e2e/queue-assignee.spec.ts`; the one failure was the rate-limited assignment spec above, which passed on its own after the limit window was cleared.
- **Still open:** Q555 to Q559 for Jon to override, in particular Q556 (every reader sees the column, names only where Ticket Detail shows them).

## 2026-12-06: CHG-060 built ("Assigned to you" on Home for Agents)

- **What:** an Agent's Home now lists the open tickets they've taken on, right after "My open tickets": the 5 newest from `GET /api/tickets?tab=open&assignee=me&page=1`, an open count, and "Go to Ticket Queue" to `/tickets?assignee=me`. The empty state points at work with "Find Unassigned Tickets". Users, Moderators and Admins without `employee`, and signed-out visitors, see nothing and send no request.
- **Why this shape:** a copy of `MyOpenTickets`' pattern in its own file (`pages/home/AssignedTickets.tsx`), reusing `HomeTicketRow` with its badge, so no new API, field or component. The row's main column became one wrapper (`flex flex-col gap-10 empty:hidden`). The awkward part was keeping "Human status" full width when a `401` hides both sections: the wrapper is still a grid child, so `:only-child` no longer fires. "Human status" now also spans with `xl:[:empty+&]:col-span-full`, which works because conditional JSX leaves no text nodes in the wrapper. The built CSS was checked to contain `:empty+.xl\:\[\:empty\+\&\]\:col-span-full`.
- **What went wrong:** nothing beyond the expected: three existing desktop-row tests read "My open tickets" as the row's first child and now read the wrapper. The unit mock answers `assignee=me` apart from `mine=true`, so each section's rows can be told apart.
- **Tests:** 985 web unit tests green (12 new in `AssignedTickets.test.tsx`, 8 new in `HomePage.test.tsx`), `tsc`, ESLint and the build clean. Against `docker compose up --build`, `e2e/home-assigned.spec.ts` (6 tests, on a fresh Agent per viewport, with axe in both themes), `home-row.spec.ts` and `home-my-tickets.spec.ts` ran green at both viewports (38 tests).
- **Still open:** Q560 to Q564 for Jon to override, especially Q561 (the section comes after "My open tickets").

## 2026-12-06: CHG-062 built (page titles, focus and scroll when the page changes)

- **What:** every page now has its own browser title ("Ticket INC0001234 · Human Help Desk", "Human Help Desk" alone on Home), which fixes WCAG 2.4.2 on every route. When the path changes inside the app, the window scrolls to the top (new entries without a hash only), a hidden polite region names the new page, and focus that fell to `<body>` moves to `main`.
- **Why this shape:** the titles come from a `title` beside each `ROUTES` entry's `nav`, built by `lib/page-title.ts` from the URL's params only after they pass the pages' own checks, so a crafted URL can't put words in the tab and no ticket summary ever reaches browser history. No page component changed except `ServerErrorPage`, which sets "Something Went Wrong" itself; the shell writes the route's title in a layout effect, so the error page's passive effect wins in the same commit. The patterns are repeated in `page-title.ts` rather than exported from `TicketPage.tsx` (CHG-061's file), with a `?raw` test that they agree.
- **What went wrong:** the E2E caught what the unit tests couldn't. Following a footer link left focus on the link, because the footer is in the shell and never leaves, so the spec's "focus on `main`" bullet contradicted its own focus rule (logged as Q584; the test follows the Terms page's own Privacy Policy link instead). That fallback then failed too: the three legal routes share `LegalPage`, so React kept the old DOM and the followed link stayed focused inside the new page. Each route's element is now keyed by its path. jsdom has no `window.scrollTo`, so the test setup stubs it.
- **Tests:** 1059 web unit tests green (33 in the new `lib/page-title.test.ts`, 14 new in `AppShell.test.tsx`, 3 in `ServerErrorPage.test.tsx`), `tsc` and ESLint clean. The whole Playwright suite (412 tests, including the 16 in the new `e2e/page-changes.spec.ts` with axe in both themes) passed against `docker compose up --build` at both viewports.
- **Still open:** Q573 to Q577 and Q584 for Jon to override, in particular Q574 (titles never carry a summary) and Q584 (footer links keep their focus).

## 2026-12-06: CHG-061 Moderation edits

Moderators can now edit held content instead of only approving or rejecting it, and the edit is redaction only: every removed part reads `[removed]`, and the API refuses anything that adds or reorders words.

- **What:** `POST /api/moderation/items/{kind}/{id}/edit` publishes the redacted text as an approval does, records an `edit_approve` decision and a `moderation_edit` row with the original text, both hashes and the reason, and is limited to 30 edits an hour per Moderator. Every reader of the item sees "Edited by a moderator"; the author, Moderators and Admins also see why and the original for 30 days. The author can appeal the edit once: a different Moderator or an Admin restores the original or keeps the edit, which restarts the 30 days. The purge, export and erasure handle the original text, and the Privacy Policy, Terms and Content Policy say so.
- **Why this shape:** redaction only (Q567), because a free edit would put words in an author's mouth under their name. The same `is_redaction` runs in Rust and TypeScript so the form can say at once what the API will refuse. The edited text replaces the item's columns, so every existing read (queue, Home, search, notifications) shows only the edited text without changing.
- **What went wrong:** the first build session ran out of budget and opened the PR as partial. A follow-up on the same PR added the Appeals card's edit view ("Restore Original" and "Keep Edit"), the author's edit lines in the appeal form, the legal text, `e2e/moderation-edit.spec.ts` with axe in both themes, the unit and axe tests the proposal listed, a few stronger API tests (concurrent edits, the rate limit under a race, bound SQL, the feed), and the living-spec merge. A reply's badge also moved after its time, with the note under its body, as AC-009-78 says.
- **Tests:** the full `cargo test` against Postgres 17, and the full web suite with `tsc`, ESLint and the build clean. The E2E file runs in CI at both viewports on a fresh author account.
- **Security review fix:** the first version made Take Down `409` while an appeal of the edit was open, so an author could keep harmful edited content public by appealing, until a different Moderator or an Admin acted. Now an appeal never blocks a safety action: Take Down locks the item, closes the open appeal of the edit in the same transaction (a new `closed` status, linked to the take-down's decision row, which is what notifies the author), and the closed appeal doesn't use up the item's one appeal, so the take-down can still be appealed. That needed the once-per-item unique indexes to become once per item and kind (two small migrations). The next security review found the hole this left: the editing Moderator could take the item down to get rid of the appeal of their own edit. So an overturned take-down now reopens the edit's appeal, and the take-down restarts the original's 30 days. The review after that found the same hole one step earlier, a take-down before the author appeals, so an item now gets one appeal of each kind, edit and rejection, rather than one in all. The last hole was timing: a take-down late in the original's 30 days, overturned after they ran out, left the edit published with the original gone. Now every take-down of an edited item restarts the original's 30 days (or deletes it if they'd already run out), and an overturn restarts them again.
- **Still open:** Q566 to Q572, Q606 to Q611 and Q641 for Jon to override, especially Q567 (redaction only), Q569 (who sees why and the original), Q570 (appeals of edits) and Q607 (the take-down's appeal slot).

## 2026-12-06: CHG-064 built (a real 404 for unknown pages)

- **What:** the server stopped answering "soft 404s". A path that isn't an API route, isn't a file and matches no page route now gets the same `index.html` with `404`, `Cache-Control: no-store`, `text/html; charset=utf-8` and no validators, so crawlers, link checkers, `curl -I` and stale `/assets/index-<old>.js` requests see the truth while the SPA still shows "Page not found". Pages, their own "not found" cards (`/bots/no-such-bot`, `/kb/not-a-number`) and every `/api` answer are unchanged.
- **Why this shape:** the API can't read `App.tsx`, so the route patterns live once more in `config/spa-routes.json` (already copied into both Docker Rust stages) and a web unit test reads `App.tsx` as text and fails on any difference. The matcher copies React Router 7's `matchRoutes` (trailing slashes, ASCII case, per-segment `decodeURIComponent` or none, one non-empty segment per parameter) rather than approximating it, because a `404` on a real page would be worse than the old `200`. One case table, `apps/api/src/spa_cases.json`, drives both the Rust tests and a web test that runs React Router's own `matchRoutes` over it, so the two can't drift silently. In `spa.rs`, `ServeDir`'s fallback is an axum `Router` around `ServeFile` with one middleware that strips conditional and `Range` headers for non-matching paths and then rewrites the `200` into the `404`, so a `404` is never a `304` or a `206`, and a missing `index.html` still gives `ServeFile`'s own `404`.
- **What went wrong:** nothing structural. The percent-decoder needed an explicit hex-digit check, since `u8::from_str_radix("+1", 16)` succeeds where `decodeURIComponent("%+1")` throws.
- **Tests:** 1107 Rust tests green against Postgres 17 (16 new or reworked across `spa.rs` and `main.rs`); 1012 web unit tests green, `tsc` and ESLint clean. The whole Playwright suite (404 tests, fittingly) ran green against `docker compose up --build` at both viewports, including the new `e2e/unknown-page-status.spec.ts` and the `404` in `e2e/not-found.spec.ts`; AC-002-12's axe run on `/no-such-page/at-all` passes on the `404`.
- **Still open:** Q585 to Q590 for Jon to override, especially Q587 (only a path's shape is checked, so a malformed ticket or article number stays `200` with the page's own card). Everything Q590 leaves out is its own change.

## 2026-12-06: Repeated page names are announced (issue #208)

- **What:** moving between two pages with the same name (`/tickets/bad1` to `/tickets/bad2`, both "Ticket Not Found") now announces the second one too: the shell keys the live region's text by the history entry, so each path change adds a new node. The "Something went wrong" page now tells the shell it's showing through a context ref instead of the shell reading `document.title` (Q591). Three new unit tests, the first two failing before the fix; 1062 web unit tests, `tsc`, ESLint and the build clean.

## 2026-12-06: CHG-065 built (badges on the search palette's ticket options)

- **What:** the search palette's ticket options now read like the queue's rows. Under the summary, a wrapping line shows the number, the priority chip (`P1 Critical`) and the state, and, signed in, the queue's one badge after it: "Checking", "Pending review" or "Not approved" for a ticket that isn't published, otherwise "Public" for a public one. Signed out or while sign-in is loading, no badge shows. No request, field or route was added.
- **Why this shape:** the badge is the queue's and Home's own `StateWithBadge`, so the three lists can't disagree, and "signed in" is the `roles` prop the shell already passes, so `AppShell.tsx` (PR #209's file) is untouched. The chip is a copy of the queue's private `PriorityChip`, because moving it would edit `TicketQueuePage.tsx`, which CHG-063's build edits. It has a guard so a value outside `P1`–`P4` (including `constructor`) shows nothing.
- **What went wrong:** the unit test that pins the chip's classes failed on the first build: `cn`'s tailwind-merge read `text-caption` and `text-priority-p1` as the same `text-*` group and dropped the size, the same trap CHG-059's `AssigneeText` hit. The palette's chip joins its classes as a plain string. The queue's own `PriorityChip` has the same `cn` call and renders without `text-caption` today; that fix belongs with the change that merges the two chips (Q595).
- **Tests:** 1072 web unit tests green (10 new in `SearchPalette.test.tsx`, with axe in both themes at both widths and on active and inactive options), `tsc` and ESLint clean. Against `docker compose up --build`, the new `e2e/search-palette-badges.spec.ts` (signed-out chip, signed-in "Public", a `spicy-hold` ticket's "Pending review", axe in both themes, no horizontal scroll at 390px) and the unchanged `e2e/global-search.spec.ts` passed at both viewports (16 tests).
- **Still open:** Q592 to Q595 for Jon to override, in particular Q593 (code and label in the chip, and the palette's own copy of it until CHG-063 merges).

## 2026-12-06: CHG-066 built (security headers on every response)

- **What:** every response the server sends now carries a strict `'self'` Content-Security-Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, a Permissions-Policy and `same-origin` COOP and CORP: API JSON and its errors, the `408` and panic `500`, `index.html` with `200` or `404`, static files and their `304`s. Another site can't frame the app, and a future slip in a renderer can't run script.
- **Why this shape:** one `map_response` layer, outermost in `with_layers`, sees every response without touching bodies, so the chat's stream still streams. It sets a header only when a route hasn't, so the export's own `nosniff` stays one header. The policy needed nothing loosened: CHG-055's `theme-init.js` file and a bundle with no inline style or `eval` were already ready for it.
- **What went wrong:** two things. CHG-064's `ac_002_45_unknown_paths_get_index_with_404_and_no_store` checks that no header value contains `script` (proof the path isn't echoed), and the policy's own `script-src` tripped it; the test now checks AC-002-50's headers equal their fixed values and keeps the echo check for every other header. And the first framing test passed for the wrong reason: Chromium's local network access check refused to let `http://framer.test/` frame `localhost` before any request was sent. The spec turns that check off for its file and asserts the app answered and the browser blocked the frame with `ERR_BLOCKED_BY_RESPONSE`.
- **Tests:** 1116 Rust tests green against Postgres (5 new in `security_headers.rs`, 4 new in `main.rs`, 1 reworked). Against `docker compose up --build`, the whole Playwright suite (440 tests, 12 new in `e2e/security-headers.spec.ts`, at both viewports) passes under the headers, the export's `blob:` download and every sign-in, sign-out and state-changing flow included.
- **Still open:** Q596 to Q600 for Jon to override, in particular Q598 (a strict `'self'` policy with no report endpoint). Everything Q600 leaves out (HSTS, CSP reports, Trusted Types, COEP) is its own change.

## 2026-12-06: CHG-067 built (Knowledge Base matches in the chat)

- **What:** "Ask an Agent" now shows a "From the Knowledge Base" card under the latest agent reply: up to 3 published articles that match the bot's message, each a link to its page with its number and category. A complete reply gets them, and so do the "today's allowance" and "budget paused" refusals, where they're the only help on offer. The polite live region adds "1 matching Knowledge Base article." (or `n` of them) after the reply.
- **Why this shape:** the server already holds the bot's message, so the lookup runs there, on the stored text, with the same `match_terms` and `matching_articles` Submit a Ticket uses. Nothing is stored and no new trip carries chat text, so the Privacy Policy, export and erasure stay true as written. `GET /api/chat` works the card out again for the last exchange only, so an unpublished article drops out at the next load. The lookup runs after the messages commit, never under the account's advisory lock.
- **What went wrong:** two small things. `kb::ArticleDto`'s fields are private to `kb.rs`, which the change said not to edit, so `chat.rs` has its own `KbArticleDto` with the same JSON, and a test pins the five keys. The "lookup ran" and "lock released" tests needed a way to see a query without timing guesses: each holds an `ACCESS EXCLUSIVE` lock on `kb_article`, so a lookup shows up as a waiting lock in `pg_locks`, and a reply that ends while the table is locked proves no lookup ran. An edit-follows test first retitled KB0000001 to a title without the message's words, and it fell out of the top 3; the test now keeps the words.
- **Tests:** 1130 Rust tests green against Postgres 17 (14 new in `chat/tests/kb_matches.rs`; the exact `end` comparisons and the log field list in `chat/tests.rs` gained `articles` and `kb_articles`, as AC-010-10 and AC-010-16 now say). 1087 web unit tests green (2 new in `chat-api.test.ts`, 10 new in `ChatPanel.test.tsx`, with axe in both themes at both widths), `tsc` and ESLint clean. Against `docker compose up --build`, `e2e/chat-kb-matches.spec.ts` passes at both viewports, and `chat.spec.ts` and `chat-to-ticket.spec.ts` still pass.
- **Still open:** Q601 to Q605 for Jon to override, in particular Q602 (matching on the server from the stored message, with no Privacy Policy change). Everything Q605 leaves out (retrieval in the prompt, "This fixed it" in the chat, articles under earlier replies) is its own change.

## 2026-12-06: CHG-068 built (actions in the search palette)

- **What:** the search palette now has an "Actions" group after "Pages", with "Ask an Agent" and "Switch to dark theme" (or "Switch to light theme"). Below 1280px the top bar has no "Ask an Agent" button and the theme toggle is in the drawer, so every page can now open the chat or switch the theme, at every width, with Ctrl/⌘ K and Enter. "chat", "dark" and "light" work as keywords.
- **Why this shape:** the two actions are a fixed list in `lib/site-search.ts`, matched by the same substring rule as "Pages", so the unit tests pin labels and matching without rendering. The palette renders outside the chat panel's context provider, so the shell passes `onAskAgent` rather than moving the provider. `closeSearch` was split so the shell works out the palette's focus-return target once, then gives it to `chatApi.open`, and the panel returns focus there on close. The theme action calls the toggle's own `setTheme`, so it follows the toggle's storage rule and needs no Privacy Policy change.
- **What went wrong:** the proposal said only one existing test would change, but `AC-002-26 keeps nothing after it closes` also checks the groups of a reopened empty palette, so it now expects "Actions" too. Three of the new tests needed fixing on their first run. "k" matches the "dark theme" keyword as well as "Ask an Agent", so the test uses "n". The width stub answers every media query, so the system theme reads dark at desktop width. "ag" also finds a bot, and the status count includes it.
- **Tests:** 1106 web unit tests green (4 new in `site-search.test.ts`, 11 new and 2 changed in `SearchPalette.test.tsx`, 4 new in `AppShell.test.tsx`), `tsc`, ESLint and `npm run build` clean. Against `docker compose up --build`, the new `e2e/search-palette-actions.spec.ts` passes at both viewports, and `global-search.spec.ts`, `theme.spec.ts`, `chat.spec.ts` and `search-palette-badges.spec.ts` still pass.
- **Still open:** Q612 to Q616 for Jon to override. Everything Q616 leaves out (more actions, a "/" shortcut, `>` scopes, fuzzy matching) is its own change.

## 2026-12-06: CHG-069 built (the Knowledge Base full-text index)

- **What:** every KB search and match lookup used to build every published article's full-text document on each request. `kb_article` now stores both documents as generated `tsvector` columns (`match_doc` for matches, `search_doc` for `/kb` search), with partial `GIN` indexes and one `pg_trgm` index on title and summary for the substring arm. `MATCH_SQL` and `SEARCH_SQL` read the stored columns. Submit a Ticket, the chat and `/kb` return the same rows in the same order. Closes issue #109.
- **How it was proved:** the old statements are kept in the tests as oracles. Twelve inputs (stemming, stop words only, operator characters, 12 terms, substring only, an unpublished article, wildcards), each in three categories, return the same rows in the same order from both. A second test checks that every stored document equals the old expression, `concat_ws` and all. The plan tests build 2,200 synthetic articles of about 1,300 characters each in one `generate_series` insert, then read the custom and the generic (`GENERIC_PLAN`) JSON plans.
- **What went wrong:** the first plan tests got sequential scans, even with `enable_seqscan` off in a debugging session. The proposal's "after `ANALYZE`" wasn't enough: right after a bulk insert, a `GIN` index's new entries sit in its pending list, and the planner prices the index too high to use until a `VACUUM` flushes them. It started working by itself in the debug schema once autovacuum ran. The test now runs `VACUUM ANALYZE`, and SPEC-001 records the change as a built note on AC-001-78. Also, the first approval-and-restore test picked a "removed" word from the seed summary that also appeared in the article's body, so it still matched. The test now uses two revisions with words of its own: approve, replace, restore.
- **Tests:** 1138 Rust tests green against Postgres 17.6 (8 new in `kb.rs`). `ac_001_1_without_terms_the_list_skips_full_text_and_keeps_the_order` now binds `%%` instead of `NULL`, because `SEARCH_SQL` no longer accepts an unbound pattern. No web, E2E or axe change.
- **Still open:** Q617 to Q621 for Jon to override. A trigram index for `LIST_SQL`'s substring-only search, `CREATE INDEX CONCURRENTLY` and other ranking or language options are out of scope (Q621).

## 2026-12-06: CHG-070 built (chat replies that use the Knowledge Base)

- **What:** "Ask an Agent" and the Knowledge Base card now agree. After the input screen passes and before the model is called, the reply task runs CHG-067's lookup once, reads those articles' resolutions, and appends them to `system` as reference text under rule 9 (`chat-2026-12-06`). Each field is folded to one line and cut (120, 280 and 600 characters), and the block never passes 3,300 characters. `accept()` reserves for that largest block up front, the reply line counts `kb_references`, and the `fake` ends its reply with "KB0000001 has the full fix." when the prompt lists that article.
- **Why this shape:** the lookup already existed. Moving it before the call means the model reads exactly the articles the card shows, with no second match. It runs after `accept()` commits and after the input screen, so it never holds the account's lock and a flagged message runs no query. It counts toward the first-delta limit, so a slow database fails the reply before any call is made rather than after the deadline has already gone.
- **What went wrong:** the proposal said `ac_010_49_screened_withheld_failed_and_stopped_carry_none` would pass unchanged, but it held `kb_article`'s lock while sending `llm-flag-out`, `llm-down` and `llm-slow` messages, which now look up before their call. It now holds the lock only for the input-screen cases, and checks that the others still end with `[]`. `ac_010_14_concurrent_requests_cannot_overspend` sized its envelope from the old reservation, so all 4 requests were refused; it now uses AC-010-55's amount. Two of the new tests failed on their first run. One looked for "KB0000001" in `system`, but rule 9 itself names KB0000001 as its example. The other checked the account's advisory lock as "u1", and advisory locks are database-wide, so a parallel test's "u1" sometimes held it. The tests now use their own subjects, and so does the changed CHG-067 test.
- **Tests:** 1162 Rust tests green in `api-test` against Postgres (13 new in `chat/tests/kb_references.rs`, 5 in `chat/prompt.rs`, 2 in `llm/fake.rs`; 5 changed). Against `docker compose up --build`, the new `e2e/chat-kb-replies.spec.ts` passes at both viewports with axe in both themes, and `chat.spec.ts`, `chat-kb-matches.spec.ts` and `chat-to-ticket.spec.ts` still pass. `tsc` and ESLint are clean on the new spec.
- **Still open:** Q622 to Q627 for Jon to override, in particular Q623 (articles in `system`, folded and cut) and Q625 (no Privacy Policy line). Seeing the real model use the articles needs `LLM_BACKEND=openrouter` locally or the opt-in eval, which costs a few cents of Jon's keys. Everything Q627 leaves out is its own change.

## 2026-12-06: CHG-071 built (the unread count in the browser tab's title)

- **What:** signed in with unread notifications, every page's title now starts with the bell's count: "(3) Ticket Queue · Human Help Desk", "(99+) …" from 100. A tab in the background now fetches the count every 5 minutes instead of not at all, so its title follows new replies while you work elsewhere. Signing out drops the prefix at once, and the "Something went wrong" page keeps its plain title.
- **Why this shape:** the bell already owns the count, its one-request rule, offline, `401` and sign-out. It reports what it holds through an optional `onUnreadChange`, and the shell keeps it in state for the title, so the badge and the title can't disagree and there's no second request. The prefix is a pure function in `lib/page-title.ts`, so the format and the rejected values (0, negatives, fractions, `NaN`, infinity) are unit tests. The bell's one interval now restarts on every `visibilitychange` with 60 s or 5 min.
- **What went wrong:** two timing traps. First, "signing out drops the prefix at once" failed: the bell reported 0 from a passive effect, one commit after it disappeared, so the title lagged. It now reports from a layout effect, so the shell re-renders before the browser paints. Second, the plan's "set the error title while `errorShown` is true" would have kept "Something Went Wrong" after moving away: `ServerErrorPage` clears the flag in a passive cleanup, which runs after the shell's layout effect on the new path. The title effect now remembers the path it last titled and keeps the error title only while the path is unchanged; the new AppShell test covers leaving the error page.
- **Tests:** 1121 web unit tests green (3 new in `page-title.test.ts`, 6 new and 1 renamed in `NotificationBell.test.tsx`, 6 new in `AppShell.test.tsx`), `tsc` and ESLint clean. Against `docker compose up --build`, the new `e2e/title-unread-count.spec.ts` passes at both viewports, and `page-changes.spec.ts` and `notifications.spec.ts` still pass.
- **Still open:** Q628 to Q632 for Jon to override, in particular Q629 (the count first, no prefix on the error page) and Q630 (5 minutes while hidden). A favicon badge and sharing one count across tabs are their own changes (Q632).

## 2026-12-06: static SQL for the two session lookups (issue #241)

- **What:** `Auth::lookup` in `apps/api/src/auth.rs` no longer builds its SQL with `format!`. The touching lookup (every request) and the read-only one (the unread count, AC-002-58) are now two whole `&'static str` literals with the same predicate and columns, and a new unit test fails if the copies drift. Behavior is unchanged. SPEC-002's CHG-071 section now says the count route uses the untouched lookup. Found by the CHG-071 security review on PR #236 (Low). Decision Q640.

## 2026-12-06: Format characters dropped from chat article text (issue #239)

- **What:** `fold()` in `chat/prompt.rs`, which flattens each Knowledge Base field before it goes into the chat model's `system` prompt, now drops every Unicode format character (`Cf`): zero-width spaces and joiners, bidi overrides and isolates, the BOM and the rest of Unicode 16.0's list, from a small range table with no new crate. Review on #240 added a second table for invisible scalars outside `Cf` (variation selectors, which can smuggle bytes, Hangul fillers, the blank braille pattern, the reserved default-ignorables up to U+E0FFF and a few more). The model now gets no text a reader can't see. Bidi controls only change how text is drawn, so the Moderator's own view still needs #218 (Q639). Found by the CHG-070 security review on PR #235 (Low 2).
- **Trade-off:** dropping, not replacing with a space, keeps a word split by a zero-width space whole. A joined emoji reaches the model as its parts, which is fine for model input; stored text and every page are unchanged.
- **Tests:** two new `chat::prompt` unit tests, `ac_010_53_format_characters_are_dropped` (U+200B inside a word, U+202E, isolates, ZWJ, every range's ends in both tables, variation-selector smuggling, through `references_block`) and `ac_010_53_ordinary_text_is_unchanged`, run in the `api-test` image.

## 2026-12-06: One invisible-character table for the generator and the chat (issue #242)

- **What:** the two copies of the invisible-character table are now one, `text::is_invisible` in a new `apps/api/src/text.rs` (Unicode 16.0 `Cf` plus the rest of `Default_Ignorable_Code_Point` and U+2800). The chat's `fold()` uses it unchanged. The ticket generator's AC-006-62 check uses it instead of its own `Cf`-only `is_format_char`, so it now also refuses variation selectors, Hangul fillers, the blank braille pattern and the reserved default-ignorables (Q642). Found by the security review on PR #240 (Low 2).
- **Trade-off:** a generated emoji with its presentation selector (U+FE0F) now ends the run `invalid_output`; the next slot tries again. The KB editor keeps its own list, which has an emoji exception and a client twin.
- **Tests:** the range-end and neighbour checks moved to two `text.rs` unit tests; `chat::prompt` keeps one dropped scalar of each kind and the kept neighbours; a new generator test, `ac_006_62_rejects_invisible_characters_outside_cf`, pins the wider check. The full `cargo test` ran in the `api-test` image against Postgres 17.6.

## 2026-12-07: CHG-072 built (the "/" shortcut for search, with an off switch)

- **What:** "/" now opens the search palette from any page, as Ctrl/⌘ K does, unless focus is in a field (any `input`, `textarea`, `select` or contenteditable) or a dialog is open. It's on by default and turns off in two places: the palette's third action ("Turn off the / shortcut", for every reader) and a "Keyboard shortcuts" checkbox on Settings. The choice is `localStorage["hhd.shortcut.slash"] = "off"`, or no key; the Privacy Policy says so (dated 2026-12-07). Both triggers' `aria-keyshortcuts` name "/" only while it's on.
- **Why this shape:** WCAG 2.2 SC 2.1.4 needs a one-character shortcut to be switchable off, and a switch that resets every visit doesn't help a speech-input user, so it's stored in the browser on `lib/theme.ts`'s pattern. The "/" branch lives in the shell's existing listener and reuses `openSearch`, so focus return is the palette's own rule. A `[aria-modal="true"], dialog[open]` check covers dialogs a page adds later.
- **What went wrong:** jsdom doesn't implement `isContentEditable` (it's `undefined`), so `isTypingTarget` returned `undefined` rather than `false` for plain elements; it now compares with `=== true`. In the E2E, the chat's message field only exists signed in, so the "typed in the chat" test signs in first. Bumping the Privacy Policy's date moved eight older tests that pin it.
- **Tests:** 1182 web unit tests green (5 new in `slash-shortcut.test.ts`, 7 new in `AppShell.test.tsx`, 4 new and 2 reworked in `SearchPalette.test.tsx`, 2 new and 2 reworked in `site-search.test.ts`, 5 new in `SettingsPage.test.tsx`, 1 new in `legal-content.test.ts`), `tsc`, ESLint and the build clean. Against `docker compose up --build`, the new `e2e/slash-shortcut.spec.ts` passes at both viewports, with `global-search`, `search-palette-actions`, `account-menu` and `legal` unchanged and green.
- **Still open:** Q633 to Q638 for Jon to override, in particular Q635 (on by default, the switch in the palette and Settings) and Q636 (no visible "/" hint).

## 2026-12-07: CHG-063 built (the "Contacting the human…" loading line)

- **What:** design-spec §7's last unbuilt half. A page whose main content is still loading after 1 s now shows the mascot and "Contacting the human…", and at 5 s "Waiting for the human to finish their thought…". It's one component, `LoadingLine`, placed by 14 pages in their waiting states; Home, a bot's activity and other sections don't get it. The Moderation, KB editor, revision and compare skeletons, which said nothing to a screen reader, gained a visually hidden status ("Loading the moderation queue…", "Checking your sign-in…" and so on). The line itself is never announced.
- **Why this shape:** the hard part was AC-002-40's single wait. Moderation and the KB editor check sign-in, then load data, so two different waiting states mount one after the other. A module-level record keyed by `location.key` counts the lines mounted; the last one to unmount closes the wait in a microtask, so a waiting state mounted in the same commit keeps the start, and anything rendered in between (an error, then Retry) starts again at 0. A `location.key` change while the same skeleton stays mounted (a queue filter) resets it during render.
- **What went wrong:** the E2E's axe tests hung for 30 s: `page.clock` was paused so the 1 s and 5 s are exact, and axe-core schedules its own timers. The test now resumes the clock just before axe. Prettier, run by reflex, reformatted four whole files; the repo doesn't use it, so they were reset and edited again.
- **Tests:** 1198 web unit tests green (10 new in `LoadingLine.test.tsx`, 30 in `pages/loading-line.test.tsx`; no existing test changed), `tsc` and ESLint clean. Against `docker compose up --build`, the new `e2e/loading-line.spec.ts` passes at both viewports with axe in both themes, and `a11y`, `status`, `kb`, `kb-article`, `kb-editor`, `kb-revisions`, `moderation`, `notifications`, `error-states` and `admin-agents` still pass (152 tests).
- **Still open:** Q578 to Q583 for Jon to override, in particular Q579 (which waiting states get the line) and Q581 (the line isn't announced). The mascot artwork (Q122) and everything Q583 leaves out are their own changes.

## 2026-12-07: CHG-073 built ("This fixed it" in the chat's Knowledge Base card)

- **What:** each article in the chat's "From the Knowledge Base" card now has "This fixed it". A press goes through a new `recordFixedIt(number)` in `lib/kb-feedback.ts`: with no stored answer on this device it sends CHG-004's anonymous `{"helpful":true}` vote through `sendFeedback` (no credentials, nothing from the chat) and stores `yes` in CHG-045's `hhd.kb.feedback.<number>`; with an answer stored it sends nothing. The buttons go and a focused line confirms ("Glad “<title>” fixed it."), with CHG-045's dashboard joke only when the press counted. The Privacy Policy's "This fixed it" bullet now names the chat.
- **Why this shape:** the genre's "Did this solve your problem?" moment, finished with the vote and memory the site already has, so one device votes once per article wherever it votes. The confirmation lives in `KbCard`'s own state, so it goes with the card on `start`, "Clear chat" or unmount without any extra wiring; the panel's announcement, transcript and "Turn into a ticket" are untouched.
- **What went wrong:** nothing major. As CHG-045 found, jsdom (like Chrome) puts a space before the visually hidden ": <title>" in the button's name, so the unit tests match the name with a function that tolerates it, rather than a RegExp that would choke on a title full of markup. The proposal's two E2E tests each send one chat message on a fresh account, so the per-account limit is never close.
- **Tests:** 1199 web unit tests green (5 new in `kb-feedback.test.ts`, 11 new in `ChatPanel.test.tsx`, 1 new and 1 reworked in `legal-content.test.ts`; CHG-067's ten `AC-010-51` tests unchanged), `tsc`, ESLint and the build clean. Against `docker compose up --build`, the new `e2e/chat-kb-fixed-it.spec.ts` passes at both viewports, with `chat-kb-matches`, `kb-matches` and `legal` unchanged and green.
- **Still open:** Q643 to Q648 for Jon to override, in particular Q645 (only the card changes, focus moves to the confirmation) and Q644 (the vote stays the anonymous yes, sent without credentials).

## 2026-12-07: CHG-074 built (who's signed in, at the foot of the desktop sidebar)

- **What:** from 1280 px, signed in, the sidebar now ends with one link to `/account`: a 32 px initials avatar, the display name and the role label ("Your account: Test Moderator, Moderator" to a screen reader). It's design-spec §4's last unbuilt item. Nothing shows signed out, while `GET /api/me` is pending, or below 1280 px, and the email never does.
- **Why this shape:** a new `Sidebar` component calls `useMe()` once and hands the account to `NavList` and `SidebarIdentity`, so the shell still sends four `GET /api/me` per page, in the same order. `NavList` now takes the account as a prop, and the drawer reads its own as before. The initials and the label are the account menu's `initials` and `roleLabel`, so the two can't disagree.
- **What went wrong:** the accessible name took three tries. With `sr-only` spans for "Your account: " and ", ", Chrome read "Test Moderator , Moderator": `sr-only` is absolutely positioned, which the accessible-name algorithm treats as a block and pads with a space. An `aria-label` with the exact string fixed the name but failed axe's `label-content-name-mismatch` on `/account` and the account pages. The working version keeps "Your account: " `sr-only` and makes the comma an inline, transparent span at the end of the name's line. jsdom has no user-agent sheet, so every span is a block to it; a small test helper (`src/test/inline-spans.ts`) draws spans inline and flex items as blocks so the unit tests read the browser's name. A blanket search-and-replace in a test file also changed an unrelated footer count, which the full run caught.
- **Tests:** 1200 web unit tests green (13 new in `SidebarIdentity.test.tsx`, 5 new in `AppShell.test.tsx`; two existing Moderation-item tests now wait for "Bot" in the `banner`, since the name also shows in the sidebar), `tsc` and ESLint clean. Against `docker compose up --build`: the new `e2e/sidebar-identity.spec.ts` plus account-menu, account-type, account, sign-in, nav-drawer, page-changes, title-unread-count, theme and a11y, 184 passed in both projects.
- **Still open:** Q649 to Q653 for Jon to override, in particular Q650 (one link to `/account`, desktop only) and Q651 (no new request, no Privacy Policy change).

## 2026-12-07: CHG-075 built (each page's code loads when it's first opened)

- **What:** the web app no longer ships as one file. 21 page components (20 page modules) now load through `lazyPage` and a literal `import()`, so Vite writes one file per page; Home, Not Found, Something went wrong and the shell stay in the entry. The entry file went from **618.5 kB (177.2 kB gzipped) to 434.9 kB (134.7 kB gzipped)**, and Vite's "Some chunks are larger than 500 kB" warning is gone. A new `chunkBudget` Vite plugin fails the build if any JavaScript file passes 500 kB, so growth back past Vite's own number is a decision, not an accident.
- **Why this shape:** a page change keeps the current page until the next one's code arrives (React Router 7 already wraps navigation in `startTransition`), so there's no blank flash; only the first page of a visit, which has nothing to keep, shows "Loading the page…" and the loading line. A file that fails (most likely an old hash after a deploy) shows the existing Something went wrong page with Reload Page.
- **What went wrong:** three surprises from React 19. First, a Suspense boundary that has shown its fallback holds back the reveal for 300 ms on a timer (`FALLBACK_THROTTLE_MS`); under the E2E's paused `page.clock` that timer never fires, and in real use it adds 300 ms to every deep link. So the first page waits *without* Suspense: `lazyPage` renders `PageLoading` itself and re-renders when the load settles, and only later page changes suspend (inside a transition, where the throttle doesn't apply). Second, "drop a rejected load so the next render retries" loops: React re-renders after a rejection, which started a new load, which failed again. The failure is now kept for the history entry (`location.key`) it happened on, so staying shows the error page and only a page change retries. Third, `use()` inside a synchronous `act` never flushes its retry in jsdom; the new unit tests render inside an awaited `act`. Also, Prettier (not configured in this repo) rewrote a test file's quotes again; it was rewritten by hand.
- **Tests:** 1241 web unit tests green (5 new in `lazy-page.test.tsx`, 5 in `PageLoading.test.tsx`, 5 in `test/code-splitting.test.tsx`, 4 in `test/chunk-budget.test.ts`; no existing test changed, `test/setup.ts` preloads every page in a `beforeAll`), `tsc` and ESLint clean, `npm run build` with no size warning. Against `docker compose up --build`, the new `e2e/code-splitting.spec.ts` passes at both viewports (6 tests each, axe in both themes), and the whole Playwright suite passes (514 tests), `loading-line.spec.ts` unchanged.
- **Still open:** Q661 to Q666 for Jon to override, in particular Q663 (keep the current page during a page change; no automatic reload after a deploy) and Q664 (the 500 kB limit). Prefetching, vendor chunks and long-lived caching for `/assets/` are their own changes (Q666).

## 2026-12-07: CHG-076 built (how long browsers keep the app's files)

- **What:** the server now sends one fixed `Cache-Control` on every `200`, `206` and `304` from the static directory: `public, max-age=31536000, immutable` for `/assets/` (Vite's hashed files) and `no-cache` for `index.html` and everything else (`/theme-init.js`). Before, it sent none, so browsers guessed a lifetime and an old `index.html` could outlive a deploy and ask for page files the new image no longer has.
- **Why this shape:** one pure function, `cache_control(path, status)`, picks the value, and a middleware around the static service fills it in only when the answer has none. The `index.html` fallback sets its own `no-cache` first, so a page route can never come out `immutable`, and the unknown-page `404` keeps `no-store`. `/api` routes are matched before the fallback, so they never see the layer. `spa::service` now returns a `Router` instead of a `ServeDir`; `main.rs` mounts it unchanged.
- **What went wrong:** nothing much. The only design wrinkle was that `/` and `/index.html` come from `ServeDir` itself, not the fallback, so they get `no-cache` from the path rule rather than from `set_status`; the tests cover both routes in.
- **Tests:** 8 new Rust tests (2 in `spa.rs`, 6 in `main.rs`) green alongside every existing non-Postgres API test (the Postgres ones need `DATABASE_URL`, which CI sets); 2 new web unit tests in `test/static-files.test.ts`. Against `docker compose up --build`, the new `e2e/static-caching.spec.ts` (desktop only) plus `security-headers`, `unknown-page-status` and `code-splitting` all pass.
- **Still open:** Q667 to Q671 for Jon to override. Keeping the previous release's files after a deploy, compression and Cloudflare cache rules are their own changes (Q671).

## 2026-12-07: CHG-077 built ("Clear filters" on the Ticket Queue)

- **What:** while the filter text, Show, Assignee (Agents), Type or Priority is applied, the queue's menu row ends with a `ghost` "Clear filters", and a filtered empty panel offers a `secondary` one before "Submit a Ticket", signed in and out. A press makes the URL the tab and Sort only (one new history entry, so Back brings the filters back), empties the field, typed text included, loads the list once and moves focus to the first menu (Show signed in, Type signed out).
- **Why this shape:** `filtersApplied` reads the same parsed values the page sends, so an ignored `type=bogus` or a User's `assignee=me` can't show the button. `clearFilters` goes through the existing `update`, which writes `wanted.current` before the URL, so it's one request and can't be undone by a stale render. No API, request kind or stored value changed.
- **What went wrong:** nothing major. One of the new unit tests expected Back to land on a normalized URL; it lands on the URL exactly as first opened, which is right, so the test was fixed. Playwright matches a string name as a case-insensitive substring, so `ticket-queue.spec.ts`'s `filter` helper now asks for "Filter" with `exact: true`, as the proposal planned.
- **Tests:** 1300 web unit tests green (43 new cases in `TicketQueuePage.test.tsx`, no existing assertion changed), `tsc`, ESLint and `npm run build` clean. Against `docker compose up --build`, `e2e/queue-clear-filters.spec.ts` and `e2e/ticket-queue.spec.ts` pass at both viewports (32 tests).
- **Still open:** Q672 to Q676 for Jon to override, in particular Q672 (this change next) and Q673 (it clears the filter text, Show, Assignee, Type and Priority, and keeps the tab and Sort).

## 2026-12-07: Factory upgraded to 0.6.9

- **What:** `copier update` from v0.6.6 to v0.6.9 (the PR started at 0.6.8 and moved to 0.6.9 when it was tagged). The reviewer gets 60 turns, up from 40, after the large gated build PRs (#69, #72) finished their reviews in 41 or 42 turns and then failed. The `No tests deleted or skipped` gate now matches test-framework skips only, so Rust's `Iterator::skip` no longer stalls a PR (#76).
- **Build PRs open up to date (0.6.9):** the builder merges `main` right before it opens a PR, so a build PR no longer opens conflicting and sits at 0 checks, as #84 and #89 did until `main` was merged by hand. The conflict sweep now also runs right after each build, not only when `main` moves or on the three-hour schedule.
- **Telemetry:** the collector now runs as a plain job with `environment: telemetry` that calls the factory's telemetry action (0.6.7). This upgrade replaces #63, which made the same change at 0.6.7 (Q192, Q677).
- **Also:** `.gitattributes` is a gated path, since a `-diff` attribute could hide test changes from the gate. `.github/actions/` is a security path.

## 2026-12-07: CHG-078 built ("Clear filter" on Agent access)

- **What:** while a name filter is applied, `/admin/agents` shows a `ghost` "Clear filter" button right after "Filter". A press keeps the list (Agents or Agent turned off), drops `q` and `page`, empties the field and moves focus to it. The page's own flow ("filter by the reported name, turn Agent off") no longer ends in "No names match …" with nothing to press, and it was the last filtered list on the site without a way back.
- **Why this shape:** the button reads the same parsed `q` the page sends, so whitespace-only `q` or text typed but not applied never shows it. One `navigate` to `href({ status, q: '', page: 1 })` gives one history entry and one list load; the existing list effect already closes an open reason form. The button goes away once pressed, so focus moves to the field instead of falling to `<body>`.
- **What went wrong:** little. Two test-only snags: a `waitFor(... 'Loading…' gone)` passed immediately while `GET /api/me` was still pending (nothing on screen said "Loading…" yet), so the tests now wait for the search form first; and `as const` option tuples didn't fit the stub's mutable `unknown[]` under `tsc -b`, so they're typed as `[string, Opts][]`. The E2E signs in from `/kb` and then opens the filtered URL, rather than relying on the sign-in return path.
- **Tests:** 1287 web unit tests green (11 new `AC-003-73` tests in `AdminAgentsPage.test.tsx`, one assertion added to the non-Admin `AC-003-60` test), `tsc`, ESLint and `npm run build` clean. Against `docker compose up --build`, the new `e2e/admin-agents-clear-filter.spec.ts` (3 tests, axe in both themes) and the unchanged `e2e/admin-agents.spec.ts` pass in both projects (8 passed).
- **Still open:** Q678 to Q682 for Jon to override, in particular Q680 (one button, in the form, focus to the field).

## 2026-12-07: CHG-079 built (a warning before leaving with an unsent ticket or reply)

- **What:** while Submit a Ticket's Name, Role, Tenure, Summary or Description holds text other than whitespace (typed or from a chat draft), or the reply or internal-note field on Ticket Detail does, a reload, a closed tab, another address or a full-page link now shows the browser's own "Leave site?" dialog. It stops once the ticket is created or the reply is sent, and while "No ticket needed" replaces the form. A new `lib/use-leave-warning.ts` holds the only copy of the listener, and the KB editor's existing `beforeunload` effect moved onto it unchanged.
- **Why this shape:** `beforeunload` is the only thing that can stop a reload or a closed tab, and the browser's dialog is accessible and translated without any copy of ours. The listener exists only while there's text, so other pages keep the back/forward cache. In-app navigation would need a data router and a dialog of our own; that's its own change (Q687).
- **What went wrong:** nothing major. One unit test first looked for a `400`'s server message, but the reply client shows its own wording for a `body` error, so the test now checks the field is marked invalid. Playwright's `page.reload()` rejects when a `beforeunload` dialog is dismissed, so the E2E wraps it and reports whether the reload happened.
- **Tests:** 1333 web unit tests green (2 new in `use-leave-warning.test.tsx`, 7 in `NewTicketPage.test.tsx`, 5 in `TicketActivity.test.tsx`; no existing test changed), `tsc` and ESLint clean. Against `docker compose up --build`, the new `e2e/unsent-text-warning.spec.ts` passes (2 tests, run in both the mobile and desktop projects), and `tickets`, `ticket-replies`, `ticket-notes`, `kb-editor` and `chat-to-ticket` pass unchanged.
- **Review fixes:** the E2E first skipped the mobile project, but the test integrity gate rejects `test.skip`, so it runs at both widths, its ticket summary carries the project name so the runs don't collide, and AC-006-149 now says so. CI then failed on `AdminAgentsPage.test.tsx` `AC-003-73` with `window.matchMedia is not a function`: `useIsDesktop` in `AdminAgentsPage.tsx` and `TicketQueuePage.tsx` trusted a render-time check, and its effect ran after teardown removed `matchMedia`. The effect now checks again. Nothing changes in a browser; SPEC-006's CHG-079 design notes record it.
- **Still open:** Q683 to Q687 for Jon to override, in particular Q683 (this change next) and Q685 (the browser's own dialog, only on unload).

## 2026-12-07: CHG-080 built ("Copy Link" on Knowledge Base articles)

- **What:** a loaded `/kb/:number` now has a secondary "Copy Link" button in the title row, before "Edit Article", for every reader. A press writes `window.location.origin + '/kb/' + number` to the clipboard and says "Link copied." in an always-rendered status region; when the clipboard is missing or refuses, an alert shows the link in Mono to copy by hand. An article's link no longer has to come from the address bar, which mobile browsers hide and which can carry `#resolution` or someone else's query.
- **Why this shape:** the link is built from the page's own origin and the loaded article's number, so the domain move needs nothing and a crafted query or fragment never reaches the clipboard. The result is a line under the buttons, not a changed button label, so the button keeps one name; each press empties it first so a repeat press announces again. The title row's buttons sit in their own wrapping group, so at 390 px they drop below the H1 together.
- **What went wrong:** nothing notable. `userEvent.setup()` installs its own clipboard stub, so the unit tests redefine `navigator.clipboard` after `setup()`, as the proposal warned. The status region is a `div` that holds a `p` only when there's something to say, so the empty region adds no margin under the title.
- **Tests:** 1343 web unit tests green (13 new `AC-001-79`/`AC-001-80` cases in `KbArticlePage.test.tsx`, no existing assertion changed), `tsc`, ESLint and `npm run build` clean. Against `docker compose up --build`, the new `e2e/kb-copy-link.spec.ts` (reads the clipboard back; axe in both themes with the line and with the alert) passes in both projects, as do the unchanged `e2e/kb-article.spec.ts`, `e2e/a11y.spec.ts` and `e2e/kb-editor.spec.ts`.
- **Still open:** Q688 to Q692 for Jon to override, in particular Q689 (only the canonical link, built from the page's own origin).

## 2026-12-07: Domain bought: humanhelpdesk.fyi

- **What:** Jon bought `humanhelpdesk.fyi` in Cloudflare Registrar, so it's on Cloudflare DNS from day one. The plan had always said `humanhelpdesk.com`, but that turned out to be registered in 2019 and parked for sale by a domain investor.
- **Why `.fyi`:** it was the cheapest reputable TLD Cloudflare sells, $5.20 a year with the same price at renewal. `.uk` ($5.30) was about the same, `.us` ($6.50) would have made Jon's WHOIS details public, `.bot` (about $50) isn't sold by Cloudflare, and the cheaper TLDs carry a spam reputation (Q698).
- **What changed:** the decision log (Q18 is now ✅ with the real domain, Q40, Q41, Q285, Q288, Q298, Q311, Q355, Q361, Q365 and D2 follow it, Q698 records the choice), the CHG-030, CHG-031 and CHG-034 proposals and the cost research. Every hostname keeps its shape (`aws.`, `aws-auth.`, `auth.` and so on); only the TLD moved. The discovery rounds keep Jon's original answers as a transcript.
- **Still open:** the AWS stack (PR #72) picks up the new names in its own branch; the Cloudflare API token is created against the new zone.

## 2026-12-07: CHG-081 built (finding a Knowledge Base article by its number)

- **What:** a search that is a whole article number in any letter case ("KB0000001", "kb0000001", padded with spaces) now lists that published article first, followed by the usual matches without it again. Before, `/kb?q=KB0000001` listed only `KB0000003` and `KB0000014`, the articles that cite it. `/kb`, Home's hero search and the palette's "Knowledge Base" group pick it up with no web change.
- **Why this shape:** `number_in_query` trims, ASCII-uppercases and hands the text to the existing `parse_number`, so only `KB` plus exactly 7 ASCII digits reaches the new `NUMBER_SQL`, as a bound integer. It's a separate primary-key read rather than an edit to `SEARCH_SQL`, so CHG-069's oracle and plan tests stand byte for byte; `number_first` merges the row in front and drops its duplicate. The in-memory repository applies the same rule, so the contract test covers both.
- **What went wrong:** little. Running Prettier on the new E2E file applied its defaults (the repo has no Prettier config and uses single quotes without semicolons), so that commit was reverted; ESLint is the repo's check. The approved test plan used one test name for two checks; the build split the parse rule (unit) from the "today's answer" comparison (Postgres) and noted it in SPEC-001.
- **Tests:** the full Rust workspace (1222 API tests plus startup and checker) passes against Postgres 17.6, including the new `ac_001_82_*`, `ac_001_83_*` and `ac_001_78_number_plan_uses_the_primary_key` (an `Index Scan` on `kb_article_pkey`, custom and generic). Against `docker compose up --build`, `e2e/kb-search-by-number.spec.ts` plus the unchanged `kb.spec.ts` and `global-search.spec.ts` pass in both projects (18 tests).
- **Still open:** Q693 to Q697 for Jon to override, in particular Q694 (only a whole number, in any case, listed first with the citing articles still below).

## 2026-12-07: CHG-082 built (article numbers in an article's text link to the article)

- **What:** on a loaded `/kb/:number`, every `KB` + 7-digit number in the Symptoms, Cause, Resolution and Note text is now an underlined in-app link to that article. `KB0000003`'s "Next morning, apply KB0000001." and `KB0000014`'s "See KB0000001 …" can finally be followed with one click instead of copy, search, paste.
- **Why this shape:** a new `lib/kb-number-links.tsx` (`linkArticleNumbers(text, self)`) splits each paragraph with one capture-group regex, `/\b(KB\d{7})\b/`, so odd parts are numbers and everything else stays React text: no markup parsing, no `dangerouslySetInnerHTML`, and the link's target is built only from the 9 matched characters. Without the `u` flag `\b` and `\d` are ASCII-only, so full-width digits don't match. The article's own number is merged back into the surrounding text. Nothing is fetched for a cited number, since an article read counts a view.
- **What went wrong:** nothing notable. A first draft used lookbehind/lookahead for the word boundaries; it was swapped for the `\b` form logged in Q700, which is equivalent for these characters and matches the spec word for word.
- **Tests:** 1358 web unit tests green (7 new `AC-001-85` cases in `kb-number-links.test.tsx`, 6 in `KbArticlePage.test.tsx` with a new citing fixture, no existing assertion changed), `tsc`, ESLint and `npm run build` clean. Against `docker compose up --build`, the new `e2e/kb-number-links.spec.ts` (axe in both themes) passes in both projects, as do the unchanged `e2e/kb-article.spec.ts` and `e2e/kb-copy-link.spec.ts` (16 passed).
- **Still open:** Q699 to Q703 for Jon to override, in particular Q700 (only capital `KB` + 7 digits as a whole word, linked without checking, its own number left as text).

## 2026-12-07: CHG-083 built (the Status page refreshes itself)

- **What:** a loaded `/status` now sends `GET /api/status` again every minute while the tab is visible and online, and at once when the tab comes back or the browser goes online. The banner, rows and incidents change in place. A caption under the H1 says "Updates every minute while this page is open."; when a refresh fails, the old status stays and the caption becomes "Couldn’t refresh. Showing the status from <time>. Trying again every minute." A visually hidden polite region announces a change of the overall state, and the first failure in a run. Before, the page showed the state from the moment it opened, so a reader watching an outage never saw it end.
- **Why this shape:** it follows the bell's polling (one request in flight, the old one aborted, `visibilitychange` restarts the timer), but stops entirely while hidden or offline, since nothing about the Status page is in the title. The API's existing 30-second single-flight cache bounds the cost of any number of open tabs. A failed refresh is a note, not an alert, so a down API doesn't interrupt the reader every minute.
- **What went wrong:** nothing notable. The unit tests first toggled a `dark` class for the dark-theme axe run, but the app's theme is `data-theme="dark"`; fixed before the implementation. Coming back online is tracked with a `wasOffline` ref so the first load's mount doesn't count as "came back online" and double the request.
- **Tests:** 1359 web unit tests green (14 new `AC-005-9` cases in `StatusPage.test.tsx`, no existing test changed), `tsc` and ESLint clean. Against `docker compose up --build`, the new `e2e/status-refresh.spec.ts` (AC-005-10) and the unchanged `status.spec.ts`, `loading-line.spec.ts` and the `/status` tests in `a11y.spec.ts` pass in both projects.
- **Still open:** Q704 to Q708 for Jon to override, in particular Q705 (once a minute while visible, none while hidden or offline, at once on return).

## 2026-12-07: CHG-084 built (the chat shows how many characters a message has)

- **What:** under the chat panel's message field, "<n> of 1,000 characters" now follows the text as it's typed, pasted or cleared, and over the limit it reads "1,024 of 1,000 characters, 24 too many" in the destructive color. Crossing the limit says "Over the 1,000-character limit." once in the panel's existing live region. A bot pasting its human's error log sees how far over it is before pressing Send, not after.
- **Why this shape:** one function, `chatLength` (code points of the trimmed text), sits beside `MAX_CHARS` and feeds both the count and the Send check, so they can't drift and they agree with the API's `chars().count()`. That also fixes a real mismatch: the old check used `.length`, so a 600-emoji message the API would accept was refused by the panel. The over-limit flag is derived on render; a ref remembers the last render's state so an effect announces only the crossing, and coming back under empties the region if it still holds the line, so a second crossing is heard again.
- **What went wrong:** one snag. The count's class first went through `cn`, and `tailwind-merge` treats the `text-caption` type utility and the `text-muted-foreground` color as the same group, so it silently dropped the type style. The first test caught it; the class is now a plain template string.
- **Tests:** 1368 web unit tests green (1 new `AC-010-61` test in `chat-api.test.ts`, 9 in `ChatPanel.test.tsx`, no existing assertion changed), `tsc`, ESLint and `npm run build` clean. Against `docker compose up --build`, the new `e2e/chat-character-count.spec.ts` passes in both projects with axe in both themes, as do the unchanged `chat.spec.ts`, `chat-kb-*.spec.ts`, `chat-to-ticket.spec.ts` and `a11y.spec.ts`.
- **Still open:** Q709 to Q713 for Jon to override, in particular Q711 (counting code points, the API's rule, for the panel's check too).
