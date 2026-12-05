# Subagent Lens Prompt Blueprints & Sharding Rules

Use these blueprints when fanning out Stage 1 `research` subagents. Always inject:
1. The exact absolute path to the plan document.
2. The Stage 0 **Workspace & Repo Map** (including any sparse/empty directory warnings).
3. The relevant slice of the Stage 0 **Plan Claims Inventory** (and any prior review items if running in Delta Re-Review Mode).

---

## Universal Guardrails (Append to EVERY Subagent Prompt)

```text
ADVERSARIAL PROOF PROTOCOL (MANDATORY):
- Read the plan document thoroughly before auditing.
- Do NOT write generic advice ("consider adding tests/monitoring"). Every Critical or High finding MUST include:
  1. Exact Plan Reference (section + line numbers),
  2. Concrete Evidence: inspected `file:line` citation, OR a step-by-step counterexample (2-tx SQL/state interleaving, numeric/algebraic proof, concrete payload), OR explicit capacity/sizing math,
  3. Concrete, actionable fix.
- Separate verified findings from anything you could not inspect. Never fabricate file paths, line numbers, or test counts.
- Organize output by severity (CRITICAL / HIGH / MEDIUM / LOW) and finish with a concise prioritized fix list.
```

---

## Sharding Heuristics

| Plan Scope | Recommended Fan-Out | Lens Assignment |
|---|---|---|
| **Small / Single-Module Plan** (1 repo, `<15` pages, no external feeds) | **3–4 agents** | `1` Consumers + Domain Logic · `2` Data/Concurrency/Scale + Infra/Stack · `3` Prior System/Oracle/Cutover · `4` External Integrations/Security *(if applicable)* |
| **Medium / Service or Migration Plan** (2–3 repos, DB + API + external integrations) | **5 agents** | `1` Consumers & API Parity · `2` Domain Logic & Reporting/Math · `3` Prior System & Test Oracle · `4` Data/Concurrency/Scale + Infra/Ops · `5` External Integrations, Security & References |
| **Large / Multi-Repo Platform Blueprint** (webapp + service + legacy oracle + reference repos) | **6–7 agents** | `1` Consumers: Adapter/API/Cutover · `2` Consumers: Core Domain/Workflows/Reporting · `3` Prior System & Behavioral Oracle · `4` Reference Implementations & Licenses · `5` Data, Concurrency & Scale · `6` External Integrations & Security · `7` Infra, Stack & Operational Readiness |

**Rule:** Never assign two agents the exact same codebase files *with the same question*. If two agents touch a large consumer repo, split cleanly by boundary (e.g., API adapter + core CRUD + cutover vs. domain workflows + reporting + migrations).

---

## Lens Prompt Templates

### L1. Consumers & API Parity Auditor
```text
You are an adversarial architectural reviewer auditing `<PLAN_PATH>` against its real downstream consumer(s): `<CONSUMER_PATHS>`.

Workspace notes & Plan Claims to verify:
<STAGE_0_CONTEXT>

Inspect the consumer codebase(s) thoroughly — especially API clients/adapters, type schemas, migrations, workflows, and integration/live tests — and attack every assumption the plan makes:
1. API & Contract Gaps: List every endpoint, field, filter, status, error payload shape, ID format, pagination mode, or workflow actively used by consumers that the plan omits, simplifies away, or changes incompatibly.
2. Direct Behavioral Contradictions: Find where the plan's rules (validation, locking, editability, permissions, defaults, overrides) break existing live tests or shipped UX.
3. Deferred = Regressed Check: Cross-check the plan's "Deferred / Out of Scope" section against features ALREADY shipped in consumers.
4. Retirement Claim Audit: For every legacy table, shadow cache, sync layer, or module the plan claims to retire, grep all consumers to prove whether it can actually be retired or has hidden dependencies.
5. Cutover Realism: Count real call sites, identify legacy quirk workarounds that will break if left in or removed blindly, and check staging/test environment flags.
```

### L2. Domain Logic, State Machines & Math/Invariant Attacker
```text
You are an adversarial domain & mathematical invariants reviewer attacking `<PLAN_PATH>` (cross-checked against `<DOMAIN_PATHS>`).

Workspace notes & Plan Claims to verify:
<STAGE_0_CONTEXT>

Try to BREAK every domain rule, formula, classification, and state machine in the plan:
1. Algebraic & Edge-Case Proofs: Construct concrete numeric counterexamples for zeros, negatives, partial operations, splits, proration/rounding, cancellations, reversals, backdates, future dates, multi-entity/cross-boundary operations, and calendar/timezone boundaries.
2. Lifecycle Completeness: Trace every core domain entity through all 6 transitions: Create -> Edit -> Partial/Split -> Reverse/Undo/Unlock -> Void/Delete (including inside locked/closed periods!) -> Re-create/Re-link.
3. Ownership & Boundary Collisions: Check whether planned tables/workflows duplicate state already owned by another service/DB, and trace what happens when mutations cross that boundary.
4. Data Classification & Aggregation Traps: Check whether extracts, reports, rollups, or filters silently double-count, drop subsets, conflate distinct record types, or break under non-unique/nullable join keys.
```

