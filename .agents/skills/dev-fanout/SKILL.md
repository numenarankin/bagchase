---
name: dev-fanout
description: >-
  Orchestrates parallel multi-agent software development using isolated git worktrees,
  a sequential Contract Spine gate, dynamically sized rolling DAG scheduling, risk-tiered
  Feature Pods (Coder -> Test Writer [|| Spec Reviewer] -> 1-2 Adversarial Evaluators),
  a hybrid Markdown + strict JSON interface layer (.orch/), and a serialized Merge Queue
  Manager with conflict loopback. Use when executing a detailed implementation plan or
  large multi-module build/refactor with parallel subagent teams.
---

# Subagent Dev Fan-Out (Dynamic Multi-Pod Worktree Orchestration)

A deterministic, contract-first multi-agent development workflow built for large feature builds and multi-module refactors. Treats multi-agent coding like a **CI/CD pipeline**, dynamically sizing both **concurrent pods** and **per-pod agent counts** to maximize throughput without sacrificing quality.

---

## 1. Core Principles

1. **Sequential Contract Spine First (Expand-and-Contract):** Never fan out parallel coding pods while shared types, DB DDL, error catalogs, or core interfaces are still moving. Commit and verify Stage 0 contracts on `main` first so the compiler and database enforce the plan.
2. **One Worktree = One Disjoint Territory (Never 2 Writers on the Same Files):** Every Feature Pod runs in its own isolated git worktree (`workspace: "share"`) with explicit `allowed_code_paths[]` and `allowed_test_paths[]`. Two active pods never write to the same paths, and two writers never edit the same path inside a pod.
3. **Dynamic Sizing + Rolling DAG Dispatch:** Right-size pod granularity to eliminate stragglers, dispatch downstream pods the instant *their* specific `depends_on[]` pods merge (instead of waiting on rigid wave barriers), and cap active concurrency so the serialized Merge Queue and local test DBs never saturate.
4. **Separate Implementation, Test Authoring, and Adversarial Verification:** **Coder** writes only production code, **Test Writer(s)** write only tests (cannot alter prod code to pass), and read-only **Spec Reviewers / Adversarial Evaluators** independently verify live runtime behavior and spec compliance with zero shared conversation history.
5. **Hybrid Interface Layer (Markdown for Humans, Strict JSON for State):** Briefs and decision rulings live in Markdown (`.orch/pods/<id>/brief.md`, `.orch/rulings.md`); machine-checked handoffs, verdicts, and queue states live in strict JSON validated by `scripts/validate-orch.mjs` with explicit action enums.
6. **Central Wiring Owned by Merge Manager Only:** High-collision wiring files (`src/app.ts`, `src/routes/index.ts`, `openapi.json`, `package.json`) are off-limits to Feature Pods. Pods export clean module entrypoints; the Merge Queue Manager wires them in during serialized integration.
7. **"Rulings, Not Stalls" + Bounded Fix Loops:** Minor ambiguities are resolved by the Orchestrator and logged in `.orch/rulings.md` (`Ruling: <decision> — <why> — <cost if wrong>`). Fix loops cap at **3 rounds** (escalating model tier on round 3; escalating to Human/Orchestrator if round 3 fails).

---

## 2. Dynamic Sizing Rules (Pods & Per-Pod Agents)

### 2.1 Dynamic Pod Count & Rolling Concurrency Cap (`max_concurrent_pods`)
1. **Eliminate stragglers before dispatching:** If any planned pod exceeds **~2,500–4,000 prod LOC** or spans **>4 distinct sub-resources**, split it along natural DB/module seams into smaller disjoint pods so no single pod dominates the critical path.
2. **Preserve atomic cohesion:** Never split a tightly coupled state machine or shared algorithm (e.g., `reconcileEntry()` or a core ledger slice engine) across two concurrent Coders.
3. **Compute `max_concurrent_pods`:**
   - Default cap: **`min(5, ready_pods_count)`** (optimal throughput before Merge Queue pile-ups and local test-DB I/O contention).
   - Lower to **`2–3`** if the full-repo merge gate takes `> 2 min` or local DB/container memory is tight.
   - Use **Rolling DAG Dispatch**: every pod declares explicit `depends_on: string[]`. Whenever a pod merges onto `main` and frees a slot, immediately dispatch the highest-critical-path ready pod whose `depends_on[]` are all `"merged"`.

