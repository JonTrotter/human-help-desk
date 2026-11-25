# Research spike: agent orchestration, spec format, and agent memory

- **Decisions covered:** Q70 (orchestration platform), Q72 (spec format), Q94 (agent long-term memory)
- **Status:** Proposed. Awaiting Jon's decision.
- **Date:** 2026-11-25
- **Scope:** These choices control how AI agents write, review and merge all application code. Jon approves only PRs that touch IaC, CI/CD workflows, CODEOWNERS and repo settings, IAM and secrets, or the agents' own instructions.

---

## 1. Orchestration platform (Q70)

### What has to be built, whichever platform wins

| Need | What it means here |
|---|---|
| 8 roles | Product Owner, Spec Writer, Architect, Test Author, Implementer, Code Reviewer, Security Reviewer, Docs Writer |
| Self-pull | Agents claim the top "Ready" item from the Projects board without a human assigning it |
| Concurrency ≤ 5 | Enforced globally, not just per workflow |
| Retry → escalate | Retry with a different model or agent, then add the `needs-human` label |
| Per-role GitHub App | Least privilege. For example, a reviewer cannot push and an implementer cannot approve. |
| Run ledger | Task, role, model, tools, tokens, cost and outcome, published on the "Built by Bots" page |
| Injection resistance | Issue and PR text is untrusted input |

### Options

| Option | Roles | Concurrency, retry, escalation | Per-role Apps | Cost and logging | Billing | Injection posture | Fit |
|---|---|---|---|---|---|---|---|
| **A. `anthropics/claude-code-action@v1`** | One workflow per role. The `prompt` input is a role skill in `.claude/skills/` and `claude_args` sets the model and an `--allowedTools` allowlist. | Native Actions `concurrency:` groups. Retries are a follow-up job on `failure()` that reruns with a different `--model`. Escalation is a label step. | Supported. Pass `github_token` from `actions/create-github-app-token`, one App per role. The docs recommend a custom App because the official Claude App bundles broad permissions. | Execution output gives turns and cost. The docs point to `--max-turns`, workflow timeouts and concurrency limits for cost control. | **`claude_code_oauth_token`** from `claude setup-token` draws on the Claude subscription (Pro, Max, Ultra, Team, Enterprise). | Built in: write-access and human-actor checks, `allowed_bots`, stripping of HTML comments and invisible characters, config files restored from the base branch on untrusted PRs. Hardened after the 2026 CVEs (v1.0.94 or later). | **High.** Least code to write. |
| **B. Claude Agent SDK in custom workflows** | One TS or Python entrypoint per role, with programmatic subagents, hooks and tool allowlists | Full control: a claim lock, a retry ladder and model fallback in code | Same as A, with the App token minted in the workflow | Best. The result message carries `total_cost_usd` and per-model `modelUsage`, including subagents. Note: newer docs call these client-side estimates. | Subscription login is allowed. The help center says the June 2026 metering change was **paused**, so SDK and `claude -p` usage still draws on plan limits. | Entirely on us: hooks can deny tools and block egress | High. More code, more control. |
| **C. GitHub Copilot coding agent / Agent HQ** | Custom agents in `.github/agents/*.md`. Agent HQ can run Claude (built on the Agent SDK) and Codex sessions on an issue. | Assign an issue to the agent. No native self-pull or retry ladder. | **No.** It acts as the Copilot identity, so per-role Apps are not possible. | Premium requests plus Actions minutes, with no per-run token ledger exposed | Copilot Pro+ or Enterprise. Does **not** use the Claude subscription. | Firewalled sandbox, but hit by hidden-HTML-comment injection ("RoguePilot", Comment and Control) | Medium-low. Breaks the Claude-subscription and per-role-App decisions. |
| **D. OpenAI Codex cloud** | `@codex` tasks and automatic PR review (P0/P1 findings only). Reads `AGENTS.md`. The Codex SDK can run in Actions. | Managed review is fire-and-forget | Codex's own App | Separate OpenAI billing | ChatGPT plan | Vendor-managed | **As a second-vendor reviewer only** |
| **E. Multi-vendor (Claude implements, another vendor reviews)** | A + D: Claude for authoring roles, Codex for one independent review | Same as A | Claude roles use our Apps. Codex uses its own App. | Two ledgers. The Codex side is coarse. | Two subscriptions | Diversity reduces correlated reviewer blind spots | Good add-on, not a core |
| **F. LangGraph / CrewAI** | Explicit graph or crew of role nodes, with checkpointing and human-in-the-loop interrupts | Excellent state machine and retries | DIY | DIY or LangSmith | Usually needs API keys. Using a subscription token through a third-party framework is grey under Anthropic's terms. | DIY | Low. GitHub Issues + Projects + Actions already *is* the state machine. Adds a server to run. |