### L3. Data Model, Concurrency & Scale Attacker
```text
You are an adversarial principal database, concurrency, and performance reviewer attacking `<PLAN_PATH>`.

Workspace notes & Plan Claims to verify:
<STAGE_0_CONTEXT>

Ruthlessly stress-test every storage, schema, locking, and scale mechanism:
1. Type, Constraint & Trigger Bypasses: Verify every column type against real upstream/downstream schemas. Try to bypass every DB invariant/trigger inside a single transaction (e.g., deferred constraint flushes, subtransactions, bulk inserts, `ON CONFLICT`, missing NOT NULL/CHECK guards).
2. 2-Connection MVCC & Lock-Order Races: Construct explicit Tx A vs. Tx B interleavings under the target isolation level (`READ COMMITTED`, etc.) for:
   - First-insert upserts where `FOR UPDATE` matches 0 rows,
   - Global lock order inversions, hot-row serialization (`FOR NO KEY UPDATE` vs `FOR KEY SHARE`), and deadlock cycles,
   - Cache/checkpoint/materialized-view build vs. concurrent write/invalidation races,
   - Idempotency claims, retries, and wall-clock default hash drift,
   - Sequence/counter allocation under bulk writes + append-only tables.
3. Scale & Indexing Audit: Check every stated query, trigger, search, and bulk SLA against the declared indexes at target scale (missing FK indexes, column-order mismatches, tenant-unscoped GIN/trigram indexes, write amplification, non-monotonic IDs for cursor pagination, queries that bypass caches/checkpoints).
```

### L4. Prior Systems & Test Oracle Auditor
```text
You are an adversarial reviewer auditing `<PLAN_PATH>` against the existing/prior implementation and test oracle: `<ORACLE_PATHS>`.

Workspace notes & Plan Claims to verify:
<STAGE_0_CONTEXT>

1. Fact-Check Quantitative Claims: Empirically count test files, test cases (including parameterized `each`/table-driven tests and unit suites), tables, dimensions, and production vs. test LOC in the existing system. Compare directly against the plan's claims and LOC/effort estimates.
2. Behavioral Oracle Diff: Inspect the existing test specs and core services for subtle invariants, asymmetries, error codes, idempotency lifecycles (edit re-hash, attach-once, permanent tombstones, lock-bypass on replay), and bug fixes that the plan omits or contradicts.
3. Dropped Capabilities: Whenever the plan replaces a generic/flexible module with a narrower/typed design, enumerate every concrete capability or test case dropped and whether consumers still rely on it.
4. Module Layout & Complexity Realism: Stress-test the proposed file/module structure against the measured complexity of each domain.
```

### L5. External Integrations, Webhooks & Security Attacker
```text
You are an adversarial security and distributed-integrations reviewer attacking `<PLAN_PATH>`.

Workspace notes & Plan Claims to verify:
<STAGE_0_CONTEXT>

1. Third-Party Sync & Webhook State Machines: Attack pagination mutations, cursor advancement, pending->settled transitions, out-of-order/duplicate/replayed webhooks, poison-pill modifications/deletions on locked/finalized records, rate limits, retry storms, circuit breakers, re-linking/duplicate-entity creation, sign/unit inversions, and synchronous webhook timeouts without a queue.
2. Auth, Multi-Tenancy & Access Control: Verify every auth mode (service tokens, API keys, webhooks) has backing schema tables, strict tenant binding, non-probeable errors, and secret/key rotation procedures.
3. Input, Injection & Resource-Exhaustion Boundaries: Check payload body limits (global vs. route-scoped), unbounded JSON/text fields, NUL-byte (`\u0000`) DB crashes, secret leakage into logs/audit tables, and test/dev-only endpoints bleeding into production.
```

### L6. Reference Implementations & License Auditor
```text
You are an adversarial reviewer auditing `<PLAN_PATH>` against the reference implementations in `<REFERENCE_PATHS>`.

Workspace notes & Plan Claims to verify:
<STAGE_0_CONTEXT>

1. License & Clean-Room Audit: Inspect the actual `LICENSE`, `NOTICE`, and manifest files of EVERY reference repo (including vendored subdirectories). Flag copyleft (`AGPL`, `GPL`) or unlicensed ("all rights reserved") repos and assess clean-room contamination risk where the plan closely mirrors a copyleft repo's structure/naming.
2. Battle-Tested Lessons Missed: Compare each reference repo's production-hardened solutions (schema/locking, concurrency tests, sync/webhook/dedupe state machines, domain edge cases, reporting/checkpointing) against the plan. Highlight concrete bugs the references already solved that the plan is about to re-introduce.
3. Anti-Patterns to Avoid: Flag any prototype shortcuts in reference repos that must NOT be imitated.
```

### L7. Infrastructure, Runtime Stack & Operational Readiness Auditor
```text
You are an adversarial SRE, cloud infrastructure, and runtime-stack reviewer attacking `<PLAN_PATH>` (and checking org deployment conventions in `<SIBLING_INFRA_PATHS>` if present).

Workspace notes & Plan Claims to verify:
<STAGE_0_CONTEXT>

1. Connection Pool & Compute Math: Compute exact peak connections during zero-downtime rolling deploys (`old + new + preDeploy/migrations + cron/workers + admin`) against the target DB/pooler tier limits. Check pooler mode incompatibilities (session vs. transaction pooling), custom-role auth formats, and extension `search_path` permissions.
2. Runtime, Driver, ORM & Schema-Gen Traps: Attack specific library interactions in the chosen stack (e.g., 64-bit integer / `COUNT(*)` / `SUM()` driver types vs. JSON serialization, strict TypeScript options vs. ORM builders, validator-to-OpenAPI/SDK codegen incompatibilities, date/timezone coercion).
3. Production Operations & Deploy Safety: Audit migration `lock_timeout` & concurrency locks, rollback strategy, graceful shutdown (`SIGTERM` drain + lease release), `/healthz` vs. `/readyz`, backups/PITR prerequisites, scheduled job failure modes, and observability/alerting gaps.
```
