# Implementation Plan: `/config` (Search Config, Dream Job ICP, Affiliations & Agent Memory)

Aligned with [Backend Requirements & Architecture](../backend-requirements.md) (**Agentic GTM Job-Search CRM**, remote Executive Assistant first-class workflow).

---

## 1. Goal & Current State

### Goal
Transform `/config` from a `localStorage`-backed software-engineering mockup into the **Supabase-persisted ICP & Agent Memory control plane** for BagChase. It serves as the single source of truth for:
1. The candidate's plain-English **Dream Job Prompt** + OpenRouter-distilled editable rubric + `pgvector` embedding (`search_configs`).
2. **Background & Affiliations** (`profiles.affiliations`) powering Tier 3 `shared_affinity` matching (e.g., SMU alma mater + past employer).
3. **Application Profile** (`profiles.application_profile`) powering the **AI Browser Application Prompt Generator**.
4. **EA-friendly role, benefits, employment-type, and full-USD compensation filters** (de-techifying hardcoded SWE assumptions).
5. **Unified Candidate Context** (`candidate_context_notes`) and **two-category Agent Memory Rules** (`agent_memory_rules`: `job_matching` + `outbound_voice` learned from draft edits).

### Current State Audit

| File | Current Implementation & Gaps |
| :--- | :--- |
| [`app/config/page.tsx`](../../app/config/page.tsx) | Renders `<Suspense fallback={null}><ConfigWorkspace /></Suspense>` (L9–15) with zero server data loading. |
| [`components/config/config-workspace.tsx`](../../components/config/config-workspace.tsx) | Client-only persistence via `useSyncExternalStore` over `window.localStorage` using `CONFIG_STORAGE_KEY` (`"bagchase.search-config.v1"`, L63–126) and `CONFIG_SYNC_EVENT`. Displays `"Saved locally"` (L637). Imports hardcoded `CANONICAL_RESUME_VARIANTS` (L37, L442–445, L1267). Renders SWE-only controls: `SeniorityOption` (L667–683), `compFloorK`/`compTargetK` in `$k` (L781–826), `EquityPreference` (L827–834), `"Primary stack"` (L950), `technicalFit` weight (L1517), and uncategorized `memoryRules` (L1637–1741). |
| [`lib/config/types.ts`](../../lib/config/types.ts) | Hardcoded SWE unions: `SeniorityOption` (`"Senior (L5)"` … `"Engineering Manager"`, L5–11), `EquityPreference` (L20–23), `ProseTone` (`"Direct & Technical"`, `"Builder Memo"`, L32–36), `ScoringWeights.technicalFit` (L70), `compFloorK`/`compTargetK` in thousands instead of full USD (L86–87). Missing Dream Job fields, EA gates (`requiresHealthcare`, `employmentTypes`, `excludeAgencies`), `affiliations`, `applicationProfile`, and `MemoryRuleItem.category` (`job_matching` vs `outbound_voice`). |
| [`lib/config/data.ts`](../../lib/config/data.ts) | Exports `CONFIG_STORAGE_KEY` (L18) and `INITIAL_SEARCH_CONFIG` (L102–265) populated with SWE defaults (`"Staff Software Engineer"`, `$215k`/`$250k`, `TypeScript`/`Go`/`Rust`, Stripe/Anthropic/Linear `dreamCompanies`, `"YC Work at a Startup"` job source). `computeConfigReadiness()` (L267–290) checks `"Primary technical skills"` and SWE seniority instead of Dream Job prompt, EA gates, affiliations, and application profile. |
| [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) | Hardcodes `CANDIDATE_PROFILE` (`"Alex Rivera"`, `compFloor: 215_000`, `"Staff Product & Systems Engineer"`, L7–16) and `CANONICAL_RESUME_VARIANTS` (L18–40), imported across `/config`, `/goals`, `/settings`, `/resumes`, and Orion. |

### 3-Way (and 4-Way) State Overlap to Eliminate
Today, the same candidate configuration fields live in **separate, unsynced local stores** across multiple pages:

| Field / Entity | `/config` ([`config-workspace.tsx`](../../components/config/config-workspace.tsx)) | `/goals` ([`goals-workspace.tsx`](../../components/goals/goals-workspace.tsx)) | `/settings` ([`settings-workspace.tsx`](../../components/settings/settings-workspace.tsx)) | `/resumes` ([`lib/resumes/data.ts`](../../lib/resumes/data.ts)) | **Unified DB Source of Truth** |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Comp floor | `compFloorK` (`localStorage`) | `compFloorK` (`useState`) | `compFloorK` (`useState`, L246) | `preferences` context note | `search_configs.comp_floor_usd` |
| Work modes | `workModes[]` (`localStorage`) | `workMode` cycle (`useState`) | `workMode` (`useState`, L245) | `preferences` context note | `search_configs.work_modes` |
| Target titles | `targetTitles[]` (`localStorage`) | `targetRoles[]` (`useState`) | — | — | `search_configs.target_titles` |
| Dream companies | `dreamCompanies[]` (`localStorage`) | `dreamCompanies[]` (`useState`) | — | — | `search_configs.dream_companies` *(optional)* |
| Default resume | `defaultResumeVariantId` (`localStorage`) | — | `defaultVariantId` (`useState`, L249) | `resume_variants.is_default` | `profiles.default_resume_variant_id` |
| Discovery cadence, threshold, sources | `autopilot` tab (`localStorage`) | — | `autopilot` tab (`useState`, L271–274) | — | `search_configs` (`discovery_cadence`, `match_score_threshold`, `job_sources`) |
| Highlights, dealbreakers, goals, notes | `context` tab (`localStorage`) | — | — | Context Bank (`CONTEXT_CATEGORY_META`, L22–56) | `candidate_context_notes` |

