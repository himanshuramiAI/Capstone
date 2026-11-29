# Clearview Complaints Swarm (vertical slice)

A synthetic-data vertical slice of a bank complaints pipeline: four agents (Triage, Evidence, Policy, Draft) sequenced by an
orchestrator, a deterministic gate that decides straight-through processing (STP) or human review (HITL), a hash-chained audit
log, and a Monitoring Workbench. **All data is synthetic.** Design inputs are in `context-studio/` and `process-studio/`; the
build follows `specs/001-complaints-swarm-slice/` (`spec.md`, `plan.md`, `tasks.md`, `quickstart.md`).

## Prerequisites

- Node.js 26 or newer and npm 11 or newer (native `Temporal` is used for Europe/London business-day maths).
- For the full stack: Docker Engine or Podman with compose, and an authenticated login to `registry.redhat.io`
  (`podman login registry.redhat.io`). The base images are Red Hat UBI 9 minimal; the exact Node 26 tag is still unconfirmed
  (see `specs/001-complaints-swarm-slice/research.md`), so override it with `--build-arg NODE_IMAGE=...` if needed.
- No model gateway is needed: replay mode is the default.

## One-command start

```powershell
Copy-Item .env.example .env     # .env is git-ignored; never commit it
# set strong random values for every empty secret in .env, for example:
# node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
docker compose up --build       # or: podman compose up --build
```

PostgreSQL starts, the migration is applied, the seed job inserts the 300-case suite, then the backend (`127.0.0.1:4000`) and the
Workbench (`127.0.0.1:3000`) come up. Every published port is bound to `127.0.0.1` only. Reset with `docker compose down -v`.

## Commands

| Command | What it does |
|---|---|
| `npm ci` | install all workspaces |
| `npm run lint` | ESLint (also enforces the workspace import boundaries) |
| `npm run typecheck` | `tsc --noEmit` for the root and every workspace |
| `npm test` | unit and contract tests |
| `npm run test:integration` | integration and security tests (in-process Postgres through PGlite, no container needed) |
| `npm run eval` | the 300-case evaluation in replay mode; writes `backend/tests/evaluation/report.md` |
| `npm run seed` / `npm run seed:all` | seed gold and hard-stop cases / the full 300 cases (needs `MIGRATION_DATABASE_URL` and the role passwords) |
| `npm run recordings` | regenerate `agents/recordings/` from the seeded oracle (synthetic stand-ins) |
| `npm run check:graph` | fail on a workspace dependency cycle (run after touching any `package.json`) |
| `npx vitest run <file> --project unit` | one test file; projects are `unit`, `contract`, `integration`, `evaluation` |

Domain code in `packages/shared/src/domain/` must keep 100% line coverage (`npx vitest run --coverage --project unit`).

## Replay mode versus gateway mode

- `MODEL_MODE=replay` (default): model responses come from `agents/recordings/`, keyed by a hash of agent, prompt version and
  input. Nothing leaves the machine and runs are repeatable. The recordings in this repository are **synthetic stand-ins**
  produced by the seeded oracle (see `agents/recordings/MANIFEST.json`), not live model output.
- `MODEL_MODE=gateway`: calls a model gateway. Set `MODEL_GATEWAY_URL`, `MODEL_GATEWAY_TOKEN` and the model ids
  (`MODEL_ID_FAST`, `MODEL_ID_STRONG`); ids are configuration only. Wrap the gateway client in `RecordingModelClient`
  (`agents/src/model-client/record.ts`) to capture a live recording that replay mode can reproduce.

The model never sets the route, SLA, redress, authority or the STP gate: those are deterministic code.

## Development authentication warning

`DEV_AUTH_ENABLED=true` mounts `POST /v1/auth/dev-token`, a role selector that hands out a signed token for any of the four
roles. **It is not production identity** and no real authentication is implemented in this slice (SSO is deferred). The server
refuses to start with it enabled when `NODE_ENV=production`. Approval authority is enforced server-side on every approve and
override; hiding a button in the UI is not a control.

## Layout

`packages/shared` (pure domain, no I/O) , `agents`, `db` (migration, seed, fixtures), `backend` (API, orchestrator, MCP servers,
mock bank APIs, evaluation), `frontend` (Next.js and IBM Carbon Workbench). The dependency direction is checked by ESLint and
`npm run check:graph`.
