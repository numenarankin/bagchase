# BagChase — UI/UX Rectification Plan

**Date:** December 3, 2026  
**Source Audit:** [`docs/ui-review-grade.md`](./ui-review-grade.md) (Baseline Grade: **C · 73.4 / 100**)  
**PRD Reference:** [`docs/requirements.md`](./requirements.md)  
**Target Outcome:** Raise overall UI/UX grade from **C (73.4)** to **A (≥ 92)** by turning nine standalone screens into one cohesive, agentic CRM—**without sacrificing BagChase's minimalist emerald + Geist Mono aesthetic.**

---

## Core Design Guardrails

Before making any change, every task below must follow four non-negotiable rules:

1. **Keep the minimalist aesthetic intact:** Do **not** restore the old cluttered 600–800 line split-pane studios on `/resumes` or `/cover-letters`. Delete the 4,956 lines of orphaned code and layer missing PRD flows cleanly into our calm, hairline-bordered + frameless-table layouts.
2. **One canonical persona & entity graph:** Every page must speak about the same candidate, the same opportunities, the same contacts, and the same resume variant names.
3. **Zero dead ends:** Every entity mention (company, role, contact, resume, email thread, task) should either act in place or deep-link with URL context to its home workspace.
4. **Next.js 16 `cacheComponents` safety:** Because `next.config.ts` enables `cacheComponents: true`, every client component reading `useSearchParams()` must be wrapped in a `<Suspense>` boundary so static prerendering (`next build`) stays green.

---

## Wave 1 — P0 Hygiene, Bugs & Dead Code Removal

**Goal:** Eliminate every broken affordance, bug, mobile overflow, and dead file in the repo.

### 1.1 Delete Orphaned Components (4,956 lines)
Remove unimported alternate implementations that cause confusion and maintenance drag:
- `components/resumes/resumes-toolbar.tsx`
- `components/resumes/resume-library-panel.tsx`
- `components/resumes/role-tailoring-studio.tsx`
- `components/resumes/candidate-context-panel.tsx`
- `components/cover-letters/cover-letters-toolbar.tsx`
- `components/cover-letters/generator-studio.tsx`
- `components/cover-letters/templates-library.tsx`
- `components/cover-letters/style-mirroring-engine.tsx`

### 1.2 Fix Shell, Metadata & Accessibility Defects
| File | Issue | Fix |
| --- | --- | --- |
| `components/app-main.tsx` | `px-[77px]` on mobile leaves 221px content width on 375px screens | Change non-full-bleed padding to `px-4 py-4 md:px-[85px] md:py-6`. |
| `app/jobs/page.tsx` | `title: "Jobs — BagChase"` duplicates layout template (`| BagChase`) | Change to `title: "Jobs"`. |
| `app/orion/page.tsx` | `title: "Orion — BagChase"` duplicates layout template | Change to `title: "Orion"`. |
| `components/dashboard/morning-brief.tsx` | Typewriter animation ignores `prefers-reduced-motion`; hardcodes `"6 new roles overnight"` | Skip glide animation when `prefers-reduced-motion: reduce`; read live `discoveredJobs.length`. |
| `components/ai/orion-chat.tsx` | Dead `"Read aloud"` speaker icon with no handler; unguarded motion | Remove dead icon (or toggle subtle speech synthesis/disabled tooltip) and respect `useReducedMotion()`. |