---

## 2. UI & UX Changes Required

### 2.1 Prominent **Dream Job Prompt** Card (Top of `/config`)
Place a dedicated, high-visibility **My Dream Job** card directly below the page header (above the 4 underline tabs, replacing the SWE-only summary copy in the Autopilot Readiness strip):
- **Plain-English Prompt Textarea**: 4–6 rows, generous typography, placeholder tailored for remote EA searches (e.g., *"Remote W-2 Executive Assistant supporting a founder or C-suite exec, $95k–$130k+ with full healthcare benefits, direct hire (no VA/staffing agencies), collaborative culture..."*).
- **Primary Action**: **`Save & Distill Rubric`** button (calls `POST /api/config/distill-dream-job`). Shows inline status: `Distilling rubric & embedding…` → `Synced · v{configVersion}` with timestamp.
- **Distilled Editable Rubric Chips** (immediately below the textarea in a 2×2 compact grid, editable by the user without re-prompting, with a `"Re-distill from prompt"` secondary link):
  - **`Must-Haves`** (`mustHaves[]`, positive tone chips) — e.g., `100% US Remote`, `W-2 Full-Time`, `Medical/Dental/Vision`, `Direct Hire`.
  - **`Ideal Traits`** (`idealTraits[]`, default tone chips) — e.g., `C-Suite / Founder 1:1 support`, `Calendar + Board Prep`, `High-trust autonomy`.
  - **`Red Flags`** (`redFlags[]`, negative tone chips) — e.g., `VA agency / staffing mill`, `1099 contractor`, `Hybrid disguised as remote`, `Hourly under $42/hr`.
  - **`Search Queries`** (`searchQueries[]`, mono chips used directly by Exa + LinkedIn Jobs discovery) — e.g., `"Remote Executive Assistant W-2 benefits"`, `"Executive Assistant to CEO remote direct hire"`.
- **Autopilot Readiness Strip** (recomputed in `computeConfigReadiness`): 8 role-agnostic checks:
  1. Dream Job prompt written (≥ 40 chars) & rubric distilled
  2. Target titles & work mode configured
  3. EA gates & full-USD compensation floor set (`comp_floor_usd >= 40_000`)
  4. Background & Affiliations (≥ 1 school or past employer)
  5. Application Profile ready (phone, city/state, LinkedIn URL, work auth)
  6. Experience highlights & dealbreakers in Context Bank
  7. Voice & elevator pitch configured
  8. Active discovery channels enabled (ATS / LinkedIn Jobs / Exa)

### 2.2 Tab 1: **Target Roles & EA Filters** (`section=roles`)
De-techify all controls and standardize on full USD integers:
- **Target titles**: EA-friendly placeholder (`e.g. Executive Assistant, Senior Executive Assistant, Chief of Staff`).
- **Role Scope / Executive Level** *(replaces SWE `SeniorityOption` L5/L6/Staff)*: multi-select chips with role-agnostic / EA-ready options (`C-Suite / Founder Support`, `VP / SVP Support`, `Senior EA / Lead`, `Chief of Staff Hybrid`, `Executive Operations`, `General IC / Manager`) stored as `role_levels text[]`.
- **EA Hard Gates** *(new prominent row replacing `EquityPreference`)*:
  - **`Requires Healthcare Benefits`** (`Switch`, `requires_healthcare`, default `true`) — filters/flags listings without confirmed health benefits.
  - **`Exclude VA & Staffing Agencies`** (`Switch`, `exclude_agencies`, default `true`) — filters out `va_agency` and `staffing_agency` `employer_kind` rows.
  - **`Employment Types`** (`MultiSelectChips`, `employment_types`): `W-2 Full-Time` (`w2_full_time`, default selected), `W-2 Part-Time` (`w2_part_time`), `1099 Contract` (`contract_1099`), `Fractional` (`fractional`).
- **Work Modes**: `True Remote` (`Remote`), `Hybrid`, `On-site` (default `["Remote"]`).
- **Compensation Targets (Full USD)**:
  - Two full-USD currency inputs (`comp_floor_usd`, `comp_target_usd`) with `$50,000–$250,000` slider/stepper presets (`step={5000}`, valid range `$30,000–$1,000,000`), formatted as `$95,000` and displaying an automatic hourly equivalent hint (`≈ $45.67/hr at 2,080 hrs`) so hourly EA postings align intuitively.
  - Optional **Bonus / Equity Note** free-text input (replaces `EquityPreference` segmented control).
