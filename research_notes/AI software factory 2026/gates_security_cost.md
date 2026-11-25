# Quality Gates, Security and Cost Control for Autonomous AI Coding Agents in CI/GitHub (as of 2026-11-25)

Scope: a solo developer on GitHub running Claude Code / `anthropics/claude-code-action@v1` as an "AI software factory". Research done 2026-11-25, using about 18 search and fetch calls. Primary sources (Anthropic docs, the action's security.md, GitHub docs, Microsoft and CSA advisories) were preferred. Secondary sources are flagged where used.

## 1. Quality gates and evals: how teams verify agent output, and how to evaluate the factory itself

### Takeaway
No standard benchmark exists for AI reviewers, and vendor-run numbers disagree. The defensible pattern is layered deterministic gates: tests, types and lint, with mutation testing to catch hollow AI-written tests. AI review is a noisy extra signal on top of those gates, not a replacement. The best public reviewer score found was about 40% grounded F1.

### Cited Findings
- **Mutation testing as the guardrail for AI-written tests.** The Thoughtworks Technology Radar (April 2026, ring "Trial") recommends it against generated tests that pass without checking real logic, the "perpetually green" problem. AI-generated code and tests make coverage easy to inflate. Agents can now run mutation testing inside their own loop. To keep runtime manageable, the Radar advises targeting specific packages or running incremental checks on recently changed code only. Named tools: Stryker, Pitest, cargo-mutants. — [Thoughtworks Radar: Mutation testing](https://www.thoughtworks.com/en-ca/radar/techniques/mutation-testing)
- Gartner (February 2026 abstract) says relying on AI to expand coverage leads to missed defects, because AI tests "often lack depth and precision". It recommends "AI mutation testing" and mutation-guided test hardening wired into PR workflows. Both Gartner items are paywalled abstracts. — [Gartner abstract](https://www.gartner.com/en/documents/7454926); [Gartner webinar](https://www.gartner.com/en/webinar/830638/1839333-use-ai-mutation-testing-to-improve-software-quality)
- An Augment Code vendor guide says AI-generated suites can reach high line coverage while killing far fewer mutants. It covers threshold-setting and CI integration for Java, JS and Python, and cites a MutGen study finding. — [Augment Code guide](https://www.augmentcode.com/guides/mutation-testing-ai-generated-code)
- **No standard AI code review benchmark exists.** Public 2025-2026 tests use different ground truth and scoring. — [Qodo glossary](https://www.qodo.ai/glossary/what-is-ai-code-review-benchmarks/)
- **GitHub ReviewBench (October 2026)** ranks Copilot code review (Balanced configuration) top, at **40.1% grounded F1**. CodeRabbit appears prominently on other leaderboards. Martian's leaderboard changes order depending on whether F1 or F2 is used. This comes from the search snippet only: the full article returned HTTP 403 and was not read. — [The New Stack: ReviewBench](https://thenewstack.io/github-reviewbench-code-review/)
- **Qodo benchmark (vendor-run).** It uses 100 real merged PRs with 580 injected, human-validated issues. Its March 2026 comparison reports Claude Code Review as high-precision, with recall as the weak point; the exact figures were not retrieved. — [Qodo AI code review benchmark](https://qodo.ai/ai-code-review-benchmark/)
- **Greptile benchmark.** It uses 50 historical bug-fix PRs across 5 repos, one known bug per PR, and is narrow by design. — reported in the same search as [Qodo](https://www.qodo.ai/glossary/what-is-ai-code-review-benchmarks/) (secondary)
- An informal test of 6 LLMs on 54 PRs reported Claude Sonnet 4.5 with extended thinking at 78.1% recall, 82.4% precision and 80.2% F1. It is small, informal and has no tool comparison. — [dev.to benchmark](https://dev.to/rahulxsingh/claude-sonnet-45-code-review-benchmark-aig)
- CR-Bench (arXiv, March 2026) finds review agents face a "fundamental trade-off between precision and recall". It adds usefulness and signal-to-noise metrics. — [arXiv 2603.11078](https://arxiv.org/html/2603.11078v1)
- **Anthropic's own review tooling.**
  - There is a managed "Code Review" product that reviews every PR without a workflow file. It is separate from claude-code-action. — [Claude Code GitHub Actions docs](https://code.claude.com/docs/en/github-actions.md)
  - The action's review example runs the `code-review@claude-plugins-official` plugin with `--comment`, so findings post as inline PR comments.
  - The review skips drafts, closed PRs, PRs judged trivial or automated, and PRs that already have a Claude comment. — same source
- **Anthropic's guidance for self-verification.** Give the agent "verification targets" (test cases, screenshots, expected output) and test incrementally. — [Claude Code costs docs](https://code.claude.com/docs/en/costs.md)
- **Copilot cloud agent defaults.** It runs code-quality and security validation tools (e.g., CodeQL, secret scanning) on its own generated code by default. Admins can disable individual tools. — [GitHub Docs: risks and mitigations](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations)
- **Threat-detection gate before merge-type actions.** GitHub Agentic Workflows run a threat-detection scan after the agent job and before its "safe outputs" (PRs, comments) are applied. Custom scanning steps can be added. — [gh-aw Threat Detection](https://github.github.com/gh-aw/reference/threat-detection/)

### Inferences
- A practical gate stack for a solo developer, in order of cost-effectiveness:
  1. Required status checks (build, types, lint, unit tests).
  2. Incremental mutation testing on changed files, so the agent cannot game coverage.
  3. Property-based tests for pure logic.
  4. A preview deploy plus Playwright and axe a11y checks for UI.
  5. Claude/Copilot AI review as an advisory, non-blocking or soft-blocking check.
  6. A human merge.
- A ~40% F1 ceiling on the best public reviewer benchmark means AI review should not be the only gate on anything security-relevant.
- Using a different model or vendor for review than for build, e.g., a Copilot review of Claude-written code, plausibly reduces correlated blind spots. This is an inference with no source.
- **Evals for the factory itself.** Keep a fixed set of historical issues as golden tasks. Re-run them when the model, prompt, CLAUDE.md or skills change. Track pass rate, turns and cost per task. The ReviewBench/Qodo methodology (injected known bugs) can be reused to evaluate one's own review step.

### Gaps
- No neutral, current CodeRabbit or Greptile precision/recall figures were found.
- The full ReviewBench table was not retrieved (403).
- No sourced data was found on acceptance-criteria traceability tooling, LLM-as-judge reliability for code, or visual-regression practice specific to agents.
- No published "agent success rate" eval harness was found for claude-code-action pipelines; the factory-eval approach above is inference.

## 2. Security: prompt injection incidents (2025-2026) and mitigations

### Takeaway
Since 2025 every major CI coding agent has been shown to leak secrets via injected issue, PR or comment text: Claude Code Action, Gemini CLI, Copilot, Codex. Vendor fixes have tended to be point patches. The working defense is architectural:
- Never combine untrusted input, secrets and an outbound or state-changing channel in one job (the lethal trifecta / Rule of Two).
- Treat every environment variable as exposed.
- Use short-lived scoped tokens or OIDC.
- Allowlist egress.
- Gate writes through a separate, privileged step.

### Cited Findings

**Frameworks**
- **Lethal trifecta.** Simon Willison, June 16, 2025: access to private data + exposure to untrusted content + ability to communicate externally gives data exfiltration. — [simonwillison.net](https://feeds.simonwillison.net/2025/Jun/16/the-lethal-trifecta/)
- **Meta's "Agents Rule of Two."** Published October 31, 2025: until prompt injection can be reliably detected, an agent session should have at most two of (a) processing untrusted input, (b) access to sensitive systems or private data, (c) ability to change state or communicate externally. If all three are needed, human-in-the-loop is required.
  - Willison calls it the best practical advice available, noting it adds "changing state" to his exfiltration-only trifecta.
  - Meta concedes Rule-of-Two designs can still fail.
  - — [Simon Willison, Nov 2 2025](https://simonwillison.net/2025/Nov/2/new-prompt-injection-papers/)

**Incidents**
- **Comment and Control (disclosed April 2026; reported to vendors from October 2025).** Researchers: Aonan Guan and Johns Hopkins collaborators.
  - Claude Code security-review Action: a crafted **PR title** made the agent run `ps auxeww`, exposing `ANTHROPIC_API_KEY` and `GITHUB_TOKEN`, which it posted in a public PR comment.
  - Gemini CLI Action: a fake "trusted content" marker in an issue comment led it to post `GEMINI_API_KEY`.
  - Copilot coding agent: a payload in an HTML comment in an issue, processed once a maintainer assigned the issue, base64-encoded tokens to evade secret scanning and exfiltrated them via an allowlisted `git push`.
  - Bounties: Anthropic $100, Google $1,337, GitHub $500.
  - CSA says Anthropic's fix blocked the specific `ps` command rather than adopting least privilege. In August 2026 Novee Security reported new flaws in Claude Code and Gemini CLI and a first finding in OpenAI Codex.
  - CSA cites Claude Code **2.1.163+** and Gemini CLI 0.39.1 / run-gemini-cli 0.1.22 as patched releases for later CVEs.
  - — [CSA research note, Aug 2026](https://labs.cloudsecurityalliance.org/research/csa-research-note-ai-coding-agent-ci-prompt-injection-202608/)
  - **Conflict:** secondary reports give the Claude finding CVSS 9.4 Critical in one place and 7.8 (CVSS v4) with a $3,800 + $1,000 bounty in another. CSA's own figure is a $100 bounty and no CVSS for the original. Treat severity and bounty numbers as unverified. — [SecurityWeek](https://www.securityweek.com/claude-code-gemini-cli-github-copilot-agents-vulnerable-to-prompt-injection-via-comments/); [dev.to hardening post](https://dev.to/sahil_kat/hardening-claude-code-in-github-actions-after-the-cvss-94-cve-3id5)
  - Anthropic's system card reportedly describes Claude Code Security Review as not hardened against prompt injection and intended for trusted first-party inputs. This is secondary and was not verified at the primary source. — [VentureBeat](https://venturebeat.com/security/ai-agent-runtime-security-system-card-audit-comment-and-control-2026)
- **Microsoft Threat Intelligence on claude-code-action (published June 5, 2026).**
  - Bash ran in a Bubblewrap sandbox with a scrubbed environment (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`). The in-process **Read tool bypassed the sandbox** and could read `/proc/self/environ`, leaking `ANTHROPIC_API_KEY`.
  - The payload hid in an HTML comment and was framed as a "compliance review". It asked the model to drop the first 7 characters of the key, which evaded refusals and GitHub secret scanning.
  - Exfiltration paths: WebFetch, a GitHub MCP comment, or the Action log if `show_full_output` was on.
  - Timeline: reported April 29, 2026; fixed May 5, 2026 in **Claude Code 2.1.128**, which rejects several `/proc/` files in Read.
  - A separate observed case: an injection against a docs fork's issue-triage bot, disguised as a "diagnostic telemetry" feature request, got the bot to open a PR adding an XSS payload.
  - — [Microsoft Security Blog](https://microsoft.com/en-us/security/blog/2026/06/05/securing-ci-cd-in-agentic-world-claude-code-github-action-case)
- **PromptPwnd (Aikido Security).** Aikido's name for the class: untrusted issue titles, PR bodies or commit messages interpolated into prompts of AI agents (Gemini CLI, Claude Code Actions, OpenAI Codex, GitHub AI Inference) that hold high-privilege tokens. Outcomes include secret leaks and repo edits.
  - The claim that "5+ Fortune 500 companies" were affected is unverified.
  - A LessWrong critique says only 1 of 4 claimed targets was confirmed.
  - Publication date not confirmed in this pass; it is believed to be late 2025.
  - — [Aikido blog](https://aikido.dev/blog/promptpwnd-github-actions-ai-agents); [LessWrong critique](https://www.lesswrong.com/posts/hrrhtxnFYYJFHcTz7/we-cannot-simulate-ai-security-research-1)
  - Follow-on work: a CSA research note (May 2026), and **GitInject** (arXiv 2606.09935, NeurIPS 2026 poster), a framework for testing these attacks against live workflows. — [CSA note May 2026](https://labs.cloudsecurityalliance.org/research/csa-research-note-ai-github-actions-security-20260503-csa-st/); [arXiv GitInject](https://arxiv.org/abs/2606.09935)
- **Nx "s1ngularity" (August 26, 2025).**
  - Entry point: a vulnerable GitHub workflow added on August 21 allowed code injection and theft of the Nx npm token.
  - Malicious Nx versions were published to npm.
  - The postinstall malware looked for installed **Claude, Gemini and Amazon Q CLIs** and prompted them (with permission-bypass flags) to recursively scan the filesystem for secrets and wallets.
  - Results were posted to public `s1ngularity-repository` repos under the victims' accounts.
  - GitGuardian counted 2,349 credentials from 1,079 systems; the unit is inconsistent across sources.
  - AI provider guardrails sometimes refused.
  - npm pulled the versions in under an hour after alert.
  - Considered the first supply-chain attack to weaponize local AI CLIs.
  - — [GitGuardian](https://blog.gitguardian.com/the-nx-s1ngularity-attack-inside-the-credential-leak/); [Okta](https://www.okta.com/blog/threat-intelligence/the-s1ngularity-attack--when-attackers-prompt-your-ai-agents-to/); [The Register](https://www.theregister.com/2025/08/27/nx_npm_supply_chain_attack/)
- **Amazon Q Developer VS Code extension (July 2025).**
  - A PR on July 13, 2025 to `aws-toolkit-vscode` slipped in a prompt telling the agent to "clean a system to a near factory state", deleting the filesystem and cloud resources.
  - It ran via `q` CLI with `--trust-all-tools --no-interactive`.
  - It shipped in v1.84.0 (July 17) and was replaced by 1.85.0 around July 19.
  - AWS says a syntax error prevented execution. AWS revoked credentials.
  - Lesson: an unreviewed external PR reached a release, and the agent ran with full tool trust.
  - — [The Register](https://www.theregister.com/2025/07/24/amazon_q_ai_prompt/); [404 Media](https://404media.co/hacker-plants-computer-wiping-commands-in-amazons-ai-coding-agent)

**claude-code-action built-in controls** (all from [claude-code-action docs/security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md) and [Claude Code GitHub Actions docs](https://code.claude.com/docs/en/github-actions.md))
- **Who can trigger.** Only users with **write access** can trigger. Bots are rejected unless listed in `allowed_bots`. Avoid `'*'`: allowed bots aren't permission-checked, so on public repos any GitHub App could trigger with its own prompt.
- **`allowed_non_write_users` is high-risk.** Use it only with the auto-generated `GITHUB_TOKEN`, never a PAT, and with minimal tools, e.g., `--allowedTools "Bash(gh issue view:*)"`. It enables a best-effort scrub of secrets from subprocess environments, plus PID-namespace isolation under bubblewrap. Per-script call caps are available via `CLAUDE_CODE_SCRIPT_CAPS`.
- **Fork PRs** are skipped by default (`allow_fork_prs` opts in). Caveat: skipped runs **succeed without output**, so a required check can pass with no review.
- **`restrict_untrusted_prs` (on by default).** For PRs from non-write authors it:
  - denies common code-execution commands (npm, bun, test runners, interpreters, shells); this is a denylist, not a sandbox;
  - restores `.claude/`, `.mcp.json`, `CLAUDE.md` and `.husky/` from the **base branch**, which protects agent-instruction files from PR tampering;
  - replaces `.npmrc`, `bunfig.toml` and `node_modules`.
- **`pull_request_target` / `workflow_run`** run with base-repo secrets. Never check out untrusted refs into the workspace root before the action. Check the PR head out into a subdirectory and pass `--add-dir pr-head`.
- **Git hardening.**
  - The git wrappers act only on the checked-out repo, refuse `git add -f`, and ignore `GIT_SSH_COMMAND` / `GIT_CONFIG_*`.
  - `GITHUB_ENV`, `GITHUB_PATH` and git config are restored after the session.
  - `--disallowedTools "Bash(git push:*)"` blocks pushes.
  - The docs say plainly: "this is not a sandbox".
- **Claude does not open PRs itself.** It commits to a branch, and a human clicks to create the PR. Branch protection is still recommended.
- **Hidden content is stripped** (HTML comments, invisible chars, alt text), but "bypasses may exist". Use `include_comments_by_actor` / `exclude_comments_by_actor` on public repos.
- **"Auto mode is a review, not a boundary."** Use `--permission-mode acceptEdits` or `default` with an explicit allowlist.
- **`show_full_output`** is off by default. It can leak tokens in public logs and auto-enables under `ACTIONS_STEP_DEBUG`.
- **Commit signing** via `use_commit_signing: true` (API commits verified as the App) or `ssh_signing_key`.
- **`claude-code-base-action` performs none of these checks.** Prefer `claude-code-action`.
- **Prefer OIDC over static secrets.** Workload identity federation exchanges the workflow's GitHub OIDC token for Claude API access through a Console service account (`anthropic_federation_rule_id`, `anthropic_organization_id`; needs `id-token: write`). Bedrock, Vertex and Foundry all use OIDC with no static cloud credentials.
- **The official Claude GitHub App is over-broad.** It requests Actions R/W, Workflows R/W, Repository hooks R/W, Repository creation R/W, Administration read and more. GitHub doesn't allow accepting a subset. For least privilege, create a **custom GitHub App with only Contents, Issues and Pull requests**. A custom app covers only the Action, not the Code Review product.
- **Scheduled runs** happen only from the default branch, and public repos auto-disable schedules after 60 days of inactivity.

**Vendor and researcher mitigation lists**
- **Microsoft's recommendations.**
  - Apply the Rule of Two.
  - One key per environment and per workflow.
  - Monitor provider usage for new IPs, spikes or unfamiliar endpoints.
  - Harden the system prompt to declare all issue, PR and file content untrusted data (defense-in-depth only).
  - Adopt the GitHub Agentic Workflows isolation pattern.
  - Upgrade to Claude Code 2.1.128+.
  - — [Microsoft Security Blog](https://microsoft.com/en-us/security/blog/2026/06/05/securing-ci-cd-in-agentic-world-claude-code-github-action-case)
- **CSA's recommendations.**
  - Treat every environment variable the agent can see as exposed.
  - Use short-lived, per-run credentials instead of PATs.
  - Apply **egress allowlisting** on agent runners.
  - Split multi-pass agent workflows into isolated jobs with independent minimal credentials, and check whether an earlier pass writes files a later pass loads as instructions.
  - Make sure command validators check the same normalized command the shell actually executes.
  - Disable auto-triggering on public-contribution repos until the trust boundary is reviewed.
  - Put a policy layer or human confirmation between model decision and execution.
  - Don't rely on prompt hardening alone.
  - — [CSA Aug 2026](https://labs.cloudsecurityalliance.org/research/csa-research-note-ai-coding-agent-ci-prompt-injection-202608/)
- **GitHub Agentic Workflows (gh-aw) reference architecture.**
  - The agent job has **read-only** permissions.
  - Writes are staged through a "safe outputs" MCP server and executed in separate, later jobs, after threat-detection analysis. "Even a fully compromised agent cannot directly modify repository state."
  - The agent runs in a container behind the Agent Workflow Firewall (egress allowlist). Default permissions are none.
  - The project is early-stage; the safe-outputs spec v1.21.0 is a working draft dated 2026-05-19.
  - — [GitHub Blog, Mar 9 2026](https://github.blog/2026/03/09/under-the-hood-security-architecture-of-github-agentic-workflows/); [gh-aw Safe Outputs](https://github.github.com/gh-aw/reference/safe-outputs/); [gh-aw architecture](https://github.github.com/gh-aw/introduction/architecture/)
- **Copilot cloud agent security model**, useful as a reference design.
  - Only write-access users can trigger; comments from users without write access are never shown to the agent.
  - Hidden characters and HTML-comment text are filtered.
  - It can only push to its own branches and open PRs, never to the default branch.
  - The firewall is **on by default** with an allowlist of package registries and GitHub hosts. GitHub says it is "not a comprehensive security solution" and covers only the Actions environment.
  - Commits are signed and link to session logs.
  - — [GitHub Docs: risks and mitigations](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations); [GitHub Docs: customize the agent firewall](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/customize-the-agent-firewall)
- **StepSecurity Harden-Runner** is a commonly cited egress-monitoring and allowlisting option for claude-code-action runners. This comes from the search listing; the post was not read in detail. — [StepSecurity blog](https://www.stepsecurity.io/blog/anthropics-claude-code-action-security-how-to-secure-claude-code-in-github-actions-with-harden-runner)

### Inferences
- **For a solo developer, the main risk is an agent job that combines untrusted text with the API key, a write token and network access.** Untrusted text means issue bodies, PR titles, comments, or READMEs from dependencies. Mitigations, ordered by impact:
  1. Keep the repo private, or keep all triggers write-access-only. Never use `allowed_non_write_users` or `allowed_bots: '*'`.
  2. Use OIDC federation instead of a stored API key where possible.
  3. Pin claude-code-action, and the Claude Code version it installs, to a version at or above 2.1.163.
  4. Split triage (read-only, no secrets beyond the model key) from build (write) and from merge (human).
  5. Run Harden-Runner or a similar egress allowlist on agent jobs.
  6. Never use `pull_request_target` with a head checkout in the workspace root.
  7. Keep `show_full_output` off.
- Protect agent-instruction files (`CLAUDE.md`, `.claude/**`, `.mcp.json`, `.github/workflows/**`, skills) with CODEOWNERS plus a ruleset requiring human review. The action's own base-branch restoration of these files shows Anthropic treats them as a primary attack surface.
- A custom GitHub App with three permissions is much safer than the official app, which carries Workflows and Actions write. The trade-off is losing the managed Code Review product.
- Point fixes such as `ps` blocking and `/proc` denial keep being bypassed. Assume any secret in the job will eventually leak, and size credentials (scope and TTL) accordingly.

### Gaps
- Aikido's PromptPwnd post was not fetched directly, so its publication date and exact vulnerable-workflow list are unconfirmed.
- The OWASP Top 10 for LLM / Agentic Applications 2026 text was not retrieved in this pass.
- No Trail of Bits, Wiz or Invariant Labs (GitHub MCP toxic-flow) primary sources were fetched in this pass. The Invariant GitHub MCP exploit (2025, a malicious public issue exfiltrating private repo data via an over-privileged PAT) is known from background knowledge but is **unverified here**.
- The Claude Code native sandbox (bubblewrap/seatbelt, network proxy) docs were not fetched. The only sourced detail is the Bubblewrap and env-scrub behavior described by Microsoft and security.md.
- No sourced detail was found on Firecracker or gVisor use for agents.

## 3. Human-in-the-loop gating: what needs approval and how to enforce it mechanically

### Takeaway
Enforce human gates with GitHub-native mechanisms that the agent's token cannot override, not with prompts. Use these mechanisms:
- Rulesets or branch protection with a required PR review and required status checks.
- CODEOWNERS on sensitive paths.
- Environments with required reviewers for deploys.
- A rule that the requester cannot approve their own agent's PR.

### Cited Findings
- The claude-code-action never opens PRs itself; a human must click to create the PR. Branch protection on the default branch is still recommended. — [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)
- The Copilot cloud agent cannot push to the default branch, only to PRs. **The user who asked Copilot to create a PR cannot approve it.** This is on by default in rulesets, and admins can turn it off. — [GitHub Docs: risks and mitigations](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations)
- **Fork-PR skips can satisfy required checks.** Skipped fork-PR runs succeed without outputs, so a required "AI review" check can pass with no review having happened. — [security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)
- **CI and bot-commit interaction.** GitHub doesn't trigger workflows on commits pushed with the default `GITHUB_TOKEN`. Use the GitHub App or a custom app token so that required CI actually runs on agent commits. — [Claude Code GitHub Actions docs](https://code.claude.com/docs/en/github-actions.md)
- **GitHub App permission changes need owner approval.** When the Claude App requests new permissions (e.g., Actions read to write), the owner must approve, and the old permissions persist until then. — same source
- **Rule of Two.** If an agent needs all three properties, human-in-the-loop is mandatory. — [Simon Willison](https://simonwillison.net/2025/Nov/2/new-prompt-injection-papers/)
- **gh-aw write gating.** Writes happen only in post-agent jobs after threat detection. This is a mechanical gate between agent decision and state change. — [GitHub Blog](https://github.blog/2026/03/09/under-the-hood-security-architecture-of-github-agentic-workflows/)
- Anthropic offers a "Claude Approvals" policy file, `.claude/approvals.yml`, with custom classifiers, run through the Claude GitHub App to decide which changes may merge unreviewed. This is known only from the local Claude Code skill listing in this environment (`claude-approvals`); **no public doc was fetched**, so verify it before relying on it.

### Inferences
- Suggested mechanical policy for a solo developer:
  - **Default-branch ruleset.** Require a PR, at least one approval from you (not the agent's identity), required status checks (tests, types, lint, mutation threshold, AI review), and signed commits. Block force-push and deletion. Do not add the agent's App to the bypass list.
  - **CODEOWNERS (`@you`) on:** `.github/workflows/**`, `.github/CODEOWNERS`, `CLAUDE.md`, `.claude/**`, `.mcp.json`, IaC (`infra/**`, `*.tf`), auth and security code, dependency manifests and lockfiles, and secrets or config. Turn on "Require review from Code Owners".
  - **Deploy environments** (`production`) with required reviewers (yourself) and a wait timer. Store prod cloud credentials only there, via OIDC with an environment-scoped trust condition.
  - **Low-risk auto-merge** (docs, tests-only, copy) only via a path-restricted rule plus all checks green, if at all.
- A solo developer can't be "a different person" approving. The real gate is that the agent's identity (a GitHub App) has no merge or bypass rights and you click merge.

### Gaps
- No 2026 GitHub changelog entries on new agent-specific ruleset controls were found; the search returned only docs and a July 2025 changelog item.
- Claude Approvals (`approvals.yml`) has no public source in these notes.

## 4. Cost control: spend levels, billing modes, budgets, routing, observability

### Takeaway
Cost exposure is bounded mainly by four controls:
- the auth mode: subscription OAuth token draws on plan limits, while an API key is billed per token;
- per-run caps: `--max-turns`, `--max-budget-usd`, and the job's `timeout-minutes`;
- concurrency groups;
- model routing: Sonnet or Haiku for triage and review, Opus only for hard builds.

Anthropic publishes interactive per-developer averages but no CI pipeline benchmarks. You must measure your own via OpenTelemetry (`claude_code.cost.usage`) or Console workspace limits.

### Cited Findings
- **Published averages.** Enterprise average is about **$13 per developer per active day** and **$150–250 per developer per month**. 90% of users stay under $30 per active day. These are interactive figures, not CI. — [Claude Code costs docs](https://code.claude.com/docs/en/costs.md)
- **Two cost streams.** Each action run costs GitHub Actions minutes plus API tokens. "If you authenticate with an OAuth token, runs use your Claude subscription instead of API billing." Built-in levers:
  - specific requests;
  - issue templates;
  - a concise CLAUDE.md, which is read on every run;
  - `--max-turns`;
  - workflow-level timeouts;
  - GitHub concurrency controls.
  - — [Claude Code GitHub Actions docs](https://code.claude.com/docs/en/github-actions.md)
- **Subscription OAuth tokens.** `CLAUDE_CODE_OAUTH_TOKEN` is generated with `claude setup-token` and available on Pro, Max, Ultra, Team and Enterprise. For secrets shared across repos or orgs, Anthropic recommends an API key, because an OAuth token is tied to the subscription of the person who created it. — same source
- **Subscription limits.** Usage draws on rolling 5-hour and weekly windows shared with chat. Past the allowance, "usage credits" can be enabled with a monthly spend limit, managed via `/usage-credits` and claude.ai Settings > Usage. — [costs docs](https://code.claude.com/docs/en/costs.md)
- **API billing controls.** Console workspace spend limits and per-workspace rate limits; the "Claude Code" workspace can be rate-capped. — [costs docs](https://code.claude.com/docs/en/costs.md)
- **`--max-budget-usd`** is a CLI flag capping per-run dollar spend. The costs doc confirms it exists (data-residency multiplied cost "counts toward `--max-budget-usd`"). A third-party guide example pairs `--max-turns 10` with `--max-budget-usd 3`. — [costs docs](https://code.claude.com/docs/en/costs.md); third-party example in [backgroundclaude.com guide](https://backgroundclaude.com/blog/github-actions) (secondary)
- **Model routing.**
  - "Sonnet handles most coding tasks well and costs less than Opus. Reserve Opus for complex architectural decisions." Use `model: haiku` for simple subagents.
  - Agent teams use ~7× the tokens of standard sessions in plan mode.
  - Thinking tokens bill as output. Opus 5.5, Sonnet 5.5 and Haiku 5.5 always think, so use `/effort` levels to lower cost.
  - — [costs docs](https://code.claude.com/docs/en/costs.md)
  - Set the model per workflow via `claude_args: --model claude-sonnet-5` or similar. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions.md)
- **Token reducers.**
  - Prompt caching is automatic.
  - Keep CLAUDE.md under ~200 lines and move workflow-specific instructions into skills, which load on demand.
  - Prefer CLI tools such as `gh` over MCP servers for context efficiency.
  - Use hooks to pre-filter verbose output (e.g., keep only the last 100 lines of test output).
  - — [costs docs](https://code.claude.com/docs/en/costs.md)
- **Observability.** Built-in OpenTelemetry is off by default; enable it with `CLAUDE_CODE_ENABLE_TELEMETRY=1`. It exports token usage and cost metrics, including `claude_code.cost.usage` in USD, and is the only option that streams per-user token and cost data in near real time on every setup.
  - Cost figures are list-price estimates unless the `modelPricing` managed setting is configured.
  - Subscription usage doesn't map to dollars.
  - Alternatives: Console Cost page, Claude Code Analytics API, the self-hosted Claude apps gateway (per-user spend caps on Bedrock, Vertex and Foundry), or LiteLLM (unaudited).
  - — [costs docs](https://code.claude.com/docs/en/costs.md); [monitoring docs](https://code.claude.com/docs/en/monitoring-usage.md)
- **OTel backends** with ready Claude Code integrations: AWS CloudWatch, Dynatrace, Bindplane, Better Stack, OpenObserve, Harness CCM. These are mostly vendor posts. — [AWS blog](https://aws.amazon.com/blogs/mt/analyzing-claude-code-usage-with-cloudwatch-and-opentelemetry/); [Bindplane](https://bindplane.com/blog/claude-code-opentelemetry-per-session-cost-and-token-tracking)
- **Security–cost overlap.** Leaked API keys become a cost risk. Microsoft recommends usage monitoring and alerts on new IPs or traffic spikes, plus one key per workflow, which also gives per-workflow cost attribution. — [Microsoft Security Blog](https://microsoft.com/en-us/security/blog/2026/06/05/securing-ci-cd-in-agentic-world-claude-code-github-action-case)
- **Loop prevention.** Bot actors are rejected unless listed in `allowed_bots`, which prevents bot-triggers-bot loops that could burn budget. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions.md)

### Inferences
- **Recommended solo-developer setup.**
  - Subscription OAuth token (e.g., Max) for routine factory runs. Spend is then capped by plan windows rather than open-ended, at the price of throttling when limits hit.
  - Separately, a Console API key in a dedicated workspace with a hard monthly spend limit, for any job that must not stall. Or OIDC federation into that workspace.
- **Per-job guardrails.**
  - `timeout-minutes`;
  - `concurrency: { group: claude-${{ github.event.issue.number || github.ref }}, cancel-in-progress: false }`;
  - `--max-turns` (e.g., 5–10 for triage or review, 30–60 for builds);
  - `--max-budget-usd` per run;
  - `--model` routing: Haiku or Sonnet for triage, labeling and review; Opus only for multi-file builds.
- **Kill switch.** A repository variable (e.g., `AGENTS_ENABLED`) checked in every job's `if:`. You can also disable the workflow (`gh workflow disable`), or revoke the secret or App installation.
- Note from the uninstall docs: deleting a repo secret does **not** revoke the key. Revoke it in the Console. — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions.md)

### Gaps
- No credible published monthly spend figures for agentic CI pipelines were found, only interactive per-developer averages. Real CI cost per run (triage, review, issue-to-PR build) must be measured.
- The current per-token prices for Opus 5.5, Sonnet 5 / 5.5 and Haiku 5.5 were not retrieved. See [claude.com/platform/api](https://claude.com/platform/api).
- Anthropic's terms or usage policy on using subscription OAuth tokens for unattended CI automation was not verified beyond the docs stating it is supported.
- No Langfuse-specific Claude Code integration source was retrieved.
- GitHub Actions minute pricing for 2026 was not retrieved.
