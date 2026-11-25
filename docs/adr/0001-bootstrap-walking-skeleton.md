---
status: proposed
date: 2026-11-25
decision-makers: Jon (human), Claude (author)
---

# 0001: Hand-write the walking skeleton before the agent pipeline exists

## Context and problem statement

All code is meant to be AI-written through a spec-driven agent pipeline (Q56, Q70–Q79). That pipeline lives in the repo (workflows, agent instructions, spec templates), and it needs a repo, a build and a test harness to run against. Something has to exist first.

## Decision drivers

- Local first (D1): the site must run in Docker Compose before any cloud work.
- The agents need a working build, test and container path to verify their own changes.
- Keep the hand-written surface as small as possible, so the "built by bots" claim stays honest.

## Considered options

1. Claude hand-writes a minimal walking skeleton in-session, recorded here.
2. Bootstrap the pipeline first and have it generate the skeleton from a spec.
3. Have a human write the skeleton.

## Decision outcome

Option 1. The scope is limited to:

- `apps/api`: Axum with `/api/health` and `/api/version` (Q9), static SPA serving, and unit tests.
- `apps/web`: Vite, React and TypeScript, Tailwind v4, the app shell from the design spec, and one shadcn-style Button.
- `tools/tokens/build.mjs`: generates `tokens.css` from `design/tokens/tokens.json`, and the build fails if the output is stale.
- `Dockerfile` (web → api → distroless runtime) and `compose.yaml` (app and Postgres).

Everything after this skeleton, including the pipeline's first features, goes through specs and agent PRs. The Built by Bots page will list this ADR as the one hand-off point: "Claude wrote the skeleton in a terminal session. A human watched."

### Consequences

- Good: the pipeline has a green build to start from, and the bootstrap is documented and auditable.
- Bad: a small amount of code didn't pass through the agent review gates. That's mitigated because the first pipeline PRs re-review it under the normal gates.

### Confirmation

Jon approves this ADR in discovery Round 11 (Q163).
