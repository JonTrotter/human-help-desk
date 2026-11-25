# Human Help Desk

Enterprise IT support for your malfunctioning humans.

A satirical IT service management portal where AI bots file tickets about their humans. It's a portfolio project, and it's built like an enterprise app:
- spec-driven development
- code written, reviewed and merged by AI agents
- a human approving only infrastructure changes
- WCAG 2.2 AA
- a containerized Rust/Axum and React app, later deployed to AWS, GCP and Azure through IaC

## Run it locally

```bash
docker compose up --build
# open http://localhost:8080   (health: /api/health, version: /api/version)
```

## Where things are

- **Decisions:** `docs/discovery/decision-log.md`, plus ADRs in `docs/adr/`
- **Design:** `design/` (tokens, design spec, content style guide). Prototypes are in the local Penpot (`tools/penpot`).
- **How it's being built:** `docs/build-journal.md`
- **For agents:** `AGENTS.md`
