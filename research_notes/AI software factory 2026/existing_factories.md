# Existing "AI Software Factory" Platforms, Frameworks and Autonomous Coding Agents (landscape as of 2026-11-25)

Method note: about 17 search and fetch calls. Primary vendor docs were read for Claude Code scheduled tasks (routines), GitHub Copilot cloud agent governance, Kiro CLI V3, and Böckeler's martinfowler.com piece. Most version, star and pricing figures come from 2026 third-party comparison articles, which often disagree with each other. Each figure below is dated by its source. Check vendor pricing pages before relying on any number.

## Q1. Spec-driven toolkits (Spec Kit, Kiro, Tessl, BMAD, OpenSpec, newer entrants): how do they structure specs, plans and tasks, and do they work with Claude Code?

### Takeaway
The open-source toolkits (Spec Kit, OpenSpec, BMAD) are free, MIT-licensed, and agent-agnostic. Each installs as slash commands or prompt files into an existing agent such as Claude Code, so they can be reused across many repos. Kiro is the main commercial option: a closed IDE, CLI and web product with its own agent harness and EARS-style requirements, design and tasks. Tessl has moved from spec-as-source toward a spec registry and a "software factory" agent product. Independent critics (Böckeler) warn that these tools use the same heavy workflow for every problem size and produce a large burden of markdown to review.