### 2.2 Dynamic Per-Pod Agent Sizing by Risk Tier (`risk_tier`)
Inside a pod worktree, always keep **1 Coder** (never 2 Coders on overlapping prod files), and dynamically scale **read-only specialists** and **disjoint Test Writers** by task risk and test volume:

| Pod `risk_tier` | When to Use | Agents / Pod | Execution Graph Inside Pod |
|---|---|---|---|
| **`low`** | Mechanical CRUD, simple helpers, `< 1,000` prod LOC, low concurrency/math risk | **3** | `1 Coder` → `1 Test Writer` → `1 Adversarial Evaluator` |
| **`standard`** | Multi-resource business logic, external APIs, moderate state machines | **4** *(or 5 w/ 2 disjoint Test Writers)* | `1 Coder` → (`1–2 Test Writer(s)` **\|\|** `1 Read-Only Spec Reviewer`) → `1 Adversarial Evaluator` |
| **`critical`** | Financial conservation math, multi-table concurrency/locking, consolidation, security-critical engines | **5** *(or 6 w/ 2 disjoint Test Writers)* | `1 Coder` → (`1–2 Test Writer(s)` **\|\|** `1 Read-Only Spec & Lock Reviewer`) → (`1 Domain/Math Evaluator` **\|\|** `1 Concurrency, Security & Test-Integrity Evaluator`) |

- **Parallel Test Writer Rule (Optional `2` Test Writers):** A pod may spawn **2 parallel Test Writers** ONLY when its test suite splits cleanly into **disjoint `test_slices[]`** (non-overlapping subdirectories validated by `validate-orch.mjs`, e.g. `test/trade/bills/` vs. `test/trade/invoices/` on heavy oracle ports).
- **Zero-Contention Guarantee:** Spec Reviewers and Adversarial Evaluators are **100% read-only on repository code** (writing only their own `.orch/pods/<id>/*.json` report), so running them in parallel adds **zero file conflicts** and catches spec/lock bugs without adding wall-clock latency!

---

## 3. Team Topology

```text
                       ┌──────────────────────────────────────────┐
                       │  Global Orchestrator (main)              │
                       │  • Stage 0 Contract Spine                │
                       │  • Rolling DAG Scheduler (cap <= 5 pods) │
                       │  • Dynamic risk_tier & test_slices sizing│
                       │  • .orch/progress.json & rulings.md      │
                       └──────────┬────────────────────┬──────────┘
                                  │ rolling dispatch   │ enqueues approved pods
              ┌───────────────────┴──────────────┐     ▼
              ▼                                  ▼    ┌─────────────────────────────────┐
  ┌──────────────────────────────────┐  ┌──────────┐  │  Merge Queue Manager (serial)   │
  │ Feature Pod (isolated worktree)  │  │ Next Pod │  │  • 1 pod at a time onto main    │
  │ 1. Coder (allowed_code_paths)    │  │ (share)  │  │  • check-boundaries.sh          │
  │ 2. Test Writer(s) || Spec Review │  └──────────┘  │  • git merge main (never rebase)│
  │ 3. 1-2 Adversarial Evaluator(s)  │                │  • wires central app/index files│
  └───────────────┬──────────────────┘                │  • full-repo test & drift gate  │
                  │                                   └────────────────┬────────────────┘
                  └──────────── conflict.json loopback (if red) ───────┘
```

---

## 4. Shared Disk Interface Layer (`.orch/`)