### 1.3 Fix Interactive & Label Bugs Across Pages
| File | Issue | Fix |
| --- | --- | --- |
| `components/pipeline/pipeline-toolbar.tsx` | Dropdown labeled `"Location"` only filters Remote/Hybrid/On-site; comp slider caps at `$300k` | Rename trigger to `"Work mode"`; align comp ceiling to `$350k` (`COMP_MAX = 350_000`) to match `/jobs`. |
| `components/jobs/jobs-workspace.tsx` | `"Remote"` duplicated inside `Location` dropdown; no `"Restore to Inbox"` in Dismissed tab | Remove `"Remote"` from `LOCATION_OPTIONS` and expand city options dynamically from job listings; add one-click `Restore` button on Dismissed rows & drawer. |
| `components/network/outreach-dialog.tsx` | 1st-degree `"Check-In"` renders title `"Request Direct Referral"` | Branch dialog title/subtitle explicitly on `mode === "check-in"` (or `degree === 1 && mode === "warm-intro"`) → `"Check-In Message"`. |
| `components/network/integrations-dialog.tsx` | Exposes `"Local UI State"` dev badge; API keys shown in plaintext | Remove developer badge; switch API key `<Input>`s to `type="password"` with inline show/hide eye toggle. |
| `components/inbox/inbox-workspace.tsx` & `thread-reader.tsx` | Tooltips advertise `Snooze (H)` and `Labels (L)` but neither key is wired; scheduled emails land in `Sent` | Wire `H` (opens snooze menu / quick-snoozes tomorrow 9 AM) and `L` (opens label menu) + document in `SHORTCUTS`; add a dedicated `Scheduled` folder to the left rail so queued sends can be inspected or canceled. |

---

## Wave 2 — Canonical Entity Graph & Cross-Page Deep Linking

**Goal:** Turn 9 isolated pages into one unified CRM where every job, contact, resume, and thread shares a single identity and passes context across routes.

### 2.1 Shared Canonical Data Layer (`lib/bagchase/canonical.ts`)
Create a single source of truth imported by Dashboard, Jobs, Pipeline, Inbox, Network, Resumes, Cover Letters, and Goals:
- **Candidate Profile:** Standardize on one identity everywhere (`Alex Rivera`, `alex.rivera@gmail.com`, Staff Full-Stack / Product Engineer) — updating `NavUser`, `/resumes`, `/cover-letters`, `/inbox` quick attachments, and `/network`.
- **Canonical Resume Variants:** Standardize on 3 consistent variant names across all pages:
  1. `Staff Systems Engineer` (`v3.2`, Default)
  2. `AI Product Engineer` (`v2.4`)
  3. `Founding Full-Stack Engineer` (`v1.9`)
- **Canonical Opportunities & Contacts:** Reconcile company/stage/contact conflicts so `Stripe` (Offer · Lauren Cho · Jordan Hayes), `Anthropic` (Interviewing · Derek Sato · Maya Lin), `Linear` (Interviewing · Karri Saarinen · Devon Park), `Ramp` (Interviewing · Claire Bennett), `Vercel` (Outreach · Priya Nair), `Cursor` (Outreach · Samir Patel), and `Modal` (Interviewing · Owen Grant) match across every page.
- **Reconciled Dashboard Metrics:** Align `SummaryStats` (`Applications · 7d`) with `Weekly goal` (`8/10`) so headline cards never contradict each other.

### 2.2 Cross-Page URL Parameter Contract
Implement bidirectional deep linking (using a shared `<Suspense>`-safe helper hook) across all core routes:

| Route | Supported Query Params | Resulting UI Behavior |
| --- | --- | --- |
| `/pipeline` | `?card=<oppId>` | Auto-selects card and opens `OpportunityDetailPanel` (also fixes `Copy link`). |
| `/jobs` | `?job=<jobId>` | Opens `JobSwipeUpDrawer` for that job immediately. |
| `/resumes` | `?tab=tailor&role=<oppId>` or `?variant=<id>` | Switches to `Tailor` with role pre-selected, or opens the specified resume variant. |
| `/cover-letters` | `?job=<oppId>` or `?draft=<id>` | Opens Draft Studio pre-loaded for that job or saved draft. |
| `/network` | `?company=<name>&contact=<id>` | Applies company filter and focuses the contact + warm path in `ContactInspector`. |
| `/inbox` | `?thread=<id>` or `?opportunity=<oppId>` or `?composeTo=<email>&role=<oppId>` | Opens matching recruiter thread, or opens Compose pre-filled for that contact/role. |

