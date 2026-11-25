# Architecture Patterns for AI-Agent Software Factories (as of 2026-11-25)

Scope: patterns for an intake/discovery -> specs -> design -> build -> review -> security review -> release pipeline, where agents do the work and humans approve gated changes. Dates are given for each source so stale material can be spotted. Anything not checked against a primary source is marked.

## 1. Orchestration: central orchestrator vs "GitHub as the state machine"; parallelism; when multi-agent beats single-agent

### Takeaway
By late 2026 the debate has settled into a working consensus from both Anthropic and Cognition. Keep writes single-threaded. Add agents only for context isolation, parallel read-only exploration, review/verification, or escalation. Role-split swarms with parallel writers still don't work reliably. For the workflow layer, GitHub now ships a GA product (Agentic Workflows, 2026-10-28) that runs agents as Actions triggered by repo events and lets them write only through "safe outputs". That makes "GitHub as the state machine plus event-driven dispatch" a supported first-party pattern, not just a hack.

### Cited Findings
**Multi-agent debate: where it stands**
- Cognition's original "Don't Build Multi-Agents" (June 2025) rests on two principles: share full context and agent traces, and "actions carry implicit decisions" that conflict when several agents act in parallel. These are reported via secondary summaries — [skillissue.dev summary](https://skillissue.dev/agents/multi-agent-systems/cognition-dont-build-multi-agents/)
- Cognition, Walden Yan, "Multi-Agents: What's Actually Working" (2026-04-22): parallel-writer swarms still see little real adoption. The pattern that works is "writes stay single-threaded and the additional agents contribute intelligence rather than actions." — [Cognition](https://cognition.com/blog/multi-agents-working)
- Cognition, same post. Three patterns work: (1) a code-review loop, where Devin Review averages about 2 bugs per PR, about 58% of them severe, and works best when the reviewer shares no prior context with the coder; (2) a "Smart Friend", where a primary model escalates to a stronger one; (3) a manager that spawns child Devins and coordinates them over an internal MCP ("map-reduce-and-manage"). Patterns that fail: parallel writers, unstructured swarms ("mostly a distraction"), and a weak primary that can't tell when to escalate. Delegation pitfalls: managers are too prescriptive, children assume shared state that doesn't exist, and children don't report upward by default. — [Cognition](https://cognition.com/blog/multi-agents-working)
- Cognition notes that the big multi-agent demos (a 200k-LOC browser, a 100k-LOC C compiler) had "simple, verifiable success criteria, unlike most real software." — [Cognition](https://cognition.com/blog/multi-agents-working)
- Anthropic, "Building multi-agent systems: When and how to use them" (2026-01-23). Multi-agent wins in three cases: context protection (a subtask produces more than about 1k mostly irrelevant tokens), parallelization ("the primary benefit of parallelization is thoroughness, not speed"), and specialization (20+ tools, unrelated domains, or conflicting behavior modes). "Outside these situations, the coordination costs typically exceed the benefits." Typical cost is 3-10x the tokens of a single agent, and parallel runs often take longer end to end. — [Anthropic/Claude](https://claude.com/resources/articles/building-multi-agent-systems-when-and-how-to-use-them)
- Anthropic's multi-agent research system (June 2025, older): a lead Opus 4 with Sonnet 4 subagents beat single-agent Opus 4 by 90.2% on an internal research eval, but used about 15x the tokens of chat. Token usage alone explained 80% of the performance variance. Anthropic says the approach fits poorly when agents must share context or have many dependencies, which describes most coding. — [Anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)

**Long-running build harnesses (Anthropic)**
- "Effective harnesses for long-running agents" (Justin Young, 2025-11-26). An initializer agent plus repeated coding-agent sessions works better than one long session. The two differ only in their first user prompt; system prompt, tools and harness are the same. The post leaves open whether specialized testing, QA or cleanup agents would do better. — [Anthropic](https://anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- "Harness design for long-running apps" (Prithvi Rajasekaran, 2026-03-24). The setup is Planner, Generator and Evaluator, communicating through files. Before each sprint the generator proposes a "sprint contract" (what done means and how to verify it), and the evaluator approves it, then tests the running app with Playwright against hard pass thresholds.
  - Cost: a solo run took 20 minutes and $9 and produced a broken core feature. The full harness took 6 hours and $200 and produced a much more functional app.
  - With Opus 4.6, the sprint decomposition and context resets were dropped, and the evaluator was cut to a single final pass. The planner was kept because without it the generator under-scoped. A DAW app build took 3h50m and $124.70.
  - Conclusion: the harness design space "moves" with each model, so re-examine the harness on every model upgrade.
  — [Anthropic](https://anthropic.com/engineering/harness-design-long-running-apps)

**GitHub as the state machine / event-driven dispatch**
- GitHub Agentic Workflows: technical preview 2026-02-13, public preview 2026-06-11, GA changelog 2026-10-28. — [GA changelog](https://github.blog/changelog/2026-10-28-github-agentic-workflows-generally-available); [tech preview](https://github.blog/changelog/2026-02-13-github-agentic-workflows-are-now-in-technical-preview/); [public preview](https://github.blog/changelog/2026-06-11-github-agentic-workflows-is-now-in-public-preview)
- How it works: each workflow is a Markdown file with YAML frontmatter, and `gh aw` compiles it into a hardened `.lock.yml` Actions workflow. Triggers are repo events (the example uses `issues: opened`). The agent job is read-only by default, and writes (issues, comments, PRs) go through "safe outputs", which are a separate trust boundary. Supported engines are Copilot, Claude Code, Codex, Gemini and Pi. — [gh-aw overview](https://github.github.com/gh-aw/introduction/overview/); [GitHub docs](https://docs.github.com/en/copilot/concepts/agents/about-github-agentic-workflows)
- OpenAI's harness team runs a closed loop: issue/prompt -> reproduce -> fix -> validate by driving the app -> PR -> respond to review -> fix CI -> merge. It uses minimal blocking merge gates and short-lived PRs, because "corrections are cheap, and waiting is expensive." OpenAI says this would be irresponsible at low throughput. — [OpenAI](https://openai.com/index/harness-engineering/)

**Parallelism**
- OpenAI makes the app bootable per git worktree, so each agent gets its own running instance, plus an ephemeral observability stack (logs, metrics, traces) queryable with LogQL/PromQL and Chrome DevTools Protocol for DOM snapshots and screenshots. Single runs often last more than 6 hours. — [OpenAI](https://openai.com/index/harness-engineering/)
- Practitioner orchestrators: Steve Yegge's "Gas Town" runs up to about 30 parallel agents with a "Mayor" agent. Critics call it concept-heavy, and one trial reportedly produced 4 PRs, all closed, for about $100 of tokens. These are secondary and opinion-heavy sources. — [Maggie Appleton](https://maggieappleton.com/gastown); [LinearB](https://linearb.io/blog/ralph-loop-agentic-engineering-geoffrey-huntley)
- Geoffrey Huntley's "Ralph": run one agent in a dumb loop (in its purest form, a bash loop) against a prompt file, first published July 2025. Anthropic later formalized it as a plugin using Stop hooks (secondary report). OpenAI also calls its agent-review iteration a "Ralph Wiggum Loop". — [ghuntley.com](https://ghuntley.com/loop/); [OpenAI](https://openai.com/index/harness-engineering/)

### Inferences
- For this pipeline, a sensible shape is GitHub (issues, labels, PRs, Actions / Agentic Workflows) as durable workflow state and gating, with each stage a single-writer agent session invoked by an event. Use subagents inside a stage only for read-only research or verification. A central orchestrator (Agent SDK or LangGraph) adds value mainly when stages need tight in-memory loops, such as the planner -> generator -> evaluator loop inside "build".
- Read-only-by-default agents writing through safe outputs maps cleanly onto "humans approve gated changes": branch protection plus required human review on the PR is the gate.
- Parallelize across independent tickets (one worktree or one Actions run each), not within one feature.

### Gaps
- I found no rigorous head-to-head data comparing LangGraph, the Agent SDK and GitHub-native orchestration for software factories, only vendor and practitioner claims.
- I didn't verify how gh-aw handles label-driven state transitions, its network firewall, or MCP configuration. The overview page doesn't cover them; check the gh-aw Safe Outputs and Security Architecture docs.

## 2. Role agents (PM, architect, builder, reviewer, QA, security, release): do role splits help or hurt?

### Takeaway
The evidence goes against splitting one piece of work across role agents (planner -> coder -> tester handoffs). It supports a few context-isolated roles: a planner/spec writer that expands scope, a clean-context reviewer or verifier, and possibly a security reviewer. A builder should write its own tests.

### Cited Findings
- Anthropic: role-centric decomposition (planner, implementer, tester, reviewer) is "often counterproductive" because every handoff loses context. In one experiment, subagents spent more tokens coordinating than doing the work. Anthropic recommends splitting by context instead: "an agent building a feature should also write its tests." Good boundaries are independent research paths, components with clean interfaces, and black-box verification. Bad boundaries are sequential phases of the same work. — [Anthropic](https://claude.com/resources/articles/building-multi-agent-systems-when-and-how-to-use-them)
- Anthropic: the verification-subagent pattern works because it needs little context. The verifier gets the artifact, the success criteria and its tools, but not the build history. Watch for the "early victory problem" (a few tests pass and the verifier stops); counter it with concrete criteria, negative tests and an explicit instruction to run the full suite. — [Anthropic](https://claude.com/resources/articles/building-multi-agent-systems-when-and-how-to-use-them)
- Anthropic: agents rate their own work too highly. Separating the generator from a skeptical evaluator helps, but the evaluator is still lenient. The planner role earned its keep because without it the generator under-scoped. — [Anthropic](https://anthropic.com/engineering/harness-design-long-running-apps)
- Cognition: review works best when coder and reviewer share no prior context; the reviewer reasons from the diff and avoids the "context rot" of a long coding session. — [Cognition](https://cognition.com/blog/multi-agents-working)
- OpenAI: Codex reviews its own changes and then requests "specialized agent reviews" locally and in the cloud until they are satisfied. Human review is optional. — [OpenAI](https://openai.com/index/harness-engineering/)
- Böckeler: agents lack accountability, organizational memory and a sense of "what good looks like here". Humans should steer the harness rather than be removed. — [martinfowler.com](https://martinfowler.com/articles/harness-engineering.html)

### Inferences
- Recommended role set:
  - Discovery/PM agent: produces the spec; a human approves it.
  - Planner/architect: produces design and tasks; a human approves them.
  - Builder: one writer per ticket; owns the code and its tests.
  - Clean-context reviewer and security reviewer: read-only, so they fit the "contribute intelligence, not actions" rule.
  - Release: mostly deterministic CI/CD with a human approval.
- A separate "QA agent" should run black-box tests against the running app (Playwright-style), not re-implement unit tests.

### Gaps
- I found no controlled study of security-review agents specifically: detection rates, false positives, or comparison with SAST.

## 3. Spec formats and spec-driven development (SDD)

### Takeaway
Böckeler's taxonomy (spec-first, spec-anchored, spec-as-source) is the standard vocabulary. Most tools are spec-first in practice. Practitioners warn about review overload and about running the same heavy ceremony for every change size. Spec-anchored (living specs kept beside the code) is the commonly recommended middle ground.

### Cited Findings
- Böckeler, "Understanding Spec-Driven-Development: Kiro, spec-kit, and Tessl" (2025-10-15, slightly dated):
  - Spec-first: a spec is written first and used for the task.
  - Spec-anchored: the spec is kept and evolved with the feature.
  - Spec-as-source: humans edit only the spec, never the code.
  - "All SDD approaches... are spec-first, but not all strive to be spec-anchored or spec-as-source."
  — [martinfowler.com](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- Kiro: Requirements -> Design -> Tasks, one markdown file each. Requirements are user stories with acceptance criteria. Böckeler's summary shows GIVEN/WHEN/THEN examples, and tasks trace to requirement numbers. Persistent "steering" files (product.md, tech.md, structure.md) act as the memory bank. — [martinfowler.com](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- GitHub Spec Kit: Constitution -> Specify -> Plan -> Tasks. The constitution holds principles that apply to every change, checklists serve as the definition of done, and each spec gets its own branch. GitHub aims for spec-anchored, but Böckeler judges it spec-first in practice. — [martinfowler.com](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- Tessl (private beta then) explores spec-as-source. Specs carry `@generate` and `@test` tags, generated files are marked "GENERATED FROM SPEC - DO NOT EDIT", there is roughly one spec per code file, and output was non-deterministic. — [martinfowler.com](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- Böckeler's critiques:
  - Kiro turned a small bug into 4 user stories with 16 acceptance criteria.
  - "I'd rather review code than all these markdown files."
  - spec-kit ignored research notes and duplicated classes, and over-applied the constitution.
  - SDD parallels model-driven development and risks "inflexibility and non-determinism."
  - "Verschlimmbesserung": making things worse while trying to improve them.
  — [martinfowler.com](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)
- An arXiv practitioner guide (2602.00180, Feb 2026) uses the same three levels. IBM calls spec-anchored the practical middle ground. — [arXiv](https://arxiv.org/html/2602.00180v1); [IBM](https://www.ibm.com/think/topics/spec-driven-development)
- Anthropic's planner should stay on deliverables and high-level design, not granular implementation, because errors in a detailed spec cascade downstream. The sprint contract (agree on "done" and how to verify it before coding) works as a lightweight per-chunk spec. — [Anthropic](https://anthropic.com/engineering/harness-design-long-running-apps)
- Anthropic stores the feature list as JSON with `"passes": false` flags and only lets agents flip the flag, because the model is less likely to overwrite JSON inappropriately than Markdown. — [Anthropic](https://anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- Böckeler (harness article): the behaviour harness, meaning a functional spec as feedforward and an AI-generated test suite as feedback, is "the elephant in the room" and not yet trustworthy enough. — [martinfowler.com](https://martinfowler.com/articles/harness-engineering.html)

### Inferences
- For this factory:
  - Scale the ceremony to the change size: full requirements, design and tasks for features; a lightweight path for bugs.
  - Keep living specs in the repo (spec-anchored).
  - Store acceptance criteria in a machine-checkable form (IDs plus a pass flag, or Gherkin that runs as acceptance tests) so traceability can be enforced mechanically.
  - EARS-style "WHEN ... THE SYSTEM SHALL" statements suit testable requirements (unverified here; see Gaps).

### Gaps
- I didn't verify Kiro's use of EARS notation in this session. My recollection is that Kiro's requirements use EARS ("WHEN [condition] THE SYSTEM SHALL [behavior]"), but Böckeler's summary as fetched mentions GIVEN/WHEN/THEN instead. Check kiro.dev docs.
- Living specs vs delta specs (for example, OpenSpec-style change proposals merged into a source-of-truth spec): I didn't research or source this.
- I found no data on how well SDD tools actually performed in 2026, or on Spec Kit adoption. Spec Kit and Kiro releases after Oct 2025 weren't checked.

## 4. Context engineering and memory (AGENTS.md, CLAUDE.md, repo-as-memory, ADRs, skills, long-running context)

### Takeaway
The repo is the memory. The recommended structure is:
- A short AGENTS.md or CLAUDE.md that works as a map (about 100 lines).
- A versioned docs/ directory as the system of record: specs, design docs, execution plans with decision logs, quality and security docs.
- Progressive disclosure via skills and nested files.
- Progress files plus git history as the hand-off between sessions.

AGENTS.md is now a neutral standard under the Linux Foundation's Agentic AI Foundation, used by 60k+ projects.

### Cited Findings
- The Agentic AI Foundation (AAIF) was formed 2025-12-09 as a directed fund under the Linux Foundation. Founding projects were Anthropic's MCP, OpenAI's AGENTS.md and Block's goose. Supporters include Google, Microsoft, AWS, Bloomberg and Cloudflare, and there are 8 platinum members at $350k each. — [Linux Foundation](https://linuxfoundation.org/press/linux-foundation-announces-the-formation-of-the-agentic-ai-foundation); [OpenAI](https://openai.com/index/agentic-ai-foundation/); [InfoQ](https://www.infoq.com/news/2025/12/agentic-ai-foundation)
- AGENTS.md is plain Markdown with no required fields, a "README for agents", used by 60k+ OSS projects. Supporting tools include Codex, Jules, Gemini CLI, Cursor, Devin/Windsurf, the Copilot coding agent, VS Code, Zed, Aider, goose, Junie and Amp. The nearest file in the tree takes precedence, and explicit user prompts override all files. OpenAI's main repo has 88 AGENTS.md files. — [agents.md](https://agents.md/)
- OpenAI: one big instruction file failed. It crowded out task context, made "everything important", went stale, and couldn't be checked mechanically. The fix was an AGENTS.md of about 100 lines that acts as a table of contents. — [OpenAI](https://openai.com/index/harness-engineering/)
- OpenAI made a versioned `docs/` the system of record. It holds:
  - indexed design docs with verification status
  - core beliefs
  - an architecture map
  - execution plans with progress and decision logs
  - generated schema docs
  - product specs
  - quality, reliability, security and tech-debt docs

  Agents reach it through progressive disclosure, and a recurring doc-gardening agent opens PRs to fix stale docs. — [OpenAI](https://openai.com/index/harness-engineering/)
- Anthropic (Nov 2025): each session starts by running `pwd` and reading claude-progress.txt, the git log and the feature list, then runs `init.sh` and a basic end-to-end check. It ends by committing clean code and updating its notes. — [Anthropic](https://anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- Anthropic (Mar 2026): compaction keeps continuity but not a clean slate, so "context anxiety" (wrapping up early near the perceived context limit) can persist. Context resets with a structured handoff fixed this for Sonnet 4.5, but became unnecessary with Opus 4.5 and later. — [Anthropic](https://anthropic.com/engineering/harness-design-long-running-apps)
- Anthropic (April 2026, secondary snippet): let Claude choose what to persist, for example by writing to a memory folder. — [Claude](https://claude.com/resources/articles/harnessing-claudes-intelligence)
- Böckeler classes AGENTS.md and skills as "guides", meaning feedforward controls. — [martinfowler.com](https://martinfowler.com/articles/harness-engineering.html)
- Böckeler distinguishes task-specific specs from "memory bank" files, which give general context across sessions (Kiro calls these steering files). — [martinfowler.com](https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html)

### Inferences
- In the factory, use:
  - AGENTS.md as the canonical cross-tool file, with CLAUDE.md importing or pointing to it.
  - Nested AGENTS.md files per module.
  - docs/adr/ and decision logs inside execution plans.
  - A per-ticket progress file.
  - Skills for stage-specific procedures (spec writing, security review checklist, release), so they load only when needed.

### Gaps
- I didn't fetch Anthropic's "Effective context engineering for AI agents" post (Sept 2025) or the Claude Agent Skills docs this session, and I have no sourced details on the skills open-standard status for 2026.
- I found no data on whether AGENTS.md and CLAUDE.md have converged; Claude Code's native support for AGENTS.md wasn't verified.

## 5. MCP's role in a factory and the 2026 state of MCP

### Takeaway
MCP is the standard tool and integration layer: ticketing, design tools, browsers (Playwright and Puppeteer MCP servers were used in Anthropic's harnesses), and inter-agent coordination (Cognition's manager Devin uses an internal MCP). The 2026-07-28 spec made MCP stateless and gateway-friendly and hardened OAuth. Security still needs to be enforced at the gateway or harness.

### Cited Findings
- MCP spec 2026-07-28 (released 2026-07-28; release candidate 2026-05-21, per a secondary source):
  - Stateless core: the initialize handshake and `Mcp-Session-Id` are gone, each request carries version, identity and capabilities in `_meta`, and a new `server/discover` call was added.
  - Multi Round-Trip Requests replace server-initiated elicitation and sampling.
  - `Mcp-Method` and `Mcp-Name` headers let gateways route requests.
  - Cacheable list results.
  - Authorization: RFC 9207 `iss` validation, and credentials bound to the issuing authorization server.
  - Dynamic Client Registration is deprecated in favour of Client ID Metadata Documents.
  - A formal extensions framework covers Tasks, MCP Apps and Enterprise Managed Authorization.
  - Roots, Sampling, Logging and HTTP+SSE are deprecated, with a 12-month minimum deprecation window.
  - TypeScript, Python, Go and C# SDKs support the spec; Rust is in beta.

  — [MCP blog](https://blog.modelcontextprotocol.io/posts/2026-07-28/); [AAIF blog](https://aaif.io/blog/mcp-2026-07-28-whats-changing-and-how-to-migrate)
- The official MCP Registry reportedly listed 64,935 servers on 2026-11-15, and the Enterprise-Managed Authorization extension was reportedly declared stable 2026-06-18. Both come from a secondary aggregator search snippet and are unverified. — [WorkOS](https://workos.com/blog/everything-your-team-needs-to-know-about-mcp-in-2026); [guptadeepak.com](https://guptadeepak.com/the-complete-guide-to-model-context-protocol-mcp-enterprise-adoption-market-trends-and-implementation-strategies/)
- Anthropic's harnesses used Puppeteer MCP (Nov 2025) and Playwright MCP (Mar 2026) to test end to end "as a human user would", which greatly improved feature verification. — [Anthropic](https://anthropic.com/engineering/effective-harnesses-for-long-running-agents); [Anthropic](https://anthropic.com/engineering/harness-design-long-running-apps)
- Cognition's manager Devin coordinates child agents through an internal MCP. — [Cognition](https://cognition.com/blog/multi-agents-working)

### Inferences
- Give each stage's agent a minimal MCP toolset: discovery gets ticketing and docs, design gets the design tool, build gets browser and observability, release gets the deploy tool read-only plus a gated write. This also follows Anthropic's specialization rule ("20+ tools" is the point where you split).

### Gaps
- I didn't research MCP security incidents or attack classes for 2026 (prompt injection through tool output, tool poisoning, confused deputy).
- I didn't verify the registry count against the primary source.

## 6. Test-first/TDD with agents, acceptance-criteria traceability, harness engineering, mechanical enforcement

### Takeaway
"Harness engineering" means designing the environment, intent and feedback loops for agents. OpenAI coined it (Feb 2026), and Böckeler gave it a framework (Apr 2026). It is the central discipline:
- Deterministic sensors (linters, type checks, structural/architecture tests) carry error messages that tell the agent how to fix the problem.
- Inferential sensors are agent reviewers.
- End-to-end tests run against the live app.
- Acceptance criteria are pass/fail flags the agent may flip but not edit.
- Cleanup agents run continuously.

### Cited Findings
- OpenAI, "Harness engineering: leveraging Codex in an agent-first world" (Ryan Lopopolo, 2026-02-11):
  - Team of 3 growing to 7, about 5 months, about 1,500 PRs (about 3.5 per engineer per day), about 1M lines of code, a "no manually-written code" rule, and about 1/10th of the hand-coding time.
  - "Humans steer. Agents execute."
  - When an agent fails, the team asks what capability is missing.
  — [OpenAI](https://openai.com/index/harness-engineering/)
- OpenAI enforces its rules mechanically:
  - Custom linters cover structured logging, naming, file-size limits and reliability, with remediation text in the error messages.
  - Structural tests enforce a fixed dependency layering (Types -> Config -> Repo -> Service -> Runtime -> UI), and cross-cutting concerns enter only through a Providers interface.
  - "Enforcing invariants, not micromanaging implementations."
  - The team prefers boring dependencies.
  — [OpenAI](https://openai.com/index/harness-engineering/)
- OpenAI on entropy: cleaning up "AI slop" every Friday took about 20% of the week and didn't scale. The team replaced it with "golden principles" encoded as rules, plus background agents that grade quality and open small refactoring PRs, most reviewable in under a minute and automerged. — [OpenAI](https://openai.com/index/harness-engineering/)
- Böckeler, "Harness engineering for coding agent users" (2026-04-02):
  - Guides are feedforward controls; sensors are feedback controls. Each can be computational (linters, types, tests, ArchUnit-style structural checks, OpenRewrite codemods) or inferential (AI review, LLM as judge).
  - "Keep quality left": cheap checks before commit, expensive ones (mutation testing, architecture review) in the pipeline, plus continuous drift sensors.
  - She distinguishes maintainability, architecture-fitness and behaviour harnesses.
  - "Harnessability" depends on strong typing and clear module boundaries.
  - Harness templates can be reused per service topology.
  - Goal: "reduce the review toil and increase the system quality."
  — [martinfowler.com](https://martinfowler.com/articles/harness-engineering.html)
- Anthropic on tests and acceptance criteria:
  - "It is unacceptable to remove or edit tests." Agents may only change the `passes` flags.
  - Agents used to mark features done after only unit tests or curl; browser end-to-end testing fixed that.
  - One feature per session.
  — [Anthropic](https://anthropic.com/engineering/effective-harnesses-for-long-running-agents)
- Anthropic: the builder should write its own tests (context-centric split). Separately, a black-box verifier with explicit criteria and negative tests catches early victory. — [Anthropic](https://claude.com/resources/articles/building-multi-agent-systems-when-and-how-to-use-them)

### Inferences
- Traceability chain: requirement ID -> acceptance criterion (with a pass flag) -> executable acceptance test -> PR, where the PR references the criteria it satisfies and CI fails if a referenced criterion has no passing test.
- Protect tests and criteria with hooks or CODEOWNERS so builder agents can't weaken them. That puts Anthropic's "don't edit tests" rule into mechanical form.
- Use Claude Code hooks, pre-commit and CI for computational sensors. Use the reviewer and security agents as inferential sensors before human approval.

### Gaps
- I found no primary 2026 source with Kent Beck's current position on TDD with agents. A Medium post attributing a stance to Beck and Fowler is unverified.
- I found no quantitative study comparing test-first and test-after with agents.
- I didn't verify Simon Willison's or Latent Space's 2026 commentary in this session.
