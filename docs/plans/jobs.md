# Implementation Plan: `/jobs` — Agentic Job Discovery, Dual-Axis Scoring & Feedback Loop

Aligned with [`../backend-requirements.md`](../backend-requirements.md) (**Agentic GTM Job-Search CRM**).

---

## 1. Goal & Current State

### Goal
Replace the static SWE mock feed in `/jobs` with a real, continuously improving **3-Channel Discovery & Scoring Engine** tailored first for a remote Executive Assistant (EA) search — and role-agnostic via the user's plain-English **Dream Job Prompt** — featuring:
1. **3-Channel Discovery**: Channel A (Greenhouse/Ashby/Lever direct JSON feeds + Exa ATS-domain searches across Workable, BambooHR, Rippling, SmartRecruiters, Jobvite, Workday), Channel B (LinkedIn Jobs via a safe external aggregator/actor — never touching a personal LinkedIn session), and Channel C (pure Exa semantic searches from the Dream Job Prompt + optional buying triggers) plus instant manual URL/JD import.
2. **EA Verification & Full-USD Compensation Normalization**: Structured extraction of `remote_verification`, `employment_type`, `healthcare_status`, and `employer_kind`, normalizing hourly wages (e.g., `$45/hr` → `$93,600/yr`) into full USD integers and aggressively filtering VA mills, 1099 contracts, and disguised hybrid roles.
3. **Connections-First 4-Tier Affinity & Dual-Axis Scoring**: Cross-reference every job against `Connections.csv`, Gmail correspondents, and `profiles.affiliations` (e.g., **SMU** alum/staff) to compute `fit_score × conversion_score → priority_score`, backed by `pgvector` nearest-neighbor precedents and a self-improving **Memory Consolidator**.
4. **GTM Actionability**: 1-click **Promote to Pipeline** (creating a real `opportunities` row with an atomic `BC-XXX` code), **Enrich Decision Makers** (Exa + Hunter.io), **Open in Outbound Queue**, and **Copy AI Browser Prompt** (plus standalone Paste-a-Job modal).

### Current State & Concrete Codebase Gaps

| Area | Exact Files & Current Implementation | Bugs / Gaps to Fix |
| :--- | :--- | :--- |
| **Route shell** | [`app/jobs/page.tsx`](../../app/jobs/page.tsx) | Renders `<Suspense fallback={null}><JobsWorkspace /></Suspense>` with zero server data fetching and no skeleton fallback. |
| **Types & Mock Data** | [`lib/jobs/types.ts`](../../lib/jobs/types.ts), [`lib/jobs/mock-data.ts`](../../lib/jobs/mock-data.ts) | `DiscoveredJob` only models a single `matchScore`, narrow `source: "Greenhouse" \| "Ashby" \| "Lever" \| "LinkedIn"`, and relative string `discoveredAgo: "1h ago"`. `FEEDBACK_TAGS` (lines 3–21) and `INITIAL_AGENT_MEMORY` (lines 23–46) are hardcoded SWE tags (`"Ideal tech stack"`, `"Stack mismatch"`, `"Too much on-call"`, `"base below $185k"`). |
| **Salary `$k` vs Full USD Bug** | [`lib/jobs/mock-data.ts`](../../lib/jobs/mock-data.ts) (lines 57–58: `salaryMin: 225, salaryMax: 275`), [`components/jobs/jobs-workspace.tsx`](../../components/jobs/jobs-workspace.tsx) (lines 67–69: `COMP_MIN = 150, COMP_MAX = 350, COMP_STEP = 5`; line 1245: `${job.salaryMin}k–${job.salaryMax}k`), [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) (line 407) | `/jobs` stores and filters salaries in **thousands (`$k`)** (`225`), whereas `/pipeline` ([`lib/pipeline/data.ts`](../../lib/pipeline/data.ts) lines 211–213) stores **full USD** (`240000`). Promoting a job or sharing comp helpers breaks by a factor of `1000x`, and `$150k–$350k` excludes EA compensation bands (`$50k–$250k`) and hourly postings. |
| **Disjoint IDs & Cross-Route Mismatch** | [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) (lines 139–162), [`lib/pipeline/data.ts`](../../lib/pipeline/data.ts) (lines 616–617, 739–740, 858–859, 918–919), [`components/jobs/jobs-workspace.tsx`](../../components/jobs/jobs-workspace.tsx) (lines 167–173), [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) (lines 73–79) | Jobs use `job-stripe-staff-pe`, Pipeline uses `opp-stripe`, Resumes use `role-stripe-staff`, and Cover Letters use `stripe-staff-product`. Furthermore, `canonical.ts` assigns `opp-vercel` → `BC-109` and `opp-figma` → `BC-111`, while `lib/pipeline/data.ts` assigns `opp-vercel` → `BC-107`, `opp-mercury` → `BC-109`, `opp-perplexity` → `BC-111`, and `opp-figma` → `BC-112`. `resolvePipelineHrefForCompany()` and `resolveCanonicalRoleId()` do fragile `company.toLowerCase()` matching; promoting a non-canonical job only toggles local state and links to bare `/pipeline`. |
| **Fake URL Import & Scan** | [`components/jobs/jobs-workspace.tsx`](../../components/jobs/jobs-workspace.tsx) (`inferFromJobUrl` lines 105–165, `handleAddJobByUrl` lines 437–494, `handleRunScan` lines 496–499) | `handleAddJobByUrl` fabricates a fake `"Staff Product Engineer"` (`$220k–$270k`, `"Alex Rivera's Staff Systems Engineer profile"`) client-side; `handleRunScan` is a `900ms` `setTimeout`; `JOB_SOURCE_OPTIONS` (lines 81–87) hardcodes `"YC Work at a Startup"` and lacks ATS/Exa/LinkedIn channel controls; memory edits/deletes (`lines 410–435`) are ephemeral React state. |
| **Missing EA, Affinity & GTM Controls** | [`components/jobs/jobs-workspace.tsx`](../../components/jobs/jobs-workspace.tsx), [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) | No Quick Dream Job Prompt pill; no EA verification badges (`True Remote`, `W-2 + Healthcare`, `Direct Hire` / `Agency` warning); no dual `Fit × Conversion` scores or 4-tier Connection/Affinity pill; no **Enrich Decision Makers**, **Open in Outbound Queue**, or **Copy AI Browser Prompt** actions. |

