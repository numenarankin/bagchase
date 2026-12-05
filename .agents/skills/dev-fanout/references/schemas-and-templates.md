# `.orch/` Interface Layer — Schemas & Templates

All inter-team coordination flows through `.orch/`. **Markdown** is used for human-readable specs and rulings; **strict JSON** with frozen status enums is used for every machine-checked handoff and queue state.

Validate all JSON files after every transition:
```bash
node .agents/skills/dev-fanout/scripts/validate-orch.mjs .orch
```

---

## 1. `.orch/progress.json` (Owned by Global Orchestrator)

Supports **rolling DAG dispatch** (`depends_on[]` + `max_concurrent_pods`) and **dynamic per-pod sizing** (`risk_tier` + optional disjoint `test_slices[]`):

```json
{
  "schema_version": 1,
  "plan_path": "docs/plans/architecture-and-build-plan.md",
  "contract_spine_sha": "a1b2c3d4",
  "max_concurrent_pods": 5,
  "central_wiring_files": [
    "src/app.ts",
    "src/routes/index.ts",
    "openapi.json",
    "src/sdk/"
  ],
  "pods": [
    {
      "pod_id": "trade-docs",
      "wave_hint": "wave-1",
      "depends_on": [],
      "risk_tier": "standard",
      "branch": "pod/trade-docs",
      "worktree_path": "../wt-trade-docs",
      "status": "ready_for_tests",
      "fix_round": 0,
      "allowed_code_paths": ["src/modules/trade/parties/", "src/modules/trade/documents/", "src/modules/trade/shared/"],
      "allowed_test_paths": ["test/trade/docs/"],
      "test_slices": [
        { "slice_id": "bills", "allowed_test_paths": ["test/trade/docs/bills/"] },
        { "slice_id": "invoices", "allowed_test_paths": ["test/trade/docs/invoices/"] }
      ],
      "merged_sha": null
    }
  ]
}
```

**Allowed pod `risk_tier` enum:** `"low" | "standard" | "critical"`
**Allowed pod `status` enum:**
`"pending" | "coding" | "ready_for_tests" | "testing" | "ready_for_eval" | "evaluating" | "changes_requested" | "approved_for_merge" | "merging" | "conflict_returned" | "merged" | "escalated"`

*(Note: `validate-orch.mjs` verifies that `depends_on[]` forms a valid acyclic DAG, no two concurrently runnable pods have overlapping `allowed_code_paths[]` or `allowed_test_paths[]`, and all `test_slices[]` within a pod are strictly disjoint subsets of `allowed_test_paths[]`.)*

---

## 2. `.orch/rulings.md` (Owned by Global Orchestrator, Append-Only)

```markdown
# Dev Fan-Out Rulings Ledger

Plan: `docs/plans/architecture-and-build-plan.md`
Contract Spine SHA: `a1b2c3d4`

- **[YYYY-MM-DD HH:MM] Pod `<pod-id>` — Ruling:** <exact decision made> — **Why:** <rationale grounded in plan/code> — **Cost if wrong:** <blast radius & reversibility>
```

---

## 3. `.orch/merge-queue.json` (Written by Orchestrator, Processed by Merge Queue Manager)

```json
{
  "schema_version": 1,
  "active_pod_id": "trade-docs",
  "queue": [
    {
      "pod_id": "trade-docs",
      "branch": "pod/trade-docs",
      "worktree_path": "../wt-trade-docs",
      "enqueued_at": "2026-12-02T16:00:00Z",
      "status": "queued"
    }
  ]
}
```

**Allowed queue item `status` enum:** `"queued" | "merging" | "merged" | "conflict_returned"`

---

## 4. `.orch/pods/<pod-id>/brief.md` (Zero-History Surgical Spec)

```markdown
# Pod Brief: `<pod-id>`

- **Risk Tier:** `low | standard | critical`
- **Depends On (Merged):** `[...]`
- **Branch / Worktree:** `pod/<pod-id>` (base SHA: `<base_sha>`)
- **Isolated Test DB:** `ledger_test_<pod_id>`
- **Master Plan Reference:** `<plan_path>` (§X.Y–§X.Z)

## Goal & Deliverables
- Exact modules, endpoints, invariants, and behaviors this pod owns.

## Territory & Strict File Boundaries
- **Coder allowed write paths (`allowed_code_paths`):** `[...]`
- **Test Writer allowed write paths (`allowed_test_paths` / `test_slices`):** `[...]`
- **Strictly off-limits:** `migrations/`, `src/db/`, `src/errors.ts`, `src/app.ts`, `src/routes/index.ts`, `openapi.json`
- **Central wiring handoff:** Export `register<Domain>Routes(app)`; Merge Queue Manager registers it in `src/app.ts`.

## Committed Contracts to Build Against (Read-Only)
- Exact committed DDL, DB helpers, error catalog, and upstream module types.

## Behavioral Oracles & Edge Cases (Mandatory)
- Exact oracle spec files and edge cases required.

## Verification Commands
- **Environment boot:** `./scripts/init.sh ledger_test_<pod_id>`
- **Typecheck + lint:** `pnpm typecheck && pnpm lint`
- **Pod tests:** `DATABASE_URL=... pnpm vitest run <allowed_test_paths>`
```

