# Implementation Plan: `/pipeline` — Central GTM Opportunity CRM, Kanban & Full Detail CRUD

Aligned with [`../backend-requirements.md`](../backend-requirements.md) (**Agentic GTM Job-Search CRM**).

---

## 1. Goal & Current State

### Goal
Turn `/pipeline` into the **single source of truth (`opportunities`)** for the entire BagChase Agentic GTM CRM — unifying Jobs discovery, Clay-style Decision-Maker Enrichment (Exa + Hunter.io), Split-Pane Outbound Sequences, Gmail thread auto-sync, Resumes/Cover Letters, AI Browser Application Prompts, structured Interview Rounds, and Dashboard/Goals funnel analytics — with:
1. **Real Persistent Kanban & Fractional Ordering**: Drag-and-drop and keyboard card moves persist `stage`, `track_key`, and fractional `board_position` (`float8`) with optimistic updates, rollback on failure, and an audit log in `stage_transitions` + `opportunity_activities`.
2. **Atomic `BC-XXX` Codes & Unified UUIDs**: Eliminate all disjoint cross-page string IDs and code collisions via `opportunities.id` (UUID) + atomic `user_counters` allocation.
3. **Full Detail Panel CRUD**: Add complete create/edit/delete workflows for **contacts** (plus **Enrich Decision Makers** & **Enroll in Outbound Sequence**), **linked Gmail threads**, **checklist subtasks**, **activity notes**, **tags/URL**, and structured **`interview_events`** (with Orion interview prep).
4. **EA Verification, Dual-Axis Scoring & User-Defined Tracks**: Replace hardcoded SWE tracks (`ai-infra`, `fintech`, `devtools`, `saas`) and SWE resume unions with user-defined `search_tracks` and live `resume_variants`, surfacing EA verification badges, `Fit × Conversion` scores, 4-tier Connection/Affinity pills, and 1-click **Copy AI Browser Prompt**.

### Current State & Concrete Codebase Gaps

| Area | Exact Files & Current Implementation | Bugs / Gaps to Fix |
| :--- | :--- | :--- |
| **Route shell** | [`app/pipeline/page.tsx`](../../app/pipeline/page.tsx) | Renders `<Suspense fallback={null}><PipelineBoard /></Suspense>` with no server-side Supabase hydration and no loading skeleton. |
| **Disjoint IDs & `BC-109`/`BC-107` Mismatch** | [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) (lines 139–162) vs. [`lib/pipeline/data.ts`](../../lib/pipeline/data.ts) (lines 616–617, 739–740, 858–859, 918–919) | `canonical.ts` maps `opp-vercel` → **`BC-109`** and `opp-figma` → **`BC-111`**, while `lib/pipeline/data.ts` maps `opp-vercel` → **`BC-107`**, `opp-mercury` → **`BC-109`**, `opp-perplexity` → **`BC-111`**, and `opp-figma` → **`BC-112`**. Client-side card creation in [`components/pipeline/add-opportunity-dialog.tsx`](../../components/pipeline/add-opportunity-dialog.tsx) (lines 126–127) and [`components/pipeline/pipeline-board.tsx`](../../components/pipeline/pipeline-board.tsx) (lines 690–697) computes `BC-${nextCodeNumber}` from an in-memory `maxNum = 114` and `opp-${Date.now()}` — racy and non-persistent. |
| **Salary `$k` vs Full USD Bug & SWE Comp Bounds** | [`lib/pipeline/data.ts`](../../lib/pipeline/data.ts) (lines 211–213: full USD `240000`), [`components/pipeline/pipeline-toolbar.tsx`](../../components/pipeline/pipeline-toolbar.tsx) (lines 35–37: `COMP_MIN = 150_000, COMP_MAX = 350_000`), [`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) (lines 143–148, 180–207), [`components/pipeline/add-opportunity-dialog.tsx`](../../components/pipeline/add-opportunity-dialog.tsx) (lines 93–94, 117–121) | `/pipeline` stores full USD (`240000`) while `/jobs` stores `$k` (`225`), breaking cross-page handoffs. Toolbar slider (`$150k–$350k`) and Add Dialog defaults (`220`/`255`) exclude EA roles (`$50k–$250k`) and lack hourly-to-annual input/normalization. |
| **Hardcoded Tech Tracks & Resume Variants** | [`lib/pipeline/data.ts`](../../lib/pipeline/data.ts) (`PipelineTrackKey` line 16, `PIPELINE_TRACKS` lines 140–165, `PipelineResumeVariant` lines 4–5), [`components/pipeline/stage-icons.tsx`](../../components/pipeline/stage-icons.tsx) (lines 144, 168), [`components/pipeline/add-opportunity-dialog.tsx`](../../components/pipeline/add-opportunity-dialog.tsx) (line 86 `"ai-infra"`, line 91 `"Staff Systems Engineer"`), [`components/pipeline/pipeline-board.tsx`](../../components/pipeline/pipeline-board.tsx) (line 256) | `PipelineTrackKey` is a closed SWE union (`"ai-infra" \| "fintech" \| "devtools" \| "saas"`), and `RESUME_VARIANTS` is bound to `CANONICAL_RESUME_VARIANTS`. Users cannot rename, add, or reorder tracks in `Tracks` swimlane mode or pick real DB resume variants. |
| **Missing Detail Panel CRUD Controls** | [`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) | **Contacts** (lines 1071–1105): read-only list — cannot link/add/unlink contacts, run Enrich Decision Makers, view Hunter verification, or enroll in sequence. **Gmail Threads** (lines 1049–1069): read-only single preview — cannot link/unlink threads or view all linked threads. **Subtasks** (lines 1108–1166): add + toggle only — **no edit or delete**. **Notes** (lines 1168–1215): add only — **no edit or delete** on user notes. **`interview_events`**: completely missing (no interview loop schedule/notes/Orion prep). **Tags & `jobUrl`**: not editable. **Delete card** (line 414): deletes immediately with no confirmation or undo. |
| **Hardcoded Relative Timestamps & Missing GTM Signals** | [`lib/pipeline/data.ts`](../../lib/pipeline/data.ts) (`lastActivityLabel: "Today, 9:05 AM"`, `dueDate: "Dec 5"`, `timestamp: "Yesterday, 5:40 PM"`), [`components/pipeline/pipeline-card.tsx`](../../components/pipeline/pipeline-card.tsx) | All dates are static strings instead of UTC `timestamptz` formatted with `profiles.timezone`. Cards and detail panel lack EA verification badges, dual `Fit × Conversion` scores, 4-tier Connection/Affinity pills, Enrich status, Open in Outbound Queue CTA, and Copy AI Browser Prompt CTA. |