### Recommendation

**Default: A + B hybrid.** Use `claude-code-action@v1` as the runner for every role, with a thin Agent SDK "dispatcher" script for scheduling and bookkeeping.

- **Roles.** One reusable workflow, `agent-run.yml`, takes the role, issue and model as inputs. It loads `.claude/agents/<role>.md` and the role's skill. Each role has a fixed `--allowedTools` list. For example, Reviewer is read-only with comment tools only, and Implementer gets edit, bash on `cargo`/`npm`/`git`, and nothing else.
- **Self-pull.** A cron job every 10 minutes (plus `workflow_run` chaining) runs the dispatcher. It queries the Projects board, claims the top item by setting `status=In progress` and an `agent:<role>` label (that label is the lock), and dispatches `agent-run.yml`.
- **Concurrency.** Use `concurrency: group: agent-slot-${{ n }}` across 5 slots, plus a per-issue group, `issue-${{ number }}`, so no two agents work the same issue.
- **Retries.** Attempt 1 uses the role's default model. Attempt 2 uses a different model (Opus to Sonnet, or Sonnet to Opus) and a fresh context. After that, add `needs-human` and comment a failure summary. The attempt count lives in a label (`attempt:2`), so retries stay idempotent.
- **Per-role Apps.** Create 8 Apps, such as `hhd-implementer[bot]` and `hhd-reviewer[bot]`. Only the Implementer and Docs Writer Apps have `contents:write`. Only the Reviewer Apps can submit approving reviews. No App has `workflows:write` or `administration`, so agents cannot edit CI or settings. Changes there need Jon through CODEOWNERS. Branch protection requires approval from a reviewer identity other than the PR author.
- **Ledger.** A post-step parses the action's execution file (turns, `total_cost_usd`, model usage). It appends one JSON line to `runs/YYYY-MM.jsonl` on a `ledger` branch, written by a dedicated ledger App. The public page renders from that branch, and git history gives a tamper-evident audit trail. Cost on a subscription is "notional API-equivalent", so label it that way on the page.
- **Subscription caveat.** `CLAUDE_CODE_OAUTH_TOKEN` is tied to Jon's personal plan and shares its rate limits with his interactive use. Five concurrent agents will hit 5-hour usage windows. Treat the plan limit as the real spend cap (Q49). Keep a documented fallback to an API key or workload identity federation (`anthropic_federation_rule_id`) with no workflow changes.

**Runner-up: E (add Codex automatic review as a second, independent Code Reviewer).** It satisfies "a different model where practical" with a genuinely different vendor. Add it once the core loop is stable. Its review is advisory and the Claude Reviewer stays the required check.

### Prompt-injection controls (any option)

1. Only maintainers and agent Apps can move items to "Ready". The Product Owner's proposals need Jon's approval label before any agent acts on them.
2. Agents read the **spec file in the repo**, not raw issue text. Issue bodies are quoted inside a delimited "untrusted data" block.
3. Pin `claude-code-action` by commit SHA (v1.0.94 or later). Never use `allowed_bots: '*'`. Never check out a PR head under `pull_request_target`.
4. Give each workflow no secrets beyond the App token and the OAuth token. Use `permissions:` at the minimum. Use step-level egress allowlisting (for example, `step-security/harden-runner`).
5. Instruction files (`.claude/**`, `AGENTS.md`, `CLAUDE.md`, `.github/agents/**`) are CODEOWNED by Jon.

---

## 2. Spec format (Q72)

### Options

| Option | Artifacts | AI fluency | Acceptance criteria → tests | Review workflow | Weight |
|---|---|---|---|---|---|
| **GitHub Spec Kit** | `constitution.md`, then `spec.md`, `plan.md`, `tasks.md` per feature via `/specify`, `/plan`, `/tasks` | High. Slash commands for 25+ agents, including Claude Code | Good. User stories with acceptance scenarios (Given/When/Then), plus a "checklist" step | One PR per feature folder | Medium. Generates a lot of files. |
| **Kiro-style** | `requirements.md` (EARS: "WHEN … THE SYSTEM SHALL …"), `design.md`, `tasks.md` | High. The format is plain Markdown, even though the Kiro tool is an IDE | **Best.** EARS statements are atomic and testable. Kiro derives property-based tests from them (IDE-only feature). | Requirements, then design, then tasks, each gated | Medium |
| **OpenSpec** | `openspec/specs/` (current truth) plus `changes/<id>/` (proposal, **delta** specs with ADDED/MODIFIED/REMOVED, tasks), archived on merge | High. Supports Claude Code and others | Good. Scenarios per requirement | **Best for brownfield.** Deltas make spec diffs reviewable, and the archive keeps living specs current. | Light |
| **BMAD Method** | Full persona team (Analyst, PM, Architect, SM, Dev, QA), PRD, architecture doc, sharded stories | Medium-high, but needs its own agent prompts | Medium. QA persona | Heavy. It duplicates our own role design. | Heavy |
| **Custom: MADR + acceptance-criteria template** | `docs/adr/NNNN-*.md` (MADR) for decisions, plus `specs/<id>/spec.md` with numbered ACs | Medium. Models know MADR and Gherkin well, but there is no tooling. | As good as we make it | Whatever we design | Light, but all maintenance is ours |

