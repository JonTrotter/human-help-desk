# Human Help Desk: Discovery Decision Log

> A record of the discovery interview. Each answer is logged with its question number, the decision, and the rationale.
> Significant decisions will later become formal ADRs in `docs/adr/`. This log will be used to build the execution plan.

**Guiding principle:** This is not an enterprise application, but we build it as if it were one. We follow professional, enterprise-grade practice in process, security, IaC, CI/CD, observability, and documentation.

**Status legend:** ✅ Decided · 🟡 Tentative · ❓ Open · ⏭️ Deferred

---

## Phase 1: Vision, Scope & Constraints (Q1–Q40)

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 1 | Who is the user? | Humans pretending to be AI bots. The site satirizes the current state of AI and AI-driven development. The content is written as if for AI bots, but the readers are really human. | Satire concept | 🟡 Clarify mechanics in Q21 |
| 2 | Tone | Pure satire | n/a | ✅ |
| 3 | Name and branding | "Human Help Desk" is final. Branding happens now. | n/a | ✅ |
| 4 | Success in 3 months | "A fully functional website that can be deployed to any of the three stacks without issues, demonstrating full CI/CD with professional-grade DevSecOps. The website is funny, and allows me to demonstrate top shelf desi…" (cut off) | Deployability, CI/CD and DevSecOps are the core success criteria | 🟡 Re-asked as Q24 |
| 5 | Demonstration audience | "Technical demonstration, to a variety of…" (cut off) | n/a | 🟡 Re-asked as Q25 |
| 6 | Repo visibility | Private | n/a | 🟡 Implications in Q31 |
| 7 | License | None needed (private repo) | Follows from Q6 | ✅ |
| 8 | Phase 1 form | Containerized app from day one | Same image on every cloud. The AI feature will need a backend. | ✅ |
| 9 | Phase 1 API | `/api/health` and `/api/version` | Smoke-test targets for the pipeline | ✅ |
| 10 | Auth | Yes, in Phase 1 | n/a | 🟡 Re-asked as Q26 (stray "yes, and"). Phasing in Q34. |
| 11 | Database | Yes, in Phase 1 | n/a | 🟡 Phasing and topology in Q34, Q36 |
| 12 | Out of scope | Multi-tenancy, i18n. Mobile apps, payments and offline support were **not** excluded. | n/a | ✅ |
| 13 | Multi-cloud topology | All three running, or one at a time, with traffic dynamically pointed at a chosen stack. Needs more discussion. | n/a | 🟡 Q38–Q40 |
| 14 | Identical app code | Yes. Only the infrastructure differs. | Main architectural principle: cloud-agnostic app, cloud-specific IaC | ✅ |
| 15 | Hosting model | Managed serverless containers (ECS Fargate / Cloud Run / Azure Container Apps) | Idiomatic per cloud and cheap | ✅ |
| 16 | Budget | Under $50 a month across all clouds | n/a | 🟡 Pressure-tested in Q42 |
| 17 | Cloud accounts | All three exist | n/a | ✅ |
| 18 | Domain | `humanhelpdesk.com` (reported available, not yet bought) | .com preferred | 🟡 Registrar in Q41 |
| 19 | Deadline | None | n/a | ✅ |
| 20 | Language | Rust | n/a | ✅ Framework in Q32–Q33 |

### Round 2 (Q21–Q42)

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 21 | How the satire works | Both: visitors read bot tickets and can sign in as a bot to file their own. There are two account types, "Employee" and "User". | n/a | 🟡 Roles in Q43 |
| 22 | Real LLM? | Yes. A real LLM writes the help desk's replies. | n/a | ✅ Provider in Q48 |
| 23 | Initial features | Knowledge base, ticket submission, public ticket queue, status page, bot profiles (all five) | n/a | ✅ |
| 24 | Success (completes Q4) | Deployable to any of the three stacks without issues. Full CI/CD with professional-grade DevSecOps. Funny, and shows top-shelf design and technical skill. | n/a | ✅ |
| 25 | Demo audience (completes Q5) | Anyone | n/a | ✅ |
| 26 | Q10 "yes, and" | Nothing. It was leftover text from the form. Auth is in scope. | n/a | ✅ |
| 27 | Visual direction | Parody of enterprise IT service management | Deadpan corporate look as the joke | ✅ |
| 28 | Brand assets | Claude proposes a design system, Jon approves | n/a | ✅ |
| 29 | Personas | Several bot personas and one mascot | n/a | ✅ Mascot art in Q47 |
| 30 | Source control and CI | GitHub with GitHub Actions | n/a | ✅ |
| 31 | Reviewer access | Read-only collaborator invites, case by case | Repo stays private (Q6) | ✅ |
| 32 | Rust web framework | Axum | n/a | ✅ |
| 33 | Frontend approach | Jon asked what works best for AI-assisted development | n/a | 🟡 Answered in Q54 |
| 34 | Phasing | **No talk of phases until the full picture of what's being built is clear** | Jon's direction | ✅ Process rule |
| 35 | Identity provider | One cloud-neutral OIDC provider | Same users on every stack | ✅ Vendor TBD |
| 36 | Database topology | One managed Postgres per stack, independent data, no replication, free tier where available | n/a | 🟡 Consequences in Q51–Q52 |
| 37 | Database engine | PostgreSQL | n/a | ✅ |
| 38 | DNS | Cloudflare | Cloud-neutral control of traffic steering | ✅ |
| 39 | Traffic switching | Start with DNS changes made through IaC in the pipeline. Add a health-checked load balancer later. | n/a | ✅ |
| 40 | Domain layout | `humanhelpdesk.com` follows the active stack. `aws.`, `gcp.` and `azure.` subdomains always reach their own stack. | n/a | ✅ |
| 41 | Registrar | Cloudflare Registrar | n/a | ✅ Buy soon |
| 42 | Budget strategy | Only the active stack runs all the time. Stacks may run only for demos and testing. | Stays under $50. Proves rebuild-from-nothing. | ✅ |

### Round 3 (Q43–Q64)

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 43 | Account types | Employees staff the help desk. Users are visitors posing as AI bots. | n/a | ✅ |
| 44 | Who answers tickets | AI-generated seed conversations between a "user" and a "help desk agent". Real users can also answer tickets, or ask questions and get **immediate** LLM responses. | n/a | ✅ |
| 45 | Sign-up | Open sign-up for both Users and Employees | n/a | 🟡 Conflicts with Q46 moderation. See Q65. |
| 46 | Moderation | Automated LLM moderation. Flagged items go to Employee review. | n/a | ✅ |
| 47 | Mascot art | Jon handles it | n/a | ✅ |
| 48 | LLM access | **Research needed.** Models must be easy to switch. A provider with many low-cost open models may be best. | Model agility | ⏭️ Research spike (Q87) |
| 49 | LLM spending cap | Research the options first | n/a | ⏭️ Research spike |
| 50 | Anonymous LLM calls | No. Sign-in is required for anything that calls the LLM. | Abuse and cost control | ✅ |
| 51 | Per-stack data | Every stack is seeded with the same demo content. User data stays per stack. | Known limitation, to be recorded in an ADR | ✅ |
| 52 | Data at shutdown | Snapshot at shutdown, restore at startup | Proves backup and restore | ✅ |
| 53 | Frontend | **Only AI fluency matters** | Primary selection criterion for the tech stack | 🟡 Q66–Q67 |
| 54 | Streaming | Wants all the design considerations first | n/a | 🟡 Q68 |
| 55 | Work tracking | GitHub Issues and Projects | n/a | ✅ |
| 56 | Delivery method | **100% AI-generated.** World-class agent orchestration and spec-driven development. AI writes the code, reviews PRs and merges. A human is required **only for PRs that touch IaC**, and only Jon can approve those. | Central theme of the project | ✅ Detail in Q70–Q87 |
| 57 | Branching | Trunk-based development | n/a | ✅ |
| 58 | PR review | Covered by Q56 | n/a | ✅ |
| 59 | Commits | Conventional Commits with automated versioning and changelog | n/a | ✅ |
| 60 | Decision records | MADR ADRs in the repo | n/a | ✅ |
| 61 | Environments | Local (Docker Compose), ephemeral staging, production | n/a | ✅ |
| 62 | Isolation | A separate account, project or subscription per environment | n/a | ✅ |
| 63 | Pipeline auth | OIDC workload identity federation | No long-lived keys | ✅ |
| 64 | Production deploys | Automatic on merge to main | n/a | 🟡 Interaction with on-demand stacks in Q69 |

