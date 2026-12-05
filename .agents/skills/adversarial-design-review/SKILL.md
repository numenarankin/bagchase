---
name: adversarial-design-review
description: >-
  Runs an evidence-backed, live-browser adversarial UI quality and anti-slop review using
  playwright-cli (for live rendering, high-res multi-viewport screenshots, interactive state
  capture, console/network logs, and deterministic DOM geometry probing) paired with three
  disjoint skeptical evaluator lenses: gstack (design-review 10-category/80-item visual +
  AI-slop audit & qa), Vercel exploratory QA (dogfood user-journey bug hunting), and
  Impeccable critique (design-director hierarchy, Nielsen's 10 heuristics, and anti-slop
  review). Produces a calibrated 0–100 UI Quality Grade Report with screenshot evidence,
  reproduction steps, and file:line root causes. Use when asked to adversarially review a
  live UI, audit rendered screens for obvious bugs or AI slop, grade UI quality, or
  re-verify visual fixes before shipping.
---

# Adversarial Design Review (Metaskill)

A live-browser, multi-agent red-team workflow for auditing rendered web UIs. Designed to catch the **obvious visual, layout, interaction, and "AI slop" defects** that static code reviews miss because the agent never actually looks at the page.

## Core Principles

1. **Pixels + Computed Geometry Over Static Code:** Never grade a UI from `.tsx`/`.css` alone. Every review starts by booting or opening the live app in a real browser via `playwright-cli`, capturing multi-viewport PNG screenshots, running deterministic DOM geometry checks (`scripts/dom-probe.mjs`), and collecting console/network telemetry.
2. **Separate the Easy Part from the Hard Part:** `playwright-cli` handles browser control and evidence capture (the easy part). Three disjoint, skeptical evaluator frameworks—**`gstack` (`design-review` + `qa`)**, **Vercel Exploratory QA (`dogfood`)**, and **`impeccable` (`critique`)**—evaluate the rendered UI for functional bugs, layout breakage, usability friction, and AI slop (the hard part).
3. **Zero Accessibility-Tree Blindness:** Accessibility trees tell you an element *exists*, not that it is clipped, overlapping a total column, or overflowing off-screen. Evaluators **must** visually inspect captured PNGs via `read_file` alongside the deterministic geometry probe output.
4. **Adversarial Separation (No Self-Grading Bias):** Evaluators run as fresh, read-only subagents with zero sunk cost in the code. Assume defects exist until proven otherwise. This metaskill is **report-only by default**—never edit product source during a review pass unless the user explicitly asks to execute fixes afterward.
5. **Anti-Inflation Dual Scoring + Delta Re-Review:** Report both an **Overall UI Quality Score (`0–100`)** and a standalone **Anti-Slop Score (`0–100`, higher = cleaner craft)** with hard cap gates (any verified Critical crash, broken core flow, unreadable overlap, or severe clipping caps Overall Score `< 70`). On re-reviews (`vN -> vN+1`), audit closure of every prior Critical/High item with before/after screenshot proof.

---

## Four-Pillar Architecture (Zero-Overlap Division of Labor)

| Pillar | Upstream Tool / Skill | Primary Role (What It Uniquely Catches) |
|---|---|---|
| **Pillar 0 — Browser & Telemetry** | **`playwright-cli`** (`@playwright/cli`) + `scripts/dom-probe.mjs` | Live navigation, session/auth persistence, multi-viewport full-page & `--hires` screenshots (`1440×900`, `1280×800`, `768×1024`, `390×844`), interactive state captures, console/network errors, and mathematical overflow/overlap/clipping/number-wrap detection. |
| **Pillar 1 — Visual & Slop Audit** | **`gstack`** (`design-review` + `qa`) | 10-category / ~80-item live visual inspection (hierarchy, typography, spacing, contrast, interaction states, responsive, content, motion, performance feel, AI slop checklist) plus visual regression & route QA checks. |
| **Pillar 2 — Exploratory QA** | **Vercel `agent-browser` / `dogfood`** | Human-like exploratory click-through of every route, form, filter, sort, modal, drawer, empty/error state, and edge case—categorizing issues across `Functional / UX / Visual / Performance` × `critical / high / medium / low` with exact repro steps and evidence. |
| **Pillar 3 — Design-Director Critique** | **`pbakaus/impeccable`** (`critique`) | Senior design-director evaluation of visual & information hierarchy, **Nielsen's 10 Usability Heuristics (0–4)**, cognitive load, dense-app scanability, anti-slop discipline, and alignment with the project's `DESIGN.md` / `PRODUCT.md`. |

> **Skill discovery & self-contained fallback:** At Stage 0, check if the upstream skills (`playwright-cli`, `design-review`, `qa`, `dogfood`, `impeccable`) are installed locally in `.agents/skills/` or `~/.agents/skills/`. If installed, subagents load their upstream `SKILL.md` files directly; if any upstream skill is not yet installed, subagents automatically fall back to the full distilled rubrics bundled in [references/evaluator-lenses.md](./references/evaluator-lenses.md) and flag the missing install command in the report header.

---