---

## 2. UI & UX Changes Required

### 2.1 Toolbar & Quick Dream Job Prompt Pill ([`components/jobs/jobs-workspace.tsx`](../../components/jobs/jobs-workspace.tsx))
- **Quick Dream Job Prompt Pill**: Add a compact pill in the top toolbar (next to Search / filters) showing a 1-line truncated excerpt of `search_configs.dream_job_prompt` (e.g., *"Remote W-2 EA · $90k+ · Healthcare · Direct Hire"*) + a live badge count of distilled must-haves. Clicking opens a quick popover/dialog to edit `dream_job_prompt`, view distilled `dream_job_rubric` chips (`mustHaves`, `redFlags`, `searchQueries`), save (triggering `POST /api/config/dream-job` + background re-score), or jump to `/config`.
- **Full-USD Compensation Slider**: Change `COMP_MIN = 50_000`, `COMP_MAX = 250_000` (expanding dynamically up to `350_000` if user's `comp_target_usd > 220_000`), `COMP_STEP = 5_000`. Display formatted USD (`$85k–$130k`) via a shared `formatUsdRange()` helper in `lib/format/comp.ts` — eliminate all `$k` raw storage.
- **EA & Channel Filters**:
  - Upgrade the Remote filter to support `remote_verification` (`True Remote`, `State Restricted`, `Hybrid`, `On-site`) with a quick toggle for **Verified EA Gates** (`W-2 Full-Time`, `Healthcare Confirmed`, `Direct Hire Only` — hiding agencies/VA mills by default per `search_configs.exclude_agencies`).
  - Add a **Connection / Affinity** filter (`Direct 1st`, `2nd-Degree Bridge`, `Shared Affinity`, `Cold`) and a **Sort** selector (`Priority (Fit × Conv)` default, `Highest Fit`, `Highest Conversion`, `Newest`, `Highest Comp`).
  - Update threshold options (`≥70%`, `≥75%`, `≥80%`, `≥85%`, `≥90%`) to filter on `priority_score` (or toggle Fit vs. Priority).
- **Autopilot & Memory Dialog**:
  - Persist `cadence` (`Every 6 hours`, `Daily`, `Manual`), `match_score_threshold`, and 3-channel `job_sources` (`Greenhouse`, `Ashby`, `Lever`, `Workable`, `BambooHR`, `Rippling`, `SmartRecruiters`, `Workday`, `LinkedIn Jobs`, `Exa Semantic`, plus `enable_trigger_sourcing` toggle) directly to `search_configs`.
  - Replace hardcoded `"Last run 42m ago · 148 evaluated"` (line 884) with the latest `discovery_runs` row (relative time formatted in `profiles.timezone`, channels used, `evaluated_count`, `deduped_count`, `matched_count`, and live streaming/polling status while `"Run now"` executes `POST /api/jobs/scan`).
  - Render real `agent_memory_rules` (`category = 'job_matching'`, `active = true`) with `evidence_count` badge (e.g., `×3`), origin pill, and a **"Promote to Dealbreaker"** CTA when a negative rule reaches `evidence_count >= 3`.
- **Add URL / Paste-a-Job Dialog**:
  - Keep **Add URL** (`POST /api/jobs/import-url`) and add a tab/toggle for **Paste Raw JD** (for login-walled portals where URL scraping is blocked) plus a secondary **"Just generate AI Browser Prompt"** shortcut (`POST /api/applications/browser-prompt`) so she can paste any hiring-portal job and copy a browser-automation prompt in seconds.

### 2.2 Job Row Redesign ([`components/jobs/jobs-workspace.tsx`](../../components/jobs/jobs-workspace.tsx))
Replace the single `%` column + 3-line SWE row (lines 1209–1261) with a dense, scannable GTM row:
- **Left Score Column**: Primary `priority_score` (`94`) in bold mono, with compact sub-label `F 96 · C 90` (`fit_score` / `conversion_score`) and tooltip breaking down `match_breakdown` & `score_explanations`.
- **Title & Source Kind Line**: Role title + Company + optional `Buying Trigger` pill (when `source_kind === 'buying_trigger'`, e.g., *"Series B · New CEO"*) + `Expired` muted pill (when `is_expired === true`) + trained-memory dot.
- **EA Verification & Affinity Strip**:
  - Full-USD comp (`$95k–$120k/yr`, showing raw hourly tooltip like `"$50–$60/hr normalized"` if `comp_raw_text` was hourly).
  - EA verification badges:
    - `True Remote` (emerald) vs `State-Restricted` (amber) vs `Hybrid Disguised` (red warning)
    - `W-2 FT` (neutral/emerald) vs `1099 / Fractional` (amber/red)
    - `Healthcare ✓` (emerald) vs `Benefits Unlisted` (muted) vs `No Healthcare` (red)
    - `Direct Hire` (emerald) vs `Staffing / VA Agency` (red warning)
  - **4-Tier Connection/Affinity Badge**:
    - `direct_1st`: emerald pill — `1st · {connection_summary}`
    - `inferred_2nd_bridge`: sky pill — `2nd Bridge · {connection_summary}`
    - `shared_affinity`: violet pill — `Affinity · {connection_summary}` (e.g., `SMU alum`)
    - `cold`: muted `Cold · Ready to enrich`
- **Quick Row Actions (hover/focus)**:
  - **Copy AI Browser Prompt** icon button (triggers `POST /api/applications/browser-prompt` & copies markdown to clipboard)
  - **Dismiss** (`XClose`, records `implicit_dismiss` signal)
  - **Promote to Pipeline** (`Plus` / `Check`, calls `POST /api/jobs/[id]/promote`, toast links directly to `/pipeline?card=<created_opportunity_uuid>`).

### 2.3 Swipe-Up Drawer Upgrades ([`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx))
- **Header Action Bar**:
  - **Promote / View in Pipeline** (if already promoted, shows `In pipeline (BC-XXX)` linking directly to `/pipeline?card=<opportunity_id>`).
  - **Enrich Decision Makers** button (runs Exa + Hunter.io via `POST /api/jobs/[id]/enrich` or auto-promotes + enriches, showing found exec/hiring manager/recruiter with Hunter verification badges).
  - **Open in Outbound Queue** button (links to `/inbox?view=outbound&opportunity=<opportunity_id>` once promoted/enriched, or queues `prepare-outbound`).
  - **Copy AI Browser Prompt** button (opens compact preview popover with 1-click Copy + **"Mark Applied (Touch 0)"**).
- **Left Column**:
  - **Dual-Axis Score Breakdown**: Compact `Fit` vs `Conversion` bars + EA Verification checklist (`remote_verification`, `employment_type`, `healthcare_status`, `employer_kind`, `benefits_summary`, `comp_raw_text`).
  - **Connection & Affinity Card**: Displays the exact matched tier (`direct_1st`, `inferred_2nd_bridge`, `shared_affinity`, `cold`), named bridge/decision-maker, and why it boosts conversion, with link to `/network?company=...`.
  - **Agent Rationale + Strengths/Gaps + Tailored Resume link**: Link to `/resumes?tab=tailor&opportunity=<opportunity_id>` (or `&job=<discovered_job_id>` before promotion) using real `recommended_resume_variant_id`.
- **Right Column (`AgentFeedbackPanel`)**:
  - Replace hardcoded SWE `FEEDBACK_TAGS` with EA-aligned / role-agnostic tags (`"Great comp"`, `"True remote"`, `"W-2 + healthcare"`, `"Direct hire"`, `"Great exec scope"`, `"Strong warm path"` / `"Comp too low"`, `"Fake remote / hybrid"`, `"1099 / contract"`, `"No healthcare"`, `"Agency / VA mill"`, `"Wrong exec level"`).
  - Wire **"Save to memory"** to `POST /api/jobs/[id]/feedback`, immediately returning the consolidated `agent_memory_rules` entry and optional dealbreaker-promotion suggestion banner (`evidence_count >= 3`).

---

## 3. Database Tables, Columns & RLS

All user-owned tables enforce RLS:
```sql
ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user_owns_row" ON <table>
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
```
Cron workers execute via Supabase `service_role` server-side. Enable extensions in migration `0001_extensions.sql`:
```sql
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
```

### 3.1 `search_configs` (Discovery & Dream Job Anchor — 1:1 per user)
Relevant columns consumed/updated by `/jobs`:
- `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
- `dream_job_prompt text NOT NULL DEFAULT ''`
- `dream_job_rubric jsonb NOT NULL DEFAULT '{"mustHaves":[],"idealTraits":[],"redFlags":[],"searchQueries":[]}'`
- `dream_job_embedding vector(1536)`
- `target_titles text[] NOT NULL DEFAULT '{Executive Assistant,Senior Executive Assistant,Executive Partner}'`
- `work_modes text[] NOT NULL DEFAULT '{Remote}'`
- `preferred_locations text[] NOT NULL DEFAULT '{US Remote}'`
- `timezone_window text`
- `requires_healthcare boolean NOT NULL DEFAULT true`
- `employment_types text[] NOT NULL DEFAULT '{w2_full_time}'`
- `exclude_agencies boolean NOT NULL DEFAULT true`
- `comp_floor_usd int NOT NULL DEFAULT 85000`
- `comp_target_usd int NOT NULL DEFAULT 115000`
- `excluded_companies text[] NOT NULL DEFAULT '{}'`
- `discovery_cadence text NOT NULL DEFAULT 'every_6h' CHECK (discovery_cadence IN ('every_6h','daily','manual'))`
- `match_score_threshold smallint NOT NULL DEFAULT 80 CHECK (match_score_threshold BETWEEN 0 AND 100)`
- `job_sources jsonb NOT NULL DEFAULT '{"ats_feeds":true,"exa_ats":true,"linkedin_jobs":true,"exa_general":true,"providers":["greenhouse","ashby","lever","workable","bamboohr","rippling","smartrecruiters","workday"]}'`
- `custom_career_urls text[] NOT NULL DEFAULT '{}'`
- `enable_trigger_sourcing boolean NOT NULL DEFAULT false`
- `scoring_weights jsonb NOT NULL DEFAULT '{"fitWeight":0.65,"conversionWeight":0.35}'`
- `config_version int NOT NULL DEFAULT 1`
- `discovery_lock_until timestamptz`
- `updated_at timestamptz NOT NULL DEFAULT now()`

### 3.2 `company_ats_sources` & `company_profiles` (Shared Caches — Readable by Authenticated Users, Written by `service_role`)
```sql
CREATE TABLE company_ats_sources (
  company_domain text PRIMARY KEY,
  company_name text NOT NULL,
  ats_provider text NOT NULL CHECK (ats_provider IN (
    'greenhouse','ashby','lever','workable','smartrecruiters','bamboohr','rippling','workday','custom'
  )),
  board_slug text NOT NULL,
  last_checked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE company_profiles (
  company_domain text PRIMARY KEY,
  company_name text NOT NULL,
  company_stage text,
  summary text,
  recent_signals jsonb NOT NULL DEFAULT '[]',
  outreach_hooks jsonb NOT NULL DEFAULT '[]',
  exa_raw jsonb,
  refreshed_at timestamptz NOT NULL DEFAULT now()
);
```
RLS: `SELECT` allowed for `authenticated`; `INSERT/UPDATE/DELETE` restricted to `service_role`.

### 3.3 `discovery_runs`
```sql
CREATE TABLE discovery_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trigger_kind text NOT NULL CHECK (trigger_kind IN ('cron','manual','url_import','trigger_scan')),
  channels_used text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','completed','partial','failed')),
  evaluated_count int NOT NULL DEFAULT 0,
  matched_count int NOT NULL DEFAULT 0,
  deduped_count int NOT NULL DEFAULT 0,
  exa_queries jsonb NOT NULL DEFAULT '[]',
  error_message text,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX discovery_runs_user_started_idx ON discovery_runs (user_id, started_at DESC);
```

### 3.4 `discovered_jobs`
```sql
CREATE TABLE discovered_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  canonical_url text NOT NULL,
  dedupe_hash text NOT NULL,
  apply_url text NOT NULL,
  external_job_id text,
  source_kind text NOT NULL DEFAULT 'job_posting' CHECK (source_kind IN ('job_posting','buying_trigger')),
  discovery_channel text NOT NULL CHECK (discovery_channel IN (
    'ats_feed','exa_ats','linkedin_jobs','exa_general','manual_url'
  )),
  source text NOT NULL, -- 'Greenhouse' | 'Ashby' | 'Lever' | 'Workable' | 'BambooHR' | 'Rippling' | 'SmartRecruiters' | 'Workday' | 'LinkedIn' | 'Exa' | 'Direct'
  title text NOT NULL,
  company text NOT NULL,
  company_domain text NOT NULL,
  company_stage text,
  remote_status text NOT NULL DEFAULT 'Remote' CHECK (remote_status IN ('Remote','Hybrid','On-site')),
  remote_verification text NOT NULL DEFAULT 'unclear' CHECK (remote_verification IN (
    'true_remote','state_restricted','hybrid_disguised','onsite','unclear'
  )),
  employment_type text NOT NULL DEFAULT 'unclear' CHECK (employment_type IN (
    'w2_full_time','w2_part_time','contract_1099','fractional','unclear'
  )),
  healthcare_status text NOT NULL DEFAULT 'unlisted' CHECK (healthcare_status IN (
    'confirmed','unlisted','none'
  )),
  employer_kind text NOT NULL DEFAULT 'direct_hire' CHECK (employer_kind IN (
    'direct_hire','staffing_agency','va_agency'
  )),
  location text NOT NULL DEFAULT '',
  salary_min_usd int,
  salary_max_usd int,
  comp_raw_text text,
  benefits_summary text,
  status text NOT NULL DEFAULT 'inbox' CHECK (status IN ('inbox','pipeline','dismissed')),
  is_expired boolean NOT NULL DEFAULT false,
  fit_score smallint NOT NULL DEFAULT 0 CHECK (fit_score BETWEEN 0 AND 100),
  conversion_score smallint NOT NULL DEFAULT 0 CHECK (conversion_score BETWEEN 0 AND 100),
  priority_score smallint NOT NULL DEFAULT 0 CHECK (priority_score BETWEEN 0 AND 100),
  match_breakdown jsonb NOT NULL DEFAULT '{}',
  score_explanations jsonb NOT NULL DEFAULT '{}',
  best_connection_tier text NOT NULL DEFAULT 'cold' CHECK (best_connection_tier IN (
    'direct_1st','inferred_2nd_bridge','shared_affinity','cold'
  )),
  connection_summary text,
  scored_config_version int NOT NULL DEFAULT 1,
  recommended_resume_variant_id uuid REFERENCES resume_variants(id) ON DELETE SET NULL,
  agent_summary text NOT NULL DEFAULT '',
  agent_rationale text NOT NULL DEFAULT '',
  match_strengths text[] NOT NULL DEFAULT '{}',
  match_gaps text[] NOT NULL DEFAULT '{}',
  description text NOT NULL DEFAULT '',
  responsibilities text[] NOT NULL DEFAULT '{}',
  requirements text[] NOT NULL DEFAULT '{}',
  skills text[] NOT NULL DEFAULT '{}',
  embedding vector(1536),
  exa_document_id text,
  exa_published_date timestamptz,
  scan_run_id uuid REFERENCES discovery_runs(id) ON DELETE SET NULL,
  discovered_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, canonical_url)
);