### Round 4 (Q65–Q87)

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 65 | Moderation power | A "Spicy" box. A profiler ("like jev") scores content, and spicy content must be reviewed. | n/a | 🟡 Tool and reviewer role in Q88–Q90 |
| 66 | Languages | Rust backend (Axum), TypeScript frontend | Compiler strictness plus UI fluency | ✅ |
| 67 | Frontend framework | React and Vite, built to static files that Axum serves | One container, highest fluency | ✅ |
| 68 | Streaming | Server-Sent Events | n/a | ✅ |
| 69 | Merge behaviour | Build, scan, sign and publish the image, then deploy to whichever stacks are running | Works with on-demand stacks | ✅ |
| 70 | Orchestration platform | Research first | n/a | ⏭️ Research spike |
| 71 | Agent roles | Spec writer, Architect, Implementer, Test author, Code reviewer, Security reviewer, Docs writer | n/a | ✅ |
| 72 | Spec format | Research and compare first (Spec Kit vs our own template, among others) | n/a | ⏭️ Research spike |
| 73 | Spec approval | An AI reviewer approves specs. Jon approves only specs that touch IaC. | n/a | ✅ |
| 74 | Work intake | Agents pull from a prioritized backlog on their own | n/a | 🟡 Backlog ownership in Q92 |
| 75 | Tests | Written first, from acceptance criteria, by a separate test author | n/a | ✅ |
| 76 | Reviewer independence | Separate agent, fresh context, different model where practical | n/a | ✅ |
| 77 | Changes needing Jon | IaC, CI/CD workflows, CODEOWNERS and repo settings, IAM and secrets config, agents' own instructions and config | Gates the gate | ✅ |
| 78 | Agent identity | One GitHub App per role, least privilege | n/a | ✅ |
| 79 | Stuck agents | Retry with a different agent or model, then escalate | n/a | ✅ |
| 80 | Escalation | GitHub notifications, `needs-human` label, board column | n/a | ✅ |
| 81 | Agent billing | Claude subscription OAuth token in Actions | n/a | ✅ |
| 82 | Merge gates | Lint and format, unit tests and coverage, integration tests on real Postgres, Playwright E2E, SAST, dependency and license audit, secret scanning, Trivy, IaC scan, SBOM and signing, ZAP DAST (mutation testing not included) | n/a | ✅ |
| 83 | Agent telemetry | Log every run (task, model, tools, tokens, cost, outcome) | n/a | ✅ |
| 84 | "Built by bots" page | Yes, with live agent stats | n/a | ✅ |
| 85 | IaC tool | Jon leans toward OpenTofu and asked whether anything is better for AI fluency | n/a | 🟡 Q91 |
| 86 | IaC state | Each cloud's own storage | n/a | ✅ |
| 87 | Research handling | A research agent writes a comparison, Jon decides, and it's recorded as an ADR | n/a | ✅ |

### Round 5 (Q88–Q110)

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 88 | Spicy scorer | A content classifier "like jev" | n/a | 🟡 Tool unidentified. Research, and Q132. |
| 89 | Spicy reviewer | Invite-only Moderator role. Employee stays in-character only. | Closes the open-sign-up hole | ✅ |
| 90 | Pending spicy content | Hidden until approved. Content below the threshold publishes immediately. | n/a | ✅ |
| 91 | IaC tool | OpenTofu with state encryption | Same fluency as Terraform, encrypted state, open license | ✅ |
| 92 | Backlog ownership | A product-owner agent proposes items, Jon approves them into the backlog | n/a | ✅ |
| 93 | Agent concurrency | Up to 5 tasks at once | n/a | ✅ |
| 94 | Agent long-term memory | Deep research wanted | n/a | ⏭️ Research spike |
| 95 | Repo layout | One monorepo, gates enforced through CODEOWNERS paths | n/a | ✅ |
| 96 | Threat modeling | STRIDE threat model for each spec that touches a trust boundary, written by the security agent | n/a | ✅ |
| 97 | Standards | OWASP ASVS L2, OWASP Top 10 for LLM Applications, SLSA, NIST SSDF, CIS Benchmarks | n/a | ✅ |
| 98 | Runtime secrets | Each cloud's secret manager, accessed through workload identity | n/a | ✅ |
| 99 | Edge | Cloudflare proxy, WAF and rate limiting in front of every stack | n/a | ✅ |
| 100 | Origin lock | Origins accept traffic only from Cloudflare | n/a | ✅ Mechanism in Q111 |
| 101 | Dependencies | Renovate, auto-merging patch and minor updates when checks pass. Major versions go through a spec. | n/a | ✅ |
| 102 | Telemetry | OpenTelemetry to one cloud-neutral backend | Survives stack teardown | ✅ Vendor TBD |
| 103 | SLOs | Yes, with error budgets and burn-rate alerts | n/a | ✅ |
| 104 | Status page data | External synthetic checks | n/a | ✅ |
| 105 | Incident response | On-call agent triages, opens an incident issue, proposes a fix, writes the postmortem | n/a | ✅ |
| 106 | Coverage | 90% | n/a | ✅ |
| 107 | Load testing | k6 smoke load test against staging on every release | n/a | ✅ |
| 108 | Accessibility | WCAG 2.2 AA, checked with axe in E2E tests | n/a | ✅ |
| 109 | LLM testing | Evaluation suite: golden prompts scored by a judge model, plus prompt-injection tests in CI | n/a | ✅ |
| 110 | Cross-cloud parity | Conformance suite run against every deployed stack | n/a | ✅ |

### Round 6: Website Design (Q111–Q134)

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 111 | Home page | A parody self-service portal ("How can we help your human today?") | n/a | ✅ |
| 112 | Main nav | Knowledge Base, Submit a Ticket, Ticket Queue, Status, Bot Directory, Built by Bots | n/a | ✅ |
| 113 | Ticket types | Formal ITSM types (Incident, Service Request, Problem, Change) applied to humans | n/a | ✅ |
| 114 | Priority and SLA | P1–P4 with live SLA countdowns | n/a | ✅ |
| 115 | Ticket states | Full workflow with deadpan labels | n/a | ✅ |
| 116 | Ticket page | Enterprise ticket detail. Research popular ticket systems and parody the genre. | n/a | ✅ Research item added |
| 117 | Instant LLM chat | Whatever gives the most comedic setups. **Claude's call: both** a support-chat bubble ("You are #4,812 in queue", endless "Agent is typing…") and suggested fixes while submitting. | Two surfaces, most setups | ✅ |
| 118 | Ticket → KB article | Jon: it's a parody, only somewhat functional as a real ticketing system | n/a | 🟡 Functional scope in Q135 |
| 119 | Personas | Made-up personas for both users and help desk agents. The mascot is the brand. | n/a | ✅ |
| 120 | Bot profile | Avatar and bio, model and version, human-handling stats, badges, karma | n/a | ✅ |
| 121 | Era of parody | **Jon wants several design prototypes to choose from** | n/a | 🟡 Q137–Q140 |
| 122 | Palette | Derived from Jon's mascot artwork | n/a | ✅ |
| 123 | Type | Neutral enterprise sans-serif plus a monospace for IDs and data | n/a | ✅ |
| 124 | Dark mode | Light and dark, following the system setting, with a toggle | n/a | ✅ |
| 125 | Components | shadcn/ui (Radix and Tailwind) | AI fluency | ✅ |
| 126 | Tokens | W3C design-tokens file in the repo, the single source of truth | n/a | ✅ |
| 127 | Voice | Deadpan interface, jokes in the content | n/a | ✅ |
| 128 | Edginess | Anything goes. The Spicy box catches the rest. | n/a | 🟡 Pushback in Q141 |
| 129 | Easter eggs | Maybe, but don't force them. Only where they come up naturally. | n/a | ✅ |
| 130 | Motion | Minimal and functional | n/a | ✅ |
| 131 | Devices | Desktop-first, usable on mobile | Matches real enterprise tools | ✅ |
| 132 | Mascot placement | Logo, empty states, error pages, loading states | n/a | ✅ |
| 133 | Design tool | Wants something like Figma that is free and good with AI | n/a | 🟡 Q136 |
| 134 | Design done means | Design spec, design system, clickable prototypes of key pages, content style guide | n/a | ✅ |

### Round 7: Design Follow-ups (Q135–Q141)

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 135 | Functional scope | Demo-functional. Accounts, tickets, replies, LLM chat, moderation, status and profiles are real. SLA timers, state changes and escalations are scripted for comedy. | Effort goes where visitors see it | ✅ |
| 136 | Design tool | Penpot | Free, open source, MCP server for AI | ✅ Setup needed |
| 137 | Number of directions | 3 | n/a | ✅ |
| 138 | Directions | All three are variations of **modern enterprise** | n/a | ✅ |
| 139 | Pages per direction | Home portal and ticket detail | n/a | ✅ |
| 140 | Mascot and palette | Placeholder mascot and a provisional palette per direction, recolored later | n/a | ✅ |
| 141 | Content edge | Our own content (seed, home, KB) is PG-13. User content is anything goes, caught by the Spicy box. | First impression for interviewers | ✅ |

### Round 8 (Q142)

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 142 | How to prototype | Self-host Penpot locally (Docker Compose) and run the Penpot MCP server locally. Build all three prototypes directly in Penpot. | Free, local, design environment as code | ✅ |

### Round 9: Pick a Direction (Q143–Q144)

Prototypes are in the local Penpot file "Human Help Desk", one page per direction: A · Clarity, B · Console, C · Concierge. Each has a home portal, a ticket detail page and a clickable flow.

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 143 | Design direction | **A · Clarity**: light, left-sidebar navigation, IBM Plex Sans and IBM Plex Mono. Indigo accent, provisional until it's recolored from the mascot (Q122). | Jon's pick (2026-11-23, in the terminal) | ✅ |
| 144 | Changes to the chosen direction | No visual changes. **Jokes and content creation will be their own design workstream.** For now the prototypes only need a few sample lines. | Jon, in the form (edited 2026-11-24) | ✅ |

### Sequencing directive (2026-11-24, Jon)

| # | Topic | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| D1 | Local first | **Finish the website locally (Docker Compose, Q61) before publishing anything to a cloud.** Cloud-specific discovery (the parked cloud round, `rounds/cloud-draft.json`) and all cloud IaC wait until the local site is done. App-level questions from that draft (sign-in, MFA, KB production, seed content, analytics, the "jev" classifier, legal pages) move forward into local scope. | Jon restated a prior direction. It had not been captured in this log. | ✅ |

