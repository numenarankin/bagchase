---
name: adversarial-plan-review
description: >-
  Runs a rigorous, evidence-backed adversarial review of any technical architecture,
  migration, or build plan by extracting its claims, fanning out parallel research
  subagents across every dimension of the plan (consumers, domain invariants, data/concurrency/scale,
  prior systems/oracles, external integrations/security, reference implementations, and infra/cutover),
  firsthand-verifying critical findings, scoring the plan 0–100 against an anti-inflation rubric,
  and appending a structured grade report and pre-implementation gate checklist to the plan doc.
  Use when asked to adversarially review, red-team, stress-test, or grade a plan, RFC, or design doc,
  or to re-grade a revised plan against a previous review pass.
---

# Adversarial Plan Review

A repeatable, project-agnostic multi-agent red-team workflow for architecture plans, RFCs, build blueprints, and migration specs. Designed to catch **fatal schema/contract mismatches, concurrency races, broken domain math, consumer regressions, infra cliffs, and unrealistic cutovers** *before* implementation starts.

## Core Principles

1. **Evidence over opinion:** Every Critical or High finding must be backed by an inspected `file:line` citation, a concrete counterexample (e.g., 2-connection SQL race timeline, algebraic/numeric counterexample, state-transition trace), or explicit capacity math. Ban generic "consider adding X" filler.
2. **Cover 100% of the plan via disjoint parallel lenses:** Fan out read-only `research` subagents so every major claim, subsystem, integration, and phase has a dedicated attacker without bloating any single agent's context.
3. **Verify before scoring:** Never trust subagent claims blindly. Firsthand-verify top Critical findings and resolve inter-agent disagreements before calculating the 0–100 grade.
4. **Anti-inflation grading:** Separate *sound macro direction* from *execution readiness*. A plan with verified Critical DDL, concurrency, math, or integration blockers cannot score >= 70.
5. **Iterative convergence:** On re-reviews (`vN -> vN+1`), explicitly audit closure of every prior Critical/High item (`CLOSED` / `PARTIALLY CLOSED` / `STILL OPEN` / `REGRESSED`) and report the score delta.

---

## Execution Pipeline

```text
Stage 0 (Coordinator) : Read plan in full + map workspace/repos + extract Plan Claims Inventory
                           │  Embed Claims Inventory + Evidence Map into every Stage 1 prompt
                           ▼
Stage 1 (Fan-Out)     : Launch 4–7 parallel read-only `research` subagents on disjoint lenses
                           ▼
Stage 2 (Cross-Exam)  : Deduplicate, resolve conflicts, firsthand-verify Criticals, fill blind spots
                           ▼
Stage 3 (Score)       : Grade 0–100 across 6–8 weighted dimensions + band verdict (+ delta if re-review)
                           ▼
Stage 4 (Deliver)     : Append structured Grade Report & Pre-Implementation Gate Checklist to plan doc
```

---

## Stage 0 — Plan Ingestion, Workspace Preflight & Claims Inventory

Do this yourself **before** launching subagents:

1. **Read the entire plan document** (all chunks if truncated). If a previous adversarial review section exists at the bottom, extract every prior Critical/High ID so Stage 1 & Stage 2 run in **Delta Re-Review Mode**.
2. **Map the surrounding evidence landscape** with 1–2 quick directory/git checks:
   - Target repo, sibling consumer repos, legacy/prior implementations, reference implementations, existing audit docs, test suites, migrations, and infra configs.
   - Note anomalies immediately (e.g., empty nested subdirectories, sparse forks, sibling mirrors, uncommitted repos) so subagents don't waste turns or miss code.
3. **Build a compact Plan Claims Inventory** (10–25 bullets) listing:
   - **Quantitative claims:** LOC estimates, table/endpoint counts, test counts, latency/throughput SLAs, pool/memory budgets.
   - **Hard invariants:** DB constraints/triggers, lock ordering, caching/checkpointing, state machines, mathematical identities, idempotency/auth rules.
   - **Integration & retirement claims:** Every external consumer, ID/wire format, third-party API/webhook, and legacy table/service claimed to be replaced or retired.
   - **Explicit deferrals / non-goals:** Everything pushed to "post-Alpha / Phase 2 / Out of Scope" (prime targets for *Deferred = Already Shipped* regressions).
   - **Self-contradictions spotted on first read:** Any mismatch between summary, schema list, API contract, phases, and release gates.

---

## Stage 1 — Adaptive Parallel Subagent Fan-Out

Select **4–7 disjoint lenses** from the universal catalog below so **every section of the plan** is covered, and launch all `research` subagents **in parallel in one turn**.

Read [references/lens-prompts.md](./references/lens-prompts.md) for exact prompt blueprints, sharding heuristics, and mandatory subagent guardrails. Read [references/attack-checklists.md](./references/attack-checklists.md) to inject the highest-yield failure modes into each lens.