### 2.3 Wire Outbound Links Across Every Seam
- **`/` Dashboard (`dashboard-work-panel.tsx`, `dashboard-tasklist.tsx`, `summary-stats.tsx`, `pipeline-breakdown-pie.tsx`):**
  - Clicking a discovered job row navigates to `/jobs?job=<id>` (keeping `+` and `×` quick triage buttons stopped with `e.stopPropagation()`).
  - Clicking a task title navigates to its target route (`/inbox?opportunity=...`, `/resumes?tab=tailor&role=...`, `/network?company=...`, `/cover-letters?job=...`); clicking the checkbox toggles completion.
  - KPI stat boxes and Pipeline donut slices link cleanly to `/pipeline` and `/goals`.
  - Add **Follow-up adherence** (`93%`) to `SummaryStats` (or as a selectable view in `SearchActivityChart` + visible KPI readout) since `lib/dashboard/data.ts` already computes it.
- **`/pipeline` (`opportunity-detail-panel.tsx`):** Pass `?role=<id>`, `?job=<id>`, `?company=<name>`, `?opportunity=<id>` on the 4 quick-action links, and make contact rows clickable → `/network?company=<company>&contact=<id>`.
- **`/jobs` (`job-swipe-up-drawer.tsx` & `jobs-workspace.tsx`):** Make `recommendedResume` link to `/resumes?tab=tailor&role=<id>`, `warmPathHighlight` link to `/network?company=<company>`, and show a quiet toast with `"View in Pipeline →"` when promoting a job with `+`.
- **`/inbox` (`thread-reader.tsx`):** Link the company/role header to `/pipeline?card=<opportunityId>`.
- **`/network` (`contact-inspector.tsx` & `outreach-dialog.tsx`):** Link `Target role · company` to `/pipeline?card=<id>`, make `linkedinHandle` an external link, and add `"Open in Inbox"` to `OutreachDialog` → `/inbox?composeTo=<email>&role=<id>`.
- **`/cover-letters` & `/resumes`:** Add `"Write cover letter →"` from a generated tailored resume (`/cover-letters?job=<id>`) and `"Attach in Inbox →"` from a saved cover letter (`/inbox?opportunity=<id>`).

---

## Wave 3 — Global Chrome: `/settings`, Page-Aware `AiDrawer`, Agentic `/orion` & `⌘K`

**Goal:** Eliminate the 404, turn the hollow AI surfaces into genuine agentic CRM tools, and add instant cross-workspace navigation.

### 3.1 Build `/settings` (`app/settings/page.tsx` + `components/settings/settings-workspace.tsx`)
Minimalist tabbed settings page matching our Goals/Resumes aesthetic (underline tabs, frameless hairline sections, Geist Mono labels):
1. **Profile:** Candidate name, email, location, work-mode preference, minimum comp floor, default resume variant.
2. **Gmail:** Connection status (`alex.rivera@gmail.com`), permission scope selector (`Read-only sync` / `Draft creation` / `Full send`), synced labels, auto-detect stage updates toggle.
3. **LinkedIn (Unipile / GTM):** Unified view of the Unipile & GTM API configuration (masked API keys, sync cadence, auto-discover warm paths).
4. **Autopilot & Sources:** Cron cadence (`Every 6h` / `Daily` / `Manual`), enabled job sources (`Greenhouse`, `Ashby`, `Lever`, `YC Work at a Startup`, `LinkedIn`), minimum match threshold (`≥ 80%`).
5. **Agent Autonomy:** Human-in-the-loop toggles per action (`Move Kanban cards`, `Draft follow-up replies`, `Generate tailored resumes`, `Log memory rules` → `Ask before acting` vs `Auto-run`).

### 3.2 Populate Global `AiDrawer` (`components/ai/ai-drawer.tsx`)
Replace the empty `<div />` with a compact, route-aware Orion sidekick:
- **Context chip** at top reading `usePathname()` + `useSearchParams()` (e.g., `Viewing · Pipeline`, `Viewing · Anthropic — Staff Product Engineer`).
- **3 contextual quick-action buttons** tailored to the active route (e.g., on `/pipeline`: *"Find stalled cards"*, *"Draft overdue follow-ups"*, *"Summarize interview pipeline"*; on `/resumes`: *"Suggest tweaks for Anthropic"*, *"Audit resume gaps"*).
- **Working lightweight chat thread** with canned context-aware replies + `"Open full Orion →"` link to `/orion`.

