# Project Documentation Rules (Non-Obvious Only)
- Application source lives in `packages/shared`, `agents`, `db`, `backend` and `frontend` (see `README.md`). `context-studio/` is bank knowledge base input, `process-studio/` is the implementation payload (start with `README-implementation.md`), `specs/001-complaints-swarm-slice/` holds the Spec Kit spec/plan/tasks/contracts, `.specify/memory/constitution.md` holds the governing principles, and `agents/clearview-complaints-swarm.yaml` is the agent definition file (not a code folder).
- Canonical definitions: field names/enums/state model in `process-studio/data-contracts.md`; all DET rules in `business-rules.md`; open decisions NC-1..NC-3 in `scope-decisions.md` §6.
- `process-studio/*.html`, `*.docx`, `*.json`, `*.csv`, `*.mmd` are generated renderings of the `.md` files (blueprint, risk register, eval material); the `.md` files are the source.
- No EAEF blueprint exists (Route A): agent I/O, MCP schemas and HITL spec are `[synthesized]` proposals, not confirmed facts.
- The slice is implemented: root `README.md` and `AGENTS.md` list the real commands; `plan.md` pins exact versions.
- `context-studio/04_historical_precedents.md.md` really has a double extension.
- The root `.pptx` is the SAP AI Academy capstone briefing, not project documentation of the design.
- `explanation/` is git-ignored local documentation; `explanation/RUNBOOK-WINDOWS.md` is the verified Podman start/repair procedure. `docker-compose.local-host.yml` is a local-demo override, never for CI or deployment.

