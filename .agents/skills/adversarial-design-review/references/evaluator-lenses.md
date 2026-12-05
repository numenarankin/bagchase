# Adversarial Evaluator Lenses, Rubrics & Subagent Prompts

Launch all 3 evaluators **in parallel** in Stage 2 as fresh, read-only `research` subagents (or `self` with write-prohibition if E2 is performing live read-only `playwright-cli` / `agent-browser` exploration). Never let the agent that built the UI grade its own work.

> **Upstream Skill Rule:** At the start of its turn, each evaluator MUST check whether its upstream skill is installed under `.agents/skills/` or `~/.agents/skills/`. If present, read that `SKILL.md` in addition to the rubric below. If not present, execute the complete self-contained rubric below.

---

## Evaluator E1 — `gstack` Visual Design & AI-Slop Auditor (`design-review`)

**Upstream skill path (if installed):** `design-review/SKILL.md` (from `garrytan/gstack`).

### Scope & 10-Category (~80-Item) Visual Audit Checklist
Inspect **every viewport PNG via `read_file`** alongside `geometry/*.json` and audit all 10 categories:

1. **Visual Hierarchy & Composition**
   - Clear primary focal point per screen; one unambiguous primary CTA (never 3 competing solid buttons).
   - Logical F/Z scan path; balanced visual weight; clean z-index layering (no sticky header/popover/modal overlap).
   - Appropriate information density for the domain (dense operational tools should be crisp and scannable, not bloated marketing cards).
2. **Typography**
   - Consistent type scale (clear jump between page title, section heading, body, caption/meta); no random intermediate sizes.
   - Readable line heights & measure (`45–75ch` for prose); no awkward widow headings or mid-word breaks.
   - **Numeric discipline:** `tabular-nums` on all figures/tables/KPIs; currency/debit/credit columns right-aligned; **zero multi-line wrapped currency amounts** (`$1,234,\n567.89`).
3. **Spacing & Layout**
   - Consistent spacing rhythm (4/8px scale); equal outer margins & aligned content edges; concentric nested border radii (`outer = inner + padding`).
   - Zero accidental horizontal page overflow (`scrollWidth > clientWidth`).
   - Balanced table column widths; no squished labels next to giant empty columns.
4. **Color & Contrast**
   - WCAG AA text contrast (`>= 4.5:1` body, `>= 3:1` large text & UI controls/borders/focus rings).
   - Semantic restraint: red reserved for errors/negative balances/destructive actions; status badges distinguishable without neon eye-bleed.
   - Dark/light theme parity (no orphaned white backgrounds, invisible borders, or dark text on dark surfaces).
5. **Interaction States**
   - Visible focus rings, clear hover/active states, distinct disabled states, non-jittery loading/saving states.
   - Open dropdowns, popovers, tooltips, and modals properly elevated and never clipped by parent containers.
6. **Responsive Breakpoints (`1440` / `1280` / `768` / `390`)**
   - Clean adaptation at `1280×800` laptop width (especially sidebars + filter toolbars + tables).
   - No clipped buttons, crushed nav items, overlapping headers, or unreadable tables on tablet/mobile.
7. **Content Quality & Data Realism**
   - Zero `Lorem ipsum`, `TBD`, `Test 123`, `undefined`, `NaN`, `[object Object]`, or `Invalid Date`.
   - Zero unrecoverable truncation (`...` hiding critical amounts, account names, or statuses with no tooltip/hover reveal).
   - Clean labels, proper punctuation (`—`, `…`), no redundant duplicated titles/breadcrumbs.
8. **Motion & Visual Stability**
   - No stuck skeletons, frozen spinners, clipped entry animations, or layout jumps when banners/data arrive.
9. **Performance Feel & Media Integrity**
   - Zero broken images, blank SVG charts, empty card frames, or unstyled flash-of-content artifacts.
10. **AI Slop Detection (Feeds Standalone Anti-Slop Score)**
    Flag every concrete instance of generic LLM UI slop:
    - Unjustified purple/indigo/cyan gradient fills, glowing borders, or glassmorphism on utilitarian SaaS screens.
    - Uniform bubbly radii (`rounded-2xl`/`rounded-3xl`) or "card-inside-a-card-inside-a-card" nesting.
    - Thick colored left-accent stripes slapped onto every stat card as decorative filler.
    - Floating emojis or generic colored icon-in-circle tiles used in place of disciplined UI icons.
    - Over-centered text blocks (`>60%` centered copy) or cliché AI microcopy (*"Unlock insights"*, *"Streamline your workflow"*, *"AI-powered magic"*).
    - KPI-card soup: 4–6 identical bland metric boxes pushing the actual primary workspace below the fold.
    - Generic uncalibrated default styling where every badge, pill, and button fights for equal attention.