### 3.3 Make `/orion` Genuinely Agentic (`components/ai/orion-workspace.tsx` & `orion-chat.tsx`)
- **Job-search empty state:** Replace blank greeting with 4 BagChase starter prompts (*"Triage my overnight high-match jobs"*, *"Prep me for Friday's Anthropic loop"*, *"Draft follow-up for Stripe offer call"*, *"Find warm intros at Cursor"*).
- **CRM Context Attachment Picker (`@` button / menu):** Attach any Pipeline card, Discovered Job, Resume variant, Contact, or Email thread as a compact pill above the composer.
- **Human-in-the-Loop Action Proposal Cards:** When responding to job-search prompts, render clean minimalist approval cards (`Proposed action: Move Ramp → Interviewing` / `Proposed draft: Reply to Lauren Cho at Stripe`) with **`Approve`**, **`Edit`**, and **`Dismiss`** buttons that update local state and show an `"Approved"` receipt!

### 3.4 Global Command Palette (`⌘K`) (`components/command-palette.tsx`)
Mount inside `AppShell` (`⌘K` / `Ctrl+K` shortcut + subtle trigger in `AppHeader`):
- Instant fuzzy search across **Pages**, **Opportunities/Companies**, **Discovered Jobs**, **Contacts**, **Email Threads**, **Resumes**, and **Cover Letters**—routing directly with the Wave 2 query params.

---

## Wave 4 — Minimalist PRD Gap Closure Per Page

**Goal:** Close every remaining functional gap from [`docs/requirements.md`](./requirements.md) while preserving our quiet, uncluttered visual craft.

### 4.1 `/resumes` (`components/resumes/resumes-workspace.tsx`)
- **Strengths & Gaps in `Tailor`:** Add a compact, single-row 2-column hairline strip above the tweak checklist (`Strengths` with emerald dots | `Gaps` with muted/amber dots + Technical/Scope/Context mono sub-scores) and quiet `Select all / Clear` links.
- **Full inline editing in Resume Viewer:** Make `Headline`, `Experience bullets` (click-to-edit + add/remove bullet), and `Skills` editable inline alongside `Summary`, with a subtle `"Click any section to edit"` hint.
- **Realistic formats:** Accept `.pdf`, `.docx`, `.md`, `.txt` in `NewResumeDialog` upload dropzone, and add `Print / Save PDF` (`window.print()`) alongside `Export .md`.
- **Context Library:** Add inline edit on existing items, a quiet category dropdown filter (`All`, `Highlights`, `Skills`, `Preferences`, `Dealbreakers`, `Goals`, `Notes`), and subtle destructive-tinted text for `Dealbreakers`.

### 4.2 `/cover-letters` (`components/cover-letters/cover-letters-workspace.tsx`)
- **File Upload:** Add a quiet `Upload file (.pdf, .docx, .md, .txt)` button inside the inline `+ Add template` and `+ Add sample` forms (extracting text for `.md`/`.txt` and creating a clean preview entry for `.pdf`/`.docx`).
- **Protect Manual Edits:** Track `isDirty` in Studio—if the user has edited prose manually, show a quiet `"Edited · Reset"` link and require clicking **`Regenerate`** rather than silently overwriting edits when changing dropdowns.
- **Voice DNA Micro-Summary:** In the `Voice` tab header box, surface corpus word count, directness score, and top 3 detected signature patterns in clean Geist Mono, and allow clicking any writing sample row to expand its full text.
- **Custom Role Drafting:** Add `"Custom role…"` option in the Studio Job dropdown so users aren't limited to 5 static roles.