## Execution Pipeline

```text
Stage 0 (Coordinator) : Preflight — confirm URL/dev server, routes, flows, DESIGN.md, and tool/skill availability
                           ▼
Stage 1 (Live Capture): Drive app via playwright-cli across viewports + interactive states -> Evidence Pack
                           │  (PNGs + dom-probe.mjs JSON + console/network logs + manifest.json)
                           ▼
Stage 2 (Fan-Out)     : Launch 3–5 parallel read-only skeptical evaluators on disjoint lenses
                           │  L1: gstack design-review (Visual + 80-item + AI Slop)
                           │  L2: gstack qa + Vercel dogfood (Exploratory Flows + Functional/Console QA)
                           │  L3: Impeccable critique (Design Director + Nielsen 10 + Hierarchy + Slop)
                           ▼
Stage 3 (Cross-Exam)  : Coordinator inspects every Critical/High PNG firsthand, resolves conflicts, maps file:line
                           ▼
Stage 4 (Score/Report): Compute 0–100 UI Quality + Anti-Slop grades -> write structured UI Quality Report
```

---

## Stage 0 — Target Preflight, Tooling Check & Route Inventory

Complete these steps **before** capturing or launching evaluators:

1. **Check tooling & upstream skills:**
   - Verify `playwright-cli` is available (`playwright-cli --version`, or `npx @playwright/cli --version`). If missing, note the install command (`npm i -g @playwright/cli@latest && playwright-cli install-browser && playwright-cli install --skills=agents`).
   - Check for installed companion skills under `.agents/skills/` and `~/.agents/skills/`: `playwright-cli`, `design-review`, `qa`, `dogfood`, `impeccable`.
   - Check for an existing previous UI review report if running in **Delta Re-Review Mode** (`vN -> vN+1`), and extract all prior `CRIT-*` and `HIGH-*` IDs.
2. **Locate target app & design context:**
   - Identify the target live URL (e.g., `http://localhost:3000` or `http://localhost:5173`) and confirm it is reachable. If no dev server is running, start it cleanly as a background task (`IsDaemon: true`) or note how to launch it.
   - Read `DESIGN.md`, `PRODUCT.md`, or `globals.css` if present so evaluators judge against the product's actual visual identity (e.g., dense operational SaaS / accounting app vs. public marketing site).
3. **Build a compact Route & Interactive Flow Inventory:**
   - List every reachable route from the router / navigation sidebar.
   - List critical user flows (create/edit/delete record, filter/search/sort table, open modal/drawer/popover, switch tabs/views, toggle dark mode if supported, trigger empty/error/validation states).
   - Identify auth requirements. **Never hardcode or request raw passwords in chat**—reuse an existing local dev bypass, seed session, or Playwright `storageState` file.

---

## Stage 1 — Live Browser Evidence Pack (`playwright-cli` + DOM Geometry Probe)

Read [references/playwright-cli-playbook.md](./references/playwright-cli-playbook.md) for exact command sequences.

Run a disciplined capture pass and store all artifacts in a single timestamped evidence directory (e.g., `<scratch-or-artifacts-dir>/ui-audit-<YYYY-MM-DD>/`):

```text
ui-audit-<date>/
├── manifest.json            # Routes, viewports, timestamps, console/network summary, probe counts
├── screenshots/
│   ├── <route>-1440.png     # Desktop full-page + above-the-fold viewport
│   ├── <route>-1280.png     # Laptop viewport (where dense SaaS/accounting tables break most)
│   ├── <route>-768.png      # Tablet viewport
│   ├── <route>-390.png      # Mobile viewport
│   └── <route>-state-*.png  # Open modal, dropdown, hover/focus, filter applied, error/empty state
├── geometry/
│   └── <route>-<vp>.json    # Output of scripts/dom-probe.mjs (overflows, overlaps, clips, raw leaks)
└── logs/
    └── <route>-console.json # console.error, pageerror, failed HTTP >=400 requests
```

**Mandatory capture rules:**
- Capture **both** above-the-fold viewport and `--full-page` at `1440×900` and `1280×800` for every primary route, plus `768×1024` and `390×844` on key routes.
- Wait for fonts, charts, and async data (`networkidle` / settled spinners) before screenshotting—if a skeleton or spinner stays stuck >5s, capture *that* as a Critical functional defect.
- Execute `scripts/dom-probe.mjs` at every captured route + viewport and save its JSON output.
- Actively click primary buttons, tabs, row actions, filters, modals, and form submissions to capture real interactive states and surface dead clicks or runtime exceptions.

---

## Stage 2 — Parallel Adversarial Evaluator Fan-Out

Read [references/evaluator-lenses.md](./references/evaluator-lenses.md) for full prompt blueprints, sharding heuristics, and rubrics.

Launch **3 disjoint read-only evaluator subagents in parallel** (scale to **4–5** by sharding route groups if the app has `>8` routes so no single subagent is overloaded with screenshots):