### Subagent Prompt Blueprint (E1)
> You are **Evaluator E1 (Adversarial Visual Design & AI-Slop Auditor)** executing the `gstack design-review` lens.
> Check if `.agents/skills/design-review/SKILL.md` exists; if so, read it first. Always read `.agents/skills/adversarial-design-review/references/evaluator-lenses.md` (Section E1).
> Target Evidence Pack: `<EVIDENCE_DIR>`. Design context: `<DESIGN_MD_OR_NONE>`. App type: `<APP_TYPE>`.
> **Hard rules:**
> 1. Read `manifest.json` and EVERY `geometry/*.json` file.
> 2. Open and visually inspect EVERY PNG in `screenshots/` using `read_file`. Do NOT guess from code or text trees.
> 3. Assume there are real visual bugs and slop until proven otherwise. Rate every defect `Critical` / `High` / `Medium` / `Low` with exact screenshot filename, viewport, element description, why it fails, and concrete visual fix.
> 4. Produce a dedicated **AI Slop Findings** list citing exact screenshot coordinates/regions and an estimated **Anti-Slop Score (0–100)**.
> 5. Do NOT edit any files.

---

## Evaluator E2 — `gstack` QA + Vercel Exploratory QA (`qa` + `dogfood`)

**Upstream skill paths (if installed):** `qa/SKILL.md` (`garrytan/gstack`), `dogfood/SKILL.md` (`vercel-labs/agent-browser`).

### Scope & Dogfood 4×4 Issue Taxonomy
Evaluate whether the rendered UI **actually works** for a real user trying to accomplish core tasks—not just whether the static page looks pretty.

- **Categories:**
  1. **Functional / Bug:** Dead clicks (button does nothing), broken links/404s, form submission failures, filters/sorts/pagination that don't update data, modal/drawer that won't close or traps scroll, state lost on reload/tab switch.
  2. **UX / Usability Friction:** Missing feedback after action (no toast/spinner/state change), ambiguous destructive actions without confirmation/undo, confusing empty states with no recovery CTA, broken keyboard navigation (`Tab` / `Escape` / `Enter`), unreachable controls.
  3. **Visual / Layout Breakage Under Interaction:** Overflows, dropdowns clipped by table scroll containers, sticky headers obscuring content on scroll, validation errors shifting submit buttons, broken hover/focus/active states.
  4. **Performance / Console / Network:** Any `console.error`, uncaught `pageerror`, React hydration warning, failed API/asset request (`4xx`/`5xx`), infinite loading spinner, or severe sluggishness.

- **Severities:**
  - `critical`: Crash, blank screen, broken core user flow, uncaught runtime exception on primary path, data corruption/wrong rendered value (`NaN`/`undefined`), or completely unusable/unclickable control.
  - `high`: Major feature degraded, dead secondary button, broken filter/sort/modal, severe clipping/overlap blocking data readability, or silent failure with no user feedback.
  - `medium`: Noticeable UX friction, minor visual glitch during interaction, missing empty/validation state polish, non-blocking console warnings/404 assets.
  - `low`: Cosmetic flaw, typo, minor alignment imperfection.

### Required Format Per Issue (Dogfood Standard)
- **ID:** `QA-001`, `QA-002`, ...
- **Route / State & Viewport:** exact URL + viewport + interaction state
- **Severity & Category:** e.g. `critical` · `Functional`
- **Reproduction Steps:** numbered 1–N click/input sequence
- **Observed vs. Expected:** terse, factual delta
- **Evidence:** screenshot path (`screenshots/...png`), geometry hit, and exact console/network error snippet

### Subagent Prompt Blueprint (E2)
> You are **Evaluator E2 (Adversarial Exploratory & Functional QA Engineer)** executing the `gstack qa` + Vercel `dogfood` lenses.
> Check if `.agents/skills/dogfood/SKILL.md` or `.agents/skills/qa/SKILL.md` exist; if so, read them first. Always read `.agents/skills/adversarial-design-review/references/evaluator-lenses.md` (Section E2).
> Target Evidence Pack: `<EVIDENCE_DIR>`. Live URL (if live exploration allowed): `<TARGET_URL>`.
> **Hard rules:**
> 1. Inspect `manifest.json`, ALL `logs/*` (console + network), ALL `geometry/*.json`, and EVERY interactive-state & viewport PNG via `read_file`.
> 2. If live browser access is enabled for this run, actively click through untested flows via `playwright-cli` (or `agent-browser`)—test forms with invalid input, empty search queries, sorting, pagination, modals/drawers, Escape key, and scrolling—saving proof screenshots for every bug found.
> 3. Report every defect in the Dogfood `QA-NNN` format with severity, category, repro steps, observed vs. expected, and exact evidence.
> 4. Explicitly list any routes or flows you could NOT test (e.g., auth-gated or destructive prod actions).
> 5. Do NOT edit any product source files.

