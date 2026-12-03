# Clearview Complaints Swarm (vertical slice)

A synthetic-data vertical slice of a bank complaints pipeline: four agents (Triage, Evidence, Policy, Draft) sequenced by an
orchestrator, a deterministic gate that decides straight-through processing (STP) or human review (HITL), a hash-chained audit
log, and a Monitoring Workbench. **All data is synthetic.** Design inputs are in `context-studio/` and `process-studio/`; the
build follows `specs/001-complaints-swarm-slice/` (`spec.md`, `plan.md`, `tasks.md`, `quickstart.md`).

## Prerequisites

- Node.js 26 or newer and npm 11 or newer (native `Temporal` is used for Europe/London business-day maths).
- For the full stack: Podman (v5 or newer; on Windows/macOS run `podman machine init` and `podman machine start` first) with
  `podman compose` (needs `podman-compose` or `docker-compose` installed as the compose provider), and an authenticated login to
  `registry.redhat.io` (`podman login registry.redhat.io`). The base images are Red Hat UBI 9 minimal; the exact Node 26 tag is still unconfirmed
  (see `specs/001-complaints-swarm-slice/research.md`), so override it with `--build-arg NODE_IMAGE=...` if needed.
- A reachable model gateway: the backend calls the live models (`MODEL_GATEWAY_URL`, `MODEL_GATEWAY_TOKEN`, `MODEL_ID_STRONG`) and refuses to start without them. Tests and `npm run eval` need no gateway: they use a built-in synthetic oracle.

## One-command start

```powershell
Copy-Item .env.example .env     # .env is git-ignored; never commit it
# set strong random values for every empty secret in .env, for example:
# node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
podman compose up --build
```

PostgreSQL starts, the migration is applied, the seed job inserts the 300-case suite, then the backend (`127.0.0.1:4000`) and the
Workbench (`127.0.0.1:3000`) come up. Every published port is bound to `127.0.0.1` only. Reset with `podman compose down -v`.
The compose file keeps the standard name `docker-compose.yml`; Podman reads it as is.

### Podman troubleshooting (Windows)

| Symptom | Cause and fix |
|---|---|
| `podman` is not recognised | The installer puts it in `%LOCALAPPDATA%\Programs\Podman`. Add that folder to `PATH` and open a new terminal, or call it by full path. |
| `Cannot connect to Podman` or `podman compose` hangs | The VM is stopped. Run `podman machine list`, then `podman machine start`. First time only: `podman machine init`. |
| `podman compose` prints "Executing external compose provider" | Expected: Podman hands off to `docker-compose` or `podman-compose`. Silence it with `$env:PODMAN_COMPOSE_WARNING_LOGS = "false"`. |
| `required variable ... is missing a value: set ... in .env` | `.env` does not exist yet. Run `Copy-Item .env.example .env` and fill every empty secret (see Quick start above). |
| `unauthorized` or `not logged into registry.redhat.io` on pull or build | Run `podman login registry.redhat.io` with your Red Hat account (a free developer account works). Check with `podman login --get-login registry.redhat.io`. |
| Containers are killed (exit 137) or Postgres restarts | The default VM has 2 GiB of memory, but the per-service limits in `docker-compose.yml` add up to about 3.5 GiB. Run `podman machine stop`, `podman machine set --memory 6144 --cpus 4`, then `podman machine start`. |
| `manifest unknown` for `ubi9/nodejs-26-minimal` | The Node 26 tag is unconfirmed. Find an available tag with `podman search registry.redhat.io/ubi9/nodejs --list-tags`, then build with `--build-arg NODE_IMAGE=registry.redhat.io/ubi9/nodejs-<N>-minimal:<tag>` (the project needs Node 26 or newer). |
| Port `127.0.0.1:5432` or `3000` already in use | Find the owner with `Get-NetTCPConnection -LocalPort 5432` and stop it. Do not rebind to `0.0.0.0`; that violates the security policy. |
| Stale state after a failed run | `podman compose down -v` removes containers and the `pgdata` volume; the next `up` reseeds identically. |


## Commands

| Command | What it does |
|---|---|
| `npm ci` | install all workspaces |
| `npm run lint` | ESLint (also enforces the workspace import boundaries) |
| `npm run typecheck` | `tsc --noEmit` for the root and every workspace |
| `npm test` | unit and contract tests |
| `npm run test:integration` | integration and security tests (in-process Postgres through PGlite, no container needed) |
| `npm run eval` | the 300-case evaluation with the synthetic oracle (no network); writes `backend/tests/evaluation/report.md` |
| `npm run live:eval` | the live evaluation against the model gateway (needs the gateway variables in `.env`) |
| `npm run seed` / `npm run seed:all` | seed gold and hard-stop cases / the full 300 cases (needs `MIGRATION_DATABASE_URL` and the role passwords) |
| `npm run check:graph` | fail on a workspace dependency cycle (run after touching any `package.json`) |
| `npx vitest run <file> --project unit` | one test file; projects are `unit`, `contract`, `integration`, `evaluation` |

Domain code in `packages/shared/src/domain/` must keep 100% line coverage (`npx vitest run --coverage --project unit`).

## Model access

- **Runtime**: the backend always calls an OpenAI-style gateway (`<MODEL_GATEWAY_URL>/chat/completions`, temperature 0, JSON
  object output). Set `MODEL_GATEWAY_URL` (the base, for example `.../v1/chat-models`), `MODEL_GATEWAY_TOKEN` and the model ids
  (`MODEL_ID_FAST`, `MODEL_ID_STRONG`); ids are configuration only and must exist in the gateway's `GET <base>/models` list.
  `PROMPT_SET` selects the Triage and Policy prompts (`v2` baseline, `v3` refined).
- **Tests and `npm run eval`**: the pipeline runs against `OracleModelClient` (`backend/src/evaluation/oracle.ts`), a seeded,
  deterministic stand-in that answers from each case's plan. It is test-only and never wired at runtime. It proves the pipeline
  and the deterministic rules, not live model quality.
- Controls before any model call: PII masking and a prompt-injection scan on complaint text. See `docs/model-card.md`.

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
