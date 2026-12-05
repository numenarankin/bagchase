---
name: ui-review-orchestrator
description: >-
  Orchestrates the installed multi-provider UI review skills (Vercel web-design-guidelines,
  ibelick baseline-ui/fixing-*, Emil Kowalski full design-eng/animation suite, Jakub Krehel
  better-interface/better-*, and Leonxlnx design-taste-frontend) into a single non-redundant,
  maximally parallelized UI audit and fix workflow. Use when asked to review, audit, deslop,
  or polish a web app's UI, run a comprehensive interface review, or turn multi-skill UI findings
  into verified fixes.
---

# UI Review Orchestrator (Metaskill)

Coordinates five complementary UI craft skill suites using an **adaptive parallel DAG** that minimizes wall-clock latency, avoids sub-agent context bloat, and prevents merge conflicts.

## Why All Five Suites (Zero-Overlap Value)

| Suite | Installed Skills | Primary Lens (What It Uniquely Catches) |
| :--- | :--- | :--- |
| **1. Vercel Labs** | `web-design-guidelines` (+ `references/command.md`) | Full-stack webapp UX: URL state sync, SSR hydration mismatches, form `name`/`autoComplete`/`aria-live`, `overscroll-contain`, `min-w-0` truncation |
| **2. ibelick** | `baseline-ui`, `fixing-accessibility`, `fixing-motion-performance`, `fixing-metadata`, `improve-ui` | React/Tailwind/Base UI architecture: mixed primitive runtimes, hand-rolled modals, arbitrary `z-[...]`, `h-screen`, unbounded `requestAnimationFrame` loops, layout-thrashing animations, off-screen infinite loops |
| **3. Emil Kowalski** (`emilkowalski/skills`) | `review-animations` (+ `STANDARDS.md`), `emil-design-eng`, `animate`, `choreograph`, `gestures`, `apple-design`, `mobile-native`, `break-ui`, `fix-layout-shift`, `animation-performance`, `remove-animations`, `improve-animations`, `find-animation-opportunities`, `learn-taste`, `ask-sonner` | Motion feel, interaction craft & **Block/Approve** gate: `ease-in` on UI, `transition-all`, keyboard-triggered motion (`Cmd+B`, `Arrow`, `Space`, `Escape`), durations `>300ms`, sub-`0.9` pops, non-interruptible keyframes vs. `data-starting-style`, blocking `mode="wait"`, `:root` CSS var recalc storms, CLS/layout-shift audits, worst-case data stress tests (`break-ui`), mobile touch polish (`mobile-native`), and restraint (`remove-animations`) |
| **4. Jakub Krehel** | `better-interface`, `better-ui`, `better-colors`, `better-typography`, `better-accessibility`, `better-layout`, `better-motion`, `better-writing` | Deep craft & math-verified systems: computed OKLCH/sRGB WCAG contrast & P3 gamut, focus-ring contrast (`>=3:1`), concentric nested radii (`outer = inner + padding`), forced-colors `border-transparent`, 320px reflow + `viewportFit: "cover"`, `16px` mobile inputs, `inert` modal background, invisible tab stops, microcopy & destructive semantics |
| **5. Leonxlnx Taste** (`Leonxlnx/taste-skill`) | `design-taste-frontend` | Anti-slop art direction & marketing/landing/product-page bar: generic AI templates, weak/bloated copy, uneven content edges, empty/broken visual grounds, section pacing, visual hierarchy, and real product UI over cliché decorations. *(Scoped to landing/marketing/brand/showcase surfaces — do NOT impose marketing hero/shader flourishes onto dense operational SaaS apps; and NEVER fetch external URLs from its `library/sites.json`.)* |

For exact subagent prompt blueprints, sharding tables, and domain ownership rules, read [references/skill-routing.md](./references/skill-routing.md).

---

## Parallel Execution DAG

```text
Stage 0 (1s)   : Run ui-preflight.py once (counts, surface map, OKLCH/hex contrast + gamut)
                    │  Pass output into EVERY Stage 1 reviewer (no redundant grepping)
                    ▼
Stage 1 (Audit): Adaptive parallel read-only fan-out (2–3 | 4 | 6 sub-agents by TSX count)
                    ▼
Stage 2 (Merge): Deduplicate into ONE ranked report + resolve cross-skill conflicts
                    ▼
Stage 3 (Fix)  : 2-wave disjoint write fan-out (Wave A primitives -> Wave B views, <=6 writers)
                    ▼
Stage 4 (Gate) : Parallel verify: (tsc + ui-preflight.py + tests) || targeted re-reviewers on diff
```

---

## Stage 0 — Deterministic Preflight (Always First, <1s)

Run the bundled script **once** before launching any sub-agent:

```bash
python3 .agents/skills/ui-review-orchestrator/scripts/ui-preflight.py <target-src-dir> [path/to/globals.css]
```

This prints the TSX file count, top surface buckets, recommended fan-out tier, deterministic pattern hits (`file:line`), and computed OKLCH/hex contrast + sRGB gamut failures. **Embed this output directly in every Stage 1 sub-agent prompt** so reviewers skip mechanical greps and spend their context on deep judgment.

---

## Stage 1 — Adaptive Parallel Audit Fan-Out

Choose the fan-out width reported by Stage 0 (all Stage 1 reviewers run **concurrently** as read-only `research` sub-agents):