### Recommendation

**Default: a custom template that borrows the best parts. Kiro's EARS acceptance criteria, OpenSpec's living-spec-plus-delta layout, and MADR for decisions.** No external CLI dependency.

```
specs/                         # living truth (one folder per capability)
  tickets/spec.md              # requirements with EARS ACs, IDs like TKT-AC-012
changes/0042-sla-timer/        # one per backlog item, merged → archived
  proposal.md                  # why / what / impact / links to issue
  spec-delta.md                # ADDED / MODIFIED / REMOVED requirements (EARS)
  design.md                    # architect; links ADRs; threat model if trust boundary
  threat-model.md              # STRIDE table (Security Reviewer)
  tasks.md                     # checklist, each task cites AC IDs
docs/adr/NNNN-title.md         # MADR 4.x
```

- **Testability.** Every AC has a stable ID (`TKT-AC-012`). The Test Author writes tests named or tagged with that ID, for example `#[test] fn tkt_ac_012_…` or `test('TKT-AC-012 …')`. A CI script checks that every AC in a merged delta has at least one test, and that every test with an AC tag points at a real AC. This is the traceability gate.
- **Review.** The spec PR (proposal + delta + design + threat model) merges *before* any code. Reviewers see a small delta, not a rewritten spec. On implementation merge, the Docs Writer folds the delta into `specs/` and moves the change folder to `changes/archive/`.
- **Why not adopt one wholesale?** Spec Kit and BMAD define their own agent personas and commands, which overlap with our 8 roles. Kiro's tooling is IDE-bound. OpenSpec is closest, but EARS gives sharper ACs.

**Runner-up: OpenSpec as-is**, with an EARS rule added to its spec conventions. Choose it if maintaining our own template becomes a chore. Its CLI already handles delta merge and archive.

---

## 3. Agent long-term memory (Q94)

### What each role needs to remember