-- Core inbox query + dedupe + trigram search indexes
CREATE INDEX discovered_jobs_inbox_idx
  ON discovered_jobs (user_id, status, is_expired, priority_score DESC, discovered_at DESC);
CREATE UNIQUE INDEX discovered_jobs_user_dedupe_idx
  ON discovered_jobs (user_id, dedupe_hash);
CREATE INDEX discovered_jobs_company_domain_idx
  ON discovered_jobs (user_id, company_domain);
CREATE INDEX discovered_jobs_search_trgm_idx
  ON discovered_jobs USING gin ((title || ' ' || company || ' ' || location) gin_trgm_ops);

-- pgvector HNSW index for nearest-neighbor scoring precedents (cosine similarity)
CREATE INDEX discovered_jobs_embedding_hnsw_idx
  ON discovered_jobs USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

### 3.5 `job_feedback`, `agent_memory_rules`, `application_prompts` & `user_counters`
```sql
CREATE TABLE job_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES discovered_jobs(id) ON DELETE CASCADE,
  job_label text NOT NULL,
  signal_kind text NOT NULL CHECK (signal_kind IN (
    'explicit','implicit_promote','implicit_apply','implicit_interview','implicit_dismiss'
  )),
  sentiment text NOT NULL CHECK (sentiment IN ('positive','negative')),
  user_score smallint CHECK (user_score BETWEEN 0 AND 100),
  agent_score smallint CHECK (agent_score BETWEEN 0 AND 100),
  tags text[] NOT NULL DEFAULT '{}',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX job_feedback_user_job_idx ON job_feedback (user_id, job_id, created_at DESC);

CREATE TABLE agent_memory_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('job_matching','outbound_voice')),
  sentiment text NOT NULL CHECK (sentiment IN ('positive','negative')),
  summary text NOT NULL,
  source_label text NOT NULL DEFAULT '',
  origin text NOT NULL CHECK (origin IN (
    'manual','job_feedback','draft_edit','calibration','orion','dream_job'
  )),
  source_feedback_id uuid REFERENCES job_feedback(id) ON DELETE SET NULL,
  structured_rule jsonb NOT NULL DEFAULT '{}',
  evidence_count int NOT NULL DEFAULT 1,
  superseded_by uuid REFERENCES agent_memory_rules(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_memory_rules_active_idx
  ON agent_memory_rules (user_id, category, active) WHERE active = true AND superseded_by IS NULL;

CREATE TABLE application_prompts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid REFERENCES opportunities(id) ON DELETE SET NULL,
  discovered_job_id uuid REFERENCES discovered_jobs(id) ON DELETE SET NULL,
  source_url text,
  company text NOT NULL,
  role text NOT NULL,
  resume_variant_id uuid REFERENCES resume_variants(id) ON DELETE SET NULL,
  prompt_markdown text NOT NULL,
  preanswered_questions jsonb NOT NULL DEFAULT '[]',
  copied_at timestamptz,
  marked_applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX application_prompts_user_idx ON application_prompts (user_id, created_at DESC);
```

