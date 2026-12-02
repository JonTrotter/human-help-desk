# CHG-011: Built by Bots

- Spec: SPEC-007 (new: Built by Bots)
- Status: approved
- Depends on: factory v0.6.0 (the run log on the `factory-telemetry` branch), and a gated CI change that bakes the snapshot into the image (see Design). Don't open the build issue until both have landed.
- Decisions: Q83 (log every agent run), Q84 ("Built by Bots" page with live agent stats), Q192 (run records collected from Actions logs to `runs.jsonl` on `factory-telemetry`, baked into the image at build time)

## Why
The site's punchline is that bots built it. This page proves it, with numbers from the factory's own run log: how many agent runs, what they cost, which roles did the work, and the latest runs. It's also the portfolio's clearest view of how the factory works.

## Delta (ADDED: SPEC-007)

**Data**
- **AC-007-1**: The API shall read a run-log snapshot from `TELEMETRY_FILE` (default `/app/telemetry/runs.jsonl`), one JSON object per line, as written by the factory: `ts`, `runId`, `jobId`, `role`, `model`, `number`, `turns`, `costUsd`, `durationMs`, `isError`, `jobStatus`.
  - Lines that don't parse, or lack `ts` or `role`, are skipped and counted.
  - A missing file means no data. It's never an error, and the API never fails to start because of it.
- **AC-007-2**: The snapshot shall be loaded once at startup and held in memory. The endpoint never touches the database and never reads the file per request.

**API**
- **AC-007-3**: When a client requests `GET /api/factory/stats`, the API shall return `200`, with `Cache-Control: public, max-age=300`. The body contains:
  - `totals`: runs, total cost in USD (2 decimals), total agent hours, and the success rate. Success means `jobStatus == "success"` and `isError != true`.
  - `roles`: one row per role, in a fixed order (build, respond, fix-checks, review, security-review, resolve-conflicts). Each row has the role, the model or models used, runs, average turns, average cost and success rate.
  - `recent`: the 15 most recent runs, newest first. Each has `ts`, `role`, `model`, `number`, `costUsd`, `durationMs` and the outcome.
  - `featuresShipped`: the count of archived change folders, baked in at build time (see Design).
  - `snapshotAt`: the newest `ts` in the file.
  - `skipped`: the number of unparseable lines.

  The endpoint is public: it exposes no PR titles or text, only numbers and roles.
- **AC-007-4**: With no snapshot, the endpoint shall return `200` with zeroed totals, empty lists and `snapshotAt: null`.

**Page (`/built-by-bots`)**
- **AC-007-5**: The page shall show the H1 "Built by Bots" and 4 stat tiles: Features shipped, Agent runs, Agent hours, and Spend (notional USD). Each tile has its label and a caption with the snapshot date ("as of 2026-12-01 14:00 UTC").
- **AC-007-6**: It shall show an agent roster table, a table on desktop and cards below 1024px, with role, model, runs, average turns, average cost and success rate. Role names are plain ("Builder", "Reviewer", "Security reviewer", "Check fixer", "Conflict resolver", "Responder").
- **AC-007-7**: It shall show "Recent runs": role, model, linked number (`#64` links to the GitHub PR or issue URL, built from a configured repo URL), cost, duration and an outcome label (text, never color alone).
- **AC-007-8**: It shall show a short "How this works" section in plain language (style guide §3): specs, builder, reviewers and gates, and where humans approve. It links to the factory's public explanation, if one is configured, and otherwise to nothing.
- **AC-007-9**: Loading, empty ("No runs recorded yet") and error states with Retry (§7). Numbers use tabular figures.
- **AC-007-10** (E2E): The Playwright suite shall open `/built-by-bots` with a fixture snapshot mounted, see the 4 tiles and at least one roster row, and run axe in both themes at both viewports.

## Design
- **Getting the snapshot into the image.** This is a gated change, and Jon or Claude makes it in `.github/`, outside this build. The CI `image` job fetches `origin/factory-telemetry:runs.jsonl` into `telemetry/runs.jsonl` before `docker build`. It also writes `telemetry/meta.json` with `featuresShipped`, the count of `changes/archive/CHG-*`.
  - The builder's part: the Dockerfile's runtime stage copies `telemetry/` to `/app/telemetry/` if it exists, and `.dockerignore` must not exclude it.
  - Locally, `tools/telemetry/fetch.sh` does the same fetch for `docker compose`.
- **Nav:** CHG-016 hides nav items for pages that aren't built (SPEC-002, AC-002-9, Q208). This build adds the Built by Bots item back to `NAV` in `AppShell.tsx`, in its design-spec §4 position (after Status, and after Bot Directory once that exists), and updates the AC-002-9 tests' item list.
- **Fixtures:** commit a small fixture snapshot under `apps/api/tests/fixtures/` for the API tests and the E2E test. The real `runs.jsonl` is never committed to `main`.
- **Copy:** in-character headings are fine, but numbers and the "How this works" section are plain and accurate. Spend is labeled "notional", because the factory runs on a subscription.
- **Out of scope:** charts over time, per-feature cost, human merge counts (the run log doesn't record merges yet), and live refresh without a rebuild.

## Security
The run log is treated as untrusted at every hop, even though only the dedicated telemetry App can write it (factory v0.6.2).

| Hop | Control |
|---|---|
| Writer | Factory v0.6.0 jobs print metrics only, with no prompts, arguments or PR text. The collector accepts only records that are anchored at the start of a line, schema-checked, the right role for their job, and the last of their role (SoftwareFactory#27). |
| Branch | A ruleset lets only the telemetry App create, update, delete or force-push `factory-telemetry` (Q192). The telemetry App has Contents permission only (no Workflows), its key lives only in a `telemetry` GitHub environment limited to `main`, which only the no-AI collector job uses (so `secrets: inherit` can't carry it to AI jobs), and it isn't installed on SoftwareFactory. |
| Bake (CI) | The snapshot is capped at 2 MB, parsed line by line, reduced to the allowlisted fields and type-checked (#67). |
| API | It parses with typed structs and ignores unknown fields. It caps the records it loads (10,000) and holds no free text. |
| Page | It renders numbers and fixed role labels as text. Nothing from the file is used as HTML or as a URL, except PR and issue links built from a configured repo URL and an integer `number`. |

- **AC-007-12**: The page shall label turns and spend as **self-reported** by each run, with a short note: an agent shares its runner, so these figures come from the run itself. Outcome and duration are labeled as coming from GitHub, because the factory takes them from the Actions API (factory v0.6.0).
- **AC-007-11**: The API shall load at most 10,000 records and deserialize them into typed fields only. A record whose `role` isn't one of the 6 known roles is skipped and counted, and links are built only from the configured repo URL and an integer `number`.

## Delta notes
- New `specs/SPEC-007-built-by-bots.md` with status `implemented` and AC-007-1 to AC-007-12. `trust-boundary: true`: the file comes from a branch written by an automated identity, so the security reviewer runs on the build.