### 4.3 `/goals` (`components/goals/goals-workspace.tsx` & `lib/goals/data.ts`)
- **Target Roles & Companies section:** Add a clean, minimalist hairline section directly below the Quotas ledger for structured career targets (`Target roles`, `Dream companies`, `Comp floor`, `Work mode`) with inline `+ Add` / `×` editing—closing the second half of PRD §6 Goal Builder.
- **Fix Monthly Cadence Semantics:** When switched to `Monthly`, update the bottom accountability strip to **Monthly accountability** (last 6 months), streak in months (`2m`), and accurate days remaining (`28d · Ends Dec 31` relative to Dec 3).
- **Discoverable Controls & Deep Links:** Keep `−` / `+` buttons subtly visible (`opacity-45 group-hover:opacity-100`) for touch devices; allow choosing `Source` (`Pipeline`, `Network`, `Gmail`, `Resumes`, `Custom`) and `Unit` when adding a quota; make each quota's source label a link to its corresponding page.

### 4.4 `/jobs`, `/pipeline`, `/inbox` & `/network` Polish
- **`/jobs`:** Make Autopilot cadence (`Every 6h` / `Daily` / `Manual`), job sources checklist, and Agent Memory edit/delete interactive inside the `Autopilot & Memory` modal; add a clean `+ Add job URL` dialog; allow saving `"Less like this"` feedback immediately without forcing extra fields.
- **`/pipeline` & `/inbox`:** Replace hardcoded `In 2d` / `Remind 2d` follow-up reminders with a quiet preset/date picker (`Tomorrow`, `In 2d`, `Next Mon`, `<input type="date">`); add a `"Link to role"` selector in `/inbox`'s `ThreadReader` header; add a subtle `"Mirror voice"` profile selector next to `"Use AI draft"` in `/inbox` and in `/network`'s `OutreachDialog`.
- **`/network`:** Make `RelationshipGraph` dynamically compute `viewHeight` from `Math.max(bridges.length, targets.length)` so 12+ contacts never overlap, and add an `+ Add contact` dialog.

---

## Verification & Acceptance Plan

After each wave (and at completion), run the following checks:

1. **Static & Build Checks:**
   - `npx tsc --noEmit` → 0 errors across the entire repo.
   - `npm run lint` → 0 errors, 0 warnings across all routes and components.
   - `npm run build` → clean static/dynamic production build with zero `useSearchParams` Suspense errors.
2. **Dead Link & Code Audit:**
   - Confirm `/settings` renders cleanly (0 404s from `NavUser` or sidebar).
   - Confirm 0 unimported orphan components remain in `components/resumes/` or `components/cover-letters/`.
   - Confirm browser tab titles render `"<Page> | BagChase"` with zero `"— BagChase | BagChase"` duplication.
3. **End-to-End Flow Walkthroughs:**
   - `/` Dashboard → click a discovered job → opens `/jobs?job=...` drawer → promote `+` → toast links to `/pipeline?card=...`.
   - `/pipeline?card=opp-anthropic` → opens Anthropic inspector → click `Tailor CV` → opens `/resumes?tab=tailor&role=...` → generate tailored variant → click `Write cover letter` → opens `/cover-letters?job=...` → click `Attach in Inbox` → opens `/inbox?opportunity=...`.
   - `/pipeline` → click a contact → opens `/network?company=...&contact=...` → draft outreach with Voice Mirroring → open in `/inbox`.
   - Press `⌘K` from any route → search `"Anthropic"` or `"Stripe"` → jump directly to any linked entity.
   - Open global Sparkle `AiDrawer` on 3 different routes → verify route-aware context chip and interactive quick actions.

---

## Projected Grade Impact

| Category | Current | Target | Key Drivers |
| --- | :---: | :---: | --- |
| **Pages Average (9 routes + `/settings`)** | 76.8 (C+) | **92+ (A-)** | Restored minimalist PRD flows on `/resumes`, `/cover-letters`, `/goals`, `/orion`, `/` |
| **App Shell & Global AI Drawer** | 68 (D+) | **93+ (A)** | Working `AiDrawer`, `/settings`, `⌘K` palette, mobile padding & title fixes |
| **Cross-Page Integration & Cohesion** | 63 (D) | **94+ (A)** | Canonical mock data + full URL-param deep linking across every seam |
| **Weighted Overall** | **73.4 (C)** | **93+ (A)** | Unified, minimalist, end-to-end agentic job-search CRM |