| Role | Needs | Best home |
|---|---|---|
| Product Owner | Vision, personas, what was rejected and why | `docs/product/`, closed-issue history |
| Spec Writer | Existing capabilities, glossary, AC conventions | `specs/`, `docs/glossary.md` |
| Architect | Decisions and their rationale, constraints | ADRs (MADR) |
| Test Author | Test conventions, fixtures, flaky-test history | `AGENTS.md` testing section, `docs/testing.md` |
| Implementer | Build commands, code patterns, gotchas | `AGENTS.md` / `CLAUDE.md`, per-crate notes |
| Code Reviewer | Review checklist, recurring defects | `.claude/agents/reviewer.md`, "lessons" file |
| Security Reviewer | Past threat models, trust boundaries, accepted risks | `changes/archive/*/threat-model.md`, risk register |
| Docs Writer | Style guide, changelog | `docs/style.md`, `CHANGELOG.md` |
| All | "What happened last time on similar tasks" | Run ledger + retrieval (the only thing the repo doesn't index well) |

### Options

| Option | Recall | Staleness | Auditability | Ops cost | Injection risk |
|---|---|---|---|---|---|
| **Repo as memory** (`AGENTS.md` + `CLAUDE.md` importing it, ADRs, specs, changelog) | Good for curated facts. An always-loaded index beats on-demand loading in published evals. | Versioned with the code, and a PR can fix a stale fact in the same change. Can bloat (keep the root file under 200 lines). | **Best.** Every memory change is a reviewed PR with blame. | None | Low. Writes go through review, and instruction files are CODEOWNED. |
| **Vector store (pgvector)** | Good for fuzzy "similar past work" over many docs, PRs and run logs | **Poor by default.** Embeddings of superseded docs keep matching unless re-indexed on every merge. | Weak. Opaque rows, hard to see why something was retrieved. | Postgres plus embedding pipeline plus re-index job. Embeddings need an API, since the subscription has no embeddings endpoint. | Medium. Poisoned PR text becomes retrievable "memory". |
| **MCP memory server** (reference knowledge-graph server, mem0, etc.) | Agent-written observations across sessions | Agents write freely and nothing expires | Weak, unless the backing file is committed | Low to medium. Ephemeral Actions runners need external hosting. | **High.** Unreviewed agent self-writes are exactly the path for persisting an injection. |
| **Claude Code auto memory / subagent `memory:`** | Per-agent Markdown notes | Agent-curated | Fine if the directory is in the repo | None, but runners are ephemeral, so it must be committed to persist | Medium |
| **Hybrid** | Repo is the source of truth, plus a read-only derived search index | Index is rebuilt from `main` on merge, so it can't drift from the repo | Repo is auditable, and the index is disposable | Medium | Low if the index is built only from merged content |

### Recommendation

**Default: repo as memory, with a promotion pipeline.** No vector store at launch.

1. **Tier 1, always loaded.** Root `AGENTS.md` (cross-vendor standard, also read by Codex and Copilot) imported by `CLAUDE.md`. It holds the map, commands, conventions and hard rules, and stays under about 200 lines.
2. **Tier 2, loaded per role.** `.claude/agents/<role>.md` lists the files that role must read: ADR index, relevant `specs/` capability, archived threat models.
3. **Tier 3, lessons.** At the end of each run, an agent may propose a lesson. It is written to `docs/agent-lessons/<role>.md` **in its own PR**. The Docs Writer merges these weekly. Lessons that change agent instructions need Jon (per the human-gate rule). This is the observation → verified → curated-rule lifecycle, and it keeps poisoned write-backs from becoming policy.
4. **Staleness controls.** Every memory file has `last-verified: YYYY-MM-DD` front matter. A weekly agent job opens issues for files older than 90 days, or for files that reference paths that no longer exist. ADRs are superseded, never edited.
5. **Audit.** All memory is git history. The run ledger records which memory files each run loaded.

**Runner-up: hybrid with pgvector**, adopted only when retrieval misses are measured in the ledger (for example, repeated defects the reviewer should have caught). Build the index in CI from `main` only (merged specs, ADRs, lessons, closed-PR summaries), query it read-only through a small MCP server, and treat it as disposable. pgvector fits the existing Postgres stack. **Avoid writable MCP memory servers** for autonomous agents.

---

## 4. Proposed end-to-end pipeline

```mermaid
flowchart TD
    PO[Product Owner agent<br/>proposes backlog item] --> G1{{"Jon: approve item<br/>(label: approved)"}}
    G1 -->|approved| RDY[Projects board: Ready]
    RDY --> DISP[Dispatcher cron<br/>claim lock · max 5 slots]
    DISP --> SW[Spec Writer<br/>proposal + EARS spec-delta]
    SW --> AR[Architect<br/>design.md + ADRs]
    AR --> TB{Touches trust<br/>boundary?}
    TB -->|yes| SR1[Security Reviewer<br/>STRIDE threat-model.md]
    TB -->|no| SPR
    SR1 --> SPR[Spec PR]
    SPR --> CR1[Code Reviewer<br/>fresh context, other model]
    CR1 -->|changes requested| SW
    CR1 -->|approved| SM[Merge spec PR]
    SM --> TA[Test Author<br/>failing tests tagged with AC IDs]
    TA --> IM[Implementer<br/>make tests pass]
    IM --> CI[CI gates: fmt/lint · unit ≥90% · Postgres IT ·<br/>Playwright+axe · CodeQL/Semgrep · deny/audit ·<br/>secrets · Trivy · Checkov · SBOM+cosign · AC traceability]
    CI -->|fail| RT{Attempt < 2?}
    RT -->|yes| IM2[Retry: different model,<br/>fresh context]
    IM2 --> CI
    RT -->|no| NH[label: needs-human]
    CI -->|pass| CR2[Code Reviewer + Security Reviewer<br/>+ optional Codex review]
    CR2 -->|changes requested| IM
    CR2 --> HG{Touches IaC, CI/CD,<br/>CODEOWNERS, IAM/secrets,<br/>agent instructions?}
    HG -->|yes| G2{{"Jon: required review<br/>(CODEOWNERS)"}}
    HG -->|no| MQ[Merge queue → trunk]
    G2 -->|approved| MQ
    MQ --> STG[Deploy staging + ZAP]
    STG --> DW[Docs Writer<br/>fold delta into specs · archive · changelog]
    DW --> LED[(Run ledger → Built by Bots page)]
```

---

## 5. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Prompt injection through issue or PR text leads to secret theft or a malicious merge (multiple real CVEs in 2026 across Claude, Copilot and Gemini actions) | Medium | High | Section 1 controls. Agents act on merged specs, not raw text. SHA-pinned action. Minimal secrets. Egress allowlist. CODEOWNED instruction files. |
| Subscription OAuth token: personal-plan rate limits stall 5 concurrent agents; terms or metering changes (the June 2026 change was announced, then paused) | High (limits), Medium (policy) | Medium | Plan limit as cost cap. Dispatcher backs off on 429. One-line switch to API key or federation. Recheck policy quarterly. |
| Token tied to Jon's account. Leak equals account compromise. | Low | High | Repo-scoped secret, environment protection, rotation every 90 days, never `show_full_output` |
| Agent-to-agent rubber-stamping (same model reviews its own style) | Medium | Medium | Fresh context, different model, optional Codex reviewer, CI gates are the real bar |
| Bot loops (an agent's comment triggers another agent) | Medium | Low-Medium | `allowed_bots` explicit list, per-issue concurrency, attempt labels, max-turns |
| Memory staleness or poisoning | Medium | Medium | Reviewed lesson PRs, `last-verified` sweeps, no writable memory server |
| Cost figures are estimates, not billing | High | Low | Label them "API-equivalent estimate" on the public page |
| Custom spec template drift | Medium | Low | Template lives in `.claude/skills/spec-writer/`. Traceability check enforces structure. |

---

## Sources

- Claude Code GitHub Actions docs: https://code.claude.com/docs/en/github-actions
- claude-code-action security: https://github.com/anthropics/claude-code-action/blob/main/docs/security.md
- claude-code-action setup (custom App, federation): https://github.com/anthropics/claude-code-action/blob/main/docs/setup.md
- Agent SDK with a Claude plan (June 2026 pause, Oct 2026 credits): https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan
- Agent SDK cost tracking: https://code.claude.com/docs/en/agent-sdk/cost-tracking
- Claude Code memory: https://code.claude.com/docs/en/memory
- Claude Code legal and compliance: https://code.claude.com/docs/zh-TW/legal-and-compliance
- The Register on agent billing: https://www.theregister.com/ai-ml/2026/05/14/anthropic-tosses-agents-into-the-api-billing-pool/5240748
- GitHub Agent HQ (Claude and Codex): https://github.blog/news-insights/company-news/pick-your-agent-use-claude-and-codex-on-agent-hq/
- Copilot custom agents: https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-custom-agents
- Copilot premium requests: https://docs.github.com/en/billing/concepts/product-billing/github-copilot-premium-requests
- Codex GitHub code review: https://developers.openai.com/codex/integrations/github
- Codex SDK review cookbook: https://developers.openai.com/cookbook/examples/codex/build_code_review_with_codex_sdk
- Microsoft on securing CI/CD with the Claude Code action: https://microsoft.com/en-us/security/blog/2026/06/05/securing-ci-cd-in-agentic-world-claude-code-github-action-case
- CSA, Comment and Control: https://labs.cloudsecurityalliance.org/research/csa-research-note-comment-control-github-prompt-injection-20/
- The Hacker News, Claude Code action flaw: https://thehackernews.com/2026/06/claude-code-github-action-flaw-let-one.html
- RoguePilot (Copilot): https://thehackernews.com/2026/02/roguepilot-flaw-in-github-codespaces.html
- GitInject paper: https://arxiv.org/html/2606.09935
- GitHub Spec Kit: https://github.com/github/spec-kit
- Kiro specs: https://kiro.dev/docs/specs/ and correctness/PBT: https://kiro.dev/docs/specs/correctness/
- OpenSpec: https://github.com/Fission-AI/OpenSpec
- BMAD Method: https://github.com/bmad-code-org/BMAD-METHOD
- SDD framework comparison: https://dev.to/willtorber/spec-kit-vs-bmad-vs-openspec-choosing-an-sdd-framework-in-2026-d3j
- MADR: https://adr.github.io/madr/
- AGENTS.md: https://agents.md/
- CLAUDE.md vs memory MCP: https://dev.to/wang1051992187/claudemd-vs-a-memory-mcp-what-actually-goes-where-438n
- SSW, AI agent memory systems: https://www.ssw.com.au/rules/ai-agent-memory-systems
- MCP reference memory server: https://github.com/modelcontextprotocol/servers/tree/main/src/memory
- pgvector: https://github.com/pgvector/pgvector
- LangGraph: https://langchain-ai.github.io/langgraph/ and CrewAI: https://docs.crewai.com/
