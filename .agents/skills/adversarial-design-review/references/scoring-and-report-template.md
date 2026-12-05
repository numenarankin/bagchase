# Scoring Rubric (0–100) & UI Quality Report Template

## 1. Anti-Inflation Overall UI Quality Bands (`0–100`)

Anchor the score strictly to **what a real user sees and hits in the browser**, never to how clean the code looks:

| Band | Label | Hard Gate Criteria |
|---|---|---|
| **90–100** | **Ship-Ready Craft** | **0 Critical, 0 High visual/functional bugs.** Crisp hierarchy, zero overlaps/overflows/console errors, authentic domain craft, Anti-Slop `>= 90`. |
| **80–89** | **Conditionally Ship-Ready** | **0 Critical blockers.** Minor High/Medium polish items only; all core flows work cleanly at `1440` and `1280`; Anti-Slop `>= 80`. |
| **70–79** | **Usable, Needs Targeted Polish** | **0 Critical blockers** (or at most 1 isolated non-core Critical), several visible layout/alignment/UX defects or moderate AI slop that noticeably hurt polish. |
| **50–69** | **Not Ship-Ready (Obvious Defects)** | Core screens render, **but** verified Critical visual or functional defects exist (broken primary flow, unreadable overlap, clipped financial figures, uncaught console errors, broken laptop/responsive layout, or heavy AI slop). |
| **30–49** | **Broken / Unrefined** | Widespread layout collapse, multiple dead controls, raw data leaks (`NaN`/`undefined`), severe contrast failures, or incoherent visual hierarchy. |
| **0–29** | **Unusable** | Fails to render cleanly, crashes on load, or blocks primary user workflows end-to-end. |

### Hard Score Caps (Non-Negotiable)
- **Any verified Critical defect** (app crash, dead primary CTA, unreadable element overlap, clipped critical data/currency, `NaN`/`undefined` rendered in UI, uncaught `pageerror` on core flow) **caps Overall Score at `<= 68`**.
- **2+ verified Critical defects** **caps Overall Score at `<= 59`**.
- **Anti-Slop Score `< 60`** **caps Overall Score at `<= 72`** (an app drowning in AI slop cannot grade "Conditionally Ship-Ready").

---

## 2. Weighted 7-Dimension UI Quality Scorecard (Must Sum to `100`)