- **Company Size & Stage**: Keep stage chips (`Seed`, `Series A–B`, `Series C–D`, `Growth / Private`, `Public`, `Non-Profit / Higher Ed`) and update placeholder from `"25–300 engineers"` to `"e.g. 20–500 employees · founder-led or mission-driven"`.
- **Dream Companies (Optional Watchlist)**: Clearly label `(Optional)` with hint: *"Leave empty to discover across all industries, or add specific employers to prioritize."*
- **Exclusions**: Placeholder `"e.g. Belay, Boldly, staffing agencies, crypto"`.

### 2.3 Tab 2: **Candidate Context, Affiliations & Application Profile** (`section=context`)
Split cleanly into three clear visual subsections within the tab:
1. **Background & Affiliations** *(new — writes to `profiles.affiliations jsonb`)*:
   - Powers **Tier 3 `shared_affinity`** matching across Exa decision-maker profiles (so the agent surfaces nonzero affinity like *"Fellow SMU Mustang"* or *"Former SMU staff"*).
   - **Schools / Alma Mater** structured repeater: `Institution Name` (e.g., `Southern Methodist University`), `Aliases` (comma-separated, e.g., `SMU, SMU Cox`), `Years` (e.g., `2016–2020`).
   - **Past Employers** structured repeater: `Company / Org` (e.g., `SMU`, `Acme Corp`), `Role` (e.g., `Executive Assistant`), `Years` (e.g., `2021–2024`).
   - **Cities / Regions** (`TagListEditor`, e.g., `Dallas, TX`, `Austin, TX`).
   - **Communities & Organizations** (`TagListEditor`, e.g., `Chief`, `EA Collective`, alumni groups).
2. **Application Profile (AI Browser Prompt Generator)** *(new — writes to `profiles.application_profile jsonb`)*:
   - Structured form fields read directly by `POST /api/applications/browser-prompt`:
     - `Phone` (`phone`), `City` (`city`), `State` (`state`), `ZIP` (`zip`)
     - `LinkedIn URL` (`linkedinUrl`), `Portfolio / Website URL` (`portfolioUrl`, optional)
     - `US Work Authorization` (`workAuthorizedUs` switch) & `Requires Visa Sponsorship` (`requiresSponsorship` switch)
     - `Notice Period` (`noticePeriod`, e.g., `"2 weeks"`) & `Earliest Start Date` (`earliestStartDate`, optional date or text)
     - `Pronouns` (`pronouns`, optional) & `EEO Auto-Fill Preference` (`eeoPreference`: `"Decline to self-identify"` | `"Skip / Manual"` | `"Provide"`)
3. **Core Skills, Highlights & Dealbreakers** *(unified with `/resumes` Context Bank via `candidate_context_notes`)*:
   - Rename `"Primary stack"` → **`Core Skills & Tools`** (placeholder: `e.g. Executive Calendaring, Board Prep, Google Workspace, Travel Logistics, Notion, Slack`).
   - **`Experience Highlights`** & **`Dealbreakers`** read/write directly to `candidate_context_notes` (`category = 'highlights'` / `'dealbreakers'`) so edits in `/config` appear immediately in `/resumes?tab=context` and vice versa.
   - Keep `Career Goals`, `Availability & Notice`, and `Positioning & Notes`.

