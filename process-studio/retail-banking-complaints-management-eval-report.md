# Semantic eval report — retail-banking-complaints-management.md

> System 2 (semantic, LLM-as-judge). **Report-only** — these findings do not block delivery or trigger repair.

- **Overall score:** 100% (PASS 2 / FAIL 0 / ERROR 0 / SKIP 1)
- **Judge model:** `litellm:claude-opus-4-8`
- **Artefact hash:** `2f060e3e7d934c23`
- **Run at:** 2026-11-28T10:56:29.185409+00:00 (12211 ms)

## Results

| Rule | Category | State | Score | Threshold | Reason |
|------|----------|-------|-------|-----------|--------|
| no-hallucination | accuracy | SKIP | — | ≥ 0.20 | no source context available |
| blueprint-consistency | accuracy | PASS | 0.90 | ≥ 0.70 | The blueprint shows exceptionally strong internal consistency across all six phases. The ATS1–ATS14 step register, AGN1–AGN4 agents, DPS1–DPS8 data products, and TOL1–TOL6 tools are referenced coherently throughout. Autonomy zones are co... |
| domain-plausibility | accuracy | PASS | 0.90 | ≥ 0.70 | The blueprint is highly coherent and domain-realistic for UK retail banking complaints. Process steps, roles, and autonomy/HITL choices are plausible: the deterministic-vs-LLM split is sensible (interpretation/judgement steps as AI, arit... |

_1 rule(s) skipped — no source/process context was available to ground the check._