### 3.6 Atomic `user_counters` & `pgvector` Precedent RPCs
Promotion from `/jobs` shares the atomic `BC-XXX` allocator (detailed in [`./pipeline.md`](./pipeline.md)):
```sql
CREATE TABLE user_counters (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  next_opportunity_number int NOT NULL DEFAULT 101
);

CREATE OR REPLACE FUNCTION allocate_opportunity_code(p_user_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_num int;
BEGIN
  INSERT INTO user_counters (user_id, next_opportunity_number)
  VALUES (p_user_id, 102)
  ON CONFLICT (user_id) DO UPDATE
    SET next_opportunity_number = user_counters.next_opportunity_number + 1
  RETURNING next_opportunity_number - 1 INTO v_num;
  RETURN 'BC-' || v_num::text;
END;
$$;

-- Nearest-neighbor precedents for scoring calibration (top 3 positive + top 3 negative)
CREATE OR REPLACE FUNCTION match_job_precedents(
  p_user_id uuid,
  p_embedding vector(1536),
  p_sentiment text,
  p_limit int DEFAULT 3
)
RETURNS TABLE (
  job_id uuid,
  title text,
  company text,
  user_score smallint,
  agent_score smallint,
  signal_kind text,
  tags text[],
  note text,
  similarity float8
) LANGUAGE sql STABLE AS $$
  SELECT
    dj.id AS job_id, dj.title, dj.company,
    jf.user_score, jf.agent_score, jf.signal_kind, jf.tags, jf.note,
    1 - (dj.embedding <=> p_embedding) AS similarity
  FROM discovered_jobs dj
  JOIN LATERAL (
    SELECT f.user_score, f.agent_score, f.signal_kind, f.tags, f.note, f.sentiment, f.created_at
    FROM job_feedback f
    WHERE f.job_id = dj.id AND f.user_id = p_user_id AND f.sentiment = p_sentiment
    ORDER BY f.created_at DESC
    LIMIT 1
  ) jf ON true
  WHERE dj.user_id = p_user_id AND dj.embedding IS NOT NULL
  ORDER BY dj.embedding <=> p_embedding
  LIMIT p_limit;
$$;
```