---

## 2. UI & UX Changes Required

### 2.1 Toolbar & User-Defined Tracks ([`components/pipeline/pipeline-toolbar.tsx`](../../components/pipeline/pipeline-toolbar.tsx), [`components/pipeline/pipeline-board.tsx`](../../components/pipeline/pipeline-board.tsx))
- **Full-USD Comp Slider**: Change `COMP_MIN = 50_000`, `COMP_MAX = 250_000` (auto-expanding if any card exceeds `$250k`), `COMP_STEP = 5_000`, using shared `lib/format/comp.ts`.
- **Signals Filter Upgrade**: Expand `SIGNAL_OPTIONS` to include `90%+ priority`, `Follow-up due`, `Warm / Affinity path` (`best_connection_tier !== 'cold'`), `Gmail replied`, `Verified W-2 + Healthcare`, and `Sequence active`.
- **User-Defined Tracks (`search_tracks`)**:
  - Replace static `PIPELINE_TRACKS` with `tracks: SearchTrack[]` loaded from `search_tracks` (default EA starter tracks on onboarding: `C-Suite / Founder EA`, `Chief of Staff / EA`, `Remote High-Comp EA`, `Warm Referral`).
  - Add a compact **"Manage tracks"** popover in `Tracks` grouping mode (create, rename, pick tone color, archive/reorder). `CompanyMonogram` and `trackTonePillClass` in [`stage-icons.tsx`](../../components/pipeline/stage-icons.tsx) accept `tone` directly rather than looking up static `TRACK_MAP`.
- **Add Opportunity Dialog** ([`components/pipeline/add-opportunity-dialog.tsx`](../../components/pipeline/add-opportunity-dialog.tsx)):
  - Upgrade `"Auto-fill"` to call `POST /api/jobs/import-url` (or `POST /api/opportunities/parse-url`) for real ATS JSON / Exa `/contents` hydration (company, role, full-USD comp, EA verification flags, location).
  - Support both annual USD (`$95,000–$120,000`) and hourly (`$45–$55/hr` auto-converted to annual USD), dynamic user `search_tracks` and `resume_variants` dropdowns, and EA verification toggles (`True Remote`, `W-2 FT`, `Healthcare`, `Direct Hire`).

### 2.2 Kanban Cards ([`components/pipeline/pipeline-card.tsx`](../../components/pipeline/pipeline-card.tsx))
Preserve the clean, dense card surface while surfacing high-signal GTM badges:
- **Line 1**: `Company` + `priority_score%` (tooltip shows `Fit {fit_score}% · Conv {conversion_score}%`).
- **Line 2**: `Role` title (2-line clamp).
- **Line 3 (Compact Metadata & Verification Strip)**:
  - Full-USD comp (`$95k–$120k`) · `True Remote` (or `RemoteStatus`) · compact `W-2 + HC` micro-badge when confirmed (or amber warning dot if `unlisted`/`agency`).
