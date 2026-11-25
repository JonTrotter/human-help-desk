# Packaging a reusable, multi-project AI development system on Claude Code + GitHub (state as of 2026-11-25)

Research notes. Primary sources are the current code.claude.com docs, the anthropics/claude-code-action repo and releases, agentskills.io, GitHub docs, Copier docs, and the community repos themselves. All docs were fetched on 2026-11-25. Many Claude Code features are tied to specific CLI versions (v2.1.2xx–v2.1.3xx); those version numbers are given where the docs state them, because they show how fast the surface is still moving.

## 1. Claude Code plugins, marketplaces, repo pinning, managed settings, and Agent Skills portability

### Takeaway
The plugin is the unit you ship. One plugin directory can bundle skills, agents, hooks, MCP and LSP servers, output styles, workflows, monitors, themes and `bin/` executables. A marketplace is a git repo (it can be private) with `.claude-plugin/marketplace.json`. You version and pin it with `version` fields, `ref`/`sha` on plugin sources, and `#ref` on the marketplace. Repos opt in through `extraKnownMarketplaces` and `enabledPlugins` in `.claude/settings.json`, and enterprises force or lock the same keys through managed settings. Skills follow the open Agent Skills spec, so they move across agents. The other component types (hooks, agents, commands) are specific to Claude Code and need adapters elsewhere.

### Cited Findings

**Plugin structure**
- A plugin's manifest is the optional file `.claude-plugin/plugin.json`. Only `name` is required, and every component is namespaced under it (for example `deploy-tools:reviewer`) — [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
- Default layout: `skills/<name>/SKILL.md`, `commands/` (legacy; "Prefer `skills/` for new plugins"), `agents/`, `hooks/hooks.json`, `.mcp.json`, `.lsp.json`, `output-styles/`, `workflows/` (.js), `themes/`, `monitors/monitors.json`, and `bin/` (on the Bash tool's PATH while the plugin is enabled) — [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
- A `CLAUDE.md` at the plugin root is not loaded as context, and validate warns about it. Instructions that should reach the model belong in a skill — [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
- Other manifest fields: `version`, `dependencies` (with semver ranges and cross-marketplace deps), `defaultEnabled`, `engines: {"claude-code": ">=…"}` (v2.1.323+), `network.hosts` (declarative only, v2.1.328+), `userConfig` (prompted values; `sensitive: true` stores them in the OS keychain), `channels`, and an `experimental` block (`themes`, `monitors`, `evals`) — [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
- Path variables: `${CLAUDE_PLUGIN_ROOT}` (the installed version; it changes on update, so don't write state there), `${CLAUDE_PLUGIN_DATA}` (`~/.claude/plugins/data/<id>/`, persists across updates), and `${CLAUDE_PROJECT_DIR}`. These are not present in the environment of Bash tool commands — [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
- Plugin names may not start with `claude-`, `anthropic-` or `cc-plugin-`. That is a validation error — [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
- `claude plugin validate [--strict]` is the authoritative check and is suitable for CI. Plugin eval suites also exist (`claude plugin eval`, `experimental.evals`) — [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)
- Two components are new and less known. **Monitors** are persistent background processes that feed notifications into the session; they don't start under `-p`. **Workflows** are .js orchestration files — [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference)

**Marketplace structure and sources**
- `marketplace.json` requires `name`, `owner` and `plugins[]`, and each entry needs `name` and `source`. Relative paths resolve from the marketplace root and may not contain `..` — [Create a marketplace](https://code.claude.com/docs/en/plugin-marketplaces)
- Plugin source types: relative path, `github`, `git-subdir` (monorepo subdirectory), `url` (any git host), `archive` (HTTPS zip, pinnable with `sha256`), `npm`, and `command` (output of a command run on the machine) — [Create a marketplace](https://code.claude.com/docs/en/plugin-marketplaces); [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)
- Keep the entry name and the `plugin.json` name identical. The entry name becomes the `enabledPlugins` key (`<plugin>@<marketplace>`) and the manifest name becomes the skill prefix — [Create a marketplace](https://code.claude.com/docs/en/plugin-marketplaces)
- Symlinks inside a plugin that point elsewhere in the same marketplace are dereferenced into the cache. This lets a "meta-plugin" reuse skills defined in sibling plugins — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)
- Plugin files must not live in Git LFS, because clones fetch only LFS pointers — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)

**Private hosting and auth**
- Hosts: GitHub `owner/repo`, any git URL (GitLab, Bitbucket, GHES), a hosted `marketplace.json` URL, or a shared directory — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)
- Claude Code holds no git token, and `marketplace.json` has no credential field. It runs non-interactive `git` with the machine's existing SSH agent or credential helper. Use `gh auth login && gh auth setup-git`. `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1` skips the SSH probe. Setting `GITHUB_TOKEN` alone does not authenticate background updates — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)
- For `archive` sources you can set `headers` or `headersHelper` (a command that prints a JSON header map, v2.1.238+). That requires `"strict": false` on the entry — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)
- Team and Enterprise plans can also distribute a marketplace through claude.ai **Organization settings > Plugins & skills**. That route syncs from a private or internal GitHub/GitLab repo through the org's connection, so users need no git credentials. It rejects plugins with a top-level `bin/` — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)

**Versioning and updates**
- A user gets a new copy only when the plugin's computed version changes (plugin.json `version` first, then the entry's). You can either bump `version` every release or omit it so users track commits. Do not set it in both places — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)
- Pinning options: `ref`/`sha` on `github`, `url` or `git-subdir` sources; `#<ref>` on the marketplace add (for example `your-org/mkt#stable`); and `<plugin>--v<version>` git tags that dependency ranges resolve against — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)
- Release channels: run two marketplaces with different `name`s (for example `stable-tools` and `latest-tools`) whose entries point at different refs. Admins assign them per group — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md); [Org plugins](https://code.claude.com/docs/en/plugins/org.md)
- Background auto-update is off by default for third-party marketplaces. A user turns it on in `/plugin`, or an admin sets `"autoUpdate": true` on the managed `extraKnownMarketplaces` entry — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)
- Renames: a `renames` map (append-only; map to `null` to remove) migrates `enabledPlugins` keys. `forceRemoveDeletedPlugins: true` uninstalls removed plugins — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)

