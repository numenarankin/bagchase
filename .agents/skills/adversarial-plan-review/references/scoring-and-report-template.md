# Scoring Rubric (0–100) & Grade Report Template

## 1. Anti-Inflation Score Bands

Anchor the total score strictly to **execution readiness**, not prose quality:

| Band | Label | Hard Gate Criteria |
|---|---|---|
| **90–100** | **Execution-Ready** | **0 Critical blockers.** Minor polish items only; safe to begin implementation immediately without DDL, contract, or boundary redesign. |
| **80–89** | **Conditionally Ready** | **0 Critical blockers.** A few High items that can be resolved cleanly during early phases without foundational rework. |
| **70–79** | **Targeted Revision Needed** | **1–2 localized Critical blockers** or notable missing contracts; core data model, concurrency, and boundaries are sound. |
| **50–69** | **Strong Direction, Not Execution-Ready** | Macro architecture is sound, **but** multiple verified Critical blockers (DDL/types, concurrency races, domain math, or consumer regressions) will cause rewrites or silent data corruption if built as written. |
| **30–49** | **Major Redesign Required** | Fundamental flaws in core boundaries, data model, or feasibility against real system constraints. |
| **0–29** | **Unviable** | Missing core architecture or contradicted end-to-end. |

---

## 2. Dynamic Weighted Dimension Matrix (Must Sum to 100)

Pick **6–8 dimensions** matching the plan's actual scope (adjust weights to sum to `100`):

- **Core Architecture, Schema & Invariants** (`15–20 pts`)
- **Domain Fit, Correctness & Service Boundaries** (`15–20 pts`)
- **Concurrency, Edge Cases & Data Integrity** (`10–15 pts`)
- **Consumer / API Parity & Behavioral Alignment** (`10–15 pts`)
- **Reporting / Analytics / Derived State / Caching** (`10–12 pts`, if applicable)
- **External Integrations & State Machines** (`10 pts`, if applicable)
- **Infrastructure, Security, Stack & Operational Readiness** (`10–15 pts`)
- **Execution Realism, Scope Sizing & Cutover / Migration Plan** (`10 pts`)

**Scoring discipline per dimension:**
- Full credit (`90–100%` of weight): verified solid, zero Criticals, at most trivial polish.
- Strong (`75–89%`): minor High/Medium gaps, no structural flaw.
- Mixed (`50–74%`): sound direction, 1–2 Critical or several High verified defects.
- Weak (`<50%`): multiple Critical blockers or fundamental contradictions.

---

## 3. Standard Grade Report Template (Append Below Plan)

Use this structure when appending to the plan document (adjust section number `N` to follow the last section of the plan):

```markdown
---

## N. Adversarial Architecture Review & Grade Report (YYYY-MM-DD)

### Overall Grade: **XX / 100** — *<Band Label> (<One-Line Action Verdict>)*

**Review Methodology & Evidence Base:** <K> parallel adversarial audits cross-checked this plan (<version>) against:
1. **Downstream consumers:** <repo(s) & paths inspected + any workspace caveats>
2. **Prior systems / behavioral oracles:** <repo(s), test suites, prior audits>
3. **Reference implementations:** <repo(s) & verified licenses, if applicable>
4. **Storage, concurrency, security, domain math & infrastructure proofs.**

*(Include only on Delta Re-Reviews — omit on first review:)*
### Prior-Pass Closure Tracking (`vPrev -> vCurr`: `XX -> YY (+Δ)`)

| Prior ID | Issue Summary | Status | Verification Evidence |
|---|---|---|---|
| `CRIT-1` | ... | `CLOSED` / `PARTIALLY CLOSED` / `STILL OPEN` / `REGRESSED` | Plan §X.Y (L...) |

### Weighted Scorecard

| Dimension | Score | Weight | Primary Verdict |
|---|---:|---:|---|
| 1. ... | **X** | Y | One-sentence justification naming the decisive strengths/defects. |
| ... | ... | ... | ... |
| **Total** | **XX** | **100** | **<Verdict + immediate next step>** |

### What the Plan Gets Right (Preserve in Next Revision)
- 2–4 concrete bullets acknowledging genuine architectural strengths so the next revision does not regress them.

---

### Critical Blockers (Must Redesign Before Implementation)

#### CRIT-1. <Short, Specific Title>
- **Plan Ref:** §X.Y (L<start>–L<end>).
- **Evidence / Counterexample:** Exact `file:line` citation, SQL/concurrency trace, algebraic proof, or capacity calculation.
- **Required Fix:** Concrete, unambiguous design change.

*(Repeat for CRIT-2..CRIT-N. Group tightly related defects under one CRIT rather than padding the count.)*

---

### High-Severity Gaps, Missing Contracts & Operational Traps

#### H1. <Clustered High-Severity Theme>
- Concise, evidence-backed bullets with `file:line` citations and concrete fixes.

*(Include when the plan claims to retire legacy tables/caches/services:)*
#### Shadow / Legacy Retirement Reality Check

| Legacy Layer Plan Claims to Retire | Verdict | Blocking Dependency (`file:line`) |
|---|---|---|
| ... | **Cannot retire** / **Partially blocked** / **Retireable** | ... |

---

### Medium / Low Polish & Fact-Check Corrections
- Brief bullet list of verified count/naming corrections, license/clean-room caveats, LOC/module-layout recalibration, and secondary polish items.

---

### Prioritized Next-Revision Pre-Implementation Gate Checklist

Before writing Phase 1 code or DDL, close these mandatory gates:
1. **<Gate 1>:** ...
2. **<Gate 2>:** ...
...
```
