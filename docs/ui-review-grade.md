# BagChase — Adversarial UI/UX Review & Grade Report

**Date:** December 3, 2026  
**Scope:** Full UI/UX, requirements coverage, task-flow usability, and cross-page integration audit against [`docs/requirements.md`](./requirements.md).  
**Review Ground Rules:** Backend/API persistence, real LLM calls, and live OAuth/cron execution are explicitly **out of scope**. Every critique below targets **UI completeness, user-flow friction, interactive affordances, layout/visual consistency, and cross-page cohesion**.

---

## Executive Summary & Overall Grade

| Category | Score | Letter Grade |
| --- | :---: | :---: |
| **Pages Average (9 routes)** | 76.8 / 100 | **C+** |
| **App Shell & Global AI Drawer** | 68 / 100 | **D+** |
| **Cross-Page Integration & Cohesion** | 63 / 100 | **D** |
| **Weighted Overall Grade** *(70% Pages · 15% Shell · 15% Integration)* | **73.4 / 100** | **C** |

### Verdict
BagChase has **genuinely strong standalone UI craft on four core operational pages** — `/pipeline` (B+), `/jobs` (B+), `/inbox` (B), and `/network` (B). Those screens feel calm, dense, keyboard-friendly, and thoughtfully tailored to a power-user job search.

However, the product currently behaves like **nine disconnected prototypes sharing a sidebar**, not an integrated agentic CRM:

1. **Near-zero cross-page integration:** Across all 9 pages, there are only **5 cross-page `<Link>`s** outside the sidebar (4 in Pipeline's detail panel, 1 in Inbox's thread reader), and **0 of them pass context** (query params/state). **0 pages read `useSearchParams`**, even though Pipeline's "Copy link" button explicitly generates `/pipeline?card=<id>`.
2. **Self-inflicted regressions on `/resumes` and `/cover-letters`:** Both workspaces appear to have been simplified into minimal table views, **orphaning 8 richer components (4,956 lines of dead code)** in `components/resumes/` and `components/cover-letters/`. In the process, explicit PRD requirements — **Strengths & Gaps in Resume Tailoring**, **file upload for Cover Letter templates/samples**, **full resume bullet editing**, and **Voice DNA analytics** — were silently dropped from the rendered UI.
3. **The "Agentic" surfaces are hollow:** The global `AiDrawer` (accessible from every page's header) opens to an **empty blank `<div />`**, and `/orion` is a generic chat shell with zero BagChase context, zero suggested job-search prompts, zero CRM entity attachment, and zero human-in-the-loop approval UX.
4. **Dead navigation & inconsistent personas:** Clicking **Settings** in the user menu hits a **404** (`app/settings/page.tsx` does not exist), and the app's mock data describes **four different candidates** (`Jordan Ellis`, `Alex Rivera`, `Alex Chen`, `Account`) with contradictory company/contact assignments across pages.

---

## Grading Rubric

Each page is graded on 4 equally weighted UI/UX dimensions (25 pts each):
1. **Requirements Coverage:** Are all user flows described in `docs/requirements.md` present in the UI?
2. **Task Flow & Friction:** How effortless, clear, and error-tolerant is it to complete real job-search tasks?
3. **UI Craft & Affordances:** Hierarchy, responsiveness, interactive clarity, and absence of dead/broken controls.
4. **Cross-Page Integration:** Seamless context handoff to and from neighboring pages in the workflow.

### Scorecard at a Glance

| Surface / Page | Route | Coverage (25) | Flow & Ease (25) | Craft (25) | Integration (25) | Total | Grade |
| --- | --- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Pipeline** | `/pipeline` | 22 | 23 | 24 | 19 | **88** | **B+** |
| **Jobs** | `/jobs` | 22 | 22 | 24 | 18 | **86** | **B+** |
| **Inbox** | `/inbox` | 20 | 22 | 24 | 18 | **84** | **B** |
| **Network** | `/network` | 22 | 21 | 23 | 17 | **83** | **B** |
| **Cover Letters** | `/cover-letters` | 19 | 19 | 20 | 16 | **74** | **C** |
| **Dashboard** | `/` | 19 | 18 | 22 | 14 | **73** | **C** |
| **Goals** | `/goals` | 16 | 19 | 21 | 15 | **71** | **C-** |
| **Resumes** | `/resumes` | 17 | 17 | 20 | 16 | **70** | **C-** |
| **Orion** | `/orion` | 13 | 16 | 21 | 12 | **62** | **D** |
| **App Shell & AI Drawer** | Global | 15 | 17 | 19 | 17 | **68** | **D+** |
| **Cross-Page Cohesion** | System | 16 | 16 | 18 | 13 | **63** | **D** |

---

## Requirements Traceability Matrix

| PRD Requirement (`docs/requirements.md`) | Expected UI Flow | Current Status | Gap Summary |
| --- | --- | :---: | --- |
| **1. Remote Status & Location Extraction / Filtering** | Normalize & filter by remote status and geography | **Partial** | `/jobs` has Remote multi-select + 4 hardcoded cities (including redundant "Remote"); `/pipeline` mislabels Remote filter as "Location" and has no city filter. |
| **1. Salary Filtering** | Filter jobs by compensation range | **Built** | Clean dual-thumb sliders on `/jobs` (`$150k–$350k`) and `/pipeline` (`$150k–$300k`), though bounds are hardcoded and mismatched between pages. |
| **2. User Context Library** | Store resumes + personal context (highlights, preferences, skills, dealbreakers, goals, notes) | **Partial** | Present on `/resumes` Context tab, but stripped down: no edit flow, no category filter/search, no weights/tags, no dealbreaker callout. |
| **2. Job Match Score (Strengths & Gaps)** | Score roles + surface strengths & gaps | **Partial** | Well built in `/jobs` drawer and `/pipeline` detail panel, but **completely missing** from `/resumes` Tailor tab and `/` Dashboard jobs table. |
| **3. Resume Selection, Tweaks & Generation** | Recommend best resume, preview/select tweaks, save tailored version | **Partial** | Selection + tweak diffs + generation work on `/resumes`, but generated resumes are read-only except for Summary, no PDF/DOCX import/export, and no custom JD input. |
| **4. Cover Letter Templates & Examples** | Generate from user-**uploaded** templates & past examples | **Partial** | Generation + template library work, but active `/cover-letters` UI dropped file upload (`.md`/`.txt`) — paste-only. |
| **4. Prose Style Mirroring (Letters + Outreach)** | Analyze writing samples; mirror tone in cover letters **and other written outreach** | **Partial** | Basic samples table + cliché blocker exist on `/cover-letters`, but Voice DNA panel was dropped, and style mirroring is **absent from `/network` outreach and `/inbox` replies**. |
| **5. LinkedIn Contacts, Relationship Graph & Warm Paths** | Surface connections, visualize warm paths, Unipile/GTM integration | **Built** | Strong 3-tier SVG graph, alternate bridges, Directory, Outreach dialog, and Unipile/GTM config dialog on `/network`. |
| **6. Kanban Progress Tracker** | Track stages (`Saved → Applied → Outreach → Interviewing → Offer → Closed/Lost`) | **Built** | Excellent pointer + keyboard DnD board on `/pipeline` with Stage/Track views and rich card inspector. |
| **6. Follow-Up Reminders** | Automated & manual reminders across apps, emails, referrals | **Partial** | Hardcoded `+2d` snooze / `"In 2d"` on `/pipeline` and `"Remind 2d"` on `/inbox`; no date picker, no unified reminder queue (Dashboard Tasks is disconnected). |
| **6. Goal Builder** | Define structured goals (weekly apps, outreach targets, **target roles/companies**) | **Partial** | `/goals` only supports numeric quotas — **zero UI for target roles, target companies, or milestone goals**. |
| **6. KPI Dashboard** | App volume, response rates, interview conversion, **follow-up adherence**, goal attainment | **Partial** | `/` shows volume, response rate, interview conv., and weekly goal, but **omits follow-up adherence** despite computing it in data. |
| **7. Gmail Sync & Card Association** | Connect Gmail, associate threads with job cards, detect status updates, assist follow-ups | **Partial** | `/inbox` has great triage, stage detection, and replies, but **no Gmail connect/settings UI** and **cannot link/re-link a thread to a job card** from the reader. |
| **Autopilot Jobs Inbox & Agent Memory** | Configurable cron, job sources, threshold gating, one-click promotion, feedback → persistent memory | **Partial** | Threshold gating, one-click `+`, swipe-up feedback, and memory viewer exist on `/jobs`, but **cadence/sources aren't configurable** and **memory entries can't be edited or deleted**. |

---

## Global Audit: App Shell, Navigation & AI Drawer — **D+ (68/100)**

**Files reviewed:** `app/layout.tsx`, `components/app-shell.tsx`, `components/app-sidebar.tsx`, `components/app-header.tsx`, `components/app-main.tsx`, `components/app-shared.tsx`, `components/nav-user.tsx`, `components/ai/ai-drawer.tsx`

### What Works
- Clean collapsible icon sidebar with logical `Workspace` vs `Toolkit` grouping.
- Sticky translucent topbar with breadcrumbs, theme switcher, and push-aside resizing architecture for the right-hand AI drawer.

### Adversarial Findings
1. **Global AI Drawer is completely empty (`components/ai/ai-drawer.tsx:84`):** Every page exposes a prominent Sparkle button in the top-right header (`AiDrawerTrigger`). Clicking it slides open a resizable 400px panel containing literally `<div className="flex flex-1 flex-col p-4" />`. Even in UI-only mode, this is a glaring broken affordance — it should house a compact, page-aware Orion chat + quick contextual actions (e.g., *"Score this role"*, *"Draft follow-up"*, *"Summarize pipeline"*).
2. **Broken 404 link to `/settings` (`components/nav-user.tsx:93`, `components/app-shared.tsx:97`):** The user menu links directly to `/settings` and registers it in `unlistedNavLinks`, but `app/settings/page.tsx` does not exist. Meanwhile, integration configs are scattered: Unipile/GTM lives in a modal on `/network`, Autopilot lives in a modal on `/jobs`, and Gmail settings don't exist anywhere.
3. **Mobile layout breakage in `AppMain` (`components/app-main.tsx:39`):** Non-full-bleed routes (`/`, `/goals`, `/resumes`, `/cover-letters`) hardcode `px-[77px]` at all breakpoints (designed to align with desktop breadcrumbs). On a 375px phone screen, 154px is consumed by horizontal padding, crushing tables and KPI grids into a 221px column.
4. **Split visual architecture across peer pages:** Five pages are full-bleed with slim `h-12` toolbars (`/jobs`, `/pipeline`, `/network`, `/inbox`, `/orion`), while four are scrollable padded documents with `h1` page headers (`/`, `/goals`, `/resumes`, `/cover-letters`). Icon libraries are also mixed (`@untitledui/icons` vs `lucide-react`), creating subtle stroke-weight and visual inconsistencies.
5. **Double browser tab titles (`app/jobs/page.tsx:5`, `app/orion/page.tsx:5`):** `app/layout.tsx` defines `title.template = "%s | BagChase"`, but `/jobs` and `/orion` set `title: "Jobs — BagChase"` and `"Orion — BagChase"`, producing `"Jobs — BagChase | BagChase"`.
6. **No global search / command palette (`⌘K`):** In a CRM spanning Jobs, Pipeline cards, Contacts, Emails, Resumes, and Cover Letters, users have no fast way to jump to `"Anthropic"` or `"Stripe"` across workspaces.

---

## Page-by-Page Adversarial Review

### 1. Pipeline (`/pipeline`) — **B+ (88/100)**
**Files:** `components/pipeline/pipeline-board.tsx`, `pipeline-toolbar.tsx`, `pipeline-card.tsx`, `opportunity-detail-panel.tsx`, `add-opportunity-dialog.tsx`, `lib/pipeline/data.ts`

**What Works**
- Best interactive craft in the app: smooth pointer drag-and-drop with velocity tilt, edge auto-scroll, and full keyboard card-lifting/movement (`Space` + arrows + `Esc` revert) with ARIA live announcements.
- Stage columns vs Track swimlanes toggle (`Stages` / `Tracks`) with WIP limit indicators (`4/5`).
- Crisp 3-line cards that avoid clutter while surfacing match score, comp range, remote status, and one urgent cue (`Overdue` / `Today` / `Replied`).
- Comprehensive slide-over `OpportunityDetailPanel` with `J`/`K` card stepping, editable stage/priority/track/work mode/resume/cover letter status, follow-up snooze/complete, strengths & gaps, linked Gmail snippet, contacts, checklist, and notes/activity log.

**Adversarial Critiques**
- **Outbound links drop all context (`opportunity-detail-panel.tsx:647-714`):** The 4 links (`Tailor CV → /resumes`, `Letter → /cover-letters`, `Open graph → /network`, `Inbox → /inbox`) are bare routes. Clicking `Tailor CV` from Anthropic's card dumps you onto `/resumes` with the default Variants tab and Stripe selected — forcing the user to re-find Anthropic manually.
- **"Copy link" generates a broken deep link (`opportunity-detail-panel.tsx:96`):** Copies `/pipeline?card=opp-stripe`, but `PipelineBoard` never reads `useSearchParams()`, so opening that URL does not select the card.
- **Misleading `"Location"` filter (`pipeline-toolbar.tsx:124-202`):** Labeled `"Location"` in the toolbar, yet the dropdown only contains `Remote`, `Hybrid`, and `On-site`. On `/jobs`, that exact control is called `"Remote"` and `"Location"` filters cities. Users cannot filter Pipeline by city.
- **Mismatched comp range ceiling (`pipeline-toolbar.tsx:36`):** Slider maxes out at `$300k` (while `/jobs` goes to `$350k` and Anthropic's role in `/jobs` is `$260k–$340k`).
- **No date picker for Follow-Up Reminders (`opportunity-detail-panel.tsx:198-212`):** Setting a new reminder hardcodes `dueDate: "In 2d"` and snoozing hardcodes `+2d`. Users can't pick `"Next Monday"` or `"Dec 6"` when scheduling around an interview.
- **Rigid opportunity creation & partial editability (`add-opportunity-dialog.tsx`):** No `"Paste job URL to auto-enrich"` field, no salary min/max range inputs (only a single midpoint that synthesizes `±$15k`), and once created, compensation, location, role title, and listing URL cannot be edited in the detail panel.
- **Dead contact rows (`opportunity-detail-panel.tsx:725-755`):** Contacts shown inside the card inspector aren't clickable to view their warm path or initiate outreach.

---

### 2. Jobs (`/jobs`) — **B+ (86/100)**
**Files:** `app/jobs/page.tsx`, `components/jobs/jobs-workspace.tsx`, `job-swipe-up-drawer.tsx`, `lib/jobs/mock-data.ts`

**What Works**
- Directly delivers the PRD's **Autopilot Jobs Inbox** vision: clean scannable list ranked by match score, 3-state `Inbox / Pipeline / Dismissed` switcher, one-click `+` promotion and `×` dismiss, and instant score threshold gating (`≥75%`–`≥90%`).
- `JobSwipeUpDrawer` is well laid out (7/5 split): agent rationale quote, explicit strengths & gaps, full JD overview/responsibilities/requirements, and a dedicated **Agent Feedback** panel with sentiment toggle, quick reason tags, interactive `0–100` user fit score slider (showing live delta vs agent), and free-text notes that append to `Autopilot & Memory`.

**Adversarial Critiques**
- **Autopilot configuration is read-only (`jobs-workspace.tsx:462-524`):** The PRD explicitly calls for a **configurable cadence** (`every 6 hours / daily`), **configured job sources** (Greenhouse/Ashby/Lever, APIs, career pages), and persistent **Agent Memory** management. Inside the `Autopilot & Memory` modal, the cadence (`every 6h`) is static text, job sources aren't listed or configurable at all, and users **cannot edit or delete** a memory entry if they mis-click or their preferences change (e.g., deciding to accept Hybrid roles later).
- **No manual job ingestion:** If a friend emails a job link or the user spots a posting on LinkedIn/YC, there is no `+ Add job URL` button to enrich and score it through BagChase.
- **Hardcoded & redundant Location dropdown (`jobs-workspace.tsx:58-63`):** `LOCATION_OPTIONS` only offers `All locations`, `Remote`, `San Francisco`, and `New York`. Having `Remote` inside `Location` duplicates the `Remote` dropdown immediately to its left, and excludes every other city (Seattle, Austin, Boston, London, etc.).
- **Awkward restore flow in `Dismissed` tab (`jobs-workspace.tsx:675-737`):** Once a job is dismissed, there is no `"Restore to Inbox"` button on the row or in the drawer. The only way back to Inbox is clicking `+` (which sends it to Pipeline) and then clicking `✓` (which moves it back to Inbox).
- **Inert cross-page references in the drawer (`job-swipe-up-drawer.tsx:508-522`):** `recommendedResume` (`Staff Systems Engineer v3`) and `warmPathHighlight` (`You → Alex Rivera → Sarah Chen`) are plain `<span>` tags. Clicking them should jump straight to `/resumes?tab=tailor&job=...` or `/network?company=...`.
- **Feedback friction & non-draggable handle (`job-swipe-up-drawer.tsx:119-120, 368-370`):** Clicking `"Less like this"` without touching tags, slider, or notes leaves `"Save to memory"` disabled with zero explanation. The drawer renders a visual bottom-sheet drag handle (`h-1 w-9`) but has no swipe-down gesture.

---

### 3. Inbox (`/inbox`) — **B (84/100)**
**Files:** `components/inbox/inbox-workspace.tsx`, `thread-list.tsx`, `thread-reader.tsx`, `compose-dialog.tsx`, `lib/inbox/data.ts`

**What Works**
- Feels like a real Superhuman/Linear-inspired mail client: 3-pane layout (Folders/Labels → Thread List → Reader + Inline Composer), bulk selection toolbar, 5-second Undo toast (`Z`), Snooze presets, Schedule Send, Reply / Reply All / Forward, Cc/Bcc, Quick-Attach resumes/cover letters, and a clean shortcuts reference modal (`?`).
- Smart CRM touches: AI-detected stage-update banner (`Move to Offer / Interviewing`), inline pipeline stage switcher in the reader header, and link to `/pipeline`.

**Adversarial Critiques**
- **Missing Gmail Connection & Settings UI:** Requirement 7 centers on connecting Gmail (and PRD Open Questions specifically flag permissions scope: read-only vs drafts vs send). Unlike `/network` (which provides a full Unipile/GTM config dialog), `/inbox` only displays static `"Gmail · 2m ago"` text with **no UI to connect/disconnect an account, configure sync labels/filters, or manage permissions**.
- **Cannot associate or re-link an email thread to a job card:** Requirement 7 requires associating recruiter/company threads with CRM job cards. `ComposeDialog` lets you pick a `Role`, but `ThreadReader` provides **no way to link an unmatched email or fix a mis-matched opportunity card**.
- **Advertised keyboard shortcuts don't work (`thread-reader.tsx:386, 424` vs `inbox-workspace.tsx:495-619`):** Icon tooltips explicitly advertise `Snooze (H)` and `Labels (L)`, yet neither `H` nor `L` is wired in `onKeyDown` or documented in `SHORTCUTS`.
- **Scheduled emails disappear into `Sent` (`inbox-workspace.tsx:429`):** Scheduling an email sets `folder` to `"sent"`, and there is no `"Scheduled"` folder to inspect, edit, or cancel queued sends.
- **Hardcoded 2-day reminder (`thread-reader.tsx:862-878`):** `"Remind 2d"` offers no timeframe choice (1d / 3d / 1w / custom date).
- **Disconnected attachments & AI drafts:** `QUICK_ATTACHMENTS` hardcodes static PDFs for `"Alex Rivera"` instead of reflecting the user's resumes/cover letters, and `"Use AI draft"` pastes a single canned string with no Prose Style Mirroring / tone selector. The company link (`thread-reader.tsx:321`) navigates to bare `/pipeline` without selecting the linked card.

---

### 4. Network (`/network`) — **B (83/100)**
**Files:** `components/network/network-workspace.tsx`, `network-toolbar.tsx`, `relationship-graph.tsx`, `contact-inspector.tsx`, `directory-table.tsx`, `outreach-dialog.tsx`, `integrations-dialog.tsx`, `lib/network/data.ts`

**What Works**
- Directly nails Requirement 5: a crisp, legible 3-tier SVG relationship graph (`YOU → 1ST-DEGREE BRIDGES → 2ND-DEGREE TARGETS`) with glowing emerald active warm paths, dashed alternate routes, and click-to-switch bridge routing in `ContactInspector`.
- Clean switch between `Graph` and `Directory` table views, plus search (`/`), Company/Degree/Role filters, and a dedicated `IntegrationsDialog` covering both **Unipile** and **GTM API** with sync cadence and auto-discovery toggles.
- `OutreachDialog` pre-fills warm-intro and referral drafts with `Concise / Warm / Technical` tone switching and one-click copy/mark-sent.

**Adversarial Critiques**
- **Dialog title bug on 1st-degree `"Check-In"` (`outreach-dialog.tsx:94, 101`):** Clicking `"Check-In"` in `ContactInspector` passes `mode="warm-intro"` for a `degree === 1` contact. `OutreachFormBody` checks `contact.degree === 2 && initialMode === "warm-intro"`, which evaluates to `false`, rendering the title **"Request Direct Referral"** when the user asked for a Check-In.
- **Graph scalability ceiling (`relationship-graph.tsx:35, 102-130`):** `VIEW_HEIGHT` is fixed at `590px` with no pan/zoom or dynamic SVG height. With 12+ bridges or targets, 48px–56px cards will vertically overlap and become unclickable.
- **No way to add a contact or company manually:** Users can only view pre-synced contacts; there is no `"Add contact"` or `"Lookup LinkedIn URL / company"` flow.
- **Rough edges in `IntegrationsDialog` (`integrations-dialog.tsx:80, 124, 205`):** Displays a developer-facing `"Local UI State"` badge in the header, and API key fields use plain text `<Input>` rather than password-masked inputs with show/hide toggles.
- **Zero cross-page links or Voice integration:** `Target: {targetRole} · {targetCompany}` (`contact-inspector.tsx:130-139`) is dead text instead of a link to `/pipeline` or `/jobs`; `linkedinHandle` isn't a clickable URL; `OutreachDialog` cannot open/send via `/inbox` (Gmail); and it ignores the **Prose Style Mirroring** engine from `/cover-letters` (violating Requirement 4's *"cover letters and other written outreach"*).

---

### 5. Cover Letters (`/cover-letters`) — **C (74/100)**
**Files:** `components/cover-letters/cover-letters-workspace.tsx` *(active)*; **ORPHANED:** `cover-letters-toolbar.tsx`, `generator-studio.tsx`, `templates-library.tsx`, `style-mirroring-engine.tsx`

**What Works**
- Clean 3-tab structure (`Letters`, `Templates`, `Voice`), crisp KPI strip, inline draft status cycling (`Polishing → Ready → Sent`), and a distraction-free centered writing studio with live voice-match %, word count, cliché detection, and one-click cliché scrubbing.

**Adversarial Critiques**
- **Major capability regression via orphaned components (2,668 lines unused):** Four rich components in `components/cover-letters/` are completely disconnected from `cover-letters-workspace.tsx`. As a result, the live page lost:
  - **File upload for templates & writing samples** (Requirement 4 explicitly specifies *"user-uploaded templates and past cover letter examples"* — active UI only offers a small paste textarea).
  - **Voice DNA analytics** (directness score, corpus word count, signature patterns, and ability to expand/read a full writing sample).
  - **Emphasis toggles & Template structure outline guide** in the writing studio.
- **Silent data loss on selector change (`cover-letters-workspace.tsx:471-556`):** Changing Job, Template, Voice Profile, or Intensity inside the Studio immediately runs `synthesize()`, **silently overwriting** any manual prose edits the user wrote, with no confirmation or undo/reset button (the orphaned `GeneratorStudio` had a Reset button!).
- **Locked to 5 hardcoded jobs & `.md`-only export:** Users cannot draft a letter for a newly discovered job or custom role, nor export to PDF/DOCX.
- **Zero integration with Pipeline or Inbox:** Saving a letter as `"Ready"` doesn't link to `/pipeline`, and there is no `"Attach to email"` or `"Open in Inbox"` action.

---

### 6. Dashboard (`/`) — **C (73/100)**
**Files:** `app/page.tsx`, `components/dashboard/dashboard-overview.tsx`, `morning-brief.tsx`, `summary-stats.tsx`, `activity-chart.tsx`, `pipeline-breakdown-pie.tsx`, `dashboard-work-panel.tsx`, `dashboard-tasklist.tsx`, `lib/dashboard/data.ts`

**What Works**
- Calm, editorial morning-command-center aesthetic: concise prose brief, 4-card KPI strip, custom responsive monotone SVG line chart (`Applications / Responses / Interviews / Outreach / Match score` across `1W / 1M / 3M / All`), interactive donut chart (`By stage / By work mode / By track`), and a clean tabbed `Jobs / Tasks` work table.

**Adversarial Critiques**
- **Complete navigation dead-end (0 links):** A dashboard's primary job is triage and routing. Yet **nothing on `/` is clickable to navigate anywhere**:
  - You cannot click a discovered job row to see its match rationale, strengths, gaps, warm paths, or recommended resume — even though `DiscoveredJob` already has all those fields (`matchNote`, `recommendedResume`, `warmPaths`, `topConnection`) sitting unused in `lib/dashboard/data.ts:98-113`!
  - You cannot click a task row (`"Reply to Stripe Billing UI recruiter thread..."`, `"Approve 3 AI-suggested resume tweaks for Ramp..."`) to jump to `/inbox`, `/resumes`, `/network`, or `/cover-letters` — clicking the text just crosses it off! Even `task.sourceTag` (`"Gmail thread"`, `"LinkedIn 2nd"`) and `task.category` are hidden from the UI.
  - KPI cards and Pipeline donut slices don't link to `/pipeline` or `/goals`.
- **Missing mandated KPI (`docs/requirements.md` §6):** Requirements explicitly require **follow-up adherence** on the KPI Dashboard. `lib/dashboard/data.ts:892-931` actually calculates `followUpAdherencePct` AND populates `followUpAdherence` on every time-series point, yet neither `SummaryStats` nor `SearchActivityChart`'s `VIEWS` dropdown renders it!
- **Internal metric contradiction:** `SummaryStats` shows `Applications · 7d: 12` right next to `Weekly goal: 8/10` (`lib/dashboard/data.ts:881, 895`). `MorningBrief` hardcodes `"6 new roles overnight"` in prose (`morning-brief.tsx:66`) rather than reading the count.
- **Minimal task creation (`dashboard-tasklist.tsx:42-58`):** Adding a task only captures a title string — company is hardcoded to `"—"`, due is hardcoded to `"Today"`, and there is no reminder date picker or opportunity link.
- **Accessibility / motion nit (`morning-brief.tsx:84-104`):** Typewriter reveal replays on every mount/navigation without respecting `prefers-reduced-motion`.

---

### 7. Goals (`/goals`) — **C- (71/100)**
**Files:** `app/goals/page.tsx`, `components/goals/goals-workspace.tsx`, `lib/goals/data.ts`

**What Works**
- Crisp, low-noise quota ledger with smooth inline click-to-edit targets (`EditableTarget`), hover `-`/`+` actual adjusters, live attainment/pace recalculation (`Hit / On pace / Behind`), accountability streak, and 6-week history strip.

**Adversarial Critiques**
- **Missing half of the Goal Builder requirement (`docs/requirements.md` §6):** The PRD specifies *"define structured job search goals (e.g., weekly applications, networking outreach targets, **target roles/companies**) and track progress against them."* `/goals` has **zero UI for defining target roles, target companies, target comp bands, or milestone goals** — it is solely a numeric activity counter.
- **Underpowered `"Add quota"` flow (`goals-workspace.tsx:205-226`):** Creating a goal hardcodes `source: "Custom"` and `unit: "items"`. Users cannot bind a goal to a BagChase metric source (`Pipeline`, `Network`, `Gmail`, `Resumes`) or specify a unit.
- **Broken Monthly cadence semantics (`goals-workspace.tsx:271-293, 500-551`):** Switching the tab to `"Monthly"` still shows `"Weekly accountability"` cards at the bottom, still displays `Accountability streak` in weeks (`4w`), and shows hardcoded `Period remaining: 12d / Ends Dec 31` (contradicting the app's Dec 3 date).
- **Hover-only +/- controls hurt touch/discoverability (`goals-workspace.tsx:426, 437`):** Decrement/increment buttons are `opacity-0` until row hover, making it non-obvious on touchscreens or first visit how to update progress.
- **Dead source tags:** Each quota displays `Pipeline`, `Network`, `Warm paths`, `Gmail`, or `Resumes` as non-interactive text instead of linking directly to the workspace where the user can close a `"Behind"` gap (e.g., `Tailored resumes: 4/8 Behind` → click to open `/resumes`).

---

### 8. Resumes (`/resumes`) — **C- (70/100)**
**Files:** `components/resumes/resumes-workspace.tsx`, `new-resume-dialog.tsx` *(active)*; **ORPHANED:** `resumes-toolbar.tsx`, `resume-library-panel.tsx`, `role-tailoring-studio.tsx`, `candidate-context-panel.tsx`

**What Works**
- Clean 3-tab model (`Variants`, `Tailor`, `Context`), live variant ranking (`(Best)`), expandable before/after tweak diffs with projected match-score lift (`88% → 95%`), tailored variant generation, and a solid `NewResumeDialog`.

**Adversarial Critiques**
- **Severe regression via orphaned components (2,288 lines unused):** Four richly built components sit unused in `components/resumes/`. The simplified `resumes-workspace.tsx` dropped critical PRD requirements:
  - **Strengths & Gaps completely missing from Tailor tab (`resumes-workspace.tsx:528-738`):** Requirement 2 explicitly requires highlighting strengths and gaps alongside the match score. The active Tailor view shows only a raw score (`88% → 95%`) and tweak rows — no strengths, no gaps, no Technical/Scope/Context sub-scores, no rationale for why the recommended resume won, and no `"Select all / Clear"` bulk toggle. (All of this exists in the orphaned `RoleTailoringStudio`!)
  - **Resume document view is mostly read-only (`resumes-workspace.tsx:294-370`):** Opening a variant renders only `Summary` as an invisible borderless `<textarea>` (no visual hint it's editable), while `Headline`, `Experience bullets`, `Skills`, and `Education` are static uneditable text! Users cannot manually refine a tailored resume after generating it. (Full editing exists in the orphaned `ResumeLibraryPanel`!)
  - **Stripped-down Context Library (`resumes-workspace.tsx:741-874`):** Users cannot **edit** an existing context item (must delete and re-add), cannot search or filter by category (`highlights`, `skills`, `preferences`, `dealbreakers`, `goals`, `notes`), cannot assign impact weights or tags, and `dealbreakers` have zero visual warning styling. (All of this exists in the orphaned `CandidateContextPanel`!)
- **Unrealistic resume upload/export formats (`new-resume-dialog.tsx:210`, `resumes-workspace.tsx:289`):** Upload only accepts `.md`/`.txt` (almost no real job seeker has their resume as Markdown — `.pdf` and `.docx` upload affordances are essential), and export is `.md` only (no PDF/DOCX export or print-styled preview).
- **Hardcoded target roles & zero cross-page handoff:** Tailor dropdown only lists 4 static roles (`TARGET_ROLES`) — cannot tailor for a job from `/jobs` or paste a custom JD, and has no link to `/cover-letters` or `/pipeline`.

---

### 9. Orion (`/orion`) — **D (62/100)**
**Files:** `app/orion/page.tsx`, `components/ai/orion-workspace.tsx`, `orion-chat.tsx`, `orion-conversation-list.tsx`, `model-picker.tsx`

**What Works**
- Polished, calm chat layout with collapsible searchable conversation sidebar, clean typography, auto-growing composer, disk file upload, and `Fast / Balanced / Deep` model picker.

**Adversarial Critiques**
- **Zero BagChase domain identity:** Strip the sidebar and `/orion` is a generic LLM chat box. There are **no job-search prompt starters** (e.g., *"Triage my 7 overnight jobs"*, *"Prep me for Anthropic's final loop"*, *"Draft follow-up for overdue Ramp recruiter email"*), no capability overview, and no visible connection to the user's pipeline, resumes, or memory.
- **Cannot reference CRM context:** Users can attach a local file, but there is **no `@mention` or CRM context picker** to attach a Pipeline card, Discovered Job, Resume variant, Contact, or Email thread to a conversation.
- **Missing the entire "Agentic" approval paradigm:** `docs/requirements.md` describes an **agentic CRM** with human-in-the-loop actions (moving Kanban cards, drafting follow-ups, generating tailored resumes, updating Agent Memory). `/orion` has **no tool-use cards, no proposed-action approval UI (`Approve / Edit / Dismiss`), and no agent activity log**.
- **Confusing overlap with empty global `AiDrawer`:** Having both a full `/orion` route and a global `Assistant` drawer makes sense *only* if the drawer is a page-aware sidekick sharing threads/state with `/orion`. Right now the drawer is blank and `/orion` is context-blind.
- **Minor UI defects:** Double title (`"Orion — BagChase | BagChase"`), dead `"Read aloud"` speaker icon (`orion-chat.tsx:378-385`) with no `onClick` handler, and no `prefers-reduced-motion` check on entrance animations.

---

## Cross-Page Integration & Architecture Audit — **D (63/100)**

### 1. Link Graph Audit (9 Disconnected Islands)
A full grep of every `href=` across `app/` and `components/` confirms only **5 cross-page links** exist outside the global sidebar/topbar:

| Source Page | Outbound Cross-Page Links | Passes Entity Context? | Reads Incoming URL Context? |
| --- | --- | :---: | :---: |
| `/` Dashboard | **0** | N/A | No |
| `/goals` | **0** | N/A | No |
| `/jobs` | **0** | N/A | No |
| `/pipeline` | 4 (`/resumes`, `/cover-letters`, `/network`, `/inbox`) | **No** (bare paths) | **No** (even `?card=` from its own Copy Link!) |
| `/inbox` | 1 (`/pipeline`) | **No** (bare path) | No |
| `/network` | **0** | N/A | No |
| `/resumes` | **0** | N/A | No |
| `/cover-letters` | **0** | N/A | No |
| `/orion` | **0** | N/A | No |

### 2. Core End-to-End User Journeys Currently Broken at Page Seams
Try walking through the primary BagChase job-search loop as a user:
1. **Discover → Evaluate → Promote (`/jobs` → `/pipeline`):** User promotes `Stripe` (`+`) in `/jobs` → no toast with `"View in Pipeline →"`, and Stripe's drawer has no way to jump to the recommended resume or warm path.
2. **Opportunity → Application Kit (`/pipeline` → `/resumes` → `/cover-letters` → `/inbox`):** User opens `Anthropic` on `/pipeline`, clicks `Tailor CV` → lands on `/resumes` **Variants** tab with no Anthropic context. Generates tailored resume → no `"Write Cover Letter for Anthropic →"` CTA. Writes cover letter → no `"Attach & Email Recruiter →"` CTA.
3. **Opportunity → Warm Intro (`/pipeline` → `/network` → `/inbox`):** User opens `Cursor` on `/pipeline`, clicks `Open graph` → lands on `/network` defaulting to `Elena` (Anthropic) instead of filtering to `Cursor`. Drafts outreach in `/network` → cannot use Voice Mirroring profile or send/track in `/inbox`.
4. **Daily Command Loop (`/` → anywhere):** User reads Morning Brief & Tasks on `/` (`"Follow up with Anthropic recruiter"`, `"Approve 3 resume tweaks for Ramp"`) → cannot click a single item to perform the work.

### 3. Entity & Persona Fragmentation Across Mock Data
Because each page was built with isolated mock files instead of a shared UI data layer, the app tells contradictory stories as you click through the sidebar:
- **4 different candidate identities:** `Jordan Ellis` (`/resumes`), `Alex Rivera` (`/inbox` quick-attachments — who is simultaneously a **1st-degree Linear Founding Engineer** on `/pipeline` & `/`!), `Alex Chen` (`/network`), and `Account` (`NavUser`).
- **Contradictory contacts & companies:** `Priya Nair` is DX Lead at **Vercel** on `/pipeline` & `/`, but Staff PM at **Stripe** on `/network`. `Devon Park` is Eng Lead at **Modal** on `/pipeline` & `/`, but Staff Eng at **Stripe Billing** on `/cover-letters`.
- **Contradictory role states:** `Stripe` is simultaneously in `Offer` (`/`, `/pipeline`, `/inbox`), brand-new in `Inbox` under a different title (`/jobs`), and a Hybrid SF `Checkout & Elements` role (`/cover-letters`).
- **Mismatched resume variant names:** `"AI Systems" / "Product Eng" / "Staff Full-Stack"` (`/`, `/pipeline`, `/cover-letters`) vs `"Staff Systems Engineer" / "Founding Full-Stack Engineer" / "AI Product Engineer"` (`/jobs`, `/resumes`).

### 4. Dead / Orphaned Code Inventory (4,956 Lines)
Two directories contain full alternate implementations that are completely unimported:
- `components/resumes/`: `resumes-toolbar.tsx` (503L), `resume-library-panel.tsx` (676L), `role-tailoring-studio.tsx` (613L), `candidate-context-panel.tsx` (496L) — **2,288 lines unused**.
- `components/cover-letters/`: `cover-letters-toolbar.tsx` (370L), `generator-studio.tsx` (825L), `templates-library.tsx` (707L), `style-mirroring-engine.tsx` (766L) — **2,668 lines unused**.

---

## Prioritized Action Plan (Path from C → A)

### P0 — Fix Broken Affordances & Regressions First
1. **Wire or remove the global `AiDrawer` (`components/ai/ai-drawer.tsx`):** Render a compact, page-context-aware Orion sidekick inside the drawer (showing current route/entity chip + 3 contextual quick actions + composer) so the top-right Sparkle button isn't a blank panel.
2. **Build `/settings` (or route Settings cleanly):** Create `app/settings/page.tsx` consolidating Candidate Profile, Gmail Integration, Unipile/GTM APIs, Autopilot Cron & Job Sources, and Agent Autonomy preferences — eliminating the 404 and unifying scattered config modals.
3. **Restore missing PRD flows on `/resumes` and `/cover-letters` (and delete orphaned code):**
   - On `/resumes`: restore **Strengths & Gaps + sub-scores** in Tailor, full section editing (bullets/skills/headline) in Variants, edit/filter/dealbreaker UI in Context, and PDF/DOCX upload/export affordances.
   - On `/cover-letters`: restore **file upload** for templates/samples, **Voice DNA** summary + full-text sample expansion, and add a confirmation/undo guard before `synthesize()` overwrites manual edits.
   - Delete whichever component set is not used so the repo doesn't carry 5,000 lines of dead UI.
4. **Fix responsive padding & title bugs:** Replace `px-[77px]` on mobile in `AppMain` with `px-4 md:px-[85px]`; fix double `"— BagChase"` titles on `/jobs` and `/orion`; fix the `"Request Direct Referral"` title bug on 1st-degree `"Check-In"` in `OutreachDialog`; wire `H`/`L` shortcuts (or remove from tooltips) in `/inbox`.

### P1 — Connect the Pages Into One Cohesive CRM
5. **Add URL-param context handoff across all workspaces:**
   - `/pipeline?card=<id>` auto-opens `OpportunityDetailPanel` (fixes Copy Link too).
   - `/resumes?tab=tailor&role=<id>` pre-selects the role & switches to Tailor.
   - `/cover-letters?job=<id>` opens Studio pre-loaded for that job.
   - `/network?company=<name>&contact=<id>` filters the graph and focuses the contact.
   - `/inbox?thread=<id>` or `?opportunity=<id>` opens the matching thread.
6. **Turn `/` Dashboard into a real routing hub:** Make every discovered job row open a quick preview or link to `/jobs`, every task link to its target page/entity (`/inbox`, `/resumes`, `/network`, `/cover-letters`), and KPI/donut widgets drill into `/pipeline` and `/goals`. Surface the missing **Follow-up Adherence** KPI.
7. **Unify mock data into a single coherent candidate graph:** One candidate profile, one canonical list of opportunities/companies, one consistent set of resume variant names, and matching contacts/threads across all 9 pages.

### P2 — Complete Remaining PRD Flows
8. **Make `/orion` genuinely agentic:** Add job-search starter prompts, a `@` CRM entity attachment picker (Jobs, Pipeline cards, Resumes, Contacts, Threads), and mock human-in-the-loop action proposal cards (`Move Stripe → Offer [Approve]`, `Save 3 resume tweaks [Review]`, `Add memory rule [Approve]`).
9. **Complete `/goals` Goal Builder:** Add a **Target Roles & Companies** section (target titles, dream companies, comp floor, remote preference) alongside quotas, fix Monthly history/remaining labels, and allow choosing a linked source & unit when adding a quota.
10. **Polish `/jobs` Autopilot & `/inbox` Gmail CRM controls:** Make cron cadence, job sources, and memory edit/delete interactive in `/jobs`; add a `"Restore to Inbox"` button in Dismissed; add an `"Associate with Pipeline Card"` selector in `/inbox` ThreadReader, a `"Scheduled"` folder, and a date picker for follow-up reminders on both `/pipeline` and `/inbox`.