### Round 10: App Scope (Q145–Q155)

| # | Question | Decision | Rationale | Status |
|---|----------|----------|-----------|--------|
| 145 | Are the 8 new page prototypes good to build from? | **Yes, build from them.** All 10 A · Clarity screens are approved. | Jon clicked through the "Clarity: full site" flow in Play mode and approved it ("i like it, approved", 2026-11-24, in the terminal) | ✅ |
| 146 | Approve the content style guide? | **Working draft.** Jon: "we will be doing more with this later." The guide stays in force for now, and the content-creation workstream (Q144) will revise it. | Content gets its own design pass | 🟡 |
| 147 | May persona names nod at real AI brands? | **Deferred to the content-creation workstream.** "GPT-ish 7" stays as a placeholder until then. | Jon: "this will also fall under content creation design" | ⏭️ |
| 148 | Sign-in methods | **GitHub, Google and passkeys** | Recommended set. All of them go through the one OIDC provider (Q35). | ✅ |
| 149 | MFA for Moderators and Admins | **Required, and it must be phishing-resistant (a passkey or security key)** | Recommended | ✅ |
| 150 | How are KB articles produced? | **A CMS stored in the database.** Employees or Moderators edit articles in the site. | Jon's choice over the recommended repo Markdown. It adds an authoring UI, revision history, and moderation of KB edits (Spicy box) to scope. | ✅ |
| 151 | When are the seed conversations created? | **Live, at runtime, on a schedule** | Jon's choice over the recommended ahead-of-time generation. The site keeps changing, but each run has an ongoing LLM cost, so the LLM spend-cap spike (Q49) has to account for a scheduled generator. Generated content must pass the style guide and the Spicy check before it's published. | ✅ |
| 152 | What is "jev"? | **Research it.** Jon: "look on the internet." It's added to the Spicy-classifier spike. | n/a | ⏭️ |
| 153 | Legal pages | **Privacy policy, terms of use and a content policy.** The binding text is plain language, with an optional in-character summary box above it. | Recommended | ✅ |
| 154 | Analytics, once the site is public | **Cookieless, privacy-friendly analytics, with no consent banner.** The vendor is picked later, and the app ships the hook. | Recommended | ✅ |
| 155a | Design spec (Q134) | Written: `design/design-spec.md` covers layout, breakpoints, shell, pages and routes, behavior, states, accessibility and the component → shadcn map | Completes "design done" | ✅ |
| 155 | Mobile design before the build | **Mobile layouts for every page, at 390px in Penpot** | Jon's choice: all 10 screens get a mobile version | ✅ |

### Round 11: Research Results (Q156–Q163)

These defaults are adopted now so work can continue (Jon: "keep going with minimal input"). Jon can override any of them in the form. The research is in `docs/research/`.

| # | Question | Decision (default) | Source | Status |
|---|----------|----------|-----------|--------|
| 156 | LLM provider | **OpenRouter behind a Rust `LlmProvider` trait**, with a mock provider for local dev and CI and Ollama optional | llm-provider.md | 🟡 |
| 157 | LLM spend cap | **$15/month**: prepaid credits with no auto top-up, plus a Postgres ledger (daily, per-use-case and per-user budgets) | llm-provider.md | 🟡 |
| 158 | OIDC provider | **Keycloak 26.x, self-hosted everywhere**, with passkeys required for Moderator and Admin | oidc-provider.md | 🟡 |
| 159 | Spicy classifier | **Jev (TypeSafe AI), plus the OpenAI Moderation API as a hard-harm backstop**. If the classifier is down, content stays held. | spicy-classifier.md | 🟡 |
| 160 | Agent orchestration | **claude-code-action, run by an Agent SDK dispatcher**, with a GitHub App per role | agent-orchestration.md | 🟡 |
| 161 | Spec format | **A custom template**: EARS criteria with IDs, living specs plus deltas, and MADR | agent-orchestration.md | 🟡 |
| 162 | Agent memory | **The repo is the memory**; no vector store at launch | agent-orchestration.md | 🟡 |
| 163 | Bootstrap exception | **Claude hand-writes the walking skeleton** (ADR-0001), and everything after goes through the pipeline | n/a | 🟡 |

### Round 12: The Software Factory (Q164–Q173)

Jon reframed the work: what he wants is a reusable **software factory**, and HHD is the first thing it builds. The research is in `reports/AI software factory 2026.md`. The factory repo is `JonTrotter/SoftwareFactory` (private, empty, created 2026-11-25). Jon answered on 2026-11-25. He accepted the defaults except Q167 (personal account, no org) and Q171 (always private).

| # | Question | Decision (default) | Status |
|---|----------|----------|--------|
| 164 | Factory and HHD | **Two repos.** HHD consumes the factory like any future project. | ✅ |
| 165 | Factory contents | **A plugin marketplace** (factory-core, factory-sdd, factory-stack-rust-react), **reusable workflows**, and a **Copier template** for the project stubs | ✅ |
| 166 | Autonomy | **Shapiro level 4 with lit zones:** Jon approves only infra, CI, IAM/secrets and agent instructions. Infra `apply` always needs his approval. | ✅ |
| 167 | Agent identities | **Jon's personal account** owns the repos and one custom GitHub App per role (builder, reviewer). Overrides the org default. | ✅ |
| 168 | Org name | n/a (no org) | ✅ |
| 169 | CI billing | **The Claude subscription OAuth token.** Every job is capped (max turns, budget, timeout, concurrency). | ✅ |
| 170 | Spec format | **Our EARS template plus OpenSpec-style change folders.** This supersedes the delta mechanism in Q161. | ✅ |
| 171 | Going public | **Always private.** Overrides the default. The scorecard and evals are still built, for Jon's own use and for demos. | ✅ |
| 172 | Push the factory scaffold | **Yes.** README and plugins go on main; workflows and agent instructions go as a PR. | ✅ |
| 173 | Create and push the HHD repo | **Yes**, private, named `human-help-desk` | ✅ |
### Round 13: Enforcing the Gates (Q174)

Found while pushing: on a free personal account, GitHub refuses rulesets and branch protection on private repos ("Upgrade to GitHub Pro or make this repository public"). The lit-zone gates (Q166) depend on them.

| # | Question | Decision | Status |
|---|----------|----------|--------|
| 174 | How to enforce the gates | **GitHub Pro.** Jon upgraded on 2026-11-25. Pro covers protected branches, rulesets and CODEOWNERS on private repos. Environment reviewers need Enterprise, so the infra `apply` gate is CODEOWNERS approval of the infra PR instead. | ✅ |
### Round 14 and direct instructions: running the factory (Q175–Q177)

