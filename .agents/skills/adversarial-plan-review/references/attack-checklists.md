# High-Yield Adversarial Attack Checklists

Use these universal bug classes during Stage 0 (claim extraction), Stage 1 (subagent prompts), and Stage 2 (coordinator cross-examination). They target the failure modes most frequently missed in polished-looking architecture docs.

---

## 1. Cross-Section Self-Contradictions (Internal Plan Consistency)
- [ ] **Table/schema inventory check:** Does every feature promised in prose (e.g., API keys, locks, jobs, audit, webhooks, migrations) actually have a table and columns in the Schema Overview?
- [ ] **Naming & type consistency:** Does the plan refer to the same column/enum/route by two different names or placements across sections (e.g., entry-level vs. line-level, `number` vs. `entry_number`)?
- [ ] **Constraint vs. feature clash:** Does a strict `CHECK` constraint (e.g., `amount > 0`, `XOR` non-zero, `NOT NULL`) make an explicitly promised feature (zero-value markers, negative adjustments, defaulted-vs-explicit flags, soft voids) impossible?
- [ ] **Lock mode consistency:** Do two sections specify conflicting lock strengths (`FOR UPDATE` vs. `FOR NO KEY UPDATE` vs. `FOR SHARE`) or claim "zero write-path locks" while invalidating/updating rows during writes?
- [ ] **Release gate vs. architecture clash:** Can the architecture actually meet the quantitative Evaluation Vectors / SLAs (e.g., 1M-row query SLA when the caching/checkpoint layer doesn't cover the hottest filtered queries)?

---

## 2. Consumer & Integration Reality Checks
- [ ] **ID & format reality check:** Verify *every* foreign/external ID type (`UUID` vs. `TEXT`/slug vs. `BIGINT`), prefix convention (`p:<id>` vs. `preset:<id>`), and enum string against actual consumer migrations and schemas.
- [ ] **Deferred = already shipped:** Check every item in "Deferred / Out of Scope / Post-Alpha" against consumer code. Does deferring it silently regress a shipped feature?
- [ ] **Retirement claim audit:** For every legacy table/cache/service claimed to be retired, verify whether it stores derived/enriched state, frozen snapshots, cross-tenant lookups, or UI metadata that the new service does NOT replace.
- [ ] **Soft warning vs. hard 4xx:** Does the plan hard-reject (`400`/`422`) conditions that consumers treat as confirmable user warnings or intentionally persist for downstream QA/close checks?
- [ ] **Legacy quirk cutover:** When fixing a known upstream quirk in the new service (e.g., date conventions, sign conventions, auth headers), grep consumers for *every* workaround written for the old quirk—missing one breaks tie-outs on cutover.
- [ ] **Error payload contracts:** Do consumer retry/idempotency/optimistic-lock helpers depend on specific fields in `409`/`422` error `details` (e.g., `state`, `version`, `current`, `existing_id`)?

---

## 3. Lifecycle Completeness Matrix (Check All 6 Transitions)
For every stateful resource, lock, settlement, link, or sync cursor in the plan, verify:
1. **Create:** Initial validation, idempotency claim, first-insert concurrency race.
2. **Edit:** Partial edits, stable child-line IDs across reorders/splits, cascade to dependent records, idempotency re-hash on edit.
3. **Partial / Multi-Target:** 1-to-N, N-to-1, partial allocations, cumulative rounding drift across sequential partial steps, multi-owner reference-counted locks.
4. **Reverse / Undo / Unlock:** Reversing after an account/party was deactivated or validation rules tightened; unlocking when one of N referencing records is voided; undoing an undo.
5. **Void / Delete in Locked/Closed State:** What happens when a stale/bad record from a locked or closed historical period must be voided? Does reversing on original date vs. open date break historical point-in-time queries or audits?
6. **Re-Create / Re-Link / Replay:** Replaying an `external_id` after period lock or after void/delete (tombstone semantics); re-linking an external integration after unlink (new provider IDs vs. duplicate local records).

---

## 4. Database, Concurrency & Scale Traps
- [ ] **Deferred trigger bypass:** Can `SET CONSTRAINTS ALL IMMEDIATE` (or a second insert in the same transaction) pass a deferred trigger early and then mutate/append violating rows before `COMMIT`?
- [ ] **First-insert lock gap:** `SELECT ... FOR UPDATE` on a key that does not exist yet locks **zero rows**. Does concurrent first creation crash with `23505` or silently double-write via `ON CONFLICT DO UPDATE`?
- [ ] **Hot-row lock contention:** Does taking `FOR NO KEY UPDATE` or `FOR UPDATE` on shared parent/account/counter rows during normal writes serialize the entire tenant? (Check if `FOR KEY SHARE` or unlocked reads suffice.)
- [ ] **MVCC cache/checkpoint race:** Under `READ COMMITTED`, can `Tx A` insert uncommitted data + delete 0 cache rows while `Tx B` rebuilds the cache from a snapshot omitting `Tx A`, permanently losing `Tx A`?
- [ ] **Missing FK & access-path indexes:** Remember Postgres does NOT auto-index foreign keys. Check bulk-commit trigger queries, single-entity history queries (leading column order!), tenant-scoped full-text/trigram GIN indexes (`btree_gin`), and filtered/grouped extract queries.
- [ ] **Ordering & cursor monotonicity:** Under bulk inserts or sub-millisecond writes, do timestamps or non-monotonic UUIDv7 implementations collide? Is there a deterministic tie-breaker (`seq` / identity / `(date, number, line_number)`)?
- [ ] **Idempotency subtle traps:** Isolation level (`READ COMMITTED` + `23505` fallback), advisory-lock hash framing (no delimiter collisions), and hashing pre-default payloads so midnight-UTC wall-clock defaults don't trigger false `409` conflicts.
- [ ] **Append-only vs. post-insert updates:** Does any step (audit `after` snapshots, sequence numbers, `FOR UPDATE` locks) accidentally require `UPDATE` privileges on an append-only table where the runtime DB role has `INSERT`-only grants?

---

## 5. External Integrations, Security & Infrastructure Traps
- [ ] **Poison-pill external sync:** What happens when an external webhook or sync modifies/removes a record that is already finalized, matched, or inside a locked period? Does throwing `409` roll back the sync cursor and wedge the feed forever?
- [ ] **Pending-to-settled churn:** How are pending/provisional external items isolated from final state when settled IDs, dates, or amounts change?
- [ ] **Webhook reliability & security:** Signature verification on exact `rawBody`, constant-time comparison with length check, timestamp/JWT `iat` replay window, key rotation/expiry check, `200` fast-ack backed by persistent DB flag + cron sweep (never long sync loops inline inside webhook handlers).
- [ ] **Rolling-deploy connection math:** `(2 * web_instances * pool_max) + preDeploy + cron_workers + admin < db_pool_limit`. Check managed pooler username syntax, custom roles, and extension `search_path`.
- [ ] **Driver / serializer mismatches:** 64-bit integer parsing (`COUNT(*)` returning `BigInt` crashing `JSON.stringify`; `SUM(bigint)` returning `NUMERIC` string), validator-to-OpenAPI bidirectional codecs, strict TS (`exactOptionalPropertyTypes`) with ORM inserts, NUL bytes (`\u0000`) crashing `JSONB` with `22P05`.
- [ ] **Production ops minimums:** `api_keys` hashed storage, secret/key rotation commands, route-scoped `bodyLimit` + JSONB size caps, migration `lock_timeout` + migration lock table, `SIGTERM` graceful drain + lease release, `/healthz` vs. `/readyz`, PITR/backup prerequisites, and dev/simulator boot guards in `production`.

---

## 6. Scope, Effort & License Reality Checks
- [ ] **LOC & complexity sanity check:** Measure actual LOC of the existing system being replaced/wrapped + estimate net-new features. Flag >1.5× underestimates and file-layout conventions that will create multi-thousand-line monolith files.
- [ ] **Test suite reality check:** Count actual tests (including parameterized/table-driven expansions and unit suites) and verify whether legacy tests rely on DB-engine internals (e.g., MySQL `information_schema` vs. Postgres).
- [ ] **License & clean-room audit:** Check `LICENSE` / `NOTICE` / vendored dirs of every referenced repo. Flag `AGPL`/`GPL`/unlicensed clean-room hazards when plan architecture/naming mirrors a copyleft repo closely.