---

## 4. API Routes, Server Actions & Cron Jobs

### 4.1 `GET /api/cron/discover-jobs` (Schedule: `0 */6 * * *`)
Secured with `Authorization: Bearer ${CRON_SECRET}`.
1. **Lease Locking & Chunking**: Query eligible users whose `discovery_cadence != 'manual'`, cadence interval has elapsed since last completed `discovery_runs`, and `(discovery_lock_until IS NULL OR discovery_lock_until < now())`. Claim a batch of up to `N = 5` users atomically (`UPDATE search_configs SET discovery_lock_until = now() + interval '15 minutes' ... RETURNING *`). Track wall-clock budget (`maxDuration = 300` on Vercel; cap scoring at 30 new candidates per user per run so each invocation finishes safely within timeout, setting `status = 'partial'` if truncated).
2. **Channel A — ATS JSON Feeds & Exa ATS-Domain Search** (`lib/jobs/channels/ats.ts`):
   - **Direct JSON hydration** for known slugs in `company_ats_sources` and `search_configs.custom_career_urls`:
     - Greenhouse: `https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true`
     - Ashby: `https://api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true`
     - Lever: `https://api.lever.co/v0/postings/{slug}?mode=json`
   - **Exa ATS-domain search**: Run queries distilled from `dream_job_rubric.searchQueries` scoped via `includeDomains`: `boards.greenhouse.io`, `jobs.ashbyhq.com`, `jobs.lever.co`, `apply.workable.com`, `bamboohr.com`, `jobs.rippling.com`, `jobs.smartrecruiters.com`, `myworkdayjobs.com` (`startPublishedDate` = last 7 days). Whenever a Greenhouse/Ashby/Lever URL is found, upsert `company_ats_sources` and hydrate structured JSON directly.
3. **Channel B — LinkedIn Jobs Aggregator** (`lib/jobs/channels/linkedin.ts`):
   - Query external provider (`LINKEDIN_JOBS_PROVIDER`: `apify` | `jsearch` | `serpapi`) with remote EA / `target_titles` queries (`datePosted: 'week'`, remote filter).
   - Never use user LinkedIn cookies or credentials.
   - If the returned listing's external apply link resolves to Greenhouse/Ashby/Lever, hydrate via Channel A JSON.