Add `.orch/` to `.gitignore` so orchestration state never pollutes commits, while summarizing final decisions into `docs/build/` when the milestone ships.

```text
.orch/
  progress.json                 # Master DAG (depends_on, risk_tier, max_concurrent_pods, states, SHAs)
  rulings.md                    # Append-only decision audit trail
  merge-queue.json              # Serialized FIFO queue of approved pods
  pods/
    <pod-id>/
      brief.md                  # Zero-history surgical spec + allowed paths + risk_tier + test cmd
      coder-handoff.json        # Coder output + changed files + typecheck/lint evidence
      spec-review.json          # Optional (standard/critical): Read-Only Spec Reviewer output
      test-handoff.json         # Test Writer output (or test-handoff-<slice>.json when sharded)
      eval-result.json          # Adversarial Evaluator verdict (or eval-domain.json + eval-security.json)
      conflict.json             # Merge Manager loopback ticket (on merge/semantic failure)
```

Read [references/schemas-and-templates.md](./references/schemas-and-templates.md) for exact JSON schemas and Markdown templates. Validate artifacts between every stage with:
```bash
node .agents/skills/dev-fanout/scripts/validate-orch.mjs .orch
```

---

## 5. End-to-End Execution Pipeline

### Stage 0 — Contract Spine & Environment Boot (Sequential on `main`)
Do **not** launch Feature Pods until all four prerequisites are committed and green on `main`:
1. **Cold-start script:** Ensure a deterministic one-command environment check/boot exists (`scripts/init.sh` or `pnpm verify:env`) supporting isolated per-pod test DBs (e.g., `ledger_test_<pod_id>`).
2. **Locked contracts:** Shared types, DB migrations/DDL, error codes, base clients/DB wrappers, and shared module interfaces are implemented, compiled, and tested on `main`. *(Read-only `research` subagents may run in parallel during Stage 0 to extract oracle requirements.)*
3. **Central wiring registry defined:** Explicitly list shared files owned exclusively by the Merge Queue Manager (`src/app.ts`, `src/routes/index.ts`, `openapi.json`, `src/sdk/`).
4. **Initialize `.orch/`:** Build the Dependency DAG in `.orch/progress.json` with balanced pods, `depends_on[]`, `risk_tier`, optional disjoint `test_slices[]`, and `max_concurrent_pods`. Validate with `validate-orch.mjs`.

### Stage 1 — Rolling DAG Dispatch
1. Select all `"pending"` pods whose `depends_on[]` are 100% `"merged"`, up to `max_concurrent_pods` active pods (prioritizing pods on the longest critical path first).
2. Write self-contained `.orch/pods/<pod-id>/brief.md` for each newly ready pod.
3. Launch all newly ready **Coder** subagents (`workspace: "share"`) in parallel in one turn, then stop calling tools and wait for reactive wakeups.

### Stage 2 — Inside Each Pod (Dynamic Risk-Tiered Pipeline)
1. **Coder finishes → writes `coder-handoff.json` (`status: "ready_for_tests"`):**
   - Orchestrator validates `coder-handoff.json` and runs `check-boundaries.sh <pod-id> main .orch code`.
   - **If `risk_tier == "low"`:** Launch `1 Test Writer` (fresh zero-history context).
   - **If `risk_tier` is `"standard"` or `"critical"`:** Launch **in parallel**:
     - `1` (or `2` disjoint-slice) **Test Writer(s)** in the pod worktree (`allowed_test_paths[]` only).
     - `1` read-only **Spec & Lock-Order Reviewer** auditing Coder's diff against `brief.md` → writes `spec-review.json`.
   - *(Early-abort optimization: if `spec-review.json` flags a Critical architectural bug before tests finish, or if `test-handoff.json` reports `"changes_requested"`, route straight back to Coder immediately!)*