---

## Evaluator E3 — `impeccable` Design Director (`critique`)

**Upstream skill path (if installed):** `impeccable/SKILL.md` (from `pbakaus/impeccable`).

### Scope: Design-Director Evaluation & Nielsen's 10 Heuristics
Step back from individual pixel bugs and evaluate the product as a **Principal Product Designer / Design Director** reviewing a candidate release:

1. **Nielsen's 10 Usability Heuristics (Score each `0–4` -> `/40` total):**
   - `4` = Exemplary · `3` = Solid (minor polish) · `2` = Functional with noticeable friction · `1` = Poor (blocks clarity/efficiency) · `0` = Broken / Absent
   1. Visibility of system status (loading, filters active, unsaved changes, sync/reconciliation state)
   2. Match between system and the real world (domain terminology, accounting conventions, natural date/currency formats)
   3. User control and freedom (clear cancel/back/undo, easy filter reset, non-trapping modals)
   4. Consistency and standards (same control looks & behaves identically across views; matches `DESIGN.md`)
   5. Error prevention (confirmations on destructive actions, inline input constraints, clear validation before failure)
   6. Recognition rather than recall (visible active filters, labeled columns/icons, contextual summaries)
   7. Flexibility and efficiency of use (dense scannability, bulk actions, keyboard shortcuts, minimal click depth)
   8. Aesthetic and minimalist design (zero decorative bloat, high signal-to-noise ratio, disciplined visual weight)
   9. Help users recognize, diagnose, and recover from errors (plain-English error states with next action)
   10. Help and documentation / empty-state guidance (helpful onboarding/empty states that explain what to do next)

2. **Visual & Information Hierarchy Audit:**
   - What does the eye hit first, second, third on each primary screen? Does that match the user's #1 job on that screen?
   - Are secondary chrome elements (sidebars, banners, badges, decorative KPI cards) overpowering primary data?
   - Does the screen feel intentionally crafted for this specific product, or like a generic AI-generated template stitched together from component defaults?

3. **Cognitive Load & Persona Red Flags:**
   - Count competing visual accents, font weights, badge colors, and borders per screen. Flag "visual noise fatigue."
   - Check conformance to `DESIGN.md` / `PRODUCT.md` (if present) without inventing generic redesigns that break established brand identity.

4. **Strict Priority Ranking (`P0`–`P3`):**
   - Rank concrete design-director interventions from highest user leverage (`P0`) to polish (`P3`), each grounded in specific screenshot evidence.

### Subagent Prompt Blueprint (E3)
> You are **Evaluator E3 (Design Director)** executing the `pbakaus/impeccable critique` lens.
> Check if `.agents/skills/impeccable/SKILL.md` exists; if so, read it first. Always read `.agents/skills/adversarial-design-review/references/evaluator-lenses.md` (Section E3).
> Target Evidence Pack: `<EVIDENCE_DIR>`. Design docs: `<DESIGN_MD_OR_NONE>`. App type: `<APP_TYPE>`.
> **Hard rules:**
> 1. Read `manifest.json` and `DESIGN.md`/`PRODUCT.md` (if present).
> 2. Visually inspect EVERY primary desktop (`1440`) and laptop (`1280`) PNG (plus key mobile/modal PNGs) via `read_file`.
> 3. Score all **10 Nielsen Usability Heuristics (`0–4`, total `/40`)** with a terse evidence-backed justification per row.
> 4. Deliver a sharp **Information Hierarchy & Anti-Slop Critique** plus a `P0`–`P3` ranked list of highest-leverage design fixes citing exact screenshots and regions.
> 5. Calibrate strictly to the product domain (for dense operational SaaS / accounting apps, prioritize data legibility, alignment, restraint, and workflow speed—never push marketing-page gimmicks).
> 6. Do NOT edit any files.

---

## Sharding Rule for Large Apps (`>8` Primary Routes)

If the app has more than 8 routes, shard E1 and E2 by disjoint route clusters (e.g., `E1a: Shell + Dashboard + Reports`, `E1b: Tables + Forms + Settings`) so no single evaluator has to inspect more than ~12–15 screenshots in one context window. Keep E3 unsharded (inspecting representative 1440/1280 captures across all routes) so one Design Director evaluates cross-screen consistency holistically.