4. **Channel C — Pure Exa Semantic Search + Optional Buying Triggers** (`lib/jobs/channels/exa.ts`):
   - Semantic `/search` with `dream_job_prompt` + evolved positive exemplar descriptors across career pages and remote boards (`weworkremotely.com`, `builtin.com`, `wellfound.com`).
   - When `search_configs.enable_trigger_sourcing === true`, run an additional Exa query for recent Series A–C fundraises or newly appointed C-suite execs, tagging rows `source_kind = 'buying_trigger'`.
5. **Pre-LLM Deduplication & Hard Filters** (`lib/jobs/dedupe.ts`):
   - Canonicalize URLs (strip UTM params, trailing slashes, mobile subdomains).
   - Compute `dedupe_hash = sha256(company_domain + '|' + normalizeTitle(title) + '|' + normalizeLoc(location))`.
   - Drop duplicates against existing `discovered_jobs` (`canonical_url` or `dedupe_hash`) and `search_configs.excluded_companies` before spending LLM tokens; increment `deduped_count`.
6. **EA Verification Extraction & Full-USD Normalization (`fast` OpenRouter)** (`lib/jobs/extract.ts`):
   - Structured JSON extraction (Zod schema): `remote_verification`, `employment_type`, `healthcare_status`, `employer_kind`, `salary_min_usd`, `salary_max_usd` (converting hourly `rate * 2080` and monthly `rate * 12`), `comp_raw_text`, `benefits_summary`, `responsibilities[]`, `requirements[]`, `skills[]`.
   - Apply deterministic EA gates from `search_configs` (`exclude_agencies`, `requires_healthcare`, `employment_types`, `comp_floor_usd`) and active `agent_memory_rules.structured_rule` predicates — flag mismatches clearly in `match_gaps` and cap `fit_score` when hard dealbreakers trigger.
7. **Connections-First 4-Tier Affinity Matching** (`lib/jobs/affinity.ts`):
   - Tier 1 (`direct_1st`): Match `company_domain` or normalized `company` against `contacts` (`source IN ('linkedin_csv','gmail')`, `connection_tier = 'direct_1st'`).
   - Tier 2 (`inferred_2nd_bridge`): Check `contacts.bridged_companies` and `contact_relationships` for 1st-degree contacts sharing a past employer with known decision-makers at `company_domain`.
   - Tier 3 (`shared_affinity`): Compare `profiles.affiliations` (`schools` like SMU + aliases, `pastEmployers`, `cities`, `communities`) against existing company contacts or fast Exa decision-maker snippets.
   - Tier 4 (`cold`): Fallback when no overlap found.
   - Store `best_connection_tier` and concise `connection_summary` (e.g., `"SMU alum · VP Ops"` or `"1st · Jordan Hayes"`).
8. **Embedding + `pgvector` Precedents + Dual-Axis Scoring (`balanced` OpenRouter)** (`lib/jobs/score.ts`):
   - Generate `embedding vector(1536)` from `title + company + normalized summary + requirements`.
   - Fetch top 3 positive and top 3 negative precedents via `match_job_precedents(...)` RPC, active `agent_memory_rules` (`category = 'job_matching'`), `candidate_context_notes`, and `resume_variants`.
   - Compute:
     - `fit_score` (0–100): Dream Job Prompt + EA gates + resume alignment + `pgvector` precedent calibration.
     - `conversion_score` (0–100): Connection/affinity tier boost (`direct_1st +35`, `inferred_2nd_bridge +25`, `shared_affinity +15`, `cold +0`) + `direct_hire` bonus + posting freshness + verified contact availability.
     - `priority_score = round(fitWeight * fit_score + conversionWeight * conversion_score)` (default `0.65 / 0.35`).
   - Persist `discovered_jobs`, update `discovery_runs` (`status = 'completed'`), release `discovery_lock_until`, and `revalidateTag(`user:${userId}:jobs`)`.

### 4.2 Interactive Routes & Server Actions