### 2.4 Tab 3: **Writing, Resume & Outbound Voice** (`section=voice`)
- **Default Resume Variant**: Populate `<Select>` from live Supabase `resume_variants` rows (no longer `CANONICAL_RESUME_VARIANTS`), updating `profiles.default_resume_variant_id`.
- **Prose Tone**: Replace SWE-skewed options (`"Direct & Technical"`, `"Builder Memo"`) with role-agnostic options: `"Warm & Direct"`, `"Concise Executive"`, `"Warm & Narrative"`, `"Polished Formal"`.
- **Outbound Voice Memory Rules (`agent_memory_rules` where `category = 'outbound_voice'`)** *(new subsection at bottom of tab)*:
  - Displays rules automatically extracted by the **Draft Edit Style Diff Analyzer** (`origin = 'draft_edit'`, e.g., *"Drops 'Hope you're doing well' and opens directly with the SMU/company hook"*, *"Keeps cold emails under 85 words"*, *"Signs off with 'Best,'"*) alongside manually added voice rules (`origin = 'manual'`).
  - Each row supports: Active toggle (`Switch`), **inline edit** (click summary to edit text), `origin` + `evidence_count` badge (e.g., `Learned from 4 draft edits`), and Delete button.
  - Inline **"Add voice rule"** input (`positive` Do / `negative` Don't).
  - Compact indicator showing how many sent emails are embedded in `outreach_messages.embedding` for few-shot voice retrieval (e.g., `"14 sent emails indexed for voice mirroring"`).

### 2.5 Tab 4: **Autopilot, Sources & Job-Matching Memory** (`section=autopilot`)
- **3-Channel Discovery Sources (`job_sources jsonb`)**:
  - Replace mocked YC/SWE source list with the 3-channel architecture:
    - **Channel A (ATS Feeds & Exa ATS)**: Greenhouse, Ashby, Lever, Workable, BambooHR, Rippling, SmartRecruiters, Workday
    - **Channel B (LinkedIn Jobs Aggregator)**: Remote LinkedIn Jobs feed toggle
    - **Channel C (Pure Exa Semantic Search)**: Dream Job semantic career-page discovery toggle
  - Add **`Trigger-Based Account Discovery`** switch (`enable_trigger_sourcing`, default `false`) for Series A–C fundraises / new C-suite exec hires.
- **Dual-Axis Scoring Weights (`scoring_weights jsonb`)**:
  - Rename keys/labels from SWE to Dream Job Fit × Conversion:
    - `rubricAndRoleFit` (*"Dream Job & Role Fit"*, default `35%`) — replaces `technicalFit`
    - `compensationFit` (*"Compensation & Benefits Fit"*, default `25%`)
    - `remoteAndLocation` (*"True Remote & Timezone Fit"*, default `20%`)
    - `companyAndExecFit` (*"Company & Exec Fit"*, default `10%`) — replaces `domainAndStage`
    - `connectionAndAffinity` (*"Connections & Affinities"*, default `10%`) — replaces `warmPaths`
- **Job-Matching Memory Rules (`agent_memory_rules` where `category = 'job_matching'`)**:
  - Dedicated editable list of rules learned from `/jobs` feedback (`origin = 'job_feedback'`), Dream Job distillation (`origin = 'dream_job'`), Orion (`origin = 'orion'`), or manual entry (`origin = 'manual'`).
  - Displays `evidence_count` badge, `"Promote to Hard Dealbreaker"` 1-click button when `sentiment = 'negative' && evidence_count >= 3`, active toggle, inline edit, and delete.
- **Persistence Status Indicator**: Replace `"Saved locally"` (L637) with live server mutation status (`Saving…` → `Saved`, or inline error toast with Retry). Remove `localStorage` reads/writes entirely (with an optional one-time client migration banner if `bagchase.search-config.v1` exists in `localStorage` and DB `dream_job_prompt` is empty).

---

## 3. Database Tables, Columns & RLS

All tables enforce `auth.uid() = user_id` (or `auth.uid() = id` on `profiles`) via Supabase RLS.

### 3.1 `profiles` (Identity, Affiliations & Application Profile)
```sql
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  reply_to_email text NOT NULL DEFAULT '',
  headline text NOT NULL DEFAULT '',
  avatar_url text,
  location text NOT NULL DEFAULT '',
  timezone text NOT NULL DEFAULT 'America/Chicago',
  default_resume_variant_id uuid NULL, -- FK added once resume_variants table exists
  affiliations jsonb NOT NULL DEFAULT '{
    "schools": [],
    "pastEmployers": [],
    "cities": [],
    "communities": []
  }'::jsonb,
  application_profile jsonb NOT NULL DEFAULT '{
    "phone": "",
    "city": "",
    "state": "",
    "zip": "",
    "linkedinUrl": "",
    "portfolioUrl": "",
    "workAuthorizedUs": true,
    "requiresSponsorship": false,
    "noticePeriod": "2 weeks",
    "earliestStartDate": "",
    "pronouns": "",
    "eeoPreference": "Decline to self-identify"
  }'::jsonb,
  onboarding_completed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "profiles_own_row" ON public.profiles
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);
```

### 3.2 `search_configs` (1:1 per User, Dream Job + `pgvector` + EA Filters)
```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE public.search_configs (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,

  -- Dream Job ICP Anchor
  dream_job_prompt text NOT NULL DEFAULT '',
  dream_job_rubric jsonb NOT NULL DEFAULT '{
    "mustHaves": [],
    "idealTraits": [],
    "redFlags": [],
    "searchQueries": []
  }'::jsonb,
  dream_job_embedding vector(1536) NULL,
  dream_job_distilled_at timestamptz NULL,

  -- Target Roles & EA Filters
  target_titles text[] NOT NULL DEFAULT '{Executive Assistant,Senior Executive Assistant}',
  role_levels text[] NOT NULL DEFAULT '{C-Suite / Founder Support,VP / SVP Support}',
  work_modes text[] NOT NULL DEFAULT '{Remote}',
  preferred_locations text[] NOT NULL DEFAULT '{US Remote}',
  timezone_window text NOT NULL DEFAULT 'US Central / US Eastern / US Pacific',
  open_to_relocation boolean NOT NULL DEFAULT false,
  work_authorization text NOT NULL DEFAULT 'US Citizen / Authorized without sponsorship',
  requires_healthcare boolean NOT NULL DEFAULT true,
  employment_types text[] NOT NULL DEFAULT '{w2_full_time}',
  exclude_agencies boolean NOT NULL DEFAULT true,
  comp_floor_usd int NOT NULL DEFAULT 95000 CHECK (comp_floor_usd >= 0),
  comp_target_usd int NOT NULL DEFAULT 120000 CHECK (comp_target_usd >= 0),
  comp_notes text NOT NULL DEFAULT '',
  company_stages text[] NOT NULL DEFAULT '{Seed,Series A–B,Series C–D,Growth / Private,Public}',
  team_size_preference text NOT NULL DEFAULT '',
  target_industries text[] NOT NULL DEFAULT '{}',
  dream_companies text[] NOT NULL DEFAULT '{}',
  excluded_companies text[] NOT NULL DEFAULT '{}',

  -- Candidate Context Scalars (list items live in candidate_context_notes)
  primary_skills text[] NOT NULL DEFAULT '{}',
  secondary_skills text[] NOT NULL DEFAULT '{}',
  career_goals text NOT NULL DEFAULT '',
  availability_note text NOT NULL DEFAULT '',
  recruiter_notes text NOT NULL DEFAULT '',

  -- Writing & Voice
  resume_export_format text NOT NULL DEFAULT 'PDF'
    CHECK (resume_export_format IN ('PDF', 'DOCX', 'Markdown')),
  tailoring_aggressiveness text NOT NULL DEFAULT 'Targeted tweaks'
    CHECK (tailoring_aggressiveness IN ('Light polish', 'Targeted tweaks', 'Deep rewrite')),
  prose_tone text NOT NULL DEFAULT 'Warm & Direct'
    CHECK (prose_tone IN ('Warm & Direct', 'Concise Executive', 'Warm & Narrative', 'Polished Formal')),
  mirroring_intensity smallint NOT NULL DEFAULT 85 CHECK (mirroring_intensity BETWEEN 0 AND 100),
  avoid_phrases text[] NOT NULL DEFAULT '{}',
  elevator_pitch text NOT NULL DEFAULT '',

  -- Autopilot & Scoring
  discovery_cadence text NOT NULL DEFAULT 'Every 6h'
    CHECK (discovery_cadence IN ('Every 6h', 'Daily', 'Manual')),
  match_score_threshold smallint NOT NULL DEFAULT 75 CHECK (match_score_threshold BETWEEN 40 AND 95),
  job_sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  custom_career_urls text[] NOT NULL DEFAULT '{}',
  enable_trigger_sourcing boolean NOT NULL DEFAULT false,
  scoring_weights jsonb NOT NULL DEFAULT '{
    "rubricAndRoleFit": 35,
    "compensationFit": 25,
    "remoteAndLocation": 20,
    "companyAndExecFit": 10,
    "connectionAndAffinity": 10
  }'::jsonb,
  autonomy_settings jsonb NOT NULL DEFAULT '{
    "moveCards": "ask",
    "draftReplies": "auto",
    "tailorResumes": "ask",
    "logMemory": "auto"
  }'::jsonb,
  follow_up_application_days smallint NOT NULL DEFAULT 5 CHECK (follow_up_application_days BETWEEN 1 AND 30),
  follow_up_recruiter_days smallint NOT NULL DEFAULT 3 CHECK (follow_up_recruiter_days BETWEEN 1 AND 30),
  follow_up_interview_days smallint NOT NULL DEFAULT 2 CHECK (follow_up_interview_days BETWEEN 1 AND 30),

  -- Versioning & Cron Concurrency
  config_version int NOT NULL DEFAULT 1,
  discovery_lock_until timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_search_configs_embedding
  ON public.search_configs
  USING hnsw (dream_job_embedding vector_cosine_ops);

ALTER TABLE public.search_configs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "search_configs_own_row" ON public.search_configs
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
```

> **Trigger**: `before_update_search_configs` auto-updates `updated_at = now()` and increments `config_version = OLD.config_version + 1` whenever scoring-relevant columns change (`dream_job_prompt`, `dream_job_rubric`, `target_titles`, `work_modes`, `requires_healthcare`, `employment_types`, `exclude_agencies`, `comp_floor_usd`, `comp_target_usd`, `scoring_weights`, `excluded_companies`). Downstream `/api/cron/discover-jobs` compares `discovered_jobs.scored_config_version < search_configs.config_version` to re-score stale inbox roles.

### 3.3 `candidate_context_notes` (Unified Highlights & Dealbreakers with `/resumes`)
```sql
CREATE TABLE public.candidate_context_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('highlights', 'skills', 'preferences', 'dealbreakers', 'goals', 'notes')),
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}',
  match_keywords text[] NOT NULL DEFAULT '{}',
  impact_weight smallint NOT NULL DEFAULT 3 CHECK (impact_weight BETWEEN 1 AND 4),
  severity text NULL CHECK (severity IN ('hard', 'soft')),
  impact_metric text NULL,
  active boolean NOT NULL DEFAULT true,
  embedding vector(1536) NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_context_notes_user_category ON public.candidate_context_notes (user_id, category) WHERE active = true;

ALTER TABLE public.candidate_context_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "context_notes_own_rows" ON public.candidate_context_notes
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
```

### 3.4 `agent_memory_rules` (Split into `job_matching` & `outbound_voice`)
```sql
CREATE TABLE public.agent_memory_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('job_matching', 'outbound_voice')),
  sentiment text NOT NULL CHECK (sentiment IN ('positive', 'negative')),
  summary text NOT NULL,
  source_label text NOT NULL DEFAULT 'Manual config',
  origin text NOT NULL DEFAULT 'manual'
    CHECK (origin IN ('manual', 'job_feedback', 'draft_edit', 'calibration', 'orion', 'dream_job')),
  source_feedback_id uuid NULL,
  structured_rule jsonb NULL,
  evidence_count int NOT NULL DEFAULT 1,
  superseded_by uuid NULL REFERENCES public.agent_memory_rules(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_memory_rules_user_cat_active
  ON public.agent_memory_rules (user_id, category, active)
  WHERE superseded_by IS NULL;

ALTER TABLE public.agent_memory_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "memory_rules_own_rows" ON public.agent_memory_rules
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
```

### 3.5 Read-Only Foreign References Used by `/config`
- `resume_variants` (`id`, `name`, `version`, `is_default`) — populates the Default Resume Variant `<Select>`.
- `outreach_messages` (count of rows where `user_id = auth.uid()` and `embedding IS NOT NULL`) — displays the indexed sent-email voice count in Tab 3.

---

## 4. API Routes, Server Actions & Cron Jobs

### 4.1 Route Handlers

| Route | Method | Purpose & Implementation |
| :--- | :--- | :--- |
| `app/api/config/distill-dream-job/route.ts` | `POST` | Authenticated route accepting `{ dreamJobPrompt: string }` (validated via `zod`, min 20 chars, max 4000 chars). Runs **in parallel**: (1) OpenRouter `fast` tier (`OPENROUTER_MODEL_FAST`) with structured JSON schema to extract `{ mustHaves: string[], idealTraits: string[], redFlags: string[], searchQueries: string[], inferredCompFloorUsd?: number, inferredTitles?: string[] }`; (2) OpenRouter embeddings API (`OPENROUTER_EMBEDDING_MODEL`, default `openai/text-embedding-3-small`, 1536 dims) to embed `dreamJobPrompt`. Persists `dream_job_prompt`, `dream_job_rubric`, `dream_job_embedding`, and `dream_job_distilled_at` on `search_configs` (trigger bumps `config_version`). Calls `updateTag` / `revalidateTag` for `config-${user.id}`, `goals-${user.id}`, `jobs-${user.id}`. Returns updated rubric + `configVersion`. |
| `app/api/config/export/route.ts` | `GET` | Authenticated export endpoint returning the complete JSON blueprint (`profile.affiliations`, `profile.application_profile`, `search_configs` excluding raw 1536-float vector, `candidate_context_notes`, `agent_memory_rules`) for the `"Export JSON"` button. |

### 4.2 Server Actions (`app/config/actions.ts`)
All Server Actions verify `const { data: { user } } = await supabase.auth.getUser()`, validate payloads with `zod`, write via user-scoped Supabase client (enforcing RLS), and call Next.js 16 `updateTag(...)`:

1. **`updateSearchConfigAction(patch)`**: Partial update to `search_configs` (debounced 450ms for text inputs, immediate for toggles/chips/sliders). Revalidates `config-${user.id}`, `goals-${user.id}`, `settings-${user.id}`, and (when scoring fields change) `jobs-${user.id}`.
2. **`updateDreamJobRubricAction(rubric)`**: Allows inline add/remove of `mustHaves`, `idealTraits`, `redFlags`, `searchQueries` without incurring an LLM call, while bumping `config_version` and re-embedding `dream_job_prompt + "\n" + rubric summary` asynchronously if needed.
3. **`updateProfileAffiliationsAction(affiliations)`**: Updates `profiles.affiliations` (`schools`, `pastEmployers`, `cities`, `communities`). Revalidates `config-${user.id}`, `profile-${user.id}`, `network-${user.id}`, `jobs-${user.id}`.
4. **`updateApplicationProfileAction(applicationProfile)`**: Updates `profiles.application_profile`. Revalidates `config-${user.id}`, `profile-${user.id}`.
5. **`updateDefaultResumeVariantAction(variantId)`**: Updates `profiles.default_resume_variant_id` (verified owned by user). Revalidates `config-${user.id}`, `settings-${user.id}`, `resumes-${user.id}`.
6. **`upsertContextNoteAction` / `deleteContextNoteAction`**: CRUD for `candidate_context_notes` (`highlights` and `dealbreakers` tabs). Revalidates `config-${user.id}`, `context-notes-${user.id}`, `resumes-${user.id}`.
7. **`upsertMemoryRuleAction` / `toggleMemoryRuleAction` / `deleteMemoryRuleAction` / `promoteMemoryToDealbreakerAction`**: CRUD for `agent_memory_rules` across both `job_matching` and `outbound_voice`. `promoteMemoryToDealbreakerAction` creates a `hard` dealbreaker row in `candidate_context_notes` and marks the memory rule `superseded_by` or linked. Revalidates `config-${user.id}`, `memory-rules-${user.id}`, `jobs-${user.id}`.
8. **`resetSearchConfigAction()`**: Resets `search_configs` to EA-friendly defaults (preserving `profiles.affiliations`, `profiles.application_profile`, and `dream_job_prompt` unless explicitly confirmed).

### 4.3 Shared Cross-Page Mutations & Cron Consumers
- **Shared Criteria Helper (`lib/config/server.ts`)**: `updateSharedSearchCriteria(userId, patch)` is invoked by `/config`, `/goals`, and `/settings` so `comp_floor_usd`, `work_modes`, `target_titles`, `dream_companies`, `discovery_cadence`, `match_score_threshold`, and `job_sources` have one write path.
- **Cron Consumers** (see [Backend Requirements §5](../backend-requirements.md)):
  - `/api/cron/discover-jobs` (`0 */6 * * *`): Reads `search_configs` (`dream_job_prompt`, `dream_job_rubric`, `dream_job_embedding`, EA gates, `job_sources`, `custom_career_urls`, `scoring_weights`), `profiles.affiliations`, `candidate_context_notes`, and active `agent_memory_rules` (`category = 'job_matching'`).
  - `/api/cron/prepare-outbound` (`20 */6 * * *`): Reads `prose_tone`, `mirroring_intensity`, `avoid_phrases`, `elevator_pitch`, and active `agent_memory_rules` (`category = 'outbound_voice'`).
  - **Draft Edit Style Diff Analyzer** (triggered after outbound send when `edit_distance_ratio >= 0.10`): Inserts/updates rows in `agent_memory_rules` with `category = 'outbound_voice'`, `origin = 'draft_edit'`, incrementing `evidence_count`, then calls `revalidateTag("memory-rules-" + userId, "max")`.

---

## 5. Next.js 16 Compatibility

[`next.config.ts`](../../next.config.ts) enables both `cacheComponents: true` and `partialPrefetching: true`.

1. **`<Suspense>` Boundary for Auth & Cookies**:
   - [`app/config/page.tsx`](../../app/config/page.tsx) already renders `<Suspense>`, which we will upgrade from `fallback={null}` to `<Suspense fallback={<ConfigSkeleton />}>` wrapping an async Server Component (`ConfigDataLoader`).
   - Inside `ConfigDataLoader`, call `createServerSupabaseClient()` (which reads `cookies()`) strictly **inside** the `<Suspense>` subtree — never at the static route shell level.
2. **Cache Directives & Tag Granularity**:
   - Do **not** wrap `cookies()` inside a shared `"use cache"` function. Instead, resolve `user.id` in `ConfigDataLoader` and call `"use cache: private"` (or pass `userId` to a cached loader tagged with user-scoped keys):
     - `cacheTag(\`config-${userId}\`)`
     - `cacheTag(\`profile-${userId}\`)`
     - `cacheTag(\`context-notes-${userId}\`)`
     - `cacheTag(\`memory-rules-${userId}\`)`
     - `cacheTag(\`resumes-${userId}\`)`
   - Inside Server Actions (`app/config/actions.ts`), use **`updateTag(...)`** from `next/cache` for immediate read-your-own-writes consistency when navigating between `/config`, `/goals`, `/settings`, and `/resumes`.
   - Inside Route Handlers (`distill-dream-job`) and background workers, call `revalidateTag(tag, "max")`.
3. **URL Tab Sync**:
   - Keep `useSearchParams()` inside `ConfigWorkspace` (already inside `<Suspense>`), preserving `?section=roles|context|voice|autopilot` deep links from [`bagchaseHref.config()`](../../lib/bagchase/canonical.ts#L209-L210).

---

## 6. Exact Files to Create / Modify

### Files to Create
| Path | Purpose |
| :--- | :--- |
| `supabase/migrations/0001_profiles_search_configs_memory.sql` | Creates `pgvector` extension, `profiles` (with `affiliations` & `application_profile`), `search_configs` (with `dream_job_prompt`, `dream_job_rubric`, `dream_job_embedding vector(1536)`, EA gates, full-USD comp, `config_version` trigger), `candidate_context_notes`, `agent_memory_rules`, indexes, and RLS policies. |
| `lib/config/schema.ts` | `zod` validation schemas for Dream Job distillation, `SearchConfigPatch`, `Affiliations`, `ApplicationProfile`, `ContextNoteInput`, and `MemoryRuleInput`. |
| `lib/config/server.ts` | Server-only data loader (`getConfigWorkspaceData(userId)`) with `"use cache: private"` + `cacheTag`, plus shared `updateSharedSearchCriteria()` used by `/config`, `/goals`, and `/settings`. |
| `app/config/actions.ts` | `"use server"` actions for saving config patches, rubric chips, affiliations, application profile, context notes, memory rules, and reset. |
| `app/api/config/distill-dream-job/route.ts` | OpenRouter `fast` rubric distillation + `text-embedding-3-small` `pgvector` embedding persistence endpoint. |
| `app/api/config/export/route.ts` | Authenticated JSON blueprint export endpoint. |
| `components/config/dream-job-card.tsx` | Top-of-page **My Dream Job** prompt textarea, **"Save & Distill Rubric"** action, and editable `mustHaves` / `idealTraits` / `redFlags` / `searchQueries` chips. |
| `components/config/affiliations-editor.tsx` | Structured editor for `profiles.affiliations` (Schools with aliases e.g. SMU, Past Employers, Cities, Communities). |
| `components/config/application-profile-editor.tsx` | Structured editor for `profiles.application_profile` (phone, city/state/zip, LinkedIn, work auth, notice period, EEO) powering the AI Browser Prompt Generator. |
| `components/config/memory-rules-panel.tsx` | Reusable editable rules list parameterized by `category: "job_matching" | "outbound_voice"`, with active toggle, inline edit, `origin` + `evidence_count` badges, and `"Promote to Dealbreaker"` action. |
| `components/config/config-skeleton.tsx` | Suspense fallback matching the `/config` header, Dream Job card, readiness strip, and row layout. |

### Files to Modify
| Path | Changes |
| :--- | :--- |
| [`app/config/page.tsx`](../../app/config/page.tsx) | Add async `ConfigDataLoader` Server Component inside `<Suspense fallback={<ConfigSkeleton />}>` passing hydrated DB props into `ConfigWorkspace`. |
| [`components/config/config-workspace.tsx`](../../components/config/config-workspace.tsx) | Remove `useSyncExternalStore` + `localStorage` (`CONFIG_STORAGE_KEY`, `CONFIG_SYNC_EVENT`); accept server-hydrated props; mount `DreamJobCard`, `AffiliationsEditor`, `ApplicationProfileEditor`, and split `MemoryRulesPanel` (`outbound_voice` in Voice tab, `job_matching` in Autopilot tab); replace SWE controls with EA-friendly filters & full-USD comp; wire debounced/immediate Server Actions and live `"Saving… / Saved"` indicator. |
| [`lib/config/types.ts`](../../lib/config/types.ts) | Replace `SeniorityOption`, `EquityPreference`, SWE `ProseTone`, `$k` comp fields, and `ScoringWeights.technicalFit`; add `DreamJobRubric`, `AffiliationsProfile`, `ApplicationProfile`, `EmploymentType`, `MemoryRuleCategory`, `MemoryRuleOrigin`, and full-USD `compFloorUsd` / `compTargetUsd`. |
| [`lib/config/data.ts`](../../lib/config/data.ts) | Remove `CONFIG_STORAGE_KEY` (or mark deprecated solely for one-time migration import); replace SWE `INITIAL_SEARCH_CONFIG` defaults with EA-first role-agnostic defaults; update `computeConfigReadiness()` to evaluate Dream Job Prompt, Affiliations, Application Profile, and EA gates. |
| [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) | Deprecate/remove hardcoded `CANDIDATE_PROFILE` and `CANONICAL_RESUME_VARIANTS` consumers on `/config` (keep `bagchaseHref` intact). |

---

## 7. Verification Checklist

- [ ] **Auth & RLS**: Unauthenticated requests to `/config`, `app/config/actions.ts`, and `POST /api/config/distill-dream-job` return `401` / redirect to `/auth`. A second test user cannot read or mutate User A's `profiles`, `search_configs`, `candidate_context_notes`, or `agent_memory_rules`.
- [ ] **Zero `localStorage` Dependency**: Clearing browser storage and refreshing `/config` retains all saved fields from Supabase; `"Saved locally"` no longer appears anywhere in UI.
- [ ] **Dream Job Prompt + Rubric + Embedding**:
  - Entering a remote EA Dream Job prompt and clicking **Save & Distill Rubric** populates `mustHaves`, `idealTraits`, `redFlags`, and `searchQueries` chips in < 5s.
  - Database verification confirms `search_configs.dream_job_embedding` is non-null with `vector_dims(dream_job_embedding) = 1536`, `dream_job_distilled_at` is set, and `config_version` incremented by 1.
  - Editing/removing a rubric chip persists to `search_configs.dream_job_rubric` without overwriting `dream_job_prompt`.
- [ ] **Affiliations & Application Profile**:
  - Adding `SMU` (aliases: `Southern Methodist University`) under Schools and Past Employers persists to `profiles.affiliations` and reloads cleanly.
  - Editing phone, city/state, LinkedIn URL, work auth, and notice period persists to `profiles.application_profile` and is consumed by the AI Browser Prompt Generator.
- [ ] **EA Filters & Full-USD Hygiene**:
  - `requires_healthcare`, `employment_types` (`w2_full_time`), and `exclude_agencies` persist properly.
  - Comp floor `$95,000` and target `$120,000` store as `95000` / `120000` integers (never `95` / `120`), display hourly equivalent accurately, and leave `dream_companies` optional (`[]` allowed without failing readiness).
- [ ] **Memory Rules Split & Context Bank Sync**:
  - Adding/editing/toggling a rule in **Writing & Voice** writes `category = 'outbound_voice'`; adding/editing a rule in **Autopilot & Memory** writes `category = 'job_matching'`.
  - Adding a highlight or dealbreaker in `/config?section=context` appears in `/resumes?tab=context` after navigation.
- [ ] **Cross-Page Sync (3-Way Overlap Resolved)**:
  - Updating `comp_floor_usd`, `work_modes`, or `target_titles` in `/config` immediately reflects on `/goals` and `/settings` via shared `updateTag(...)` invalidation.
- [ ] **Next.js 16 Build**: `npm run build` succeeds cleanly with `cacheComponents: true` and `partialPrefetching: true` (zero `cookies() outside Suspense` or `"use cache"` build errors).