**Repo-level pinning (.claude/settings.json)**
- Running `claude plugin marketplace add your-org/your-marketplace --scope project` and committing the `.claude/settings.json` it writes registers the marketplace for every teammate who trusts the folder — [Host and maintain](https://code.claude.com/docs/en/plugins/host-marketplace.md)
- `extraKnownMarketplaces` in repo settings applies only after workspace trust. Under `-p` it applies only if the folder was already trusted interactively or `hasTrustDialogAccepted` is set in `~/.claude.json`. Repo `enabledPlugins` does **not** install anything. Each contributor still runs `claude plugin install <p>@<m> --scope project`, unless the marketplace is a local directory with relative-path sources — [Org plugins](https://code.claude.com/docs/en/plugins/org.md)
- In `-p`/CI runs, plugins install in the background, so they may be missing from the first turn. Set `CLAUDE_CODE_SYNC_PLUGIN_INSTALL=1` to wait for them. To verify, read the `init` event of `--output-format stream-json --verbose` — [Org plugins](https://code.claude.com/docs/en/plugins/org.md)
- For containers or CI without git access, pre-build a seed with `CLAUDE_CODE_PLUGIN_CACHE_DIR=/opt/claude-seed claude plugin install …`, then set `CLAUDE_CODE_PLUGIN_SEED_DIR` at runtime. A seed is read-only with auto-update forced off. On GitHub Actions, a private marketplace in another repo needs a PAT or GitHub App token as `GH_TOKEN` plus `gh auth setup-git` — [Org plugins](https://code.claude.com/docs/en/plugins/org.md)

**Enterprise and managed settings**
- Three delivery routes: server-managed (claude.ai admin console; requires the Owner role), MDM (macOS plist or Windows registry string), or a `managed-settings.json` file with a `managed-settings.d/` drop-in directory. By default only the first source that delivers any key applies. Set `managedSourcesBehavior: "merge"` to combine them — [Org plugins](https://code.claude.com/docs/en/plugins/org.md)
- Policy keys: `strictKnownMarketplaces` (allowlist; supports `your-org/*` owner wildcards and `hostPattern`/`pathPattern`), `blockedMarketplaces`, `enabledPlugins` (true forces, false blocks), `disableSideloadFlags` (blocks `--plugin-dir`, `--agents` and the SDK `plugins` option), `disableCommandPluginSources`, `allowManagedHooksOnly`, `strictPluginOnlyCustomization` (blocks skills, agents, hooks and MCP from user and project dirs), `pluginSuggestionMarketplaces`, `syncClaudeAiPlugins`, and `pluginTrustMessage` — [Org plugins](https://code.claude.com/docs/en/plugins/org.md)
- In Anthropic-hosted cloud sessions only server-managed settings apply. MDM and file policies stay on the local machine — [Org plugins](https://code.claude.com/docs/en/plugins/org.md)
- Telemetry and audit: OTel events `claude_code.plugin_installed` and `plugin_loaded`, plus the Enterprise Analytics API `GET /v1/organizations/analytics/plugins` — [Org plugins](https://code.claude.com/docs/en/plugins/org.md)
- Gaps managed settings can't cover: no per-user targeting inside one policy, no hiding of `/plugin`, and no restriction on individual entries inside an allowed marketplace (block those through `enabledPlugins: false`) — [Org plugins](https://code.claude.com/docs/en/plugins/org.md)

**Agent Skills open standard**
- A skill is a folder containing `SKILL.md`, with optional `scripts/`, `references/` and `assets/`. Required frontmatter: `name` (≤64 chars, lowercase, digits and single hyphens, must match the directory name) and `description` (≤1024 chars). Optional: `license`, `compatibility` (≤500), `metadata` (a string map), and `allowed-tools` (experimental; "support may vary") — [Agent Skills spec](https://agentskills.io/specification.md)
- Progressive disclosure costs about 100 tokens of metadata at startup. Keep the body under 5,000 tokens (about 500 lines) and load references on demand, one level deep. Validate with `skills-ref validate` — [Agent Skills spec](https://agentskills.io/specification.md)
- Anthropic originally developed the format and released it as an open standard, with governance on GitHub at agentskills/agentskills — [agentskills.io](https://agentskills.io)
- Real-world portability: wshobson/agents keeps one Markdown source in Claude Code plugin format and generates per-harness adapters (Codex, Cursor, OpenCode, Copilot, Antigravity, Pi). Generated Codex copies split skill bodies to fit an 8 KB budget. It also offers `gh skill` / `npx skills` for skill-only installs — [wshobson/agents](https://github.com/wshobson/agents)
- obra/superpowers ships to Claude Code, Codex, Cursor, Gemini CLI, Copilot CLI, OpenCode and more, but needs a separate install per harness. Its bootstrap depends on a SessionStart-style hook, and harnesses without a post-compaction hook can lose it — [obra/superpowers](https://github.com/obra/superpowers)

### Inferences
- For a "factory", the cleanest split is: (a) one private marketplace repo (for example `org/ai-factory`) with a few coarse plugins (`factory-core` holding gates and hooks, `factory-roles` holding agents, `factory-stack-<x>` holding stack-specific skills), plus (b) a committed `.claude/settings.json` in each consumer repo that declares `extraKnownMarketplaces` and `enabledPlugins`, plus (c) where an org plan exists, managed `strictKnownMarketplaces`/`enabledPlugins` for enforcement.
- Bump `version` on each release so consumers move deliberately. A plugin that omits `version` follows whatever commit is current when Claude Code fetches it.
- Write the portable logic as skills, which follow the open spec. Hooks, agents, monitors and workflows are specific to Claude Code and need adapters on other agents.

### Gaps
- The agentskills.io client showcase renders client-side and the fetch returned no list, so I could not verify an authoritative list of supporting products. The multi-agent support evidence comes from the wshobson and superpowers repos instead.
- I did not fetch the plugin-dependencies page, so it is unverified whether dependency semver resolution covers every source type.

## 2. Subagents, hooks, permissions, sandboxing, headless, Agent SDK, cloud sessions, routines/scheduled tasks, remote triggers (and what changed in 2026)

### Takeaway
Claude Code now exposes 34 hook events and five handler types, with exit-code and JSON decision control. That makes PreToolUse hooks plus permission rules plus the OS sandbox the enforcement layer for gated paths. Hooks themselves run outside the sandbox, and the sandbox is unsupported on native Windows. For dispatching, there are four options. `claude -p` and the Agent SDK (Python/TypeScript, which wraps the Claude Code binary) run in your own process. Managed Agents are hosted through the API. Cloud "scheduled tasks" (renamed from "routines") offer schedule, API `/fire` and GitHub-event triggers. All of these are research preview or version-gated, and they change quickly.

### Cited Findings

**Hooks**
- There are 34 hook events. They include `SessionStart`, `Setup`, `UserPromptSubmit`, `UserPromptExpansion`, `PreSkillShellCommand`, `PreToolUse`, `PermissionRequest`, `PermissionDenied`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `SubagentStart/Stop`, `TaskCreated/Completed`, `Stop`, `StopFailure`, `TeammateIdle`, `InstructionsLoaded`, `ConfigChange`, `FileChanged`, `WorktreeCreate/Remove`, `Pre/PostCompact`, `Pre/PostModelSwitch`, `Elicitation`, and `SessionEnd` — [Hooks reference](https://code.claude.com/docs/en/hooks)
- Handler types: `command`, `http`, `mcp_tool`, `prompt` (single-turn model judgment), and `agent` (a tool-using subagent; experimental). Common fields: `if`, `timeout`, `statusMessage`, `once`. Command hooks add `args` (exec form, so no shell quoting), `async`, `asyncRewake`, `shell`, and `onFailure` — [Hooks reference](https://code.claude.com/docs/en/hooks)
- Exit 0 means success, and JSON on stdout is parsed. Exit 2 is a blocking error that blocks PreToolUse, with stderr passed as the reason. Other exit codes are non-blocking unless `"onFailure": "block"` is set (v2.1.295+). A PreToolUse deny looks like `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"…"}}` — [Hooks reference](https://code.claude.com/docs/en/hooks)
- `if` conditions use permission-rule syntax (`"Bash(git *)"`, `"Edit(*.ts)"`) with one rule per hook. For Bash, every subcommand is checked, including `$()` substitutions. Matchers can be an exact list or an unanchored regex. Plugin MCP tools are named `mcp__plugin_<plugin>_<server>__<tool>` — [Hooks reference](https://code.claude.com/docs/en/hooks)
- `allowManagedHooksOnly` blocks user, project, local and plugin hooks, except plugins force-enabled in managed `enabledPlugins` — [Hooks reference](https://code.claude.com/docs/en/hooks)
- On Windows, exec form needs a real `.exe`. `.cmd` and `.bat` shims need shell form — [Hooks reference](https://code.claude.com/docs/en/hooks)

**Sandboxing and permissions**
- The Bash/PowerShell/Monitor sandbox is off by default. It uses Seatbelt on macOS and bubblewrap on Linux and WSL2. **Native Windows is not supported (commands run unsandboxed).** It is built on the open-source `@anthropic-ai/sandbox-runtime` — [Sandboxing](https://code.claude.com/docs/en/sandboxing)
- Protected paths (`.claude/settings*`, `.mcp.json`, shell rc files, `.git` hooks and config) stay write-denied inside the sandbox. Reads are allowed nearly everywhere, including `~/.ssh`, unless you restrict them with `denyRead` — [Sandboxing](https://code.claude.com/docs/en/sandboxing)
- Network traffic goes through a hostname-allowlist proxy. `sandbox.credentials` can deny or **mask** secrets, with the proxy injecting the real value only for allowed hosts (requires `tlsTerminate`) — [Sandboxing](https://code.claude.com/docs/en/sandboxing)
- Managed lockdown: `failIfUnavailable`, `allowUnsandboxedCommands: false`, `network.allowManagedDomainsOnly`, and `permissions.disableBypassPermissionsMode`. Once the admin requires the sandbox, repo settings that loosen it are ignored — [Sandboxing](https://code.claude.com/docs/en/sandboxing)
- Limitation: hooks, MCP servers, LSP servers and Claude's built-in file and web tools run **outside** the sandbox — [Sandboxing](https://code.claude.com/docs/en/sandboxing)
- Permission modes include Manual, `acceptEdits`, `plan`, `dontAsk`, `bypassPermissions` and **auto mode**. In auto mode a classifier model approves or blocks actions — [Sandboxing](https://code.claude.com/docs/en/sandboxing); [Scheduled tasks](https://code.claude.com/docs/en/routines)

**Headless and Agent SDK**
- Non-Python/TS dispatchers can run the CLI as a subprocess with `-p` and `--output-format json`. The Agent SDK is "a library that runs the Claude Code binary" with built-in tools, hooks, subagents, MCP, permissions, sessions (resume and fork), skills, commands, memory loaded from `.claude/` and `~/.claude/`, and plugins loaded by local path — [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)
- Repos: anthropics/claude-agent-sdk-typescript and claude-agent-sdk-python. There is a migration guide from the old "Claude Code SDK" packages — [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)
- Anthropic does not allow third-party products built on the SDK to offer claude.ai login or subscription rate limits without prior approval; such products should use API-key auth. This matters if a "factory" dispatcher would be shared — [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)
- **Managed Agents** are a newer API-hosted harness, with sessions in an Anthropic cloud sandbox or a self-hosted sandbox. You drive it through the SDKs, the `ant` CLI, or REST — [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)
- The SDK `addPlugins` API lets an SDK application load plugin folders mid-session. `disableSideloadFlags` can refuse it — [Org plugins](https://code.claude.com/docs/en/plugins/org.md)

**Cloud sessions and scheduled tasks (formerly routines)**
- A cloud scheduled task (formerly a routine) is a saved prompt plus repos plus connectors plus a cloud environment. It runs on Anthropic infrastructure or a self-hosted environment, and the feature is in **research preview**. Triggers can be combined: Schedule (cron in UTC, or `CRON_TZ=`; also one-off runs), API (POST to `/fire` with a per-task bearer token), and GitHub events (PR or release, with filters such as base or head branch, draft and labels) — [Scheduled tasks](https://code.claude.com/docs/en/routines)
- The API endpoint is `POST https://api.anthropic.com/v1/claude_code/routines/<trig_id>/fire` under the beta header `experimental-cc-routine-2026-04-01`, with an optional freeform `text` body. The text arrives wrapped as untrusted `<routine-fire-payload>`. The endpoint is for claude.ai users only and is not part of the Platform API — [Scheduled tasks](https://code.claude.com/docs/en/routines)
- Tasks belong to an **individual claude.ai account** and are not shared. Commits, PRs and connector actions appear as that user, and runs use that user's subscription. Limits: 100 scheduled runs per hour per account; 30 per hour per task for run-now plus API fires combined; GitHub events are capped per task and per account, and extra events are dropped — [Scheduled tasks](https://code.claude.com/docs/en/routines)
- Runs push to `claude/`-prefixed branches. Branch protection or rulesets on GitHub are the control, applied to the connected GitHub identity. Runs start in auto mode where it is available, and they pause on ask rules or after repeated blocks — [Scheduled tasks](https://code.claude.com/docs/en/routines)
- Environments have Limited network by default (package registries and similar), cached setup scripts, and network secrets for API keys — [Scheduled tasks](https://code.claude.com/docs/en/routines)
- They are available on Pro, Max, Ultra, Team and Enterprise. You manage them at claude.ai/code/routines or with `/schedule` in the CLI (`/routines` is an alias). GitHub triggers can be added from the CLI from v2.1.225 — [Scheduled tasks](https://code.claude.com/docs/en/routines)

**What changed in 2026 (as visible in the docs)**
- Version-gated features appear throughout the docs: `onFailure: block` (v2.1.295), `engines` (v2.1.323), `network` (v2.1.328), `headersHelper` (v2.1.238), selective submodule clone (v2.1.295), and owner wildcards in the allowlist (v2.1.223). The plugin surface clearly kept expanding through 2026 — [Plugin manifest reference](https://code.claude.com/docs/en/plugins-reference); [Create a marketplace](https://code.claude.com/docs/en/plugin-marketplaces); [Org plugins](https://code.claude.com/docs/en/plugins/org.md)
- "Routines" was renamed to "scheduled tasks", and the beta header is dated 2026-04-01 — [Scheduled tasks](https://code.claude.com/docs/en/routines)
- There is a separate **Code Review** product (automatic PR review with no workflow) and PR **auto-fix** in cloud sessions. Both require the official Claude GitHub App — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)

### Inferences
- Gated-path enforcement for a factory should be layered. (1) Repo or managed `permissions.deny` rules for `Edit(...)`/`Write(...)` on protected paths. (2) A PreToolUse `command` hook in exec form that denies writes outside a role's allowed globs and returns `permissionDecision: deny` with a reason. (3) GitHub rulesets ("Restrict file paths", code-owner review) as the server-side backstop, because client-side hooks can be bypassed by anyone running Claude Code locally without the plugin.
- On Windows dev machines (this user's setup), don't rely on the sandbox. Use WSL2, or treat hooks and permissions as the only client-side gate.
- Scheduled tasks are tied to one person's account and identity. That suits a solo-operator portfolio factory, but it does not give per-role bot identity. For per-role identities, use claude-code-action with custom GitHub Apps (see section 3).

### Gaps
- The hooks page was truncated at 100k characters, so I could not confirm the full PreToolUse output schema (`ask`, `defer`, `updatedInput`) from this fetch. Check it directly before you implement.
- I did not retrieve a consolidated 2026 changelog. The "what changed" items above come from version annotations in the docs, not from a changelog.
- I did not fetch the subagent definition-file docs (frontmatter fields such as tools, model, isolation) or the docs for Claude Code on the web and self-hosted environments in detail.

## 3. claude-code-action: version, modes, auth, triggers, per-role GitHub Apps, settings/plugins in CI

### Takeaway
Pin to `anthropics/claude-code-action@v1` (the latest tag was v1.0.290, released 2026-11-25). The action picks interactive mode (an `@claude` trigger) or automation mode (a `prompt` is set) by itself. It authenticates with an API key, a subscription OAuth token, OIDC workload identity federation, or Bedrock, Vertex or Foundry. It installs plugins in CI through `plugin_marketplaces` and `plugins`. For per-role identities, mint a token from a custom GitHub App and pass it as `github_token`.

### Cited Findings
- Recent releases: v1.0.290 (25 Nov), v1.0.289 (23 Nov), **v1.0.288 (23 Nov), a breaking change that skips fork PRs by default**, v1.0.287 (stops the session and revokes the app token when a run is cancelled), and v1.0.286 (20 Nov) — [Releases](https://github.com/anthropics/claude-code-action/releases)
- Modes: without `prompt`, the action runs in interactive mode and waits for the trigger phrase (`@claude` by default) in comments, reviews, or issue title/body. With `prompt`, it runs in automation mode on any event, including `schedule`, and results go to the run log unless the prompt posts them. The old `mode` input was removed in v1. `direct_prompt` became `prompt`, CLI options moved to `claude_args`, and `custom_instructions` became `--append-system-prompt` — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Inputs: `prompt` (text or `/skill` or `/plugin:skill`), `claude_args`, `anthropic_api_key`, `claude_code_oauth_token`, `github_token`, `plugin_marketplaces` (newline-separated git URLs), `plugins` (`name@marketplace`), `settings` (a JSON string or file path), `trigger_phrase`, `use_bedrock`, `use_vertex`, `use_foundry`, `allowed_bots`, and `allowed_non_write_users` — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Auth options:
  - An API key secret (`ANTHROPIC_API_KEY`).
  - A subscription OAuth token from `claude setup-token` (`CLAUDE_CODE_OAUTH_TOKEN`; Pro, Max, Ultra, Team and Enterprise). Docs advise against sharing this org-wide because it is tied to one person's subscription.
  - **Workload identity federation**: inputs `anthropic_federation_rule_id`, `anthropic_organization_id`, `anthropic_service_account_id` and `anthropic_workspace_id`, plus `id-token: write`. No stored secret is needed.
  - Bedrock, Vertex and Foundry, each through OIDC.
  - [GitHub Actions docs](https://code.claude.com/docs/en/github-actions); [Setup guide](https://github.com/anthropics/claude-code-action/blob/main/docs/setup.md)
- WIF setup in the Claude Console: an issuer `https://token.actions.githubusercontent.com`, a service account `svac_…`, and a federation rule `fdrl_…` matching OIDC claims such as subject prefix `repo:org/repo:`. Don't also set a static key, because it takes precedence. `classify_inline_comments` needs an API key — [Setup guide](https://github.com/anthropics/claude-code-action/blob/main/docs/setup.md)
- Who can trigger: the triggering user needs write access (override with `allowed_non_write_users` plus your own `github_token`). Bot actors are rejected unless listed in `allowed_bots`, which prevents loops — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- The official Claude GitHub App has broad permissions (Actions RW, Contents RW, Workflows RW, Repository creation RW, Administration R, and more), and you can't accept only part of the set. For least privilege, create a **custom GitHub App** with Contents, Issues and Pull requests RW, mint a token with `actions/create-github-app-token`, and pass `github_token: ${{ steps.app-token.outputs.token }}`. A custom app covers only the Action; Code Review and auto-fix still need the official app — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions); [Setup guide](https://github.com/anthropics/claude-code-action/blob/main/docs/setup.md)
- Commits made with the default `GITHUB_TOKEN` don't trigger CI. Use the Claude App or a custom app token — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Org rollout: install the app at org level, store the secret as an org Actions secret, and "define the job once as a reusable workflow that each repository calls" — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Plugin-in-CI example: `plugin_marketplaces: "https://github.com/anthropics/claude-plugins-official.git"`, `plugins: "code-review@claude-plugins-official"`, `prompt: "/code-review:code-review --comment …"`, and `claude_args: '--allowedTools "mcp__github_inline_comment__create_inline_comment"'`. The action starts the inline-comment MCP server only when `--allowedTools` names it — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- In automation mode with a plain prompt, Claude has no shell or GitHub API tools until you grant them through `--allowedTools` or `settings.permissions.allow`. A skill's `allowed-tools` frontmatter also grants tools — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- Cost controls: `--max-turns`, job `timeout-minutes`, and `concurrency` groups — [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)

### Inferences
- Per-role pattern: create one GitHub App per role (for example `factory-planner`, `factory-builder`, `factory-reviewer`), each with minimal permissions. Each job mints its own token and passes it as `github_token`. List the sibling apps in `allowed_bots` only where hand-offs are intended. Then rulesets can name specific apps as bypass actors or as required status-check sources (see section 4). That gives auditable, role-scoped identities.
- To use a private factory marketplace in CI, `plugin_marketplaces` needs git access to the marketplace repo. The default `GITHUB_TOKEN` can't read other repos, so configure a token with access to it (an app token as `GH_TOKEN` plus `gh auth setup-git`, following the CI note in the org docs).
- The v1.0.288 fork-skip default means public portfolio repos that accept fork PRs need an explicit opt-in. The release note doesn't say how to opt back in.

### Gaps
- I did not read the full `docs/usage.md` input list, so inputs such as `track_progress`, `additional_permissions` and `use_sticky_comment` are not verified here.
- I did not find how to re-enable fork PRs after v1.0.288.

## 4. GitHub reuse: reusable workflows, composite actions, rulesets, org Apps, templates, Copier/cookiecutter, .github defaults; template-copy vs central versioning

### Takeaway
GitHub gives you several layers you can combine:
- **Reusable workflows** (`workflow_call`) to version CI and agent jobs centrally.
- **Workflow templates** in the org `.github` repo for one-time copy-in starters.
- **Rulesets** (path restrictions, code-owner review, app-sourced required checks, bypass actors) as the server-side gate for AI pushes.
- **Copier** for scaffolding project files that can still receive updates.

A good factory keeps the parts that change often in central, referenced locations (the plugin marketplace and reusable workflows pinned by tag or SHA). It copies only thin per-repo stubs, through Copier or templates.

### Cited Findings
- Reusable workflow limits: nesting up to **10** levels, and a caller can reference at most **50** unique reusable workflows in the whole call tree. `secrets: inherit` is supported. Called workflows automatically get `github.token` — [GitHub: Reusing workflow configurations](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations)
- Access: private callers can use private and public workflows, and public callers only public ones. A private called repo must explicitly allow access. You can reference workflows by SHA, tag or branch. Re-running failed jobs uses the first attempt's SHA — [GitHub: Reusing workflow configurations](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations)
- Workflow templates live in the org `.github` repo. A public `.github` repo serves all repos, internal only internal and private repos, and private only private repos. Each template needs a `.properties.json` with `name` and `description`. The `$default-branch` placeholder is substituted — [GitHub: Reusing workflow configurations](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations)
- Ruleset rules relevant to AI gating:
  - Bypass actors can be roles, teams or **GitHub Apps**.
  - "Restrict updates".
  - "Restrict file paths" (fnmatch, up to 200 entries, with allowed exceptions).
  - Restrict file path length, file extensions and file size.
  - Require code owner review.
  - Required status checks pinned to a **specific GitHub App source**. The app needs `statuses:write`, and a status set by anyone else blocks merge.
  - [GitHub: Available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- Copier update: it needs `.copier-answers.yml` (never hand-edit it), a git-tagged template (PEP 440 ordering), and a clean git destination. It regenerates from the new template, reapplies your local diff, and runs pre- and post-migrations. Conflicts appear as inline markers or `.rej` files. `copier check-update --quiet` exits 2 when an update is available, which suits a scheduled CI job. `copier recopy` handles recovery — [Copier: Updating](https://copier.readthedocs.io/en/stable/updating/)
- Anthropic's own guidance for scaling the Action across an org is a reusable workflow that each repo calls — [Claude Code GitHub Actions docs](https://code.claude.com/docs/en/github-actions)

### Inferences
- Tradeoffs:
  - **Template-copy** (GitHub repo templates, cookiecutter, workflow templates) is simple and gives each repo autonomy, but copies drift with no update path.
  - **Copier** keeps a copy and adds an update path (3-way-style reapply, migrations, `check-update` in CI), so it suits files that must live in the repo: `CLAUDE.md`, `.claude/settings.json`, workflow stubs.
  - **Central versioning** (plugin marketplace, reusable workflows `@v1`/SHA, org rulesets, org Apps) gives a single source of truth and instant rollout, but every consumer depends on the central repo's availability and its access settings.
- Recommended split: put behaviour (skills, agents, hooks, CI logic) in the central marketplace and reusable workflows; put repo-specific facts (CLAUDE.md content, stack config) in the Copier-managed copy; put enforcement in org rulesets plus managed settings.
- A Copier-managed consumer repo would contain: `.claude/settings.json` (marketplace and enabledPlugins pins), `.github/workflows/claude.yml` (a 10-line caller of `org/factory/.github/workflows/agent.yml@v1`), `CLAUDE.md` skeleton, and `.copier-answers.yml`. A nightly `copier check-update` job opens a PR when the factory template moves.

### Gaps
- Not verified from fetched sources: the "Require workflows to pass before merging" ruleset rule (org-level required workflows), its plan requirements, and how it pins workflow refs. The rules page I fetched didn't cover it, so check the GitHub rulesets docs.
- I did not fetch a composite actions vs reusable workflows comparison, or cookiecutter (which has no native update; cruft adds one, but that is not verified here). From general knowledge: composite actions bundle steps inside a job and can't define jobs, runners or secrets of their own, while reusable workflows define whole jobs. This needs a source.
- I did not research org-wide GitHub App installation policies or custom properties for ruleset targeting.

## 5. Examples: public "factories" and plugin collections, and lessons

### Takeaway
The leading public examples are distributed as Claude Code plugin marketplaces. More and more of them generate adapters for other agents from a single source. They teach four lessons: install at fine granularity, use progressive disclosure to save context, enforce process through skills and hooks rather than advice, and validate with evals in CI.

### Cited Findings
- **anthropics/claude-plugins-official** is the official marketplace (reserved name `claude-plugins-official`). It holds plugins such as `code-review`, which the GitHub Action quick-setup review workflow uses. Managed settings can enable its plugins without an explicit marketplace entry — [Org plugins](https://code.claude.com/docs/en/plugins/org.md); [GitHub Actions docs](https://code.claude.com/docs/en/github-actions)
- **wshobson/agents** (MIT) has 93 plugins (91 local), 199 agents, 185 skills and 103 commands. Key features:
  - Install: `/plugin marketplace add wshobson/agents`, with the marketplace named `claude-code-workflows`.
  - Approach: one Markdown source in Claude Code plugin format, with generated adapters for Codex, Cursor, OpenCode, Copilot, Antigravity and Pi.
  - Model tiering: agent model aliases (`opus`, `sonnet`, `haiku`, `fable`, `inherit`) are mapped per harness.
  - Tooling: `make validate STRICT=1`, an `evals/` directory and scorecards. The LLM-judge layers are labeled experimental.
  - Tasks group components into plugins, so users can install a single plugin.
  - [wshobson/agents](https://github.com/wshobson/agents)
- **obra/superpowers** (MIT, Jesse Vincent and Prime Radiant) describes itself as "a complete software development methodology". Its pipeline runs brainstorming → git worktrees → writing-plans → subagent-driven development (a fresh subagent per task, with review) → TDD → code review → finishing-a-development-branch. Philosophy: "skills are mandatory workflows, not suggestions" and verify before claiming success. New skills are generally not accepted, and skill updates must work across every supported agent. It is distributed through its own marketplace (`obra/superpowers-marketplace`) and the official marketplace — [obra/superpowers](https://github.com/obra/superpowers); [search summary of marketplace listings](https://claudemarketplaces.com/plugins/obra-superpowers-marketplace)
- One article reported superpowers at more than 174k GitHub stars in seven months. Third-party directory stats vary widely; treat them as rough — [blog.marcnuri.com](https://blog.marcnuri.com/superpowers-claude-code-skills-framework) (via search snippet, not fetched)
- Anthropic's own dynamic-workflows / harness post describes orchestrating many subagents — [Claude blog: A harness for every task](https://claude.com/blog/a-harness-for-every-task-dynamic-workflows-in-claude-code) (linked from SDK docs; not fetched)

### Inferences
- Factory design lessons from these examples:
  - Keep `factory-core` small and opinionated: a SessionStart bootstrap skill, gates, and verification-before-completion.
  - Split role and stack plugins so consumers install only what they need.
  - Pin model tiers per agent.
  - Run `claude plugin validate --strict` and plugin evals in the marketplace's own CI.
  - Use a `renames` map and versioned releases so consumer repos never break silently.
- Superpowers' worktree-plus-subagent-per-task-plus-review loop is close to a "factory" pipeline already. Its plan and review skills could serve as references or dependencies rather than being re-implemented.

### Gaps
- claude-flow (ruvnet) was not researched for lack of tool budget. Its current name and status as of late 2026 are unverified.
- I found no public write-up describing a multi-repo org consuming a private Claude Code marketplace together with per-role GitHub Apps end to end. The pattern here is assembled from docs, not from a case study.
- Star counts and "last updated" dates for these repos were not verified from primary sources.