| Evaluator | Framework Lens | Mandatory Inputs | Core Output |
|---|---|---|---|
| **E1 — Visual & Slop Auditor** | **`gstack` `design-review`** | All viewport PNGs + `geometry/*.json` + `DESIGN.md` | 10-category / ~80-item visual audit, standalone **AI Slop findings**, pixel-level layout/spacing/type/contrast/responsive defects |
| **E2 — Exploratory & Functional QA** | **`gstack` `qa` + Vercel `dogfood`** | Interactive state PNGs + `logs/*.json` + `geometry/*.json` + live `playwright-cli` exploration *(if assigned)* | Dogfood 4×4 issue log (`Functional / UX / Visual / Performance` × `critical..low`), dead controls, broken flows, console/network errors, exact repro steps |
| **E3 — Design Director** | **`pbakaus/impeccable` `critique`** | Desktop/laptop PNGs + `DESIGN.md` / `PRODUCT.md` + `manifest.json` | **Nielsen's 10 Heuristics (0–4)** scorecard, visual/information hierarchy critique, cognitive load & dense-workflow clarity, anti-slop verdict |

**Mandatory evaluator guardrails:**
- Every evaluator **must open and inspect the actual PNG screenshots with `read_file`**—never rely solely on `geometry/*.json` or accessibility snapshots.
- Every Critical or High finding must cite **specific evidence**: screenshot path (`screenshots/<file>.png`), viewport, URL/state, and (where applicable) DOM geometry probe hit or console error.
- Ban generic advice (*"consider improving spacing"*). Name the exact element, what is visually wrong, why it hurts the user, and the concrete target fix.
- After launching all evaluators in one turn, stop calling tools and wait for reactive wakeup.

---

## Stage 3 — Coordinator Cross-Exam, Firsthand Verification & Root-Cause Mapping

Before scoring or writing the report:

1. **Deduplicate & cross-corroborate:** Merge overlapping findings across E1, E2, and E3. Elevate defects flagged independently by 2+ lenses or confirmed by both pixels and `dom-probe.mjs`.
2. **Firsthand visual verification:** Open the PNG screenshot for **every Critical and top High finding** yourself via `read_file` to verify the defect is visibly real (zero hallucinated or exaggerated claims).
3. **Resolve taste conflicts using product context:** For dense operational SaaS / financial / accounting apps, prioritize **data clarity, alignment, scannability, `tabular-nums`, and workflow speed** over marketing-site whitespace or decorative flourishes. Defer to `DESIGN.md` when documented.
4. **Map root causes to code (`file:line`):** For every confirmed Critical and High defect, inspect the owning component/CSS in the repo so the report delivers exact `file:line` pointers alongside visual proof.
5. **Delta closure check (Re-Review Mode only):** Compare every prior `CRIT-*` / `HIGH-*` item against new screenshots and mark `CLOSED`, `PARTIALLY CLOSED`, `STILL OPEN`, or `REGRESSED`.

---

## Stage 4 — Anti-Inflation Scoring & Report Delivery

Read [references/scoring-and-report-template.md](./references/scoring-and-report-template.md) for the exact scoring matrix, hard cap gates, and Markdown report template.

1. **Compute calibrated scores:**
   - **Overall UI Quality Grade (`0–100`)** across 7 weighted dimensions summing to 100.
   - **Standalone Anti-Slop Score (`0–100`)** (100 = bespoke, disciplined craft; penalized per verified AI-slop pattern).
   - **Nielsen Usability Heuristic Summary (`0–40`)** from E3 (`impeccable` `critique`).
   - Enforce hard caps strictly: any verified Critical defect (crash, broken core flow, unreadable overlap, severe data clipping, raw `NaN`/`undefined` leak) caps the Overall Grade strictly below **70**.
2. **Write the UI Quality Report:**
   - Save the full report to the user-requested path (or `<artifacts-dir>/adversarial-design-review-<YYYY-MM-DD>.md` / `docs/ui-reviews/<date>.md`), with clickable `file://` links to screenshots, geometry logs, and owning source `file:line` locations.
   - Always include **"What Works Well (Preserve During Fixes)"** so subsequent fixes don't regress strong patterns.
   - End with a **Prioritized Pre-Ship Fix Gate Checklist** grouped into atomic waves (ready to hand off to `ui-review-orchestrator` or a fix agent if the user wants repairs next).
3. **Summarize concisely** in chat: Overall UI Quality Grade + Anti-Slop Score + Nielsen score, top 4–5 blockers with clickable screenshot & source links, and link to the full report.

---

## Quick Upstream Skill Install Reference

If any companion tool/skill is missing from `.agents/skills/`:

```bash
# 1. Browser driver + skill (required)
npm install -g @playwright/cli@latest
playwright-cli install-browser
playwright-cli install --skills=agents

# 2. Vercel exploratory QA (dogfood + agent-browser)
npm install -g agent-browser && agent-browser install
npx skills add vercel-labs/agent-browser --skill dogfood

# 3. Garry Tan's gstack (design-review + qa)
npx skills add garrytan/gstack --skill design-review
npx skills add garrytan/gstack --skill qa

# 4. Paul Bakaus's Impeccable (critique)
npx skills add pbakaus/impeccable --skill impeccable
```