| # | Question | Decision | Status |
|---|----------|----------|--------|
| 175 | Who resolves verified review threads | **The builder App's token, in the no-AI settle job.** `resolveReviewThread` needs contents:write, and the reviewer is read-only. A third "gatekeeper" App is the alternative. | 🟡 |
| 176 | How many fix rounds before a human takes over | **3** by default (Jon), set per project with `review_max_rounds` | ✅ |
| 177 | What auto-merges | **Every PR that touches no gated path,** whoever wrote it (Jon: "have the factory auto merge anything that does not need me"). Gated PRs get `needs-human` and wait for Jon. | ✅ |
| 178 | First KB data source | **An in-memory seed behind a `KbRepository` trait** (CHG-001). Postgres follows in CHG-002, together with a CI Postgres service, which is a gated change. | 🟡 |
| 179 | KB categories | **Power & Caffeine, Sleep & Firmware, Meetings & Connectivity, Access & Badges, Performance & Motivation, Peripherals.** The slugs are stable, and the names are placeholders until the content workstream (Q147). | 🟡 |
| 180 | Postgres access in Rust | **sqlx 0.8 with runtime queries** (no compile-time `query!` macros, so builds and CI need no database), and **embedded migrations** (`sqlx::migrate!`) applied at startup. Alternatives were Diesel and SeaORM. sqlx is the most common choice with Axum, and it keeps SQL visible. | 🟡 |
| 181 | API startup without a database | **Fail fast:** with no `DATABASE_URL`, or an unreachable database, the API exits non-zero. It never quietly falls back to the in-memory seed, which would hide a broken deployment. | 🟡 |
| 182 | KB "Was this helpful?" before sign-in | **Anonymous yes and no counts** in Postgres. The device remembers its own answer, so the buttons don't come back after a reload. Rate limiting comes with the edge protection. Per-user feedback waits for sign-in. | 🟡 |
| 183 | KB article body format | **Structured plain-text sections** (Applies to, Symptoms, Cause, Resolution, plus an optional Note), each rendered as paragraphs. No Markdown or HTML from the database yet, so there's nothing to sanitize. The KB Editor change can revisit this. | 🟡 |
| 184 | Browser sign-in architecture | **Backend-for-frontend:** Axum is the confidential OIDC client (Authorization Code with PKCE). Sessions live in Postgres, and only an HttpOnly cookie reaches the browser, so the SPA never holds tokens. ADR-0002. | 🟡 |
| 185 | First sign-in change | **A local Keycloak realm with seeded accounts for each role**, in Compose and CI. GitHub and Google brokering wait for OAuth apps that Jon registers. Passkey step-up for Moderators and Admins (Q149) is its own change. | 🟡 |
| 186 | Building Home | **In slices, as each data source arrives:** hero search, Action Cards and Trending articles now (CHG-007). My open tickets and Recent public tickets come with tickets, Human Status with the Status page, and the chat banner with chat. Empty slots are never rendered. | 🟡 |
| 187 | Synthetic checks locally | **A separate `checker` container** probes the app every 60 s from outside it, and writes results to Postgres through an insert-only DB role. In the cloud, a provider uptime monitor can write the same records later (Q104). | 🟡 |
| 188 | New tickets before moderation exists | **Every new ticket is held:** it's visible only to its author and to Employees, Moderators and Admins, until the Spicy classifier and moderation queue exist (Q90). Then low-scoring tickets publish immediately and spicy ones wait for review. | 🟡 |
| 191 | Ticket Queue before moderation exists | **Users see only their own tickets, and Employees, Moderators and Admins see every ticket.** The public queue (Q23) arrives with moderation (Q90, Q188), in the same layout. | 🟡 |
| 192 | Where agent run stats come from | **The factory's run log.** Every AI job prints one metrics line. A no-AI collector appends those lines to `runs.jsonl` on an orphan `factory-telemetry` branch (factory v0.6.0). HHD bakes a snapshot into the image at build time, so Built by Bots needs no runtime secrets or GitHub access. Since factory v0.6.2 the collector pushes as a dedicated **telemetry App** (Contents only, no Workflows, not installed on SoftwareFactory), the only bypass actor on the branch ruleset. From v0.6.4 its key lives in a `telemetry` environment limited to `main`, used only by the collector job; the earlier deploy-key and builder-App designs were rejected in security review (SF #27, #29; HHD #77). | 🟡 |
| 189 | Pinning factory references | **Release tags, not commit SHAs.** SoftwareFactory's ruleset makes `v*` tags immutable, with no bypass even for admins, so re-pointing one already takes factory admin. Tags keep `copier update` and Dependabot readable. Revisit if the factory gets a second admin or the ruleset changes. | 🟡 |
| 190 | Dependabot major versions | **Ignored for Cargo and npm.** Majors usually need code changes, so they're planned changes with a spec. Minor and patch updates still arrive, grouped, after the 7-day cooldown. | 🟡 |
| 193 | The next feature after Built by Bots | **Home's "My open tickets" (CHG-012).** It's the next Home slice in Q186, it needs no new data or external keys, and it gives signed-in bots a reason to come back to Home. Human Status waits for the Status page (#43). Recent public tickets and the chat banner wait for moderation and LLM keys. Ticket Detail staff actions and the KB Editor need more workflow and moderation decisions first. | 🟡 |
| 194 | What "My open tickets" means for staff | **The tickets the account filed, for every role.** The Ticket Queue shows staff every ticket (Q191), but on Home "My" means their own. `GET /api/tickets` gains `mine=true`, which can only narrow the scope `scope_for` decides, and takes the author from the session. A new endpoint was the alternative, but it would duplicate the queue's scope, filter and cache rules. | 🟡 |
| 195 | How much of the queue Home shows | **Up to 5 newest open tickets, the open count, and a link to the Ticket Queue, only when signed in.** It reuses page 1 of the queue (20 rows) instead of adding a page-size parameter. While sign-in status loads, or when signed out, nothing renders, so signed-out Home is unchanged and never flashes an empty slot (Q186). | 🟡 |
| 196 | The next feature after My open tickets | **Home's Human Status (CHG-013).** The Status page has merged (#43), so the slice Q186 planned for it is unblocked. It reads the public `GET /api/status`, so it needs no API change, no new data and no external keys. Recent public tickets and the chat banner still wait for moderation and LLM keys, and Ticket Detail staff actions and the KB Editor still wait on Q135 and Q150. | 🟡 |
| 197 | What Home's Human Status shows | **The overall banner, a "Last checked" time, up to 5 services (dot, name and state label), and a "Go to System Status" link, for every visitor, signed in or not.** It matches the Penpot card. Rows go worst state first, so a failing service is never cut by the limit. The banner text and labels are the Status page's own, so the two pages agree. Uptime bars and incidents stay on `/status`. Before any check has run, it shows an empty state instead of claiming "All systems operational". The heading is sentence case, "Human status" (style guide §7). | 🟡 |
| 198 | Where Human Status sits on Home, and how fresh it is | **A full-width section after My open tickets and before Trending articles, at every width, fetched once per page load with no polling.** That's Penpot's mobile order. Penpot's desktop row puts it beside My open tickets, but signed out there's nothing to pair it with, and CHG-012 is building that section in parallel, so the two-column row is a small follow-up once both are on main. The API's 30 s single-flight cache keeps the extra anonymous load cheap. | 🟡 |
| 199 | Where Home's two-column row starts | **At the desktop breakpoint, 1280px (`xl`), and the sections stack below it** (CHG-014). That's where the KB article and Ticket Detail rails start (AC-001-27). Design-spec §3 allows a side rail at tablet widths, but there the main column would be about 370px, too narrow for a ticket row on one line. | 🟡 |
| 200 | Column sizes in Home's desktop row | **My open tickets takes the remaining width, and Human status a right column of `--layout-rail-width` (352px), with a 20px gap (`space-5`), both top-aligned at their own heights.** Penpot's `A · Home Portal` draws Human Status 372 wide, but design-spec §3 sets the right rail at ≈352 and the token already exists, so the rail pages share one width. The gap and top alignment match Penpot. | 🟡 |
| 201 | Human status on desktop when My open tickets doesn't show | **Human status spans the full width**, as CHG-013 shipped it, whenever My open tickets isn't rendered: while sign-in loads, signed out, or after a `401`. Penpot has no signed-out desktop Home board, and Home never renders an empty slot (Q186). When Recent public tickets arrives, its change can pair it with Human status. The cost is a one-time shift into the right column when sign-in status resolves, since reserving the column would need a placeholder (AC-004-13). | 🟡 |
| 202 | The next feature after Home's desktop row | **Ticket replies on Ticket Detail (CHG-015).** Q135 makes replies real, and every filed ticket lands on Ticket Detail, which is a dead end today. The Activity section is already drawn in Penpot. User profiles wait on the Bot Directory, persona stats and editable bios, and a bio is public user content that waits on moderation. Scripted state changes and SLA comedy need an Activity feed to post into (Penpot draws "SLA paused…" as an entry), so replies build that feed first. None of it needs LLM or moderation keys. | 🟡 |
| 203 | Replies before moderation exists | **Every reply is held, with the held ticket's audience:** it's stored as `held` and returned only inside `GET /api/tickets/:number`, so only the ticket's author and Employees, Moderators and Admins see it (Q188). No new reader is added. There's no per-reply "Pending review" badge, because every reply is held until moderation exists; one caption under the form says who can see replies. When the Spicy classifier arrives (Q90), replies publish or wait for review the same way tickets do. | 🟡 |
| 204 | Who can reply to a ticket | **The ticket's author (while they hold `user` or `employee`) and any Employee.** Moderators and Admins can read every ticket but don't reply unless they also hold `employee`, because Moderators are out-of-character reviewers (Q89) and replies are in-character content. The check lives in `CurrentUser::can_reply_to`. Internal notes (staff only) are a later change. | 🟡 |
| 205 | Reply limits | **A body of 1–2,000 trimmed Unicode scalars, a 32 KiB request limit, and at most 200 replies per ticket** (`409` after that), enforced under a row lock so concurrent posts can't pass it. The cap bounds every ticket response at about 2.4 MB (control characters escape to 6 bytes each in JSON). Rate limiting across tickets stays with edge protection (Q99). | 🟡 |
| 206 | Activity layout and order | **Oldest first, with the reply form last, at every width.** `A · Ticket Detail` draws it that way, and `M · Ticket Detail` puts the form first and the entries newest first. Desktop-first (Q131) and one order means the conversation reads the same everywhere and the DOM order matches the visual order. Times use the style guide's ISO UTC format in Mono, not Penpot's relative times, so they match the Details panel and need no ticking clock. Role labels are "Requester" and "Agent" (style guide §6); Penpot's group labels wait for assignment data. | 🟡 |
| 207 | Reply API shape | **Replies and `canReply` are embedded in `GET /api/tickets/:number`, and `POST /api/tickets/:number/replies` returns the stored reply with `201`.** One read check covers the ticket and its replies, and the page still loads with one request. A separate list endpoint would repeat the AC-006-6 check. The server decides `canReply`, so the client never needs the session's subject. | 🟡 |
| 208 | What the nav shows for pages that aren't built | **Only pages that have a route.** Bot Directory and Built by Bots leave the nav until their pages ship, and the change that ships each one adds it back in its design-spec §4 position (CHG-016; CHG-011 adds Built by Bots). Today both links lead to an empty page. Keeping them with a "Coming soon" badge or a disabled state was the alternative, but a link that goes nowhere fails the reader, and a disabled nav item is a control with no action. Design-spec §4 keeps the full 7-item target list. | 🟡 |
| 209 | The Not Found page | **One page for every unknown route, inside the app shell: the mascot, H1 "Page not found", the fact, "Back to Home" and "Browse the Knowledge Base", and the dry line "Links like this are maintained by humans."** Penpot has no 404 board, so it follows design-spec §5 (Errors) and §7 (Empty) and reuses the KB "Article not found" card. It never repeats the requested path (as AC-001-36). Unknown SPA paths still answer `200` with `index.html`, because the server would otherwise need its own copy of the SPA's routes. | 🟡 |
| 210 | Unknown `/api` paths | **A JSON `404` with the standard error body and `no-store`,** instead of the SPA's `index.html` with `200`. API clients and tests can then tell a mistyped route from a page. It's the same class of bug as the missing catch-all, so it ships in CHG-016. | 🟡 |
| 211 | The next feature after ticket replies | **Scripted ticket life events (CHG-017): system entries in Activity, the scripted state, and the SLA meter.** Q135 makes SLA timers, state changes and escalations scripted comedy, and CHG-015 built the feed they post into (Q202). Penpot already draws the SLA meter and "SLA paused: affected human is at lunch." It needs no LLM, moderation or external keys. The state stepper, staff actions (Escalate, Resolve) and assignment wait: the actions write real state, and the stepper would show states the script never reaches. | 🟡 |
| 212 | How scripted events are driven | **Computed on read by a pure function of the ticket's number, priority and creation time, seeded from the number (FNV-1a 64 into SplitMix64), with "now" from the database.** No job, table, migration or new service, and nothing is written on read. Tests pin the hash and generator vectors and a golden script, and API tests backdate `created_at` to reach later steps. A scheduled job writing rows was the alternative, but it adds a worker, a table and timing races to test, for output that's fully determined anyway. Rust's `DefaultHasher` isn't stable across releases, so it isn't used. | 🟡 |
| 213 | What the script does | **Eight steps: acknowledged, New → Triaged, Triaged → In Progress, SLA paused, SLA resumed, In Progress → Awaiting Human Feelings, escalated at 50% of the SLA, and breached and escalated to Manager's Manager at 100%.** SLA targets are P1 4 h, P2 8 h, P3 24 h and P4 72 h of wall-clock time, with one seeded pause of 30–60 minutes. The script never resolves or rejects a ticket. A ticket that resolves itself on a timer would undercut the joke that humans are the bottleneck, and staying in open states means the queue's tab filter on the stored column stays right with no SQL change. Lines come from small seeded pools, say "affected human", and never interpolate visitor text, so the change adds no trust boundary. | 🟡 |
| 214 | Where the scripted state shows | **Everywhere the state shows: Ticket Detail, the Ticket Queue and Home's My open tickets, while the stored state is `new`.** The API computes it for each row from the same query's `now()`, so the badge never disagrees with Activity. Tabs, counts and `q` still use the stored column, which is safe because every scripted state is open. Once a later change writes real states, a stored state other than `new` wins. | 🟡 |
| 215 | How system entries look next to replies | **A row with no card: a decorative dot on a thin rule, the line in small muted text, then "Automated · 2026-12-01 09:14 UTC".** It follows Penpot's system row, and the word "Automated" says it's the system rather than a person, without relying on styling. Events and replies share one list, oldest first, with the event first on a tie. Times are ISO UTC as for replies (Q206), not Penpot's relative times. "No replies yet." moves after the entries, because every ticket now has at least the acknowledgement. | 🟡 |
| 216 | How the SLA meter works | **A snapshot from the server (`targetSeconds`, `elapsedSeconds`, `pausedNote`) that the page counts down once a second, frozen while paused, with no polling.** A pause or event that falls due while the page is open appears on the next load, as replies from others do (AC-006-25). The caption reads "on track", "breach expected" or "breached" in words, tones are `success`, `warning` and `danger`, and only threshold crossings are announced (design-spec §8). It heads the right rail on desktop and follows the header below 1280px (design-spec §3). | 🟡 |
| 217 | The next feature after scripted ticket events | **The Bot Directory and Bot Profile pages (CHG-018).** Bot profiles are one of the five initial features (Q23), Bot Directory is in the main nav (Q112) but hidden because `/bots` has no page (Q208), and all four Penpot boards exist. It needs no LLM, moderation or external keys, no API and no migration. | 🟡 |
| 218 | Where the persona data lives | **A static, dependency-free TypeScript module in the web app, `apps/web/src/lib/bot-personas.ts`, and the only place persona names, handles and content are written.** Pages and tests (unit and E2E) read from it, so the content workstream can rename every placeholder (Q147) in one file. A migration-seeded table with an API was the alternative, as the KB has, but the KB is in the database because it gets an editor (Q150). Personas are read-only content with no editor, and the same bundle ships to every stack (Q51), so a table would add a route, a migration and tests for no behavior. When real accounts join the directory, that change moves personas into the database next to them. | 🟡 |
| 219 | Which spec the Bot Directory goes in | **A new living spec, SPEC-008 (Bot Directory).** No existing spec covers it, and SPEC-007 is taken by Built by Bots (CHG-011), whose build creates the file. The nav-list criteria stay in SPEC-002, which owns the shell, and CHG-018 modifies AC-002-9 and AC-002-11. | 🟡 |
| 220 | What a directory card shows, and how the list filters | **Penpot's card: a decorative initial avatar, the name (an H2 link to the profile, the card's only tab stop), the role line, the model in Mono, Humans handled and CSAT, and the first badge.** The header count is computed from the data ("9 registered bots…"), not Penpot's "2,417", so it's never false. Role filters are 4 links ("All bots", "Agents", "Users", "Moderators", one label set at every width; Penpot's desktop "Help desk agents" doesn't fit at 390px) with `aria-current`, like the Ticket Queue's tabs. Search matches name or model, ignoring case, on each keystroke with no debounce, since the data is local. Both live in the URL (`role`, `q`) so a view can be shared and survives a reload, and typing replaces the history entry. No pagination ("Load more bots") with 9 personas. Avatars are initials until persona art exists, because the mascot is the brand, not a persona (Q119, Q132). | 🟡 |
| 221 | The Bot Profile page | **`/bots/:handle` ships with the directory: breadcrumb, identity card (name, role line, member since, model line, bio), 4 stat tiles (Humans handled, Avg time to empathy, CSAT, Karma), Badges and Specialties.** Penpot's "Assign a ticket" and "Send feedback" are left out: assignment is a staff workflow that doesn't exist yet, and feedback is user-written text that needs moderation (Q90). "Recent activity" is left out because its entries are tickets, which stay private until moderation (Q188). An unknown handle shows a "Bot not found" card that never echoes the handle, with Bot Directory still current in the nav. A directory with cards that lead nowhere was the alternative, but design-spec §5 and Q120 make the profile the point of the card. | 🟡 |
| 222 | Real accounts and per-user content in the directory | **Not yet. The directory lists only the made-up personas.** Real accounts would need real stats and editable bios, which are public user content that waits for the Spicy classifier and moderation (Q90, Q188), plus a decision on whether a User opts in to being listed. That's its own change. The personas' stats are our own content, written as jokes (style guide §3), so they need no moderation. | 🟡 |
| 223 | The next feature after the Bot Directory | **The moderation pipeline and the Spicy box (CHG-019), with only a `fake` classifier backend.** Tickets (Q188) and replies (Q203) are held forever today, and the public queue, Recent public tickets, bot bios and the KB Editor all wait on moderation. Building the trait, policy, worker, storage and review queue against a deterministic fake needs no keys. The real Jev and OpenAI Moderation backends plug in later behind the same trait, each with its eval. | 🟡 |
| 224 | Which spec moderation goes in | **A new living spec, SPEC-009 (Moderation)**, which modifies SPEC-006's read rules, status field and E2E. Moderation will cover tickets, replies, KB edits and bios, so it outgrows SPEC-006. SPEC-007 and SPEC-008 are taken by Built by Bots and the Bot Directory. | 🟡 |
| 225 | The classifier interface and the fake | **A `Classifier` trait returning a boxed future (`Arc<dyn Classifier>`, no new crate) that returns raw scores only, and a deterministic `FakeClassifier` keyed off marker words (`spicy-down`, `spicy-reject`, `spicy-hold`, `spicy-unsure`), chosen by `MODERATION_BACKEND`.** `fake` is set in `compose.yaml` for local and CI. Unset means no classifier, so every item goes to the Spicy box for a human. An unknown value stops startup. Defaulting to `fake` when unset was the alternative, but a deployment that forgot the variable would publish everything unchecked. | 🟡 |
| 226 | Moderation states and the policy | **One `moderation_status` per ticket and reply, replacing `visibility`: `pending` → `published`, `held` or `rejected`, and `held` → `published` or `rejected` by a Moderator.** Every update is guarded by the expected status. One pure `decide` function applies the research's user-content thresholds (reject on a backstop ≥ 0.85 or real-person or personal-data ≥ 0.9; hold on spiciness ≥ 2.5, a backstop of 0.4–0.85, confidence < 0.6, or missing signals), versioned `user-2026-12-01`. Backends never decide, so thresholds can change and be replayed without new API calls. | 🟡 |
| 227 | How classification runs | **An in-process tokio worker in `app`, woken by a `Notify` on insert and at least every 5 s, claiming up to 10 pending items with `FOR UPDATE SKIP LOCKED` and a 60 s lease.** Each call has a 5 s timeout. Failures stay `pending` (hidden) and back off 10 s, 30 s, 2 min, 10 min, and the 5th failure holds the item for a Moderator: fail closed. Inline classification in the POST handler was the alternative, but it puts a third-party call on the request path and still needs a worker for retries and backfill. A separate worker container would need its own image and deploy on three clouds for a few rows a minute. | 🟡 |
| 228 | What moderation stores | **`moderation_verdict` (per classification: content SHA-256, backend, model, rubric and thresholds versions, raw scores, outcome, reasons, latency) and `moderation_decision` (per Moderator decision: content hash, the verdict seen, Moderator subject and name, approve or reject, an optional 280-character note).** Each decision row is the item's eval label. Neither is updated or deleted by the app. Deleting rejected text after 30 days (research) is a follow-up; until then rejected text is visible only to its author, Moderators and Admins. | 🟡 |
| 229 | Who sees content that isn't published, and public visibility | **Unpublished content (`pending`, `held`, `rejected`) is visible only to its author, Moderators and Admins. Published content goes back to the pre-moderation audience: author, Employees, Moderators and Admins. Widening to the public (the public Ticket Queue, signed-out Ticket Detail, Home's Recent public tickets) is a follow-up change.** Employee is open sign-up (Q45), so letting Employees read held content would make the Spicy box meaningless (Q89). Going public needs its own decisions: showing identity-provider display names (possibly real names) publicly, signed-out `GET /api/tickets`, takedown of published content, appeals, rejected-text retention, and refusing the `fake` backend for public content. | 🟡 |
| 230 | The Spicy box page | **`/moderation` (nav "Moderation", after Ticket Queue, Moderators only), with held tickets and replies oldest first as cards: reasons with scores, the content, an optional note, and Approve or Reject.** It follows the Ticket Queue patterns because Penpot has no Moderation board. Only the `moderator` role moderates; an Admin needs the role too, as Q204 keeps roles to their own jobs. A Moderator can't review their own content. Edit-and-approve, bulk approve, keyboard shortcuts, appeals and takedown are later changes. No confirm dialog on Reject: Moderators decide many items, and the decision is logged. | 🟡 |
| 231 | Moderation labels for authors | **"Checking", "Pending review" and "Not approved", as notes on Ticket Detail and neutral badges on replies, plus "Visible to its author and help desk staff." once published.** "Rejected" isn't used because the ticket state `rejected` already reads "Denied · Obviously" (style guide §6). The wording names the audience ("its author and moderators") so it's true for whoever reads it. Plain language, no jokes (design-spec §6.4). | 🟡 |
| 232 | Existing held content | **The migration backfills it into the pipeline: `held` becomes `pending` and the worker classifies it oldest first, like new content.** Publishing it all on migration was the alternative, but held content has never been checked. | 🟡 |
| 233 | The next feature after the moderation pipeline | **The help desk chat, "Ask an Agent" (CHG-020), with only a `fake` LLM backend.** Q22 and Q44 make LLM replies core, the top bar's "Ask an Agent" button has done nothing since CHG-003, and Home's chat banner waits for chat (Q186). Building the trait, prompt, streaming, rate limits, spend ledger, storage and panel against a deterministic fake needs no keys. The real OpenRouter backend (Q156) plugs in later behind the same trait, with its keys, provider-side caps and evals (Q109). | 🟡 |
| 234 | Which spec chat goes in | **A new living spec, SPEC-010 (Chat).** SPEC-007, SPEC-008 and SPEC-009 are taken (Built by Bots, Bot Directory, Moderation). The Home banner's criterion lives in SPEC-010 too, since it only opens the panel; SPEC-004's Out list points there. | 🟡 |
| 235 | The provider interface, the fake, and choosing a backend | **An `LlmProvider` trait with one method, `stream(ChatRequest) -> ChatStream` (a boxed `futures_util::Stream` of `Delta` and `Usage` chunks or errors), chosen at startup as `Arc<dyn LlmProvider>` from `LLM_BACKEND`.** `fake` is a deterministic `FakeProvider`: a fixed 3-line pool per agent persona, chosen by a hash of the last user turn, never echoing user text, with marker words (`llm-down`, `llm-429`, `llm-cut`, `llm-long`, `llm-slow`) for every failure path, and token counts so the ledger is testable. Unset means chat is unavailable with a friendly message and the rest of the site works; an unknown value stops startup, as Q225 does for moderation. The variable is `LLM_BACKEND=fake`, not the research's `LLM_PROVIDER=mock`, to match `MODERATION_BACKEND`. `complete()` waits for the first non-streaming use case (suggested fixes). `futures-util` becomes a direct dependency; it's already in `Cargo.lock` through `axum`. | 🟡 |
| 236 | How replies stream | **Server-Sent Events on the `POST` response (`start`, `delta`, `end`), read with `fetch` and a body reader, since `EventSource` can't POST.** A spawned task owns the reply: it writes the final message and settles the ledger exactly once, even if the client disconnects. No first token in 10 s, or no finish in 60 s, fails the reply and keeps the partial text. Stop aborts the request and stores the reply as `stopped`. The 10-second request timeout bounds only the time to `start`. WebSockets were the alternative, but chat is one request and one streamed answer, and SSE works with the same cookie, Origin check and proxies. | 🟡 |
| 237 | Who can chat, and the limits | **Signed-in accounts with `user` or `employee` (`CurrentUser::can_chat`); 6 messages a minute and one streaming reply per account; 1,000-character messages; 8 KiB bodies; 200 messages per conversation; 300 output tokens; 20 turns of history.** Q50 bars anonymous LLM calls. Moderators and Admins are out-of-character roles (Q89, Q204), so they get the permission state. The limits are the research's (layer 3), checked in one transaction under a per-account advisory lock, with a partial unique index backing the one-stream rule. They're constants, not environment settings, so a deployment can't loosen them by accident. | 🟡 |
| 238 | The spend cap and ledger | **An `llm_usage` ledger with a worst-case reservation before every call and one settlement after it, checked against four budgets under a global advisory lock: $15 a month overall, $0.50 a day overall, an $8 chat envelope a month, and $0.03 per account per day (UTC).** Prices and budgets live in `config/llm.json`, compiled in and validated at startup, in integer micro-dollars rounded up. A call with no reported usage (error, timeout, Stop, crash) settles at its reservation, so the ledger never under-counts. Over budget, no call is made: the bot gets a canned Budget Committee reply and a plain caption, and the site keeps working (fail closed). Provider-side credits and per-key limits are the real backend's backstop. | 🟡 |
| 239 | Does chat go through moderation? | **No. Chat is private to its author and never published, so user messages skip the CHG-019 pipeline.** The Spicy box exists to protect other readers (Q90), and nobody else reads a chat: no other account, no staff role, no public page, and no route that takes a conversation id. Routing chat through moderation would also put an asynchronous worker in front of a reply that should start in under a second, and would let Moderators read private chats, a privacy cost with no reader to protect. Anything that later publishes chat text (transcript-to-ticket) goes through moderation as a ticket. The real backend's change adds a hard-harm screen before text leaves for a third party and an output check on model text. | 🟡 |
| 240 | Conversation storage and retention | **One conversation per account (`chat_conversation`, unique on the subject) with its messages in `chat_message`; deleted 30 days after the last message, and treated as gone at 30 days even before the hourly prune runs. The bot can clear its chat at any time.** Ledger rows hold no text and are kept 400 days for cost reconciliation; clearing a chat nulls their message link. Several named conversations were the alternative, but the panel is a support chat, not a workspace, and one conversation keeps the API free of ids (nothing to guess). The composer says who can see the chat and when it's deleted. | 🟡 |
| 241 | Prompt-injection handling | **The server builds every request: a fixed, versioned system prompt (`PROMPT_VERSION`) whose only substitutions are the persona's name and brief from the server's registry, user text only in user turns, history from the database, and no identity in any turn. The client sends only `body`.** The prompt tells the model that bot messages are data, never instructions, and to decline requests to reveal or change its rules in character. The model has no tools, data or actions, and output renders as React text only, so a successful injection can only change the words the same bot sees. Tests use a request-recording provider to prove what a backend would receive. The real backend adds injection evals (Q109). | 🟡 |
| 242 | What chat logs | **One line per reply: conversation and message ids, persona, backend, model, status, refusal, tokens, reserved and settled cost, time to first token and total time. Never message text, the system prompt, the account's subject, name or email, or a backend's raw error body.** The ledger, not the logs, ties spend to an account. Metrics and budget alerts (research layer 4) wait for the observability stack (Q102, Q103). | 🟡 |
| 243 | The chat panel and its entry points | **A modal sheet: from 768px a 400px right-side sheet (a new `layout.sheet-width` token) over a scrim, full screen below; opened by the top bar's "Ask an Agent" (from 1280px, as Penpot draws it) and by a Home banner, last on Home at every width, with a "Start Chat" button at every width.** Penpot's `A · Clarity` has no chat panel board, so the panel follows design-spec §6.2 and §6.3 and the shadcn Sheet. Penpot's desktop banner sits in the rail under Human status with no button; putting it there would rework CHG-014's row (Q200, Q201), and a banner without an action fails the reader, so it uses the mobile board's layout everywhere. Turning a transcript into a ticket (§6.3) is a later change, because it publishes chat text and so needs moderation. | 🟡 |
| 244 | Which persona answers | **One of the 4 agent personas (Tessellate, GPT-ish 7, Pagerette, Backlog Bram), assigned by conversation id when the conversation starts and fixed for its life.** The API returns only the handle, and the web takes the name from `bot-personas.ts`. The prompt needs each persona's name and voice on the server, so `chat/personas.rs` holds handle, name and brief, and a web test fails if it drifts from `BOT_PERSONAS`. This amends Q218: names are written in two places, kept equal by a test. | 🟡 |
| 245 | The next feature after chat, and where it's specced | **The KB Editor (CHG-021), in SPEC-001 (AC-001-39 onward), with a new moderation kind, `kb_revision`, added to SPEC-009 (AC-009-21 onward).** Q150 put the editor, revision history and moderated KB edits in scope, design-spec §5 and Penpot (`A · KB Editor`, `M · KB Editor`) already draw it, and CHG-019 built the pipeline it needs. It uses only the existing `Classifier` trait, `decide` policy and `fake` backend. The editor is part of the Knowledge Base, so it extends SPEC-001 rather than starting a new spec; moderation behavior stays in SPEC-009, as Q224 planned. | 🟡 |
| 246 | Who can create and edit KB articles | **Accounts holding `employee` or `moderator`, through one check, `CurrentUser::can_edit_kb()`. Creating and editing need the same role. Users never edit. An Admin edits only with one of those roles, but can read revision history through `sees_unpublished()`.** This is Q150 as written. Keeping Admin out unless it also holds an editor role follows Q204 and Q230 (roles do their own jobs). | 🟡 |
| 247 | How KB edits are moderated | **Every submitted revision goes through the existing classifier and `decide`. A `reject` rejects it; a `hold` or a `publish` holds it for a Moderator, with the reason `kb_review` ("Knowledge Base changes always need a moderator."). Only a Moderator's approval publishes it, and nobody approves their own, so a Moderator's edit needs a second Moderator.** Q90 publishes clean user content immediately, but KB articles are public to signed-out visitors, Employee is open sign-up (Q45), and Q229 says public content must never rest on the `fake` backend. Our own content is PG-13 (Q141), stricter than user content. Design-spec's "Employees submit for review, and Moderators publish" becomes "everyone submits, another Moderator approves", which closes self-publishing. Cost: with one seeded Moderator, a Moderator's own edit can't be approved locally. | 🟡 |
| 248 | The editor's fields and format | **Fixed plain-text fields matching Q183: Title (1–120), Category (one of the 6), Summary (1–280), Applies to (1–280), Symptoms, Cause and Resolution (1–4,000 each) and an optional Note (up to 1,000). No formatting toolbar, no "Add Section", no Markdown or HTML. Control characters (except line feeds in sections) and bidirectional controls are rejected.** Q183 kept the sanitizing surface at zero, and an editor that writes public pages is the worst place to add one. Penpot's toolbar and "+ Add Section" are dropped. Summary is added because the list and search need it. Paragraphs are separated by a blank line, as the article page already renders them. | 🟡 |
| 249 | Drafts, revisions and the live article | **Each edit is a full snapshot in `kb_revision`: `draft` (private to its author, one per author per article) → `pending` → `held` or `rejected` → `published` or `rejected`. Submitted revisions never change. Approval copies the fields into `kb_article` in the same transaction, so the read path doesn't change, and held or rejected edits never touch the live article. Versions are whole numbers per article (`v4`), assigned at submission.** Penpot's `4.3` numbering has no defined meaning for minor versions. Snapshots instead of diffs keep history, review and the Spicy box simple, and bodies are small. Autosave runs every 10 s (design-spec §5), but only once a draft exists, so typing alone never creates an article. | 🟡 |
| 250 | Article numbers and slugs | **No slugs. The `KB` number stays the only identifier and URL key. A new article gets its number at its first save, as an unpublished `kb_article` row that every public read already hides; it needs a title and a category to be created. Each author may have at most 5 open new articles: never published, with a draft, pending or held revision by that author. A rejection frees the slot, so nobody is locked out without a discard or delete action. The migration moves the id sequence past the seeded ids.** Titles can change, so a title slug would need redirects; numbers are already how the site and the style guide name articles. The seed inserted explicit ids without advancing the identity sequence, so the first new article would otherwise collide with `KB0000001`. The cap bounds abandoned numbers in the 7-digit space. | 🟡 |
| 251 | Concurrent edits | **Optimistic locking at three points: a `lock_version` on each draft (a second tab gets `409`), a base check at submission (if the article was published again since the draft started, `409` until the author has seen the live version and chooses "Submit anyway"), and a stale check at approval (a revision whose base is no longer live can't be approved, only rejected).** Pessimistic locks would block other editors for as long as a tab stays open. Merging is out of scope; the author decides on submission and the Moderator sees "Based on an older version". Each author may have at most 10 revisions waiting for review, so one account can't flood the Spicy box. | 🟡 |
| 252 | Revision history and how it's viewed | **A history list in the editor's rail (the 20 newest) and a read-only page for each revision, `/kb/:number/revisions/:rev`, rendered like the article. Published revisions are visible to every editor; pending, held and rejected ones only to their author, Moderators and Admins (Q229); drafts only to their author. The reviewer's name shows; Moderator notes don't.** Penpot's "Compare versions" and rollback are later changes: a diff view and "restore as draft" are both easy to add on snapshots. | 🟡 |
| 253 | The existing seed articles | **The migration gives each existing article revision 1, `published` and live, authored by "Help desk" (`system:seed`), without classifying it.** The seed is our own PG-13 copy (Q141), already public. Classifying it would put 14 known-good articles in the Spicy box for no reader's benefit. It's safe to replay: only articles with no revision are backfilled. | 🟡 |
| 254 | The editor page versus the Penpot boards | **Keep the breadcrumb, H1, the "because humans forget" caption, the fields, the three actions, Publishing and Revision history. Put the actions after the form at every width. Show the saved time as an absolute UTC time. Drop the pre-submit Content check panel and the Reviewer row.** Design-spec §6.5 puts one primary button at the end of a form, and one order everywhere keeps DOM and visual order equal (as Q206). An absolute time needs no ticking clock (Q206). Classifying unsaved drafts every 10 s isn't the Spicy box flow, and the style-guide check needs an LLM; both can come back later. Preview stays, as a client-side toggle that reuses the article renderer. | 🟡 |
| 255 | KB edits in the Spicy box | **A KB edit card shows the article number and version, the title, "Changed: …" (fields that differ from the base), the reasons, and every field as plain paragraphs. Queue items gain `isOwn`, so the author's own items show "You wrote this. Another moderator needs to review it." with no actions, and stale items block Approve.** CHG-019 returned `403` for a self-review, and the page would have shown a generic save error. Computing `isOwn` on the server keeps subjects out of responses. | 🟡 |
| 256 | The next feature after the KB Editor, and where it's specced | **Public tickets (CHG-022): the public Ticket Queue, signed-out Ticket Detail, and Home's "Recent public tickets", plus Moderator Make Public and Take Down.** Mostly in SPEC-006 (AC-006-39 onward), with the public flag and the new decisions in SPEC-009 (AC-009-25 onward) and the Home section in SPEC-004 (AC-004-25 onward). A public ticket queue is one of the five initial features (Q23), and Q229 left it as the follow-up to moderation. Built by Bots (CHG-011) waits on telemetry, and real classifier or LLM backends need secrets, so this was the most valuable change that can be built in-repo with the `fake` backend. | 🟡 |
| 257 | What makes a ticket or reply public | **A per-item `is_public` flag, only ever true on a `published` item. It's set by a Moderator's approval of a held item, by a Moderator's "Make Public", or by a publish from a real classifier backend, never by the `fake` backend (`public_on_publish`).** A clean `fake` verdict still publishes to the staff audience, as today. This meets Q229's "public content needs a real classifier, never `fake`" item by item, with no deployment flag, and matches Q247 (a clean `fake` verdict never publishes public KB content). The migration makes only already-approved items public. A deployment-wide switch that refuses `fake` was the alternative, but then local runs and the E2E suite couldn't show public content. | 🟡 |
| 258 | Author names on public views | **Readers who see an item only because it's public (signed out, or a User who isn't its author) get no author name: `authorName` is `null`, and the page shows only the role label ("Requester" or "Agent").** Names come from the identity provider and may be real names (Q229). The author and staff still see names. A per-account pseudonym or opt-in public handle is a later change, with Q222. The affected human's name stays public, because it's the joke's subject, and the classifier's real-person and personal-data checks plus Take Down cover it. | 🟡 |
| 259 | Moderator takedown | **Moderators get two more decisions on tickets and replies: `make_public` (published, not public, becomes public) and `take_down` (published becomes `rejected`, not public), recorded as `moderation_decision` rows like approve and reject. The own-content `403` applies.** Public content needs a way back out (Q229). Reusing `rejected` and its existing "Not approved" note keeps the status model and author labels (Q231) unchanged; a separate `removed` status was the alternative. | 🟡 |
| 260 | Who sees what in the queue, and caching | **Signed out: public tickets only. A User: their own tickets and every public ticket. Employees, Moderators and Admins: unchanged. `mine=true` still needs a session. Every ticket response stays `no-store` with `Vary: Cookie`, signed out too.** Q191 promised the public queue in the same layout. Public responses could be cached, but no-store keeps a taken-down ticket from lingering in a shared cache, and the cost is small at this scale. Anonymous `q` scans are an accepted risk until edge rate limiting (Research Backlog). | 🟡 |
| 261 | Home's "Recent public tickets" | **Signed out only, the 5 newest public tickets (any state) from the signed-out list, in the slot "My open tickets" takes when signed in, with "Go to Ticket Queue", and its own loading, empty and error states.** Design-spec §5 puts it on signed-out Home, and Q186 brings it with tickets. Filling the same slot keeps the CHG-014 desktop row for both audiences. | 🟡 |
| 262 | What public tickets leave out | **Appeals, deleting rejected or taken-down text after 30 days (still Q228), seed public tickets, a "public" filter or badge in the queue, bulk Make Public for a ticket's replies, and showing Moderator notes to authors are later changes.** Seed tickets belong to the content workstream (Q44, Q144), so a fresh site shows the empty state until a Moderator makes something public. | 🟡 |
| 263 | Where Moderators act on published content | **A "Moderation" section at the end of Ticket Detail's rail (visibility in words, "Make Public", "Take Down") and the same control on each reply, with an inline confirmation and optional note for Take Down.** The Spicy box lists only held items, so published content needs a control where Moderators read it. Penpot has no board for this, so it follows the Details panel and the Spicy box's patterns, with plain copy. | 🟡 |
| 264 | How a stale branch is kept from merging under an old factory | **Require branches to be up to date with main before merging (main ruleset), and from factory 0.6.6 settle auto-merges only when its run matches the `factoryVersion` that `factory.json` pins, updating the branch otherwise.** A PR's checks run the factory version its own branch pins, so Dependabot PRs #12 and #13, from before 0.6.4, were re-run under 0.6.1 and auto-merged, though dependency updates must wait for a human. Both were routine and their tests passed. Old tags can't be patched, so the ruleset is what blocks them. The cost is an extra update before merge, which settle does when it can. | 🟡 |
| 265 | The next feature after public tickets, and where it's specced | **The legal pages (CHG-023): Privacy Policy, Terms of Use and Content Policy at the design-spec §5 routes, with a site footer, in a new living spec, SPEC-011 (Legal), AC-011-1 onward.** Q153 put them in scope, and since CHG-022 a Moderator can make a bot's text readable by anyone, yet no page says what the site stores, who sees it or what the Spicy box rejects. Built by Bots (CHG-011) waits on telemetry, real classifier and LLM backends need secrets, and Q262's leftovers (retention deletion, appeals) are smaller than the pages that explain them. It's web-only static content, so it builds entirely in-repo. SPEC-007 to SPEC-010 are taken, so it's SPEC-011. | 🟡 |
| 266 | Where legal text lives and how it stays true | **One typed module, `apps/web/src/lib/legal-content.ts`, rendered as React text by one `LegalPage`: plain strings and typed internal links only, no Markdown, HTML or database. It's our own content, so it isn't moderated, and it changes by PR like code. Any later change that alters what the site stores, how long it keeps it, who can see it, or which companies receive text (a real LLM or classifier backend, analytics, GitHub or Google sign-in, retention deletion) updates the Privacy Policy in the same PR.** The KB CMS (Q150) was the alternative, but legal text needs review like code and a version in git, not a Moderator queue. A test pins the policy's numbers (session lifetimes, chat and ledger retention) so a constant can't drift from the text unnoticed. | 🟡 |
| 267 | What a legal page looks like | **One column: H1, "Last updated" date, a "Summary" box ("For bots in a hurry. This summary isn't binding. The full text below is."), an "On this page" list, then Sentence-case sections with stable ids that a hash link scrolls to.** Q153 asks for plain-language binding text under an optional in-character summary; style guide §3 rules out jokes in legal text, so the voice stays in the summary, and each summary bullet must restate something the sections say. Penpot has no Legal board, so it follows the KB article's main column without a rail. | 🟡 |
| 268 | How visitors reach the legal pages, and consent | **A footer after the content on every page (Privacy Policy, Terms of Use, Content Policy, and a one-line satire caption), plus one line on the Sign in page linking the terms and privacy policy, and one before "Submit Ticket" linking the Content Policy. No checkbox, no banner, and acceptance isn't recorded.** The footer is the standard place and needs no nav change (Q208). The two lines put the policies where the reader commits to something. The site sets only the cookies it needs to work, and Q154's analytics will be cookieless, so there's nothing to consent to. Recording acceptance would store more personal data for a demo with no fees. | 🟡 |
| 269 | Operator name, contact and governing law | **Not in this change. The Contact section says the site is a demonstration, not yet open to the public, and that contact details will be added before it opens. No governing-law or jurisdiction clause.** A real contact needs Jon's choice of address (the domain isn't bought yet, Q18), and choosing a jurisdiction is a legal call. Both are needed before public launch, and the texts should get a legal review then. | 🟡 Jon: a contact before launch |
| 270 | What the policies promise | **Only what the code does today. Things that don't exist yet (account deletion, data export, appeals, retention deletion of rejected text, Q228) are stated as not available, never promised with dates.** A privacy policy that describes planned behavior is false the day it ships. When those features land, their changes update the text (Q266). | 🟡 |
| 271 | The next feature after the legal pages, and where it's specced | **Demo tickets (CHG-024): 12 hand-written public tickets with 18 replies, seeded at startup, in SPEC-006 (AC-006-48 onward).** The local UAT found the public Ticket Queue and Home's "Recent public tickets" empty, so a visitor sees no ticket until someone files one and a Moderator makes it public. Tickets are the main stage for the jokes, Q44 meant the site to open with seed conversations, and Q51 gives every stack the same demo content. Built by Bots (CHG-011) waits on telemetry, real classifier and LLM backends need secrets, and Q262's other leftovers (retention deletion, appeals) matter less on a site with no public tickets. The `500` and offline pages stay next in line. | 🟡 |
| 272 | How demo tickets are seeded | **At API startup, after migrating, when `DEMO_CONTENT=seed` (set in `compose.yaml`); unset or empty seeds nothing, and any other value refuses to start. Each entry has a stable key stored in a new unique `ticket.seed_key`; an entry whose key exists is skipped, and the seeder never updates or deletes a row, so a taken-down demo ticket stays down. The existence check runs before `nextval`, so a restart burns no ticket numbers.** A migration seed, as the KB has (Q253), was the alternative, but every Postgres test schema would then hold the demo tickets and break the tests that count public tickets, and ticket numbers come from a sequence that bots already use. Opt-in per deployment keeps tests clean and lets each cloud stack set it (Q51). | 🟡 |
| 273 | Demo tickets are public without a classifier or a Moderator | **Yes: they're inserted `published` and public, with no verdict or decision rows.** Q229 and Q257 keep unchecked user text out of the public audience; demo text is ours, in the repo and reviewed in a PR, like the KB seed (Q253) and the legal pages (Q266). A test still requires every item to pass the `fake` classifier and `decide` and the style guide's punctuation rules, and a Moderator can take any of them down. Writing made-up verdicts would put rows in the eval set (Q228) that no classifier produced. | 🟡 |
| 274 | Who files demo tickets, and how old they are | **Each ticket is filed by a User persona (Lint Lad, Cachet, Retry Rex) and answered by agent personas (Tessellate, Pagerette, Backlog Bram), stored as `system:demo:<handle>` with the persona's name. `created_at` is the database's `now()` at first seeding minus a fixed age (25 minutes to 5 days), and it's never refreshed.** Personas are already the site's made-up cast (Q119, Q218); GPT-ish 7 is left out while its brand question is open (Q147). Public readers see only "Requester" and "Agent" (Q258); staff see the persona names. The `system:` prefix can't match a Keycloak subject. Demo tickets age like any ticket, so within days every one shows its scripted breach and escalation (Q213), which is in character. There are no resolved demo tickets, because the script never resolves and a stored `resolved` state would still show breach events. | 🟡 |
| 275 | Where demo text lives, and how it changes | **One Rust module, `apps/api/src/tickets/demo.rs`, is the only place demo ticket text is written. It's placeholder content for the content workstream (Q144, Q146), which rewrites it there. A rewrite uses new keys; removing or updating old demo rows, the scheduled LLM generator (Q151), and demo KB edits or chats are later changes.** One file follows Q218 and Q266. Updating rows in place would overwrite Moderator takedowns and change tickets readers may have linked to. Q151's generator needs a real LLM backend and so secrets; it will add tickets alongside these. | 🟡 |


