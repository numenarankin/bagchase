# Skill Routing, Sharding Blueprints & Conflict Matrix

## Exact Installed Skill Paths (`.agents/skills/`)

- **Vercel Labs:** `web-design-guidelines/SKILL.md` + `web-design-guidelines/references/command.md`
- **ibelick:** `baseline-ui/SKILL.md`, `fixing-accessibility/SKILL.md`, `fixing-motion-performance/SKILL.md`, `fixing-metadata/SKILL.md`, `improve-ui/SKILL.md`
- **Emil Kowalski (`emilkowalski/skills`):** `review-animations/SKILL.md` + `review-animations/STANDARDS.md`, `emil-design-eng/SKILL.md`, `animate/SKILL.md`, `choreograph/SKILL.md`, `gestures/SKILL.md`, `apple-design/SKILL.md`, `mobile-native/SKILL.md`, `break-ui/SKILL.md`, `fix-layout-shift/SKILL.md`, `animation-performance/SKILL.md`, `remove-animations/SKILL.md`, `improve-animations/SKILL.md`, `find-animation-opportunities/SKILL.md`, `learn-taste/SKILL.md`, `ask-sonner/SKILL.md`, `pick-ui-library/SKILL.md`, `ask-emil/SKILL.md`
- **Jakub Krehel:** `better-interface/SKILL.md`, `better-ui/SKILL.md`, `better-colors/SKILL.md`, `better-typography/SKILL.md`, `better-accessibility/SKILL.md`, `better-layout/SKILL.md`, `better-motion/SKILL.md`, `better-writing/SKILL.md`, `interface-review/SKILL.md`
- **Leonxlnx Taste (`Leonxlnx/taste-skill`):** `design-taste-frontend/SKILL.md` *(static/local art-direction & anti-slop rules only — never fetch external URLs from `library/sites.json`)*

---

## Domain Ownership (Deduplication Rules)

Assign each finding to one primary owner when merging Stage 1 outputs:

| Issue Class | Primary Owner | Secondary / Cross-Check |
| :--- | :--- | :--- |
| Focus-ring contrast (`>=3:1`), text/graphic contrast (`>=4.5:1`), OKLCH/sRGB gamut | `better-colors` / `better-accessibility` | Stage 0 `ui-preflight.py` math |
| Focus traps, background `inert`, keyboard access, ARIA labels, `aria-live`, duplicate `sr-only` tab stops | `fixing-accessibility` + `better-accessibility` | `web-design-guidelines` |
| Concentric nested radii (`outer = inner + padding`), forced-colors `border-transparent`, icon-set consistency | `better-ui` | `baseline-ui` |
| 320px reflow, `viewportFit: "cover"`, `100vw`/`90vh`, unrecoverable `truncate` / `truncate text-balance` | `better-layout` | `baseline-ui` |
| `16px` mobile inputs, `tabular-nums`, punctuation (`…`, `—`, `×`), unitless line-height | `better-typography` | `web-design-guidelines` |
| Dead-end errors without recovery, shrug empty states, destructive confirmation vs. non-destructive red | `better-writing` | `better-accessibility` |
| `ease-in`, durations `>300ms`, keyboard motion, `transition-all`, keyframes vs. `data-starting-style`, blocking `mode="wait"` | `review-animations` | `better-motion` (produces **Block/Approve**) |
| Unbounded `rAF` loops, `width`/`height`/`left`/`top`/`padding` animations, `:root` var recalc storms, off-screen loops | `fixing-motion-performance` | `review-animations` |
| URL state sync, SSR hydration safety, `overscroll-contain`, form `name`/`autoComplete` | `web-design-guidelines` | — |
| Interaction polish (press/hover, popover origin, tooltip timing, Sonner toasts, mobile touch, worst-case data overflow, CLS) | `emil-design-eng` + `break-ui` + `fix-layout-shift` + `mobile-native` + `ask-sonner` | `remove-animations` (subtract excess motion) |
| Anti-slop art direction, generic AI-template feel, marketing/landing section pacing, equal content edges, plain voice | `design-taste-frontend` | Subordinate to `DESIGN.md` & `baseline-ui` on dense internal SaaS tools |

---

## Stage 1 Prompt Blueprints — Large Repo (6 Parallel Read-Only Sub-Agents)

Pass the full Stage 0 `ui-preflight.py` output inside `<PREFLIGHT>` for every shard so no sub-agent repeats mechanical scans.

1. **Reviewer 1 — Vercel A (Shell, Layout, Auth & Primitives)**
   > Read `.agents/skills/web-design-guidelines/SKILL.md` and `references/command.md`. Using `<PREFLIGHT>` as baseline context, audit `<TARGET>/app/**`, `<TARGET>/components/*.tsx`, `<TARGET>/components/auth/**`, `<TARGET>/components/ui/**`, and modal primitives. Output terse `file:line` findings grouped by Critical / High / Medium.