- **Line 4 (Single Highest-Priority Status Cue)**:
  - Priority order: (1) **Overdue / Due-Soon Follow-Up** → (2) **Gmail Replied** → (3) **Active Sequence** (`Touch 2/3`) → (4) **Connection/Affinity Pill** (`1st`, `2nd Bridge`, `SMU Affinity`) → (5) `Enriching…` pulse when `enrichment_status === 'running'`.
- **Hover Quick Actions**: Subtle icon button for **Copy AI Browser Prompt** (stops click propagation so it doesn't open the panel).

### 2.3 Full CRUD & Agentic GTM Actions in Opportunity Detail Panel ([`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx))
1. **Header & GTM Action Strip**:
   - Show dual-axis score tile (`Priority 93%` with `Fit 95 · Conv 89` sub-line) + EA verification pills (`True Remote`, `W-2 Full-Time`, `Healthcare ✓`, `Direct Hire`, all inline-editable in the Properties Grid).
   - Add a 3-button **GTM Action Strip** directly below the header:
     - **Enrich Decision Makers** (`POST /api/opportunities/[id]/enrich` — runs Exa company/exec research + 4-tier affinity matching + Hunter.io Email Finder & Verifier, showing live status `running → done`).
     - **Open in Outbound Queue** (creates/opens `draft_ready` sequence in `/inbox?view=outbound&opportunity=<uuid>`).
     - **Copy AI Browser Prompt** (opens `BrowserPromptDialog` backed by `POST /api/applications/browser-prompt`, with 1-click Copy and **"Mark Applied (Touch 0)"** which updates `stage = 'Applied'`, `applied_at = now()`, and logs `stage_transitions`).
   - Add inline **Job URL edit** + **Tags editor** (add/remove tag pills) + **Confirmation / Undo toast** on Delete (`DELETE /api/opportunities/[id]`).
2. **Contacts & Outbound Sequence CRUD** (replaces read-only lines 1071–1105):
   - Display every linked contact from `opportunity_contacts JOIN contacts` with `persona` badge (`Target Exec`, `Chief of Staff`, `Hiring Manager`, `Recruiter`, `Warm Bridge`), **4-tier Connection/Affinity pill** (e.g., `SMU alum` from `affinity_reasons`), **Hunter.io email verification badge** (`Valid`, `Accept-All`, `Invalid`, `Bounced`), LinkedIn button, and active `sequence_enrollments` status.
   - **Add / Link Contact** popover (search existing `contacts` or create a new contact manually), **Edit persona / set Primary Contact**, **Unlink contact**, and per-contact **"Enroll in Sequence / Open Draft"** button.
3. **Linked Gmail Threads CRUD** (replaces read-only single preview lines 1049–1069):
   - Show all `email_threads` linked to this `opportunity_id` (subject, snippet, sender, last message timestamp, unread/reply badge) with 1-click jump to `/inbox?thread=<uuid>`.
   - **Link Existing Thread** search popover (searches user's `email_threads` and sets `opportunity_id` + updates `primary_thread_id` / `gmail_synced`) and **Unlink Thread** button.
4. **Structured Interview Loop (`interview_events`) — New Section**:
   - Visible for all cards (expanded by default when `stage === 'Interviewing'` or `interview_events.length > 0`).
   - Full CRUD: **Add Interview Round** (round title e.g. *"CEO 1:1"*, `scheduled_at` date/time picker, duration, interviewer names/titles, meeting URL, notes), **Edit**, **Mark Outcome** (`Scheduled` / `Completed` / `Passed` / `Declined`), **Delete**, and **"Prep with Orion"** button (opens Orion Drawer seeded with `@opportunity:<uuid>` + round context + `deep` model recommendation).
5. **Checklist (Subtasks) Full CRUD** (upgrades lines 1108–1166):
   - Keep Add + Toggle checkbox; add **inline click-to-edit title** and **hover Delete (`Trash01`)** wired to `PATCH`/`DELETE /api/opportunities/[id]/subtasks/[subtaskId]`.
6. **Activity & Notes Full CRUD** (upgrades lines 1168–1215):
   - Keep Add Note; add **Edit** and **Delete** controls on user-authored `kind === 'note'` entries (`PATCH`/`DELETE /api/opportunities/[id]/activities/[activityId]`), while system/Gmail/stage/agent events remain immutable audit records.
   - Format all timestamps from UTC `timestamptz` using `profiles.timezone`.
7. **Follow-Up Reminder**:
   - Persist real `follow_up_due_at timestamptz`, `follow_up_label`, and `follow_up_state` (`overdue` / `due-soon` / `scheduled` / `done`) — converting preset chips (`Tomorrow`, `In 2d`, `Next Mon`) to concrete UTC timestamps in the user's timezone.

---

## 3. Database Tables, Columns & RLS

All user-owned tables enforce `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` and RLS `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`.

### 3.1 `search_tracks` & `user_counters`
```sql
CREATE TABLE search_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  short_name text NOT NULL,
  tone text NOT NULL DEFAULT 'emerald' CHECK (tone IN ('emerald','sky','violet','amber','rose')),
  sort_order int NOT NULL DEFAULT 0,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, key)
);

CREATE TABLE user_counters (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  next_opportunity_number int NOT NULL DEFAULT 101
);
```
Atomic code allocation uses `allocate_opportunity_code(p_user_id uuid)` (defined in [`./jobs.md`](./jobs.md) Section 3.6) inside the opportunity creation transaction so concurrent creations from `/jobs` promotion, `/pipeline` Add Dialog, or Orion proposals can never collide on `BC-XXX`.

### 3.2 `opportunities` (Central CRM Hub)
```sql
CREATE TABLE opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code text NOT NULL, -- 'BC-101', allocated atomically
  discovered_job_id uuid REFERENCES discovered_jobs(id) ON DELETE SET NULL,
  track_key text NOT NULL DEFAULT 'default',
  stage text NOT NULL DEFAULT 'Saved' CHECK (stage IN (
    'Saved','Applied','Outreach','Interviewing','Offer','Closed','Lost'
  )),
  board_position float8 NOT NULL DEFAULT 1000.0,
  priority text NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High','Medium','Low')),
  company text NOT NULL,
  company_domain text NOT NULL DEFAULT '',
  role text NOT NULL,
  location text NOT NULL DEFAULT '',
  remote_status text NOT NULL DEFAULT 'Remote' CHECK (remote_status IN ('Remote','Hybrid','On-site')),
  remote_verification text NOT NULL DEFAULT 'unclear' CHECK (remote_verification IN (
    'true_remote','state_restricted','hybrid_disguised','onsite','unclear'
  )),
  employment_type text NOT NULL DEFAULT 'w2_full_time' CHECK (employment_type IN (
    'w2_full_time','w2_part_time','contract_1099','fractional','unclear'
  )),
  healthcare_status text NOT NULL DEFAULT 'unlisted' CHECK (healthcare_status IN (
    'confirmed','unlisted','none'
  )),
  employer_kind text NOT NULL DEFAULT 'direct_hire' CHECK (employer_kind IN (
    'direct_hire','staffing_agency','va_agency'
  )),
  job_url text NOT NULL DEFAULT '',
  salary_min_usd int,
  salary_max_usd int,
  target_comp_usd int,
  fit_score smallint NOT NULL DEFAULT 0 CHECK (fit_score BETWEEN 0 AND 100),
  conversion_score smallint NOT NULL DEFAULT 0 CHECK (conversion_score BETWEEN 0 AND 100),
  priority_score smallint NOT NULL DEFAULT 0 CHECK (priority_score BETWEEN 0 AND 100),
  best_connection_tier text NOT NULL DEFAULT 'cold' CHECK (best_connection_tier IN (
    'direct_1st','inferred_2nd_bridge','shared_affinity','cold'
  )),
  connection_summary text,
  strengths text[] NOT NULL DEFAULT '{}',
  gaps text[] NOT NULL DEFAULT '{}',
  tags text[] NOT NULL DEFAULT '{}',
  enrichment_status text NOT NULL DEFAULT 'none' CHECK (enrichment_status IN (
    'none','running','done','failed'
  )),
  resume_variant_id uuid REFERENCES resume_variants(id) ON DELETE SET NULL,
  tailored_resume_id uuid REFERENCES resume_variants(id) ON DELETE SET NULL,
  cover_letter_draft_id uuid REFERENCES cover_letters(id) ON DELETE SET NULL,
  cover_letter_status text NOT NULL DEFAULT 'None' CHECK (cover_letter_status IN ('None','Drafted','Ready')),
  primary_contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  primary_thread_id uuid REFERENCES email_threads(id) ON DELETE SET NULL,
  gmail_synced boolean NOT NULL DEFAULT false,
  responded boolean NOT NULL DEFAULT false,
  last_email_subject text,
  last_email_preview text,
  applied_at timestamptz,
  stage_changed_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  follow_up_label text,
  follow_up_due_at timestamptz,
  follow_up_state text CHECK (follow_up_state IN ('overdue','due-soon','scheduled','done')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code),
  UNIQUE (user_id, discovered_job_id)
);

CREATE INDEX opportunities_board_stage_pos_idx
  ON opportunities (user_id, stage, board_position ASC);
CREATE INDEX opportunities_track_stage_pos_idx
  ON opportunities (user_id, track_key, stage, board_position ASC);
CREATE INDEX opportunities_follow_up_due_idx
  ON opportunities (user_id, follow_up_due_at)
  WHERE follow_up_state IS DISTINCT FROM 'done';
CREATE INDEX opportunities_company_domain_idx
  ON opportunities (user_id, company_domain);
```

### 3.3 Fractional `board_position` Strategy
- New cards added to top of a column receive `min(board_position) - 1024` (or `1024` if empty); cards appended to bottom receive `max(board_position) + 1024`.
- Moving a card between neighbors `prevPos` and `nextPos` sets `board_position = (prevPos + nextPos) / 2.0` — an **O(1) single-row `UPDATE`**.
- If `abs(nextPos - prevPos) < 1e-6`, the server route runs a quick per-column re-indexing transaction (`ROW_NUMBER() * 1024.0` for that `(user_id, stage)`).

### 3.4 Child Tables (`opportunity_subtasks`, `opportunity_contacts`, `opportunity_activities`, `stage_transitions`, `interview_events`)
```sql
CREATE TABLE opportunity_subtasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  title text NOT NULL,
  done boolean NOT NULL DEFAULT false,
  sort_order float8 NOT NULL DEFAULT 1024.0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX opp_subtasks_opp_idx ON opportunity_subtasks (opportunity_id, sort_order ASC);

CREATE TABLE opportunity_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  persona text NOT NULL DEFAULT 'hiring_manager' CHECK (persona IN (
    'target_exec','chief_of_staff','hiring_manager','recruiter','warm_bridge'
  )),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, contact_id)
);
CREATE INDEX opp_contacts_opp_idx ON opportunity_contacts (opportunity_id);

CREATE TABLE opportunity_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('gmail','linkedin','agent','stage','note','enrichment','interview','sequence')),
  actor text NOT NULL,
  message text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  editable boolean NOT NULL DEFAULT false, -- true only for user 'note' entries
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX opp_activities_opp_created_idx ON opportunity_activities (opportunity_id, created_at DESC);

CREATE TABLE stage_transitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  from_stage text,
  to_stage text NOT NULL,
  actor text NOT NULL DEFAULT 'user', -- 'user' | 'gmail_sync' | 'orion' | 'browser_prompt'
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stage_transitions_user_created_idx ON stage_transitions (user_id, created_at DESC);

CREATE TABLE interview_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  title text NOT NULL, -- e.g. 'Executive 1:1 with CEO'
  round_type text NOT NULL DEFAULT 'screen' CHECK (round_type IN (
    'screen','hiring_manager','executive','panel','work_trial','final','debrief'
  )),
  scheduled_at timestamptz,
  duration_minutes int NOT NULL DEFAULT 45,
  interviewers jsonb NOT NULL DEFAULT '[]', -- [{ name, title, contactId? }]
  meeting_url text,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','passed','declined','canceled')),
  prep_notes text NOT NULL DEFAULT '',
  orion_brief_markdown text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX interview_events_opp_sched_idx ON interview_events (opportunity_id, scheduled_at ASC);
```

---

## 4. API Routes, Server Actions & Cron Jobs

### 4.1 Opportunity CRUD & Kanban Move Routes (`/api/opportunities/*`)

| Route | Methods | Responsibility |
| :--- | :--- | :--- |
| `/api/opportunities` | `GET`, `POST` | `GET`: Fetch user's opportunities with joined `opportunity_subtasks`, `opportunity_contacts` (+ `contacts` affinity/Hunter fields & active `sequence_enrollments`), `interview_events`, recent `opportunity_activities`, and linked `email_threads`. `POST`: Validate with Zod (full USD integers, converting hourly if provided), allocate atomic `BC-XXX`, compute top `board_position`, insert `opportunities` + initial `stage_transitions` + `opportunity_activities` + default subtasks. |
| `/api/opportunities/[id]` | `GET`, `PATCH`, `DELETE` | `GET`: Hydrate single card (used for deep-links or refresh). `PATCH`: Update editable fields (`role`, `company`, `location`, `job_url`, `stage`, `track_key`, `priority`, `remote_status`, `remote_verification`, `employment_type`, `healthcare_status`, `employer_kind`, `salary_min_usd`, `salary_max_usd`, `target_comp_usd`, `resume_variant_id`, `cover_letter_status`, `tags`, `follow_up_*`, `applied_at`). When `stage` changes: record `stage_transitions`, log `opportunity_activities`, set `stage_changed_at = now()`, and if moving to `Applied` or `Interviewing` for a promoted `discovered_job_id`, write an `implicit_apply` (`+2`) or `implicit_interview` (`+3`) row to `job_feedback` to compound job-rec learning! `DELETE`: Delete card (cascades children; resets linked `discovered_jobs.status = 'inbox'` if desired). |
| `/api/opportunities/[id]/move` | `POST` | Dedicated drag-and-drop / keyboard-lift endpoint: `{ targetStage, targetTrackKey?, prevPosition?, nextPosition? }`. Computes midpoint `board_position` (rebalancing column if gap `< 1e-6`), updates `stage`/`track_key`/`board_position`, logs `stage_transitions` + `opportunity_activities` if stage changed, and emits `implicit_apply`/`implicit_interview` feedback signals. |
| `/api/opportunities/[id]/enrich` | `POST` | Clay-style Enrichment Waterfall: sets `enrichment_status = 'running'`, fetches/caches `company_profiles` (Exa), finds 1–3 decision-makers (Target Exec, Chief of Staff/Hiring Manager, Head of People/Recruiter), runs 4-tier affinity check against `contacts` + `profiles.affiliations`, resolves & verifies email via Gmail → Hunter.io Finder → Hunter.io Verifier, upserts `contacts` + `opportunity_contacts`, recalculates `best_connection_tier`, `connection_summary`, `conversion_score`, `priority_score`, logs `opportunity_activities` (`kind = 'enrichment'`), and sets `enrichment_status = 'done'`. |
| `/api/opportunities/[id]/outbound` | `POST` | Enrolls primary/selected contact into the user's default `outreach_sequences` template (status `'draft_ready'`), pre-drafts Touch 1–3 + companion LinkedIn DM conditioned on `writing_style_rules` + top 3 `pgvector` sent emails + Exa hooks + affinity opener, and returns `{ enrollmentId, queueHref: '/inbox?view=outbound&opportunity=...' }`. |
| `/api/opportunities/[id]/subtasks` | `POST` | Add checklist item (`title`, `sort_order`). |
| `/api/opportunities/[id]/subtasks/[subtaskId]` | `PATCH`, `DELETE` | Toggle `done`, inline edit `title`, or delete subtask. |
| `/api/opportunities/[id]/activities` | `POST` | Create user note (`kind = 'note'`, `editable = true`) and bump `opportunities.last_activity_at`. |
| `/api/opportunities/[id]/activities/[activityId]` | `PATCH`, `DELETE` | Edit or delete user-authored note (rejects non-editable system/Gmail/stage entries with `403`). |
| `/api/opportunities/[id]/contacts` | `POST` | Link existing `contact_id` or create+link new `contacts` row (`persona`, `is_primary`); syncs `opportunities.primary_contact_id` and recomputes `best_connection_tier`. |
| `/api/opportunities/[id]/contacts/[contactId]` | `PATCH`, `DELETE` | Update `persona` / `is_primary` or unlink contact from opportunity. |
| `/api/opportunities/[id]/threads` | `POST`, `DELETE` | Link an `email_threads` row (`UPDATE email_threads SET opportunity_id = $1`) or unlink it; refreshes `opportunities.gmail_synced`, `primary_thread_id`, `last_email_subject`, `last_email_preview`. |
| `/api/opportunities/[id]/interviews` | `GET`, `POST` | List or create structured `interview_events` round; logs `opportunity_activities` (`kind = 'interview'`) and creates a reminder task if `scheduled_at` is set. |
| `/api/opportunities/[id]/interviews/[eventId]` | `PATCH`, `DELETE` | Update round details/outcome/notes, generate Orion prep brief (`deep` model option), or delete round. |
| `/api/tracks` & `/api/tracks/[id]` | `GET`, `POST`, `PATCH`, `DELETE` | CRUD for user-defined `search_tracks` (reassigning cards to `'default'` on archive/delete). |

### 4.2 `GET /api/cron/stale-pipeline-check` (Schedule: `30 */6 * * *`)
Secured with `Authorization: Bearer ${CRON_SECRET}`:
1. **Follow-Up State Transitions**:
   - Mark `opportunities` with `follow_up_due_at < now()` and `follow_up_state != 'done'` as `follow_up_state = 'overdue'`.
   - Mark `opportunities` with `follow_up_due_at BETWEEN now() AND now() + interval '48 hours'` and `follow_up_state = 'scheduled'` as `follow_up_state = 'due-soon'`.
2. **Stalled Stage Detection & Automatic Tasks**:
   - Compare `stage_changed_at` / `last_activity_at` against per-user cadence settings in `search_configs` (`follow_up_application_days`, `follow_up_recruiter_days`, `follow_up_interview_days`).
   - For active stages (`Applied`, `Outreach`, `Interviewing`) with no pending `follow_up_due_at` past the threshold, set a suggested `follow_up_label`, `follow_up_due_at = now()`, `follow_up_state = 'due-soon'`, insert an idempotent action item into `tasks`, and log an `opportunity_activities` (`kind = 'agent'`) nudge.
3. **Expired Posting Sweep**:
   - For `opportunities` in `Saved` (and `discovered_jobs` in `inbox`) with Greenhouse/Ashby/Lever URLs older than 24h, issue lightweight `HEAD`/JSON existence checks against the ATS board API (capped per run to stay within cron timeout).
   - If the req returns `404`/`410`, set `discovered_jobs.is_expired = true`, append `"Expired"` tag to `Saved` opportunities, and log an agent activity warning so she doesn't waste time applying to a closed req.

---

## 5. Next.js 16 Compatibility

[`next.config.ts`](../../next.config.ts) enables `cacheComponents: true` and `partialPrefetching: true`:

1. **`<Suspense>` Data Boundary**:
   - [`app/pipeline/page.tsx`](../../app/pipeline/page.tsx) remains a static shell wrapping `<PipelineDataLoader searchParams={searchParams} />` inside `<Suspense fallback={<PipelineBoardSkeleton />}>`.
   - `PipelineDataLoader` awaits `searchParams`, reads `cookies()` via `@supabase/ssr`, enforces auth, loads `opportunities` (with nested subtasks, contacts + affinity/Hunter status, linked threads, interview events, activities), `search_tracks`, `resume_variants`, and `profiles.timezone` in parallel, and passes hydrated props to `<PipelineBoard initialCards={...} initialTracks={...} resumeVariants={...} timezone={...} />`.
   - Never call cookie-reading Supabase clients inside shared `"use cache"`. Use `revalidateTag(`user:${userId}:pipeline`)` after Server Actions / mutations.
2. **Deep-Link Query Param `?card=`**:
   - Support `/pipeline?card=<opportunity_uuid>` as the canonical deep-link across Dashboard, Jobs promotion toast, Inbox, Network, Resumes, Cover Letters, and Orion `@opportunity` chips.
   - Also gracefully resolve `?card=BC-101` (matching `card.code.toLowerCase()`) so human-typed or copied code links still open the exact card.
   - Selecting, navigating (`J`/`K`), or closing the detail panel updates `?card=<uuid>` via `window.history.replaceState` without triggering full RSC navigation, while `"Copy link"` in [`opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) (line 212) copies `${window.location.origin}/pipeline?card=${card.id}`.
   - If `?card=<uuid>` refers to a card that passes filters only after clearing filters (or is freshly promoted from another tab), fetch `GET /api/opportunities/<uuid>` as fallback and open the detail panel without losing board state.

---

## 6. Exact Files to Create / Modify

### Files to Create
- `supabase/migrations/0004_pipeline_crm_tables.sql` — `search_tracks`, `user_counters`, `allocate_opportunity_code()`, `opportunities`, `opportunity_subtasks`, `opportunity_contacts`, `opportunity_activities`, `stage_transitions`, `interview_events`, indexes, and RLS policies.
- `lib/pipeline/schemas.ts` — Zod validation schemas for opportunity CRUD, move, subtasks, notes, contact linking, thread linking, interview events, and tracks.
- `lib/pipeline/fractional.ts` — Fractional `board_position` midpoint calculation and rebalance helpers.
- `lib/pipeline/queries.ts` — Server-side Supabase loaders + DTO mappers (UTC `timestamptz` → timezone-formatted labels).
- `lib/pipeline/enrich.ts` — Shared Clay-style Exa + Affinity + Hunter.io enrichment service (reused by `/api/jobs/[id]/enrich` and `/api/opportunities/[id]/enrich`).
- `components/pipeline/pipeline-skeleton.tsx` — `<Suspense>` skeleton for Kanban columns.
- `components/pipeline/manage-tracks-popover.tsx` — Create/rename/recolor/archive UI for user-defined `search_tracks`.
- `components/pipeline/interview-events-section.tsx` — Full CRUD + "Prep with Orion" section for `interview_events`.
- `components/pipeline/opportunity-contacts-section.tsx` — Full CRUD + Enrich + 4-tier Affinity + Hunter badges + Sequence Enroll UI.
- `components/pipeline/opportunity-threads-section.tsx` — Linked Gmail threads list + Link/Unlink thread picker.
- `app/api/opportunities/route.ts`
- `app/api/opportunities/[id]/route.ts`
- `app/api/opportunities/[id]/move/route.ts`
- `app/api/opportunities/[id]/enrich/route.ts`
- `app/api/opportunities/[id]/outbound/route.ts`
- `app/api/opportunities/[id]/subtasks/route.ts`
- `app/api/opportunities/[id]/subtasks/[subtaskId]/route.ts`
- `app/api/opportunities/[id]/activities/route.ts`
- `app/api/opportunities/[id]/activities/[activityId]/route.ts`
- `app/api/opportunities/[id]/contacts/route.ts`
- `app/api/opportunities/[id]/contacts/[contactId]/route.ts`
- `app/api/opportunities/[id]/threads/route.ts`
- `app/api/opportunities/[id]/interviews/route.ts`
- `app/api/opportunities/[id]/interviews/[eventId]/route.ts`
- `app/api/tracks/route.ts`
- `app/api/tracks/[id]/route.ts`
- `app/api/cron/stale-pipeline-check/route.ts`

### Files to Modify
- [`app/pipeline/page.tsx`](../../app/pipeline/page.tsx) — Wrap async `<PipelineDataLoader>` in `<Suspense fallback={<PipelineBoardSkeleton />}>`.
- [`lib/pipeline/data.ts`](../../lib/pipeline/data.ts) — Replace closed `PipelineTrackKey` & `PipelineResumeVariant` unions with dynamic `string` / `SearchTrack` / `ResumeVariantRef`; add dual-axis scores, EA verification flags, `boardPosition`, `enrichmentStatus`, `interviews`, `linkedThreads`, and UTC ISO timestamps; remove/deprecate `INITIAL_PIPELINE_CARDS` and fix `BC-107`/`BC-109` & `BC-111`/`BC-112` collisions in any remaining seed/fixture data.
- [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) — Remove disjoint static ID/code mappings (`BC-109`/`BC-107` mismatch); keep `bagchaseHref` builders standardized on UUIDs.
- [`components/pipeline/stage-icons.tsx`](../../components/pipeline/stage-icons.tsx) — Make `CompanyMonogram` and `trackTonePillClass` accept dynamic track `tone` instead of static `TRACK_MAP`.
- [`components/pipeline/pipeline-toolbar.tsx`](../../components/pipeline/pipeline-toolbar.tsx) — Update comp slider bounds to `$50k–$250k` (full USD, dynamic max), add EA & Affinity signal filters, and wire `ManageTracksPopover`.
- [`components/pipeline/pipeline-card.tsx`](../../components/pipeline/pipeline-card.tsx) — Display dual-axis score tooltip, EA verification indicator, 4-tier Connection/Affinity pill, sequence/enrichment status, and hover **Copy AI Browser Prompt** button.
- [`components/pipeline/pipeline-board.tsx`](../../components/pipeline/pipeline-board.tsx) — Hydrate from server props; persist pointer & keyboard drag moves to `/api/opportunities/[id]/move` with optimistic rollback; remove client-side `nextCodeNumber` calculation; sync `?card=` deep-links cleanly; render dynamic `search_tracks` swimlanes.
- [`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) — Wire all field updates to `PATCH /api/opportunities/[id]`; add GTM Action Strip (Enrich, Outbound Queue, AI Browser Prompt), full CRUD for contacts, threads, subtasks (add/toggle/edit/delete), notes (add/edit/delete), `interview_events`, tags, job URL, and delete confirmation/undo.
- [`components/pipeline/add-opportunity-dialog.tsx`](../../components/pipeline/add-opportunity-dialog.tsx) — Wire real URL auto-fill, full-USD / hourly comp entry, EA verification fields, dynamic tracks/resumes, and `POST /api/opportunities`.
- `vercel.json` — Register `/api/cron/stale-pipeline-check` on `30 */6 * * *`.

---

## 7. Verification Checklist

- [ ] **Atomic `BC-XXX` Allocation & Zero ID Collisions**: Create two opportunities concurrently (one via `/jobs` promote and one via `/pipeline` Add Dialog); confirm distinct, sequential `BC-XXX` codes from `user_counters` and valid UUIDs with zero `BC-107`/`BC-109` mismatches.
- [ ] **Kanban Persistence & Fractional Ordering**: Drag cards within a column, across stages, and across user-defined track swimlanes (both pointer drag and `Space` + Arrow keyboard lift); reload `/pipeline` and confirm exact order (`board_position`), `stage_transitions` rows, and `opportunity_activities` entries persist.
- [ ] **Implicit Feedback Loop on Stage Progression**: Move a job promoted from `/jobs` into `Applied` and then `Interviewing`; confirm `implicit_apply` and `implicit_interview` rows appear in `job_feedback` for the linked `discovered_job_id`.
- [ ] **Full Detail Panel CRUD**: On a single card, verify create + edit + delete for (a) checklist subtasks, (b) user-authored notes (while confirming system/stage logs reject edits), (c) linked contacts + primary contact toggle, (d) linked Gmail threads, (e) `interview_events` rounds, (f) tags + job URL + inline comp/role/location, and (g) follow-up reminder set/reschedule/done.
- [ ] **Clay-Style Enrichment & Outbound Handoff**: Click **Enrich Decision Makers** on a card; confirm `company_profiles` cache, discovered decision-makers with Hunter.io verification status and SMU-style `affinity_reasons`, updated `conversion_score`, and **Open in Outbound Queue** launching `/inbox?view=outbound&opportunity=<uuid>` with a pre-drafted `draft_ready` sequence.
- [ ] **AI Browser Prompt & Mark Applied**: Click **Copy AI Browser Prompt** from both a Kanban card and the detail panel; confirm `application_prompts` row creation, **STOP before Submit** guardrail text, and **"Mark Applied (Touch 0)"** moving the card to `Applied` with `applied_at` populated.
- [ ] **Stale Pipeline Cron & Expiry Sweep**: Trigger `GET /api/cron/stale-pipeline-check` with `Bearer ${CRON_SECRET}`; confirm overdue follow-ups flip to `overdue`, stalled cards generate `tasks` + agent nudges, and `404` ATS postings get flagged expired.
- [ ] **Next.js 16 Build & Deep-Links**: Run `npm run build` with `cacheComponents: true` + `partialPrefetching: true`; confirm zero prerender/Suspense errors and verify `/pipeline?card=<uuid>` and `/pipeline?card=BC-101` both hydrate and open the detail panel directly.
