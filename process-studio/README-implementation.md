# README — Implementation Payload (Clearview Complaints 4-Agent Swarm)

## What this is

Implementation source material for the Clearview Retail Bank plc complaints swarm, generated for the Enterprise App Kit. It covers a **Vertical Slice** build: four agents (Triage → Evidence → Policy → Draft) with a deterministic orchestrator, mock bank APIs, a real PostgreSQL 15 database, four real MCP endpoints, and a Next.js 15 Carbon Design System Monitoring Workbench.

Route A applies: there is no EAEF Layer 2 blueprint for this build. The payload was derived from the Clearview knowledge base, the Procedure Eater process analysis and the requester's parameters. Agent I/O, MCP I/O, the HITL surface and the case state model are therefore `[synthesized]` and should be confirmed by stakeholders. If a blueprint is later generated, rerun the generator and compare.

## Files

| File | Role |
|---|---|
| `repos.yaml` | Repository topology contract: one greenfield monorepo |
| `implementation-brief.md` | Objective, users, acceptance intent, reliability gates, stack with provenance, risks |
| `scope-decisions.md` | Tier, in and out of scope, repository folders, closed conflicts, three clarification markers with defaults |
| `integration-decisions.md` | Mode per system and tool, mock behaviour, seed expectations |
| `agent-register.md` | AGT-01 to AGT-04 and ORC-01 with I/O contracts and time budgets |
| `mcp-tool-register.md` | MCP-T01 to MCP-T04 contracts |
| `business-rules.md` | BR-01 to BR-12: SLA, clocks, redress, STP gate, authority, vulnerability, letter checks |
| `data-contracts.md` | Enums, entities, state model, fixtures, UI data contracts |

## Packaging and ownership

- Process Studio packages these files under `ent-app-kit/payload/` and **injects** the source blueprint snapshot (`payload/blueprint/blueprint.md` and `payload/blueprint/blueprint-metadata.json`). Because no blueprint exists for this run, check what the packager injects before relying on it. Nothing in this payload depends on it.
- This skill did not generate the App Kit zip. It also did not generate Spec Kit, OpenSpec, BMAD or native method artifacts.
- The files are complementary source material. They record decisions, contracts, rules and defaults. They are not blueprint rewrites.
- Dedicated downstream workflows may create synthesis and navigation artifacts from the payload and the blueprint.

## What the downstream method and coding agent own

- Method-native planning artifacts: feature specs, proposals, stories, tasks, slices.
- Internal file layout inside the folders named in scope decisions, module boundaries, API paths, prompt text and orchestration code.
- Model prompts and recorded-response fixtures.
- Test design beyond the gates and boundary tests named here.

## Items to settle before or early in the build

1. Model identifiers: `claude-opus-4-8` and `claude-advantage-assist` were not found in the ICA gateway model list; `gemini-3.7-flash` (fast) and `claude-sonnet-5-5` (strong) are configured instead (user-decided, see `docs/model-card.md`). A live chat call is still to be confirmed.
2. Confirm marker NC-3: not-upheld outcomes route to HITL (stricter than the stated STP rule).
3. Confirm NC-1 (legal threat requires Internal Ombudsman) and NC-2 (vulnerable cases floor at Team Lead).
4. Obtain real SRC and Final Response templates and the banned-phrase list when available; synthetic versions are used until then.
5. Obtain the Verint access method and bank authentication standards; mocks use placeholders.

## Suggested first demonstrable slice (source note, not a task list)

Seeded complaint through Triage, Evidence and Policy with recorded model responses, ending in a gate decision and a verified audit chain; the three gold-standard precedents pass; then Draft, STP dispatch, the HITL queue and the Workbench.

## Coding-agent note

The payload is agent-neutral. Any supported coding agent (Claude Code, Codex CLI, IBM Bob) and either SDD method (Spec Kit, OpenSpec) consume the same files.