---

## 5. `.orch/pods/<pod-id>/coder-handoff.json` (Written by Coder)

```json
{
  "schema_version": 1,
  "pod_id": "trade-docs",
  "round": 1,
  "status": "ready_for_tests",
  "commit_sha": "e5f6a7b8",
  "files_changed": ["src/modules/trade/documents/postings.ts"],
  "exported_wiring_entrypoint": {
    "file": "src/modules/trade/documents/index.ts",
    "symbol": "registerTradeDocumentsRoutes",
    "instructions": "Register under /v1 prefix in src/app.ts"
  },
  "checks_run": [
    { "command": "pnpm typecheck", "exit_code": 0 },
    { "command": "pnpm lint", "exit_code": 0 }
  ],
  "notes_for_test_writer": ["Cover mixed-sign bills and $0-net invoices."],
  "ambiguities_flagged": []
}
```
**Allowed `status` enum:** `"ready_for_tests" | "blocked"`

---

## 6. `.orch/pods/<pod-id>/spec-review.json` (Written by Read-Only Spec Reviewer on `standard`/`critical` Pods)

```json
{
  "schema_version": 1,
  "pod_id": "trade-docs",
  "round": 1,
  "reviewed_sha": "e5f6a7b8",
  "status": "passed",
  "findings": []
}
```
**Allowed `status` enum:** `"passed" | "changes_requested"`

---

## 7. `.orch/pods/<pod-id>/test-handoff.json` *(or `test-handoff-<slice>.json`)* (Written by Test Writer)

```json
{
  "schema_version": 1,
  "pod_id": "trade-docs",
  "slice_id": null,
  "round": 1,
  "status": "ready_for_eval",
  "commit_sha": "9a8b7c6d",
  "test_files_changed": ["test/trade/docs/bills/bills.e2e-spec.ts"],
  "checks_run": [
    { "command": "pnpm vitest run test/trade/docs/", "exit_code": 0, "summary": "84 passed, 0 failed" }
  ],
  "requirements_covered": ["Bills Accrual + Cash posting & voiding"],
  "defects_found": []
}
```
**Allowed `status` enum:** `"ready_for_eval" | "changes_requested" | "blocked"`

---

## 8. `.orch/pods/<pod-id>/eval-result.json` *(or `eval-domain.json` + `eval-security.json` on `critical` Pods)*

```json
{
  "schema_version": 1,
  "pod_id": "trade-docs",
  "evaluator_role": "general",
  "round": 1,
  "status": "approved_for_merge",
  "target_role": null,
  "evaluated_sha": "9a8b7c6d",
  "boundary_check_passed": true,
  "checks_run": [
    { "command": "pnpm typecheck && pnpm lint", "exit_code": 0 },
    { "command": "pnpm vitest run test/trade/docs/", "exit_code": 0, "summary": "84 passed, 0 failed" }
  ],
  "spec_compliance": { "passed": true, "missing_requirements": [] },
  "code_and_test_quality": { "passed": true, "findings": [] }
}
```
**Allowed `evaluator_role` enum:** `"general" | "domain_math" | "security_concurrency"`
**Allowed `status` enum:** `"approved_for_merge" | "changes_requested" | "escalated"`
**Allowed `target_role` enum:** `null | "coder" | "test_writer"`

---

## 9. `.orch/pods/<pod-id>/conflict.json` (Written by Merge Queue Manager)

```json
{
  "schema_version": 1,
  "pod_id": "trade-docs",
  "main_sha": "11223344",
  "pod_sha": "9a8b7c6d",
  "conflict_type": "semantic_test_failure",
  "conflicting_files": [],
  "failing_command": "pnpm vitest run",
  "error_summary": "Exact failing assertion or merge conflict summary",
  "required_action": "Merge latest main into pod/trade-docs and resolve.",
  "target_role": "coder"
}
```
**Allowed `conflict_type` enum:** `"boundary_violation" | "git_merge" | "typecheck_failure" | "semantic_test_failure" | "schema_drift"`
**Allowed `target_role` enum:** `"coder" | "test_writer"`