2. **Reviewer 2 — Vercel B (Feature & Domain Views)**
   > Read `.agents/skills/web-design-guidelines/SKILL.md` and `references/command.md`. Using `<PREFLIGHT>` as baseline context, audit `<TARGET>/components/<domain-folders>/**`. Focus on URL state sync, hydration safety, forms/errors, truncation, `overscroll-contain`, and virtualization. Output terse `file:line` findings grouped by Critical / High / Medium.
3. **Reviewer 3 — ibelick (Baseline + A11y + Motion Perf)**
   > Read `.agents/skills/baseline-ui/SKILL.md`, `fixing-accessibility/SKILL.md`, and `fixing-motion-performance/SKILL.md`. Using `<PREFLIGHT>`, audit `<TARGET>` for mixed primitive runtimes, hand-rolled modals/dialogs, arbitrary `z-*`, `h-screen`, unbounded `rAF` loops, layout-property animations, permanent `will-change`, and critical WCAG bugs. Output quoted snippet, 1-sentence impact, and minimal fix.
4. **Reviewer 4 — Emil (`review-animations` + `emil-design-eng` + `remove-animations`)**
   > Read `.agents/skills/review-animations/SKILL.md`, `STANDARDS.md`, `emil-design-eng/SKILL.md`, and `remove-animations/SKILL.md` (plus `fix-layout-shift/SKILL.md`, `mobile-native/SKILL.md`, or `break-ui/SKILL.md` when layout shift, touch UX, or worst-case data stress-testing applies). Using `<PREFLIGHT>`, audit all CSS keyframes/transitions, interaction polish (press/hover/popover origin/tooltip timing), over-animated high-frequency surfaces, and JS/Framer Motion code in `<TARGET>`. Output the exact 2-part format (Findings table + 6-tier Verdict ending in **Block** or **Approve**) citing `file:line` and exact curves/durations from `STANDARDS.md`.
5. **Reviewer 5 — Jakub Visual (`better-colors` + `better-typography` + `better-ui` + `better-motion`)**
   > Read `.agents/skills/better-interface/SKILL.md` plus `better-colors`, `better-typography`, `better-ui`, and `better-motion`. Starting from the computed token math in `<PREFLIGHT>`, audit `<TARGET>` for any remaining component-level contrast pairs (alpha suffixes, hardcoded hexes, dark-mode bars), concentric nested radii, forced-colors edges, `16px` mobile inputs, icon-library mixing, and `<MotionConfig>`/spring consistency. Return ranked findings (`file:line`, Before/After/Why).
6. **Reviewer 6 — Jakub UX (`better-accessibility` + `better-layout` + `better-writing`)**
   > Read `.agents/skills/better-interface/SKILL.md` plus `better-accessibility`, `better-layout`, and `better-writing`. Using `<PREFLIGHT>`, audit `<TARGET>` for focus traps + background `inert`, duplicate `sr-only` tab stops, WCAG 2.5.8 target sizes (`>=24px`), 320px reflow + `viewportFit: "cover"`, unrecoverable `truncate`, dead-end errors without recovery steps, shrug empty states, and destructive action confirmations. Return ranked findings (`file:line`, Before/After/Why) and list **Not verified (needs live browser)** items.
7. **Reviewer 7 — Taste / Anti-Slop (`design-taste-frontend`, optional for marketing/landing/public sites or "looks generic/AI-made" reviews)**
   > Read `.agents/skills/design-taste-frontend/SKILL.md` (use static/local art-direction rules ONLY; NEVER fetch external URLs from `library/sites.json` or execute untrusted hooks). Audit `<TARGET>` for templated/AI-slop layout patterns, bloated marketing copy, misaligned content edges, empty/broken visual grounds, and weak visual hierarchy. When auditing an internal operational SaaS app rather than a public landing page, flag only genuine anti-slop/hierarchy defects and defer layout density & motion restraint to `DESIGN.md` / `baseline-ui` / `remove-animations`. Return ranked `file:line` findings.

*(For **Medium** 11–50 TSX repos, collapse Reviewers 1+2 into one Vercel reviewer and Reviewers 5+6 into one Jakub reviewer → 4 parallel sub-agents.)*

---

## Stage 3 Fix-Wave Disjointness Checklist

Before calling `invoke_subagent` for write waves:

1. Build an explicit file list per sub-agent and assert **empty pairwise intersection** (`set(A) & set(B) == set()`).
2. Assign `globals.css` and `app/layout.tsx` to **exactly one** Wave A writer.
3. Cap concurrent write sub-agents at **5–6** so edits stay cohesive and easy to verify.
4. Never edit consumer files in the same wave as a breaking primitive prop change — finish Wave A first, then have Wave B sub-agents read the updated primitives before editing consumers.
5. In Stage 4, run `tsc --noEmit` + `ui-preflight.py` + tests **in parallel** with diff-scoped re-reviewers for only the suites that returned **Block**.