| Lens | Focus & Primary Attack Surface | When to Include / Shard |
|---|---|---|
| **L1. Consumers & API Parity** | Downstream callers, SDKs, UIs, call sites, wire formats, ID types, error payloads, cutover/migration realism, retirement claims | Always if existing consumers exist. **Shard into L1a (Adapter/API/Cutover) + L1b (Core Domain/Reporting)** when consumer codebase is large (`>50` files). |
| **L2. Domain Logic & Invariants** | Business rules, math/formulas, edge cases (zero/negative/partial/reversal/backdate/timezone), state machines, deferred-vs-shipped regressions | Always. Combine with L1b only on small plans. |
| **L3. Data, Concurrency & Scale** | DDL types/constraints, trigger bypasses, indexes at target scale, 2-connection MVCC races, lock ordering/deadlocks, caches/checkpoints, pagination order | Always for any stateful/DB-backed plan. |
| **L4. Prior Systems & Test Oracles** | Existing implementations, legacy quirks, test suites (exact counts & subtle invariants), LOC realism vs. replaced code, rollback safety | Always when replacing, migrating, or paralleling an existing system. |
| **L5. External Integrations & Security** | Third-party APIs/webhooks (retries, ordering, poison pills, replay, sign/unit flips), auth/authz, tenancy isolation, secrets/encryption, DoS/input bounds | Always when external providers, webhooks, or multi-tenant auth exist. |
| **L6. Reference Implementations** | Pattern comparison against reference repos/specs, missed real-world edge cases, **actual `LICENSE` file audit** & clean-room risk | Whenever reference repos, RFCs, or external benchmarks are cited or present. |
| **L7. Infra, Stack & Ops Readiness** | Cloud/DB pool math under rolling deploys, role/permission/extension traps, runtime/ORM/validator serialization quirks, deploy/migration safety, PITR, observability | Always. Combine with L3 on small single-service plans; keep separate on multi-service/cloud plans. |

**Mandatory fan-out rules:**
- Embed the Stage 0 **Workspace Map** and relevant **Plan Claims Inventory** items in every subagent prompt.
- Require every subagent to cite exact `file:line` paths, provide concrete counterexamples for logic/concurrency bugs, and flag any gaps it could *not* verify.
- After launching all subagents, end your turn and wait for reactive wakeup (never poll).

---

## Stage 2 — Coordinator Cross-Examination & Firsthand Verification

Once all subagents return, do **not** immediately write the report. Perform a focused synthesis and verification pass:

1. **Merge & deduplicate** findings across lenses; elevate issues independently caught by 2+ lenses.
2. **Resolve contradictions** between subagents (e.g., if one lens suggests removing a feature another lens proved a consumer calls, pick one coherent architectural fix).
3. **Firsthand-verify the highest-impact Critical findings** by reading the exact cited lines (`file:line`) in the workspace yourself — confirm type mismatches, live tests, migrations, and code contracts directly so zero false positives enter the report.
4. **Check for blind spots:** Re-scan the plan's table of contents and Claims Inventory. Did any section, table, phase, or release vector go unchallenged? If yes, inspect it directly or run one targeted follow-up lookup.
5. **Audit prior-pass closure (Delta Mode only):** If reviewing a revised plan (`vN+1`), check every Critical and High item from the previous review section and classify each as `CLOSED`, `PARTIALLY CLOSED`, `STILL OPEN`, or `REGRESSED`.

---

## Stage 3 — Calibrated 0–100 Scoring

Read [references/scoring-and-report-template.md](./references/scoring-and-report-template.md) for the full rubric, score bands, and exact report structure.

- Construct **6–8 weighted dimensions summing to 100** matched to the plan's scope.
- Enforce band integrity strictly:
  - **90–100:** Execution-ready; zero Critical blockers, only minor polish.
  - **80–89:** Conditionally ready; zero Critical blockers, minor High items fixable in-flight.
  - **70–79:** Solid core, targeted revision needed; at most 1–2 localized Criticals with no foundational rework.
  - **50–69:** Strong macro direction, **not execution-ready**; multiple verified Critical blockers that would cause rewrites, regressions, or data corruption if built as written.
  - **30–49:** Major redesign required; flawed boundaries or broken core mechanics.
  - **0–29:** Unviable as written.
- Always include a **"What the Plan Gets Right"** section so the next revision preserves genuine strengths while fixing blockers.

---

## Stage 4 — Append Report & Final Verification

1. **Append the Grade Report** cleanly below the plan document (unless the user asked for a separate file or inline response), separated by `---` and a dated/versioned heading (e.g., `## N. Adversarial Architecture Review & Grade Report (YYYY-MM-DD)`).
2. **Verify the edit** by reading back the boundary and headings of the updated file to confirm clean formatting and zero damage to the original plan text.
3. **Summarize concisely** in your final response: overall grade, band verdict, dimension scorecard, top 4–5 highest-impact blockers with clickable `file://` links, and a link to the appended report section.