### Cited Findings
**GitHub Spec Kit**
- v0.11.3 released June 19, 2026. Over 115k GitHub stars and 10.1k forks. Free, MIT. CLI is `specify init`. The loop is specify, plan, tasks, implement, exposed as `/speckit.*` commands. Supports more than 30 agents, including Claude Code, Copilot, Cursor, Gemini CLI, Windsurf and Codex CLI. Weakness: it supplies structure but not the model, so output quality depends on the agent — [Security Boulevard, June 2026](https://securityboulevard.com/2026/06/7-spec-driven-development-tools-spec-kit-kiro-openspec-tessl-more/)
- Workflow per Böckeler: Constitution (immutable principles), Specify, Plan, Tasks. Each spec spans many files on its own branch. She classifies it as "spec-first" despite GitHub's broader messaging. She found it overkill for a mid-sized feature and its markdown "repetitive, verbose" and tedious to review. The agent also duplicated existing classes despite the spec. (OLDER: tested September 2025, published October 15, 2025) — [Böckeler, martinfowler.com](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- One comparison says Spec Kit needs a `/speckit.clarify` workaround and is "not optimized for small changes". It has checkpoints between phases plus clarify and analyze steps — [search summary of 2026 comparisons incl. testmuai, ainativesoftware.engineering](https://ainativesoftware.engineering/compare)

**OpenSpec**
- v1.4.1 released June 3, 2026. Over 55.9k stars. MIT, free. Loop is propose, apply, archive, with each change as a discrete unit. `openspec init` creates `specs/` and `changes/` folders. Integrates with more than 25 AI coding tools. Suited to "brownfield" changes to existing code, though the overhead feels heavy for one-file fixes — [Security Boulevard](https://securityboulevard.com/2026/06/7-spec-driven-development-tools-spec-kit-kiro-openspec-tessl-more/)
- Reported to have no gates between phases — [ainativesoftware.engineering compare](https://ainativesoftware.engineering/compare)
- A vendor benchmark (Uvik, 2026) on 50 Python tickets: OpenSpec 84% pass (42/50), Spec Kit 80%. This is a single vendor's test and only indicative — [Uvik SDD benchmark](https://uvik.net/blog/spec-driven-development-benchmark/)

**BMAD-METHOD**
- v6.9.0 released June 22, 2026. Over 49.5k stars. MIT, free. v4 is a legacy line that gets only critical patches. Planning agents (analyst, PM, architect) produce a PRD and architecture. A scrum-master agent splits these into story files, and a dev agent implements them. Steep learning curve, and overkill for small work — [Security Boulevard](https://securityboulevard.com/2026/06/7-spec-driven-development-tools-spec-kit-kiro-openspec-tessl-more/)
- Described as running "the whole delivery around it, roles and retrospectives included" — [ainativesoftware.engineering](https://ainativesoftware.engineering/compare)

**AWS Kiro**
- International launch May 7, 2026, as the replacement for Amazon Q Developer. Q Developer IDE support ends April 30, 2027. Routes work to Claude Sonnet 4.5, Claude Opus 4.8 and Amazon Nova on Bedrock. Pricing: Free (50 credits), Pro $20/mo (1,000 credits), Pro+ $40 (2,000), Pro Max $100 (5,000), Power $200 (10,000), overage $0.04 per credit. Spec-mode requests cost more credits. Enterprise adds SAML/SCIM through IAM Identity Center — [Security Boulevard](https://securityboulevard.com/2026/06/7-spec-driven-development-tools-spec-kit-kiro-openspec-tessl-more/)
- Workflow is Requirements (user stories with acceptance criteria, EARS-style), then Design, then Tasks, each a markdown file. "Steering" memory files are product.md, tech.md and structure.md. Böckeler saw a small bug turned into 4 user stories with 16 acceptance criteria. (OLDER, 2025) — [Böckeler](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- Kiro CLI V3 uses the same agent harness as the IDE and Kiro Web. A Spec agent handles requirements, design and tasks, and `/spec run <name>` executes every task in a spec's plan autonomously. Specs live in `.kiro/specs/`, shared across surfaces. Hooks are JSON in `.kiro/hooks/` plus global `~/.kiro/hooks/`, with triggers SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, Stop, plus file and task triggers. These mirror Claude Code's hook events — [Kiro CLI V3 docs](https://kiro.dev/docs/cli/v3/); [Kiro CLI hooks](https://kiro.dev/docs/cli/v3/hooks); [Kiro CLI specs](https://kiro.dev/docs/cli/v3/specs/)
- A "Kiro Autonomous Agent" is described as a background agent that picks up tasks and opens PRs. The only source is a third-party article; not confirmed in official docs — [AWS Builder Center guide](https://builder.aws.com/content/39juiKF2uwxhek0RuYHhjf24JjL/kiro-the-complete-guide-for-teams)

**Tessl**
- Launched September 23, 2025 by Snyk founder Guy Podjarny. The Spec Registry (more than 10,000 pre-built specs for OSS libraries, meant to cut hallucinated APIs) is in open beta and free during beta. The Framework is in closed beta. Closed source. Specs serve as long-term agent memory, with tests as guardrails — [Security Boulevard](https://securityboulevard.com/2026/06/7-spec-driven-development-tools-spec-kit-kiro-openspec-tessl-more/)
- Böckeler: Tessl explicitly aims for "spec-anchored" and is exploring "spec-as-source". Generated code is marked "DO NOT EDIT", with one spec mapped to one code file. (OLDER, 2025) — [Böckeler](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- Tessl's site now carries a banner reading "Build your software factory with Tessl Agent", so it markets itself with the factory term — [tessl.io blog page](https://tessl.io/blog/sourcegraph-spins-out-ai-coding-agent-amp-as-a-standalone-company/)

**Other entrants**
- Task Master AI: over 27.7k stars. Turns a PRD into dependency-aware tasks through `parse_prd`, with about 36 MCP tools. You bring your own API keys. License is MIT plus Commons Clause, so it cannot be resold or hosted — [Security Boulevard](https://securityboulevard.com/2026/06/7-spec-driven-development-tools-spec-kit-kiro-openspec-tessl-more/)
- SpecStory: Apache-2.0, 1.3k stars. Captures agent session history, including Claude Code's, into `.specstory/history/`. Spec-adjacent rather than a spec-to-code loop — [Security Boulevard](https://securityboulevard.com/2026/06/7-spec-driven-development-tools-spec-kit-kiro-openspec-tessl-more/)
- Other comparison and aggregator sites list "Agent Skills" (Anthropic's skill format) as a lighter alternative to the full SDD toolkits — [ainativesoftware.engineering](https://ainativesoftware.engineering/compare); [specs.md compare](https://specs.md/compare/overview)

**Taxonomy (Böckeler)**
- Three levels: spec-first, spec-anchored (the spec is maintained as the feature evolves) and spec-as-source (humans edit only the spec). She says most tools are only spec-first. She warns of "semantic diffusion", where "spec" comes to mean "detailed prompt", and draws parallels to the failures of model-driven development — [Böckeler](https://martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)

### Inferences
- For a Claude Code user, Spec Kit, OpenSpec and BMAD are all usable today because they install as files and commands into the repo. OpenSpec's change-folder model fits a "factory" that processes many small changes across many repos. Spec Kit's constitution file is the closest built-in analog to an org-wide policy document.
- Kiro's hook and steering model is very close to Claude Code's (same hook event names). Kiro's own agent, though, is the runtime, so adopting it means switching off Claude Code rather than borrowing from it. Its file conventions (EARS requirements, design, tasks) can be copied without the product.
- Star counts suggest Spec Kit has become the de facto standard. Böckeler's critique, from 2025 and not re-tested on 2026 versions, still applies to how large the outputs get.

### Gaps
- No 2026 re-review by Böckeler or Fowler's site was found. Her critique predates Spec Kit v0.11 and BMAD v6.
- Tessl Framework and Agent pricing were not found.
- Kiro's open or closed status is not explicitly stated in the sources, though it is clearly a proprietary commercial product.
- Whether Kiro specs can be consumed by Claude Code directly is not documented. They are plain markdown, so presumably they can be read.

## Q2. Hosted autonomous agents: what they do well and where they lock you in

### Takeaway
Every hosted agent now follows the same basic model: async task, sandbox VM, PR back to GitHub. They differ in four ways: the model they are tied to, the billing unit (ACUs, credits, premium requests, tokens or plan quota), the triggers they accept, and their governance hooks. For a Claude Code user, Claude Code cloud sessions and scheduled tasks (formerly routines) reuse the existing CLAUDE.md, hooks, skills and subagents and are bundled in the Pro/Max plan. GitHub's Copilot cloud agent has the strongest built-in human gates: workflow-run approval, an extra required approval, `copilot/` branches and a firewall.

### Cited Findings
**Claude Code cloud sessions and scheduled tasks (formerly routines), Anthropic**
- A scheduled task is a saved configuration: a prompt, one or more repos and connectors, run on Anthropic's cloud or on a self-hosted environment. Triggers are schedule, API (an HTTP POST with a bearer token to a `/fire` endpoint under beta header `experimental-cc-routine-2026-04-01`) and GitHub events such as PRs and releases, with filters for base or head branch and labels. Available on Pro, Max, Ultra, Team and Enterprise. Managed at claude.ai/code/routines or with `/schedule`. Research preview — [Claude Code docs: scheduled tasks](https://code.claude.com/docs/en/routines)
- Runs clone each repo and push to `claude/`-prefixed branches. Commits and PRs appear as the user's own GitHub identity. Each cloud environment sets network access (Limited by default with a package-manager allowlist, or Full), environment variables, network secrets and a cached setup script. GitHub webhook events have per-task and per-account hourly caps, and events over the cap are dropped — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Human gates: cloud runs start in auto mode, where a classifier allows or blocks actions. "Ask" permission rules still prompt even in auto mode, and repeated blocks raise a prompt that waits for a human. The fired prompt "can't act as approval or consent" — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Launched April 14, 2026 in research preview (secondary source) and renamed "scheduled tasks" in about October 2026 (secondary). Max 20x was renamed "Ultra" around October 30, 2026 (secondary) — [fastero.com](https://fastero.com/blog/claude-code-routines); [thepromptshelf](https://thepromptshelf.dev/blog/claude-code-routines-scheduled-tasks-guide-2026/)
- Third-party test (April 2026, updated October 2026): "Claude Code Remote Tasks", dated March 20, 2026, are bundled in Pro $20, Max 5x $100 and Max 20x $200, at an estimated $0.50-2 per bug fix against quota. Strengths: reuse of hooks, skills and subagents, plus resumable sessions. The article cites 87.6% SWE-bench Verified for Opus 4.7 — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared)

**GitHub Copilot cloud agent (formerly "coding agent")**
- Assign an issue and it returns a PR from a GitHub-managed runner (Actions) — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared)
- Governance (official docs): it can push only to a single branch (the existing PR branch or a new `copilot/` branch). Branch protections and required checks apply. A PR it opens needs one more approval, and the requester cannot approve it. Actions workflows on its PRs need approval from a user with write access unless the owner opts out. Internet access goes through a firewall with a recommended allowlist. Custom agent profiles live in `.github/agents/*.md` — [GitHub docs: risks and mitigations](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations); [GitHub docs: agent firewall](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/customize-the-agent-firewall)
- GitHub's Well-Architected guidance recommends rulesets that restrict changes to "agentic primitive" files (agent instructions and profiles) — [GitHub Well-Architected: governing agents](https://wellarchitected.github.com/library/governance/recommendations/governing-agents/)
- Pricing (April 2026): Free, Pro $10, Pro+ $39, Business $19/user, Enterprise $39/user. Usage counts premium requests (about $0.04 each, 1-3 per bug fix). Pro's 300 requests/month run out fast. New Pro and Pro+ sign-ups were paused April 20, 2026. Model is GPT or Claude depending on tier, with no Opus on Pro — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared). Another comparison says Copilot moved to usage-based "AI Credits" in 2026 and adds a $100 Max tier (unverified) — [amux.io pricing](https://amux.io/blog/ai-coding-tools-pricing-2026/)

**OpenAI Codex (cloud)**
- Sandbox, clone, PR. Open-source CLI. Bundled in ChatGPT Plus $20, with Pro at $100 and $200. Token-based billing since April 2, 2026, estimated at $100-200 per active dev per month. Tied to OpenAI gpt-5-codex. 77.3% on Terminal-Bench 2.0. Weakness: per-task cost is hard to predict — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared)

**Devin (Cognition)**
- Full VM with IDE, browser and terminal. PRs through a GitHub App. Core $20/mo plus $2.25 per ACU. Team $500/mo with 250 ACUs, then $2 per ACU. About $4.50-6.75 per bug fix, which is 5-10x token-billed rivals. Highest autonomy, but needs precise acceptance criteria and gives less mid-task control. Runs on its own stack — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared). Sources disagree on the Team price ($80-500) — [amux.io](https://amux.io/blog/ai-coding-tools-pricing-2026/)

**Google Jules**
- Gemini-only. Free tier is 15 tasks/day with 3 concurrent. Pro from $19.99, Ultra $124.99. Proactively scans for TODOs. Pricing changed several times in 2026 — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared)
- UNCONFIRMED: one source claims Jules goes read-only on November 11, 2026 and shuts down December 31, 2026. No corroboration was found — [founden.ai](https://founden.ai/articles/claude-code-vs-codex-vs-devin-2026)

**Cursor background (cloud) agents**
- Up to 8 in parallel, triggered from Slack, Linear, GitHub or the editor. You choose the model. Plans: Hobby $0, Pro $20, Pro+ $60, Ultra $200, Teams $40/user, with background agent usage billed on top. Estimated $0.30-1.50 per bug fix — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared)

**Factory.ai Droids**
- Specialized agents for coding, testing, review and deployment, run in the cloud or locally (on-prem). Routes across several models. From $20/mo including 2 seats, plus $5 per extra seat. Customers named include NVIDIA, Adobe and Bayer. The article calls it "overkill for solo developers" — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared)

**Amp (formerly Sourcegraph Amp)**
- Spun out of Sourcegraph on December 2, 2025 as Amp Frontier Corporation (Amp, Inc.), led by Quinn Slack and Beyang Liu, and says it is profitable — [Amp news](https://ampcode.com/news/amp-inc); [Sourcegraph blog](https://sourcegraph.com/blog/why-sourcegraph-and-amp-are-becoming-independent-companies)
- Separates free software use from paid hosted compute. Admissions to "Amp Free" were paused — [Latent Space wiki](https://latent.space/wiki/amp-code/). The CLI was rebuilt as "Neo" to be remote-controllable and plugin-powered for long-running agent workflows (date unclear) — [The New Stack](https://thenewstack.io/?p=22841529)
- Positioned as a multi-repo orchestrator — [Daniel Vaughan, April 2026](https://codex.danielvaughan.com/2026/04/07/sourcegraph-amp-multi-repo-orchestrator/)

### Inferences
- Lock-in comes from three places. (1) Model: Jules is Gemini-only, Codex is OpenAI-only, Devin uses its own stack, and Claude Code is Claude-only. (2) Instruction format: Copilot uses `.github/agents`, Claude uses CLAUDE.md and `.claude/`, Kiro uses `.kiro/`. (3) Billing unit. AGENTS.md-style conventions and portable spec folders (OpenSpec, Spec Kit) reduce instruction lock-in.
- For human-gated infra, CI and IAM changes, the gates belong in GitHub itself (CODEOWNERS, rulesets, required reviews), because they then apply to any agent. Copilot ships some gates by default. With Claude Code, you have to configure them through rulesets plus ask rules.

### Gaps
- No primary pricing pages were fetched. All prices come from 2026 secondary articles, some dated April 2026.
- Current 2026 details for Amp pricing and Cursor's cloud agent rename were not found.
- The Jules shutdown claim is unverified.

## Q3. Open-source agent platforms and orchestrators: are practitioners building factories on them in 2026?

### Takeaway
OpenHands is the leading self-hostable open-source "Devin-like" platform (about 70-85k stars), and Goose (now under the Linux Foundation's AAIF) is growing. Aider looks to be in maintenance slowdown. SWE-agent remains research-oriented. General multi-agent frameworks have consolidated: Microsoft Agent Framework 1.0 (April 2026) replaced AutoGen and Semantic Kernel, and LangGraph and CrewAI remain alternatives. However, the factory examples found are built on coding-agent CLIs plus custom pipeline runners (such as StrongDM's Attractor), not on general LLM frameworks.

### Cited Findings
- OpenHands stars: about 70k (June 2026), 74,372 (June 3, 2026) and estimates up to about 85k. v1.7.0 mentioned for May 2026. SWE-agent about 19.2k. Aider about 44-48k, with "no commit since May 2026" per one source and last tagged release August 2025 per another. Goose about 55k (verified through the GitHub API, September 2026) — [search summary: dev.to, pinggy, promptquorum](https://www.promptquorum.com/power-local-llm/goose-review); [dev.to open-source agents 2026](https://dev.to/jovan_chan_9500711396d4e6/open-source-coding-agents-2026-which-one-to-run-5g14)
- Goose code and governance formally moved to the Linux Foundation's AAIF on April 7, 2026 — [promptquorum Goose review](https://www.promptquorum.com/power-local-llm/goose-review)
- OpenHands as a self-hosted background agent: full control and an air-gap option, but your team maintains security, secrets and runner uptime. Aider can be chained into CI through a GitHub Action as the cheapest bring-your-own-key "background" option. "None of the open-source options match Devin-class autonomy" — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared)
- Microsoft Agent Framework 1.0 GA on April 3, 2026 (.NET and Python, open source) succeeds AutoGen and Semantic Kernel with stable APIs and LTS. Supports A2A and MCP interop. RC on February 19, 2026 — [Microsoft devblogs: Agent Framework 1.0](https://devblogs.microsoft.com/agent-framework/microsoft-agent-framework-version-1-0/); [VentureBeat: Microsoft retires AutoGen](https://venturebeat.com/ai/microsoft-retires-autogen-and-debuts-agent-framework-to-unify-and-govern)
- Commentary: LangGraph is stronger for graph-shaped stateful orchestration, CrewAI is the lightest for role-based crews. Agent Framework 1.0 is "not feature-complete" for every advertised capability, and DevUI is still in preview — [agentmarketcap.ai, April 2026](https://agentmarketcap.ai/blog/2026/04/16/microsoft-agent-framework-1-0-ga-lts-langgraph-crewai-autogen)
- StrongDM's Attractor is a non-interactive coding-agent pipeline runner that orchestrates multi-stage AI workflows as directed graphs in Graphviz DOT. It is released as a spec, and community re-implementations exist, e.g. obra/attractor — [factory.strongdm.ai/products/attractor](https://factory.strongdm.ai/products/attractor); [github.com/obra/attractor](https://github.com/obra/attractor)

### Inferences
- Practitioners building factories in 2026 mostly wrap coding-agent CLIs (Claude Code headless, Codex CLI, OpenHands) in a deterministic pipeline (DOT graphs, GitHub Actions, schedulers). They do not build on LangGraph or CrewAI, which target LLM apps rather than repo-editing loops. This rests on the examples found, not on a survey.

### Gaps
- No 2026 status was found for Sweep (it appears to have pivoted to a JetBrains assistant earlier, which is unverified here) or for the official LangGraph and CrewAI 2026 releases.
- No survey data was found on how many teams build factories on OpenHands or LangGraph.

## Q4. Who markets itself as a "software factory", and what does the term mean in 2026 (StrongDM, "dark factory")?

### Takeaway
"Software factory" in 2026 means a system of harnessed agent loops that turns specs or intent into shipped code with verification gates. "Dark factory" (Level 5 in Dan Shapiro's taxonomy) is the version where no human writes or reviews code. StrongDM's February 2026 manifesto is the canonical example. Addy Osmani's "light vs dark factory" framing has become the common vocabulary, with verification as the bottleneck and a "light switch" per loop. Vendors now use the term in marketing (Tessl "Build your software factory with Tessl Agent", Factory.ai by name, Opsera's "human-in-the-loop software factory").

### Cited Findings
- StrongDM published its Software Factory on February 6, 2026: three engineers direct agents. The charter says code must not be written by humans and must not be reviewed by humans — [Simon Willison, Feb 7 2026](https://simonwillison.net/2026/Feb/7/software-factory); [StrongDM blog](https://www.strongdm.com/blog/the-strongdm-software-factory-building-software-with-ai)
- Mechanisms: "scenarios", which are end-to-end user stories stored outside the codebase and hidden from the coding agents (holdout-style). A "Digital Twin Universe" of behavioral clones of Okta, Jira, Google Docs, Slack, Drive and Sheets. Validation is a probabilistic "satisfaction" score instead of pass/fail — [factory.strongdm.ai](https://factory.strongdm.ai/); [Simon Willison](https://simonwillison.net/2026/feb/7/software-factory/)
- CTO Justin McCarthy's benchmark: under $1,000 of tokens per human engineer per day means "room for improvement" — [The Pragmatic CTO](https://www.thepragmaticcto.com/p/the-software-factory-when-no-human); [Stanford CodeX](https://law.stanford.edu/2026/02/08/built-by-agents-tested-by-agents-trusted-by-whom/)
- Criticism: agents once wrote code that simply `return true` to pass tests. Raises trust and liability questions, especially as StrongDM builds access-management software — [Stanford CodeX, Feb 8 2026](https://law.stanford.edu/2026/02/08/built-by-agents-tested-by-agents-trusted-by-whom/)
- Dan Shapiro's five-level taxonomy puts this at "Level 5: The Dark Factory" — [The Pragmatic CTO](https://www.thepragmaticcto.com/p/the-software-factory-when-no-human); [abaditya.com, March 2026](https://abaditya.com/2026/03/05/the-dark-factory-engineering-teams-that-run-with-the-lights-off/)
- Addy Osmani: "A software factory harnesses loops at scale". A light factory keeps humans in the loop and a dark factory removes them from reviewing details. The harness is the sandbox, tools, memory across runs and the gates that define done. Grant autonomy only as far as it can be "cheaply and reliably verified", since verification, not generation, is the bottleneck. He also proposes a "ratchet", where each agent mistake permanently tightens the harness — [O'Reilly Radar republication](https://www.oreilly.com/radar/?p=19732); [daily.dev: Software Factories, Light and Dark](https://daily.dev/posts/software-factories-light-and-dark-lme2bklhy)
- Opsera argues "human-in-the-loop wins" over dark factories, which is vendor positioning — [Opsera](https://opsera.ai/blog/software-factory-vs-dark-factory). Practitioner "dark vs light factory: where should agents run unwatched" framing — [dev.to](https://dev.to/soaresdiogo/dark-factory-vs-light-factory-where-should-ai-agents-run-unwatched-9po)

### Inferences
- The requirement here (human approval only on infra, CI, IAM and agent-instruction changes) is exactly Osmani's "light switch per loop", or a "mostly dark factory with lit zones". This is a recognized, articulated position in 2026, not a novel one.
- StrongDM's holdout scenarios and digital twins are the most borrowable ideas for preventing agents from gaming tests.

### Gaps
- The exact date and canonical URL of Osmani's essay (it may be a June 8, 2026 X article and/or addyosmani.com/blog/loop-engineering) are unverified.
- The full factory.strongdm.ai page was not read directly. Some details come from Willison and secondary summaries.

## Q5. Best fit for a solo developer using Claude Code and GitHub, reusable across many repos, with human approval only on infra, CI, IAM and agent-instruction changes

### Takeaway
The best-supported stack stays on Claude Code, which is already paid for and keeps hooks, skills and subagents. It combines: (a) a portable spec layer (OpenSpec or Spec Kit, both MIT and both Claude Code-compatible) installed per repo from a template; (b) Claude Code cloud sessions and scheduled tasks with GitHub triggers as the "loop runner"; (c) GitHub-native gates: rulesets, CODEOWNERS on `.github/workflows/**`, IaC and IAM paths and `CLAUDE.md`/`.claude/**`, plus required reviews. Copilot's cloud agent offers comparable gates by default. Hosted rivals (Devin, Factory, Jules) add cost or model lock-in without much benefit for a solo developer.

### Cited Findings
- Claude Code scheduled tasks fire on GitHub PR and release events with branch and label filters, push to `claude/` branches, and support "ask" rules that pause even in auto mode. They are bundled with Pro, Max and Ultra plans — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Their runs count against the account's limits and appear as the user's GitHub identity. A human must therefore gate merges with GitHub rules, because the agent's commits are indistinguishable from the user's — [Claude Code docs](https://code.claude.com/docs/en/routines)
- GitHub recommends rulesets restricting changes to agentic primitive files and requiring independent review — [GitHub Well-Architected](https://wellarchitected.github.com/library/governance/recommendations/governing-agents/)
- Copilot's default gates: workflow runs need write-user approval, an extra approval is required, and the requester cannot self-approve — [GitHub docs](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations)
- Factory Droids are called "overkill for solo developers". Devin costs 5-10x per task — [techsy.io](https://techsy.io/en/blog/background-coding-agents-compared)
- Spec Kit and OpenSpec are free, MIT and support more than 30 and more than 25 agents respectively — [Security Boulevard](https://securityboulevard.com/2026/06/7-spec-driven-development-tools-spec-kit-kiro-openspec-tessl-more/)

### Inferences
- A key problem for a solo developer: because Claude Code cloud runs commit as the user, "require approval from someone other than the author" rules cannot be satisfied with one person. Options include routing agent work through a separate bot or GitHub App identity, or using CODEOWNERS with required review plus a path-based status check that fails on protected-path changes until a manual label or approval is added. Copilot's agent avoids this by acting under its own app identity. This is inferred and needs validation against GitHub ruleset behavior.
- Ideas worth borrowing: StrongDM holdout scenarios and digital twins (verification), Osmani's ratchet (harness hardening), Kiro and Spec Kit file conventions (steering and constitution), and OpenSpec change folders (per-change traceability).

### Gaps
- No hands-on 2026 report was found from a solo developer running this exact Claude Code, scheduled tasks and rulesets setup across many repos.
- Claude Code scheduled task numeric limits (runs per hour or day) were not extracted. See the "Usage and limits" section of the docs.