| # | Dimension | Weight | Primary Evidence Source |
|---|---|---:|---|
| 1 | **Functional Integrity & Runtime Health** (flows work, zero dead clicks, zero console/network errors, no stuck loaders) | **20** | E2 (`gstack qa` + `dogfood`) + `logs/*` |
| 2 | **Layout Geometry & Responsive Stability** (zero overflow, overlap, clipping, sticky-header collisions across `1440`/`1280`/`768`/`390`) | **20** | E1 (`gstack design-review`) + `dom-probe.mjs` |
| 3 | **Visual & Information Hierarchy** (clear focal point, scan path, dense-app clarity, `DESIGN.md` coherence) | **15** | E3 (`impeccable critique`) + E1 |
| 4 | **Typography, Data Alignment & Content Quality** (scale, `tabular-nums`, right-aligned numbers, zero wrapped currency/raw leaks) | **15** | E1 + `dom-probe.mjs` |
| 5 | **Color, Contrast & Visual Polish** (WCAG AA contrast, focus rings, semantic color restraint, borders/radii, theme parity) | **10** | E1 + E3 |
| 6 | **Usability & Interaction Craft** (Nielsen's 10 heuristics, feedback states, empty/error states, keyboard/modal ergonomics) | **10** | E3 (`impeccable`) + E2 (`dogfood`) |
| 7 | **Anti-Slop & Product Authenticity** (absence of generic AI templates, gradient/card/badge bloat, intentional domain craft) | **10** | E1 (`gstack` AI Slop) + E3 (`impeccable`) |
| | **Total** | **100** | |

---

## 3. Standalone Anti-Slop Score (`0–100`, Higher = Cleaner)

Start at `100` and deduct per **verified, screenshot-backed** slop pattern across the reviewed surfaces (cap deductions per pattern so one repeated component doesn't push below `0`):

- **`-15`** Generic AI aesthetic cliché on utilitarian UI (unjustified purple/neon gradients, glowing borders, decorative glassmorphism)
- **`-12`** KPI-card soup / card-inside-a-card bloat burying the actual workspace below the fold
- **`-10`** Indiscriminate visual noise (every badge/pill/button competing at equal visual weight; rainbow status pills; thick colored left-border stat cards)
- **`-10`** Generic placeholder / AI-cliché copy (*"Unlock insights"*, *"Streamline your..."*, floating emojis as UI icons, `Lorem ipsum`)
- **`-10`** Sloppy uncalibrated defaults (awkwardly mixed radii/shadows, >60% centered body copy, inconsistent spacing rhythm, obvious copy-paste template sections)
- **`-8`** Unpolished data presentation (unaligned proportional numbers in tables, raw timestamps/JSON/IDs exposed, unrecoverable ellipsis hiding primary values)

---

## 4. Standard UI Quality Report Template

Write the report to `<artifacts-dir>/adversarial-design-review-<YYYY-MM-DD>.md` (or user-specified path):

```markdown
# Adversarial Design Review & UI Quality Report (YYYY-MM-DD)

- **Target:** `<App Name / URL>`
- **Viewports Audited:** `1440×900`, `1280×800`, `768×1024`, `390×844`
- **Routes / States Captured:** `<N routes, M interactive states>`
- **Evidence Pack:** `[manifest.json](file:///abs/path/to/manifest.json)`
- **Review Stack:** `playwright-cli` + `dom-probe.mjs` · `gstack` (`design-review` + `qa`) · Vercel Exploratory QA (`dogfood`) · `impeccable` (`critique`)
- **Upstream Skill Status:** `<All installed | Fallback rubric used for: ...>`

---

## Executive Verdict

| Metric | Score | Verdict |
|---|---:|---|
| **Overall UI Quality Grade** | **XX / 100** | *<Band Label> — <One-line ship verdict>* |
| **Anti-Slop Score** | **YY / 100** | *<Clean Craft / Mild Slop / Moderate Slop / Heavy AI Slop>* |
| **Nielsen Usability Heuristics** | **ZZ / 40** | *<Top 1–2 weakest heuristics>* |
| **Deterministic Probe Totals** | `<O overflows · C clips · L overlaps · E console errors>` | *<Pass / Fail>* |

*(Include only on Delta Re-Reviews `vPrev -> vCurr` — omit on first pass:)*
### Prior-Pass Closure Tracking (`vPrev -> vCurr`: `XX -> YY (+Δ)`)

| Prior ID | Defect Summary | Status | Before / After Proof |
|---|---|---|---|
| `CRIT-1` | ... | `CLOSED` / `PARTIALLY CLOSED` / `STILL OPEN` / `REGRESSED` | `[before](file:///...)` → `[after](file:///...)` |

---

## Weighted UI Quality Scorecard

| # | Dimension | Score | Weight | Primary Verdict |
|---|---|---:|---:|---|
| 1 | Functional Integrity & Runtime Health | **X** | 20 | ... |
| 2 | Layout Geometry & Responsive Stability | **X** | 20 | ... |
| 3 | Visual & Information Hierarchy | **X** | 15 | ... |
| 4 | Typography, Data Alignment & Content Quality | **X** | 15 | ... |
| 5 | Color, Contrast & Visual Polish | **X** | 10 | ... |
| 6 | Usability & Interaction Craft | **X** | 10 | ... |
| 7 | Anti-Slop & Product Authenticity | **X** | 10 | ... |
| | **Total** | **XX** | **100** | **<Verdict + immediate next step>** |

### Nielsen's 10 Usability Heuristics (`impeccable critique`)

| # | Heuristic | Score (/4) | Key Observation |
|---|---|---:|---|
| 1 | Visibility of system status | X | ... |
| 2 | Match between system & real world | X | ... |
| 3 | User control & freedom | X | ... |
| 4 | Consistency & standards | X | ... |
| 5 | Error prevention | X | ... |
| 6 | Recognition rather than recall | X | ... |
| 7 | Flexibility & efficiency of use | X | ... |
| 8 | Aesthetic & minimalist design | X | ... |
| 9 | Help recognize, diagnose & recover from errors | X | ... |
| 10 | Help & empty-state guidance | X | ... |

---

## What Works Well (Preserve During Fixes)
- 2–4 concrete strengths observed in live screenshots so subsequent fixes don't regress them.

---

## Critical Blockers (Must Fix Before Shipping)

### CRIT-1. <Short, Specific Visual or Functional Failure>
- **Detected By:** `<E1 gstack / E2 dogfood / E3 impeccable / dom-probe>`
- **Surface & Viewport:** `<route / interactive state @ 1280×800>`
- **Category:** `<Functional | Visual | UX | Performance>`
- **Visual / Runtime Evidence:** `[screenshot.png](file:///abs/path/to/screenshot.png)` · `<probe hit or console error>`
- **Reproduction Steps:** 1. ... 2. ... 3. ...
- **Root Cause (`file:line`):** `[Component.tsx](file:///abs/path/to/Component.tsx#L42-L58)` — <1-sentence explanation>
- **Required Fix:** <Unambiguous code/CSS/layout fix>

*(Repeat for CRIT-2..CRIT-N. Cluster duplicates under one root-cause CRIT.)*

---

## High-Severity Defects (Visual Breakage, UX Friction & Slop)

### HIGH-1. <Clustered High-Severity Theme>
- **Evidence:** `[screenshot.png](file:///...)` · `[file.tsx](file:///...#L10)`
- **Impact & Fix:** ...

---

## AI Slop Audit Breakdown (`YY / 100`)

| Slop Pattern Observed | Penalty | Where (Screenshot + Route) | Concrete De-Slop Fix |
|---|---:|---|---|
| ... | `-10` | `[dashboard-1440.png](file:///...)` | ... |

---

## Medium & Low Polish Items
- Terse bullet list citing screenshot + route + `file:line` (where mapped).

---

## Coverage Gaps (Not Verified in This Run)
- Explicitly list any auth-gated routes, destructive flows, print/export views, or viewports skipped so nothing is silently assumed clean.

---

## Prioritized Pre-Ship Fix Gate Checklist

Execute in atomic waves, then re-run `adversarial-design-review` in Delta Mode to verify before/after screenshots:

- **Wave 1 — Blockers & Runtime Health (P0):**
  1. [ ] Close `CRIT-1` ...
- **Wave 2 — Layout Geometry, Tables & Responsive Breakpoints (P1):**
  2. [ ] Close `HIGH-1` ...
- **Wave 3 — Hierarchy, De-Slop & Visual Polish (P1/P2):**
  3. [ ] Close `SLOP-1` ...
```