| Repo / Diff Size | Parallel Sub-Agents | Optimal Sharding |
| :--- | :---: | :--- |
| **Small PR (`<=10` TSX)** | **2–3** | `1` Vercel + ibelick combined · `2` Jakub `better-interface` · `3` Emil `review-animations` + `emil-design-eng` *(or `design-taste-frontend` if landing/marketing page)* |
| **Medium (`11–50` TSX)** | **4–5** | `1` Vercel `web-design-guidelines` · `2` ibelick (`baseline-ui` + `fixing-*`) · `3` Emil (`review-animations` + `emil-design-eng` + `remove-animations`) · `4` Jakub `better-interface` · `5` *(optional, landing/marketing/brand only)* `design-taste-frontend` |
| **Large (`>50` TSX)** | **6–7** | Shard the two slowest/broadest suites to eliminate stragglers:<br>`1` **Vercel A** (shell, layout, auth, `components/ui/*`, modals)<br>`2` **Vercel B** (feature/domain views)<br>`3` **ibelick** (`baseline-ui` + `fixing-accessibility` + `fixing-motion-performance`)<br>`4` **Emil** (`review-animations` + `STANDARDS.md` + `emil-design-eng` + `remove-animations` + `break-ui` / `fix-layout-shift` when relevant)<br>`5` **Jakub Visual** (`better-colors` + `better-typography` + `better-ui` + `better-motion`)<br>`6` **Jakub UX** (`better-accessibility` + `better-layout` + `better-writing`)<br>`7` **Taste / Anti-Slop** *(optional — include for marketing/landing/public pages or when user reports "generic / AI-made" look)*: `design-taste-frontend` (static/local audit rules only; never fetch external URLs) |

**Mandatory reviewer guardrails:**
- Every finding must cite an inspected `file:line`; no speculative issues.
- Respect documented repo identity (`DESIGN.md` / `globals.css`) over generic redesign tropes.
- Separate **Verified (static/math)** from **Not verified (requires live browser)** — never fabricate rendered browser checks.

---

## Stage 2 — Deduplicate & Resolve Conflicts

Collapse all reviewer outputs into **one ranked table** (P0 Cross-Skill Blockers → High → Medium) using these tie-breakers:

1. **Reduced motion (`0ms` vs. gentle fade):** Follow `review-animations` / `better-motion` — keep gentle `150–200ms ease` opacity/color fades and strip only movement/transforms/loops. Wrap the app root in `<MotionConfig reducedMotion="user">`.
2. **Duration budgets (`200ms` vs. `300ms`):**
   - `0ms` (instant): keyboard shortcuts (`Cmd+B`), keyboard tab/tree/grid navigation (`Arrow`, `Space`), `Escape` dismissals, 100+/day selection swaps.
   - `150–200ms` (`cubic-bezier(0.23, 1, 0.32, 1)`): buttons, popovers, tooltips, dropdowns, toggles, swaps, progress bars.
   - `240–300ms` (`cubic-bezier(0.32, 0.72, 0, 1)`): modals, drawers, sheets only.
3. **Focus rings:** WCAG 1.4.11 (`>= 3:1` solid contrast) overrides aesthetic subtlety — never dilute low-contrast `--ring` tokens with `/50` or `/15`.
4. **Destructive semantics:** Reserve destructive/red styling strictly for irreversible or data-loss actions (never `Sign out`); pair destructive actions with `AlertDialog` confirmation or Undo.
5. **App density vs. marketing showcase (`design-taste-frontend` vs. `baseline-ui` / `remove-animations`):** For operational SaaS workspaces (dashboards, ledgers, tables, internal tools), existing product visual identity (`DESIGN.md` / sibling baseline app) + `remove-animations` / `baseline-ui` restraint **always** override `design-taste-frontend`'s one-section-per-screen hero pacing, hover lift/zoom, and shader moments. Reserve `design-taste-frontend`'s editorial layout/visual rules for public marketing, landing, pricing, and brand sites.

---

## Stage 3 — Disjoint 2-Wave Fix Fan-Out (When Implementing)

Never let two write sub-agents edit the same file. Verify disjointness before invoking:

- **Wave A — Foundations & Shared Primitives (2–3 parallel writers):**
  - **A1:** `globals.css` + `app/layout.tsx` + base UI primitives (`button`, `input`, `select`, `switch`, `badge`, `tooltip`, `popover`, `dropdown-menu`, `sheet`, `sonner`, modals) — **only ONE writer ever owns `globals.css`**.
  - **A2:** Complex data/feedback primitives (`file-dropzone`, `data-grid`, `tree-view`, `onboarding-checklist`, `notification-center`, `charts`, `progress`, `segmented-control`, `expanding-search`, `action-*`).
  - *(Wait for Wave A to finish before Wave B if any primitive prop signature or CSS token name changes.)*
- **Wave B — Feature Views & Chrome (3–5 parallel writers, capped at <=6):**
  - Partition strictly by disjoint top-level feature folders (e.g., `Shell+Nav+Toolbar` · `Auth+Modals` · `AI/Chat` · `Analytics/Charts` · `Domain Tables/Forms`).
  - Keep unit test updates inside the owning slice or in Stage 4 if a test spans multiple slices.

---

## Stage 4 — Parallel Verification & Targeted Re-Review Gate

Run these **in parallel** immediately after Wave B finishes:

1. **Deterministic checks (coordinator):**
   - Re-run `ui-preflight.py` and confirm targeted counters drop to `0`.
   - Run `tsc --noEmit`, linter, and unit tests (`npm test`).
2. **Targeted re-review (1–2 read-only sub-agents, diff-scoped only):**
   - Re-run ONLY the skills that issued a **Block** (typically `review-animations` and/or the failing `better-*` domains) strictly on the modified files to confirm **Block → Approve** without paying for a full-repo rescan.
3. **Optional taste persistence:** After approval, run `learn-taste` or `create-design-md` to lock new rules into `DESIGN.md`.