| Endpoint / Action | Method | Responsibility |
| :--- | :--- | :--- |
| `/api/jobs/scan` | `POST` | Manual `"Run now"` trigger from Autopilot dialog. Rate-limited (1 run / 3 min per user via `discovery_lock_until`). Runs the same 3-channel orchestrator synchronously for 1 user (capped at 15 new jobs) and returns `{ runId, evaluatedCount, matchedCount, dedupedCount, jobs }`. |
| `/api/jobs/import-url` | `POST` | Accepts `{ url?, rawJd?, company?, title? }`. If URL is Greenhouse/Ashby/Lever, fetches official ATS JSON; otherwise calls Exa `/contents` (`livecrawl: "preferred"`). Runs EA extraction, 4-tier affinity check, embedding, and dual-axis scoring, upserting into `discovered_jobs` (`discovery_channel = 'manual_url'`) and returning the hydrated `DiscoveredJob`. |
| `/api/jobs/[id]/promote` | `POST` | Transactional promotion: (1) checks if an `opportunities` row already exists for `discovered_job_id`; (2) if not, allocates atomic `BC-XXX` via `allocate_opportunity_code(user_id)`, computes top `board_position` in `Saved`, copies full-USD salary, EA verification flags, `fit_score`, `conversion_score`, `priority_score`, `best_connection_tier`, `connection_summary`, `strengths`, `gaps`, and `recommended_resume_variant_id`; (3) sets `discovered_jobs.status = 'pipeline'`; (4) writes an `implicit_promote` row into `job_feedback`; (5) optionally triggers background Exa + Hunter enrichment (`enrichment_status = 'running'`); (6) returns `{ opportunityId, code }`. Also supports `DELETE /api/jobs/[id]/promote` (demote back to `inbox` without deleting user's pipeline history unless requested). |
| `/api/jobs/[id]/status` | `PATCH` | Dismiss (`status = 'dismissed'`, logs `implicit_dismiss` in `job_feedback`) or restore (`status = 'inbox'`). |
| `/api/jobs/[id]/feedback` | `POST` | Accepts `{ sentiment, userScore, tags, note }`. Inserts `job_feedback` (`signal_kind = 'explicit'`), then invokes the **Memory Consolidator** (`fast` OpenRouter) against existing active `agent_memory_rules`: either merges into an existing rule (`evidence_count = evidence_count + 1`), supersedes a contradicted rule (`superseded_by`), or inserts a new rule with deterministic `structured_rule jsonb`. Returns `{ feedback, memoryRule, suggestDealbreakerPromotion: boolean }`. |
| `/api/jobs/[id]/enrich` | `POST` | Clay-style on-demand enrichment: fetches/caches `company_profiles` via Exa, discovers 1–3 decision-makers (Target Exec, Chief of Staff/Hiring Manager, Head of People/Recruiter), runs 4-tier affinity matching against `contacts` + `profiles.affiliations`, resolves & verifies emails via Gmail → Hunter.io Email Finder → Hunter.io Email Verifier, and updates `best_connection_tier`, `connection_summary`, and `conversion_score` / `priority_score`. |
| `/api/applications/browser-prompt` | `POST` | Accepts `{ discoveredJobId?, opportunityId?, url?, rawJd?, resumeVariantId? }`. Pulls `profiles.application_profile`, tailored resume highlights, and `company_profiles.outreach_hooks`, calls `balanced` OpenRouter to generate a grounded, copy-ready AI browser prompt (with hard anti-hallucination & **STOP before Submit** guardrails), persists to `application_prompts`, and returns `{ id, promptMarkdown, preansweredQuestions }`. |
| `/api/jobs/memory/[ruleId]` | `PATCH` / `DELETE` | Edit or soft-delete (`active = false`) an `agent_memory_rules` row; `POST /api/jobs/memory/[ruleId]/promote-dealbreaker` writes a hard constraint to `candidate_context_notes` (`category = 'dealbreakers'`, `severity = 'hard'`) and increments `search_configs.config_version`. |
| Server Action `updateAutopilotSettings` | Action | Updates `search_configs` (`discovery_cadence`, `match_score_threshold`, `job_sources`, `enable_trigger_sourcing`) and revalidates `user:${userId}:jobs`. |

---

## 5. Next.js 16 Compatibility

[`next.config.ts`](../../next.config.ts) enables both `cacheComponents: true` and `partialPrefetching: true`:

1. **`<Suspense>` Around Every Cookie/DB Read**:
   - [`app/jobs/page.tsx`](../../app/jobs/page.tsx) stays a lightweight static shell wrapping an async Server Component `<JobsDataLoader searchParams={searchParams} />` inside `<Suspense fallback={<JobsWorkspaceSkeleton />}>`.
   - `JobsDataLoader` reads `cookies()` via `@supabase/ssr`, verifies the session (redirecting unauthenticated visitors to `/auth`), queries `discovered_jobs`, `agent_memory_rules`, latest `discovery_runs`, `search_configs` (for the Quick Dream Job pill & Autopilot state), and linked `opportunities(id, code, discovered_job_id)` in parallel via `Promise.all`, and passes serialized DTOs to `<JobsWorkspace initialData={...} />`.
   - **Never** wrap cookie-dependent Supabase reads in shared `"use cache"`. Use per-user cache tags (`revalidateTag(`user:${userId}:jobs`)`) or `"use cache: private"` only where cookie isolation is guaranteed.
2. **Deep-Link Query Param `?job=`**:
   - `app/jobs/page.tsx` receives `searchParams: Promise<{ job?: string; status?: string }>` (Next.js 16 async `searchParams` — always `await searchParams` inside the `<Suspense>` boundary, never in the un-suspended page root!).
   - `<JobsWorkspace />` reads `useSearchParams().get("job")`:
     - If `?job=<uuid>` matches a loaded job, open `JobSwipeUpDrawer` immediately and auto-switch `statusTab` (`inbox` / `pipeline` / `dismissed`) if the target job isn't in `inbox`.
     - If `?job=<uuid>` is not in the initial top-N page slice, fetch `GET /api/jobs/<uuid>` once to hydrate and open the drawer cleanly.
     - Selecting or closing a job updates the URL with `window.history.replaceState` (`?job=<uuid>` / clean `/jobs`) so reload and shared links remain exact without triggering a full RSC refetch.

---

## 6. Exact Files to Create / Modify

### Files to Create
- `supabase/migrations/0003_jobs_discovery_and_memory.sql` — `company_ats_sources`, `company_profiles`, `discovery_runs`, `discovered_jobs` (+ HNSW & trigram indexes), `job_feedback`, `agent_memory_rules`, `application_prompts`, RLS policies, and `match_job_precedents` RPC.
- `lib/format/comp.ts` — Shared full-USD formatting (`formatUsdK`, `formatUsdRange`, `normalizeHourlyToAnnualUsd`).
- `lib/jobs/schemas.ts` — Zod schemas for EA extraction, dual-axis scoring, import-url, feedback, and Memory Consolidator output.
- `lib/jobs/channels/ats.ts` — Greenhouse/Ashby/Lever JSON fetchers + Exa ATS-domain search.
- `lib/jobs/channels/linkedin.ts` — Safe external LinkedIn Jobs aggregator adapter (Apify / JSearch / SerpApi).
- `lib/jobs/channels/exa.ts` — Pure Exa semantic search + optional buying-trigger discovery.
- `lib/jobs/dedupe.ts` — URL canonicalization & `(company_domain, title, location)` fingerprint hashing.
- `lib/jobs/extract.ts` — `fast` OpenRouter EA verification & comp normalization extractor.
- `lib/jobs/affinity.ts` — 4-tier connection & `profiles.affiliations` (SMU-style) matcher.
- `lib/jobs/score.ts` — Embedding generation, `pgvector` precedent lookup, and `fit_score × conversion_score → priority_score` scorer.
- `lib/jobs/memory-consolidator.ts` — `fast` OpenRouter rule merge, contradiction superseding, and dealbreaker promotion check.
- `lib/jobs/discover-runner.ts` — Shared 3-channel pipeline orchestrator used by both `/api/cron/discover-jobs` and `/api/jobs/scan`.
- `lib/jobs/queries.ts` — Server-side Supabase loaders for `/jobs`.
- `components/jobs/jobs-skeleton.tsx` — `<Suspense>` loading skeleton for `/jobs`.
- `components/jobs/dream-job-pill.tsx` — Quick Dream Job Prompt toolbar pill + inline edit/rubric popover.
- `components/jobs/ea-verification-badges.tsx` — Reusable EA verification pills (`True Remote`, `W-2 FT`, `Healthcare`, `Direct Hire` / agency warning) + 4-tier Connection/Affinity pill.
- `components/jobs/browser-prompt-dialog.tsx` — Reusable AI Browser Application Prompt modal/popover (1-click Copy, Paste-a-Job mode, "Mark Applied (Touch 0)").
- `app/api/cron/discover-jobs/route.ts`
- `app/api/jobs/scan/route.ts`
- `app/api/jobs/import-url/route.ts`
- `app/api/jobs/[id]/route.ts`
- `app/api/jobs/[id]/promote/route.ts`
- `app/api/jobs/[id]/status/route.ts`
- `app/api/jobs/[id]/feedback/route.ts`
- `app/api/jobs/[id]/enrich/route.ts`
- `app/api/jobs/memory/[ruleId]/route.ts`
- `app/api/applications/browser-prompt/route.ts`

### Files to Modify
- [`app/jobs/page.tsx`](../../app/jobs/page.tsx) — Wrap async `<JobsDataLoader>` in `<Suspense fallback={<JobsWorkspaceSkeleton />}>`, passing `searchParams` inside Suspense.
- [`lib/jobs/types.ts`](../../lib/jobs/types.ts) — Replace `$k` `salaryMin`/`salaryMax` with full-USD `salaryMinUsd`/`salaryMaxUsd`; add EA verification enums, `fitScore`/`conversionScore`/`priorityScore`, `bestConnectionTier`, `connectionSummary`, `sourceKind`, `discoveryChannel`, `discoveredAt` ISO timestamps, and `opportunityId`/`opportunityCode`.
- [`lib/jobs/mock-data.ts`](../../lib/jobs/mock-data.ts) — Replace SWE `FEEDBACK_TAGS` with EA-aligned/role-agnostic feedback tags; delete/deprecate `MOCK_DISCOVERED_JOBS` & `INITIAL_AGENT_MEMORY` once Supabase seeding is live.
- [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) — Remove hardcoded `CANONICAL_OPPORTUNITIES` company-name lookup hacks; keep `bagchaseHref` builders updated for UUIDs (`?job=`, `?card=`, `?opportunity=`, `?view=outbound`).
- [`components/jobs/jobs-workspace.tsx`](../../components/jobs/jobs-workspace.tsx) — Hydrate from server props; migrate comp slider to full USD (`$50k–$250k`); add Dream Job pill, EA badges, dual scores, affinity badges, real `import-url`, real `scan`, real `promote` (toast linking to `/pipeline?card=<uuid>`), and real Memory CRUD.
- [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) — Display dual-axis breakdown, EA verification strip, affinity card, Enrich Decision Makers, Open in Outbound Queue, Copy AI Browser Prompt, and wire feedback submission to `/api/jobs/[id]/feedback`.
- `vercel.json` — Register `/api/cron/discover-jobs` on `0 */6 * * *`.

---

## 7. Verification Checklist

- [ ] **Salary Unit Parity**: Verify a job with `$50/hr` normalizes to `salary_min_usd = 104000`, displays as `$104k/yr` in `/jobs`, filters accurately on the `$50k–$250k` slider, and copies `104000` (not `104`) into `opportunities.salary_min_usd` on promote.
- [ ] **3-Channel Discovery & Dedupe**: Trigger `GET /api/cron/discover-jobs` with `Bearer ${CRON_SECRET}`; verify ATS JSON hydration, LinkedIn aggregator ingestion, and Exa semantic results dedupe cleanly via `(user_id, canonical_url)` and `(user_id, dedupe_hash)` with zero duplicate rows and accurate `discovery_runs` counts.
- [ ] **EA Hard Filters**: Import a 1099/VA-agency posting and a disguised-hybrid posting via `/api/jobs/import-url`; confirm `employer_kind = 'va_agency'` / `remote_verification = 'hybrid_disguised'` badges render clearly and downrank `fit_score`.
- [ ] **4-Tier Affinity & Dual-Axis Scoring**: Seed `profiles.affiliations` with `SMU` and upload a 1st-degree contact in `Connections.csv`; verify matching roles display `direct_1st` / `shared_affinity` pills and receive higher `conversion_score` and `priority_score` than equivalent `cold` roles.
- [ ] **Feedback → Memory Consolidator → `pgvector` Precedents**: Submit 3 negative feedback notes for a recurring pattern (e.g., `"No healthcare"`); verify `agent_memory_rules.evidence_count` increments to `3`, the dealbreaker promotion CTA appears, and subsequent scoring calls retrieve the rated job via `match_job_precedents`.
- [ ] **Atomic Promotion & Deep-Links**: Promote a job to Pipeline; verify an `opportunities` row is created with an atomic `BC-XXX` code, the toast links directly to `/pipeline?card=<uuid>`, and opening `/jobs?job=<uuid>` directly opens the swipe-up drawer cleanly under Next.js 16 `cacheComponents: true` (`npm run build` passes with zero dynamic-data-outside-Suspense errors).
- [ ] **Enrich & AI Browser Prompt**: Click **Enrich Decision Makers** (verifying Exa + Hunter.io statuses) and **Copy AI Browser Prompt** (verifying `application_prompts` persistence, factual grounding to `profiles.application_profile`, and the mandatory **STOP before Submit** guardrail).