2. **Test Writer(s) + Spec Reviewer finish cleanly (`ready_for_eval`):**
   - **If `risk_tier` is `"low"` or `"standard"`:** Launch `1` read-only **Adversarial Evaluator** → writes `eval-result.json`.
   - **If `risk_tier == "critical"`:** Launch **2 parallel read-only Adversarial Evaluators**:
     - **Domain/Math Evaluator** → writes `eval-domain.json` (verifies math/conservation/spec + live test run).
     - **Concurrency, Security & Test-Integrity Evaluator** → writes `eval-security.json` (verifies lock ranks, SQL plans, tenant isolation, and non-tautological assertions).
   - Both must return `"approved_for_merge"` before enqueueing the pod into `.orch/merge-queue.json`.

#### Bounded Fix-Loop & Model Escalation Policy
- **Round 1–2:** Match model tier to `risk_tier` (`flash` for `low`; `inherit` for `standard`/`critical`).
- **Round 3:** Auto-escalate the failing role to `pro` and include an Orchestrator ruling clarifying any spec ambiguity.
- **After Round 3 fails:** Set pod status to `"escalated"` in `.orch/progress.json` and pause that pod for human review.

### Stage 3 — Serialized Merge Queue & Immediate Rolling Backfill
Run **one** Merge Queue Manager processing `.orch/merge-queue.json` strictly FIFO:
1. Verify all required evaluator files have `"status": "approved_for_merge"` and run `validate-orch.mjs` + `check-boundaries.sh`.
2. In the pod worktree/branch, integrate latest `main` via **`git merge --no-edit main`** (never `git rebase` on agent branches).
3. On non-trivial git conflicts: `git merge --abort`, write `conflict.json` (`conflict_type: "git_merge"`), set `"conflict_returned"`, route back to pod.
4. Wire central registration files (`src/app.ts`, regenerate `openapi.json` / SDK) and run the **full-repo integration gate**.
5. **If green:** Merge onto `main`, update `.orch/progress.json` (`status: "merged"`, `merged_sha`), clean up pod worktree, reconcile any new `.orch/rulings.md` affecting downstream briefs, and **immediately dispatch newly unblocked downstream pods** (rolling backfill up to `max_concurrent_pods`!).
6. **If red:** Revert integration attempt, write `conflict.json` (`semantic_test_failure` / `typecheck_failure`), and return to the pod.

---

## 6. Rulings, Not Stalls — Hard Human Stop Triggers

Log minor Orchestrator decisions to `.orch/rulings.md`:
```markdown
- **[YYYY-MM-DD HH:MM] Pod `<pod-id>` — Ruling:** <decision> — **Why:** <rationale> — **Cost if wrong:** <blast radius>
```

**Hard stop triggers (MUST pause and ask the user):**
1. **Destructive or irreversible action** (dropping data, force-pushing, resetting committed history).
2. **Security / auth / secret-handling ambiguity** not settled by the master plan.
3. **Breaking a locked Stage 0 Contract Spine** in a way that invalidates active pods.
4. **Exhausted fix budget (>3 rounds)** or a plan defect where every path forward is a blind guess.

---

## 7. Reference Files & Deterministic Guardrails

- [references/schemas-and-templates.md](./references/schemas-and-templates.md) — Exact JSON schemas & Markdown templates for `.orch/` (incl. `risk_tier`, `depends_on`, `test_slices`, `spec-review.json`, and dual evaluator outputs).
- [references/role-prompts.md](./references/role-prompts.md) — Zero-history prompt blueprints for Coder, Test Writer, Spec Reviewer, Adversarial Evaluators, and Merge Queue Manager.
- [scripts/check-boundaries.sh](./scripts/check-boundaries.sh) — Enforces `allowed_code_paths[]` / `allowed_test_paths[]` via `git diff --name-only`.
- [scripts/validate-orch.mjs](./scripts/validate-orch.mjs) — Zero-dependency validator for all `.orch/*.json` manifests, DAG dependencies, non-overlapping paths, and handoffs.