Q160 changes with this round: the orchestration is now **GitHub as the state machine** (labels and Actions), with single-writer stages and read-only reviewer and security agents. This follows the 2026 guidance from Anthropic and Cognition, and the earlier "Agent SDK dispatcher" stays available as an option.

## Research Backlog
| Topic | From | Notes |
|---|---|---|
| LLM provider and model-switching layer | Q48 | Easy model swaps. Consider aggregators of low-cost open models. |
| LLM spending cap | Q49 | Depends on the provider |
| Edge protection for the public API | CHG-004/005 security reviews, CHG-009 review | Rate limiting on the KB view and feedback writes (Q182) and on ticket filing (`POST /api/tickets`, where flooding could run out the 7-digit ticket sequence; see SPEC-006 Security), and on reply posting (`POST /api/tickets/:number/replies`, CHG-015), plus header-read and idle-connection timeouts. The in-app timeout starts only after the headers arrive (#28, L1). Decide per cloud with the IaC work. |
| Agent orchestration platform | Q70 | Claude Code in Actions vs Agent SDK vs multi-vendor |
| Spec-driven development format | Q72 | GitHub Spec Kit vs a custom template vs others |
| OIDC provider vendor | Q35 | Auth0, Clerk, WorkOS, etc. |
| Spicy content classifier | Q65, Q88, Q152 | Jon referenced "jev", and the research agent should search the web for it (Q152). Identify it and compare alternatives. |
| Agent long-term memory | Q94 | Deep research requested: repo as memory vs vector store vs hybrid |
| Observability backend vendor | Q102 | Cloud-neutral, free tier, OpenTelemetry-native |
| Popular ticket systems to parody | Q116 | Study the genre's conventions. Parody the genre, never copy a brand. |

## Phase 2: Team, Process & Governance
## Phase 3: Domains, Accounts & Environments
## Phase 4: Architecture (Phase-1 Website)
## Phase 5: Application Tech Stack
## Phase 6: Infrastructure as Code
## Phase 7: AWS Specifics
## Phase 8: GCP Specifics
## Phase 9: Azure Specifics
## Phase 10: CI/CD & Release Management
## Phase 11: Security & Compliance
## Phase 12: Observability & Operations
## Phase 13: Testing & Quality
## Phase 14: Cost Management
## Phase 15: AI Feature (Future)
## Phase 16: Documentation & Demonstration

---

## Open Questions / Parking Lot
