# Dashboard (`/`) & Global Command Palette Implementation Plan

> Aligned with [`docs/backend-requirements.md`](../backend-requirements.md) — **Agentic GTM Job-Search CRM** architecture (EA-first remote W-2 + healthcare direct-hire search, `fit_score × conversion_score → priority_score`, 4-tier Connection & Affinity Ladder, Split-Pane Outbound Queue, Supabase SQL/RLS/`pg_trgm`, OpenRouter `fast` ZDR, Vercel Cron).

---

## 1. Goal & Current State

### Goal
Replace all mocked Dashboard snapshots, hardcoded SWE-centric tracks/opportunities, local-only job triage/task mutations, and static Command Palette arrays with live Supabase-backed queries, real SQL KPIs & 7d/30d deltas, user-defined `search_tracks`, Cron-generated Morning Briefs & activity rollups, persisted triage/task Server Actions, and full-text/trigram global search (`GET /api/search`).

### Current State (Code Audit)

| File | Current Implementation & Gaps |
| :--- | :--- |
| [`app/page.tsx`](../../app/page.tsx) | Synchronous Server Component calling mocked `getDashboardSnapshot()` with zero auth, zero Supabase reads, and no `<Suspense>` boundary (will error under Next.js 16 `cacheComponents: true` once `cookies()` is read). |
| [`lib/dashboard/data.ts`](../../lib/dashboard/data.ts) | 969-line static mock generator with hardcoded SWE tracks (`ai-infra`, `fintech`, `devtools`, `saas`), hardcoded SWE `OPPORTUNITIES` (Anthropic, Stripe, Linear, etc.), deterministic sine-wave `buildDailySeries` pinned to `"2026-12-03"`, hardcoded `INITIAL_TASKS`, and hardcoded `INITIAL_DISCOVERED_JOBS` lacking EA verification fields (`remote_verification`, `employment_type`, `healthcare_status`, `employer_kind`), `conversion_score`, `priority_score`, and `best_connection_tier`. |
| [`components/dashboard/morning-brief.tsx`](../../components/dashboard/morning-brief.tsx) | Client component that interpolates a static client template from `snapshot.briefSummary` (referencing hardcoded `"Stripe"` fallback, no overnight Fit × Conversion highlights, no ready-to-send outbound draft counts, no AI-generated `morning_briefs` row or refresh action). Keeps a nice typewriter reveal (`MIN_REVEAL_CPS = 360`) + `prefers-reduced-motion` hook that we should preserve. |
| [`components/dashboard/summary-stats.tsx`](../../components/dashboard/summary-stats.tsx) | Renders 5 KPI cards (`Applications · 7d`, `Response rate`, `Interview conv.`, `Weekly goal`, `Follow-up adherence`). Accepts only 7d deltas (`applicationsChange7d`, `responseChange7d`, `interviewChange7d`); ignores 30d deltas already present on `DashboardSnapshot` and does not surface outbound queue readiness or replies waiting. |
| [`components/dashboard/activity-chart.tsx`](../../components/dashboard/activity-chart.tsx) | Custom SVG monotone line chart (`SearchActivityChart`) with metric selector (`applications`, `responses`, `interviews`, `outreach`, `avgMatch`, `followUpAdherence`) and range selector (`1W`, `1M`, `3M`, `All`). Sums `dailyByTrack` on the client without any track filter selector, assumes every track array has identical length (`dailyByTrack[0].daily.length`), and lacks an empty state for brand-new users. |
| [`components/dashboard/pipeline-breakdown-pie.tsx`](../../components/dashboard/pipeline-breakdown-pie.tsx) | Custom SVG donut chart (`PipelineBreakdownPie`) supporting `By stage`, `By work mode`, and `By track`. Clicking any slice navigates to bare `/pipeline` instead of passing filter query params, and assumes SWE track names. |
| [`components/dashboard/dashboard-work-panel.tsx`](../../components/dashboard/dashboard-work-panel.tsx) | Two-tab triage panel (`Jobs` / `Tasks`). Job Save (`+`) and Dismiss (`X`) only mutate React `Set<string>` (`savedIds` / `dismissedIds`) — lost on reload, never promoting into `opportunities` or logging `job_feedback` (`implicit_promote` / `implicit_dismiss`). Table omits EA verification badges, dual `Fit × Conversion` scores, and connection/affinity badges. |
| [`components/dashboard/dashboard-tasklist.tsx`](../../components/dashboard/dashboard-tasklist.tsx) | Task completion checkbox and inline `Add task` form only mutate local React state (`useState`). `resolveManualTaskHref` looks up companies in static `CANONICAL_OPPORTUNITIES` and stores relative string labels (`"Today"`, `"Tomorrow"`, `"Next Mon"`) instead of UTC `timestamptz`. |
| [`components/command-palette.tsx`](../../components/command-palette.tsx) | Global `⌘K` dialog backed entirely by static arrays (`CANONICAL_OPPORTUNITIES`, `CANONICAL_RESUME_VARIANTS`) imported from [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts). Cannot search live opportunities, discovered jobs, contacts/affinities, Gmail threads, outbound drafts, tasks, or resumes. |
| [`components/app-shell.tsx`](../../components/app-shell.tsx), [`components/app-header.tsx`](../../components/app-header.tsx), [`components/nav-user.tsx`](../../components/nav-user.tsx) | `NavUser` defaults to hardcoded `CANDIDATE_PROFILE` (`Alex Rivera`, `alex.rivera@gmail.com`) and the `Sign out` menu item has no `onClick` handler. Shell has no Gmail re-auth banner for Testing-mode 7-day refresh-token expiry. |

---

## 2. UI & UX Changes Required

### 2.1 Live Morning Brief (`components/dashboard/morning-brief.tsx`)
- **Data source**: Render today's cached row from `morning_briefs` (generated at 6:00 AM local time by `/api/cron/morning-brief` using OpenRouter `fast` with ZDR) and fall back to an on-demand server synthesis or deterministic SQL summary if no row exists yet (e.g., new user or first visit before 6 AM).
- **GTM-oriented narrative**: Surface four concrete high-leverage signals inline (with clickable entity links / action chips beneath the paragraph):
  1. **Overnight Fit × Conversion matches** (e.g., *"3 new True Remote W-2 EA roles scored ≥88 priority overnight, including 1 with an SMU affinity contact"* → `/jobs?sort=priority`).
  2. **Ready-to-send outbound drafts** (count of `outreach_messages.status = 'draft_ready'` → `/inbox?view=outbound-queue`).
  3. **Replies waiting** (unread inbound recruiter/exec replies on active threads → `/inbox?filter=needs_reply`).
  4. **Follow-ups due** (overdue or due-today `opportunities.follow_up_due_at` / `tasks.due_at` → `/pipeline?filter=follow_up_due`).
- **UX polish**:
  - Preserve the existing `requestAnimationFrame` reveal animation and `usePrefersReducedMotion` behavior; render structured `brief_segments` (`{ text, strong?, href? }[]`) so highlighted numbers/companies can deep-link directly.
  - Add a subtle `Refresh brief` button (mono uppercase micro-action) that calls `POST /api/dashboard/morning-brief/refresh` (rate-limited to 1/15m per user) and shows `Generated at 6:02 AM` timestamp in `profiles.timezone`.
  - If `connected_integrations` for `gmail` has `status = 'reauth_required'`, display a compact inline **"Reconnect Gmail"** prompt banner above/beside the brief (supporting Google Cloud Testing mode's 7-day refresh token lifecycle).

### 2.2 Real SQL KPIs + 7d / 30d Deltas (`components/dashboard/summary-stats.tsx`)
- Compute all 5 headline KPIs directly from Postgres (`opportunities`, `outreach_messages`, `email_threads`, `goals`, `tasks`, `daily_activity_rollups`) via a single RPC `get_dashboard_kpis(p_user_id, p_tz)`:
  1. **Applications & Outbound · 7d** (count of submitted applications + Touch 1 outbound sends in last 7d, with **7d vs prior 7d** and **30d vs prior 30d** delta).
  2. **Response rate** (`responded / contacted_or_applied`, with 7d & 30d delta; tooltip/sub-label showing `X replies waiting`).
  3. **Interview conv.** (`interview_or_offer / contacted_or_applied`, with 7d & 30d delta).
  4. **Weekly goal** (summed from active `weekly` `goals` rows — e.g., `weeklyApps` + `warmOutreach` attainment `%`, linking to `/goals`).
  5. **Outbound ready / Follow-ups** (or keep **Follow-up adherence** `%` with a compact pill badge when `draftsReadyCount > 0`, linking to `/inbox?view=outbound-queue` or `/goals`).
- **7d / 30d Delta Switch**: Add a minimal `7d | 30d` segmented micro-toggle in the KPI strip header (or hover tooltip) so both `7d` and `30d` period-over-period deltas computed by SQL are visible without cluttering the 5-card grid. When prior period denominator is `0`, display `—` instead of `NaN%` or `+Infinity%`.

### 2.3 Search Activity Chart with User-Defined `search_tracks` (`components/dashboard/activity-chart.tsx`)
- Replace hardcoded 4 SWE tracks (`ai-infra`, `fintech`, `devtools`, `saas`) with the user's rows from `search_tracks` (e.g., for an EA search: `Founder / C-Suite EA`, `Chief of Staff / EA Hybrid`, `VC / Family Office EA`, or any custom tracks created in `/config` or `/pipeline`).
- Add a **Track Filter dropdown** (`All tracks` + each active `search_tracks.name`) next to the `MetricView` dropdown so the user can isolate velocity, responses, interviews, outbound touches, avg match/priority score, or follow-up adherence per track.
- **Metric updates**: Add `avgPriority` (or keep `avgMatch` backed by `daily_activity_rollups.avg_fit_score`) and ensure `outreach` reflects real Gmail Touch 1–3 sends + logged LinkedIn DMs.
- **Data robustness**:
  - Zero-fill missing calendar dates on the server so `dailyByTrack` arrays always align to a contiguous date axis (7d / 30d / 91d / monthly) without relying on `dailyByTrack[0].daily.length`.
  - Add a clean empty-state overlay when a new user has `< 2` days of data (*"Activity will chart automatically as you log applications, outbound touches, and Gmail replies."*).

### 2.4 Pipeline Breakdown Pie (`components/dashboard/pipeline-breakdown-pie.tsx`)
- Back slices with real active `opportunities` (`stage NOT IN ('Closed', 'Lost')`) and user-defined `search_tracks`.
- Update `By work mode` to use structured `remote_verification` / `remote_status` labels (`True Remote`, `State-Restricted`, `Hybrid`, `On-site`) and add a 4th breakdown option: **`By connection tier`** (`1st-Degree`, `2nd-Degree Bridge`, `Shared Affinity`, `Cold`) so the user immediately sees GTM conversion leverage across her active pipeline.
- Clicking a slice or legend item navigates with query filters: `/pipeline?stage=Interviewing`, `/pipeline?track={trackKey}`, `/pipeline?workMode=true_remote`, or `/pipeline?tier=shared_affinity`.

### 2.5 Live Work Panel: Job Triage + Tasklist (`dashboard-work-panel.tsx`, `dashboard-tasklist.tsx`)
- **Jobs Tab (Live Overnight Triage)**:
  - Query top `discovered_jobs` where `status = 'inbox'` and `is_expired = false`, ordered by `priority_score DESC, created_at DESC` (limit 10, with `"View all in Jobs →"` footer link).
  - **EA & GTM Signal Columns**:
    - **Company**: Company name + unread emerald dot + subtle **Connection / Affinity Badge** when `best_connection_tier !== 'cold'` (e.g., `1st`, `2nd bridge`, or `SMU affinity` tooltipped with `connection_summary`).
    - **Role**: Title + inline compact **EA Verification Pills** (`True Remote`, `W-2 + Health`, `Direct Hire`; amber warning pill if `state_restricted` or `staffing_agency`).
    - **Comp**: Full USD range formatted cleanly (`$95k–$125k` or `"Unlisted"` when null).
    - **Score**: Dual readout — primary **`priority_score`%** with muted mono sub-hint `F{fit_score} · C{conversion_score}` (Fit × Conversion).
  - **Persisted Row Actions**:
    - **`+` (Promote to Pipeline)**: Calls Server Action `promoteJobFromDashboardAction(jobId)` → atomically updates `discovered_jobs.status = 'pipeline'`, creates `opportunities` row with atomic `BC-XXX` code from `user_counters`, inserts `job_feedback` (`signal_kind = 'implicit_promote'`), logs `activity_events`, and optionally triggers async outbound enrichment (`prepare-outbound`). Shows checkmark + toast with `"Open in Pipeline"` link.
    - **`X` (Dismiss)**: Calls Server Action `dismissJobFromDashboardAction(jobId)` → updates `discovered_jobs.status = 'dismissed'`, logs `job_feedback` (`signal_kind = 'implicit_dismiss'`), and keeps recently dismissed IDs in a client undo queue so clicking **`Restore (N)`** calls `restoreDismissedJobsAction(jobIds)` to flip them back to `'inbox'`.
    - **Quick Browser Prompt Icon** (optional secondary hover button): Links to `/jobs?job={id}&action=browser-prompt` for 1-click AI Browser Application Prompt generation.
- **Tasks Tab (Live Persisted Tasklist)**:
  - Backed by `tasks` table (manual tasks + auto-generated follow-up/prep/outbound tasks from `/api/cron/stale-pipeline-check` and `/api/cron/follow-up-nudges`).
  - **Toggle Complete**: Optimistic UI update + Server Action `toggleTaskAction(taskId, completed)` writing `completed_at = now()` (or `NULL`), updating `activity_events`, and rolling back on error.
  - **Inline Add Task**: Calls `createTaskAction({ title, company, duePreset, category })`:
    - Resolves `duePreset` (`Today`, `Tomorrow`, `Next Mon`) to an actual UTC `timestamptz` using `profiles.timezone` (e.g., 5:00 PM local time).
    - Server-side fuzzy-matches `company` against the user's live `opportunities` and `contacts` tables to populate `opportunity_id` and `target_href` (removing `CANONICAL_OPPORTUNITIES` dependency).
  - **Delete / Snooze**: Subtle hover action to delete manual tasks or snooze overdue tasks by 1 day.

### 2.6 Live Global Command Palette (`components/command-palette.tsx`)
- Keep `Quick actions` (adding **"Review Outbound Queue"** → `/inbox?view=outbound-queue`, **"Generate AI Browser Prompt"** → `/jobs?action=paste-job`, **"Upload LinkedIn Connections.csv"** → `/network?action=import-csv`, **"Edit Dream Job Prompt"** → `/config?section=roles`) and `Pages` instant on the client.
- Replace static `OPPORTUNITY_ITEMS`, `THREAD_ITEMS`, and `RESUME_ITEMS` with live server results from **`GET /api/search?q=...`**:
  - When opened with an empty query (`q=""`), fetch recent/pinned items (top 5 active opportunities by `last_activity_at`, top 3 pending outbound drafts/unread threads, and user's `resume_variants`) with `AbortController` and short client cache (`30s`).
  - When typing (`q.length >= 1`), debounce `150ms` and query `GET /api/search?q={encoded}` searching across:
    1. **Opportunities** (`company`, `role`, `code`, `stage`)
    2. **Discovered Jobs** (`company`, `title`, `connection_summary`)
    3. **Contacts & Affinities** (`name`, `company`, `title`, `affinity_reasons`)
    4. **Inbox Threads & Outbound Drafts** (`subject`, `snippet`, `sender_name`, `sender_email`)
    5. **Resume Variants** (`name`, `archetype`, `version`)
    6. **Open Tasks** (`title`, `company`)
  - Show a subtle loading shimmer in the footer while fetching, preserve full `↑/↓/Enter/Esc` keyboard navigation, and keep secondary quick-jump buttons (e.g. `Inbox`, `Network`) on Opportunity rows.

### 2.7 Shell Profile & Auth Hygiene (`components/nav-user.tsx`, `components/app-header.tsx`)
- Pass real authenticated `profiles` data (`full_name`, `reply_to_email`, `avatar_url`) into `NavUser` via a `<Suspense>`-wrapped Server Component slot in `app/layout.tsx` (or hydrate from `/api/me` context) — zero hardcoded `Alex Rivera`.
- Wire `Sign out` to `signOutAction()` (`supabase.auth.signOut()` + `redirect("/auth")`).

---

## 3. Database Tables, Columns & RLS

All tables live in `public`, enforce `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`, and have RLS enabled with:
```sql
CREATE POLICY "Users manage own rows" ON public.<table>
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
```

### 3.1 Core Dashboard Tables

#### `search_tracks`
User-defined opportunity tracks (replaces hardcoded SWE `TRACK_META`). Seeded during onboarding from the user's Dream Job Prompt (e.g., `founder-ea` "Founder / C-Suite EA", `cos-hybrid` "EA / Chief of Staff", `vc-family-office` "VC & Family Office").
```sql
CREATE TABLE public.search_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  track_key text NOT NULL,
  name text NOT NULL,
  color_token text DEFAULT 'emerald',
  sort_order smallint NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  archived_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, track_key)
);
CREATE INDEX idx_search_tracks_user_sort ON public.search_tracks (user_id, sort_order) WHERE archived_at IS NULL;
```

#### `morning_briefs`
Stores the daily 6:00 AM local-time synthesized brief and structured highlight counts.
```sql
CREATE TABLE public.morning_briefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  brief_date date NOT NULL, -- YYYY-MM-DD in profiles.timezone
  summary_text text NOT NULL,
  segments jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{ text, strong?, href? }]
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,  -- { activeCount, interviewCount, followUpsDue, repliesWaitingCount, repliedCompanies, draftsReadyCount, overnightMatchesCount, overnightAffinityCount, weeklyAppsDone, weeklyAppsTarget }
  model_used text NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, brief_date)
);
CREATE INDEX idx_morning_briefs_user_date ON public.morning_briefs (user_id, brief_date DESC);
```

#### `tasks`
Actionable work items shown in `DashboardTasklist` (manual, follow-up reminders, outbound reviews, interview prep).
```sql
CREATE TABLE public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  discovered_job_id uuid NULL REFERENCES public.discovered_jobs(id) ON DELETE SET NULL,
  email_thread_id uuid NULL REFERENCES public.email_threads(id) ON DELETE SET NULL,
  title text NOT NULL,
  company text NULL,
  category text NOT NULL DEFAULT 'Follow-up' CHECK (category IN ('Follow-up', 'Outreach', 'Application', 'Prep', 'Custom')),
  source_tag text NOT NULL DEFAULT 'Manual',
  origin text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual', 'cron_followup', 'cron_stale', 'orion', 'inbox')),
  dedupe_key text NULL, -- prevents duplicate cron tasks e.g. 'stale:opp-uuid:2026-12-10'
  due_at timestamptz NULL,
  completed_at timestamptz NULL,
  target_href text NOT NULL DEFAULT '/pipeline',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_tasks_user_dedupe ON public.tasks (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX idx_tasks_user_open_due ON public.tasks (user_id, completed_at NULLS FIRST, due_at ASC NULLS LAST);
```

#### `activity_events`
Append-only event stream written whenever key search actions happen (application submitted, outbound sent, reply received, interview scheduled, job promoted, follow-up completed).
```sql
CREATE TABLE public.activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN (
    'application_submitted',
    'outreach_sent',
    'reply_received',
    'interview_scheduled',
    'offer_received',
    'job_promoted',
    'job_dismissed',
    'followup_completed',
    'followup_missed'
  )),
  track_key text NULL,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_activity_events_user_time ON public.activity_events (user_id, occurred_at DESC);
CREATE INDEX idx_activity_events_user_type_time ON public.activity_events (user_id, event_type, occurred_at DESC);
```

#### `daily_activity_rollups`
Pre-aggregated daily buckets per `(user_id, metric_date, track_key)` powering `SearchActivityChart` (`1W` / `1M` / `3M` / `All`) and 7d/30d KPI deltas. Uses `track_key = '__all__'` for the cross-track rollup plus one row per active track.
```sql
CREATE TABLE public.daily_activity_rollups (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  metric_date date NOT NULL,
  track_key text NOT NULL, -- '__all__' or search_tracks.track_key
  applications_count int NOT NULL DEFAULT 0,
  outreach_count int NOT NULL DEFAULT 0,
  responses_count int NOT NULL DEFAULT 0,
  interviews_count int NOT NULL DEFAULT 0,
  avg_fit_score numeric(5,2) NULL,
  avg_priority_score numeric(5,2) NULL,
  followups_due_count int NOT NULL DEFAULT 0,
  followups_completed_on_time int NOT NULL DEFAULT 0,
  follow_up_adherence_pct numeric(5,2) NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, metric_date, track_key)
);
CREATE INDEX idx_daily_rollups_user_track_date ON public.daily_activity_rollups (user_id, track_key, metric_date DESC);
```

### 3.2 Existing Cross-Domain Tables Queried by `/` & `/api/search`
As defined in [`docs/backend-requirements.md`](../backend-requirements.md):
- `profiles` (`full_name`, `reply_to_email`, `avatar_url`, `timezone`)
- `connected_integrations` (`provider`, `status`, `last_synced_at`, `last_error`)
- `discovered_jobs` (`id`, `company`, `title`, `location`, `remote_status`, `remote_verification`, `employment_type`, `healthcare_status`, `employer_kind`, `salary_min_usd`, `salary_max_usd`, `fit_score`, `conversion_score`, `priority_score`, `best_connection_tier`, `connection_summary`, `status`, `is_expired`, `created_at`)
- `opportunities` (`id`, `code`, `track_key`, `company`, `role`, `stage`, `remote_status`, `remote_verification`, `fit_score`, `conversion_score`, `priority_score`, `best_connection_tier`, `target_comp_usd`, `responded`, `follow_up_due_at`, `follow_up_state`, `last_activity_at`, `primary_thread_id`)
- `outreach_messages` (`status = 'draft_ready'`, `opportunity_id`, `target_contact_id`, `final_subject`)
- `email_threads` (`id`, `opportunity_id`, `subject`, `snippet`, `sender_name`, `sender_email`, `needs_reply`, `is_unread`, `last_message_at`)
- `contacts` (`id`, `name`, `company`, `title`, `connection_tier`, `affinity_reasons`, `email`, `opportunity_id`)
- `resume_variants` (`id`, `name`, `archetype`, `version`, `is_default`)
- `goals` (`id`, `label`, `cadence`, `actual`, `target`, `unit`, `active`)
- `user_counters` (`user_id`, `next_opportunity_number`) — atomic `BC-XXX` code generator

### 3.3 Search Indexes (`pg_trgm`) & Postgres RPCs
Enable `pg_trgm` once in the foundational migration and add GIN trigram indexes so `GET /api/search` stays `< 50ms`:
```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX idx_opportunities_trgm ON public.opportunities
  USING gin ((coalesce(company,'') || ' ' || coalesce(role,'') || ' ' || coalesce(code,'')) gin_trgm_ops);
CREATE INDEX idx_discovered_jobs_trgm ON public.discovered_jobs
  USING gin ((coalesce(company,'') || ' ' || coalesce(title,'') || ' ' || coalesce(connection_summary,'')) gin_trgm_ops);
CREATE INDEX idx_contacts_trgm ON public.contacts
  USING gin ((coalesce(name,'') || ' ' || coalesce(company,'') || ' ' || coalesce(title,'')) gin_trgm_ops);
CREATE INDEX idx_email_threads_trgm ON public.email_threads
  USING gin ((coalesce(subject,'') || ' ' || coalesce(sender_name,'') || ' ' || coalesce(sender_email,'')) gin_trgm_ops);
CREATE INDEX idx_tasks_trgm ON public.tasks
  USING gin ((coalesce(title,'') || ' ' || coalesce(company,'')) gin_trgm_ops);
```

**RPCs (all `SECURITY INVOKER` so RLS applies automatically, except Cron rollup RPC called by `service_role`):**
1. `public.get_dashboard_kpis(p_tz text DEFAULT 'America/Chicago') RETURNS jsonb` — computes 7d & 30d window counts and period-over-period deltas (`applications_7d`, `applications_change_7d`, `applications_change_30d`, `response_rate`, `response_change_7d`, `response_change_30d`, `interview_conversion`, `interview_change_7d`, `interview_change_30d`, `drafts_ready_count`, `replies_waiting_count`, `follow_ups_due_count`, `follow_up_adherence_pct`).
2. `public.promote_discovered_job(p_job_id uuid, p_track_key text DEFAULT NULL) RETURNS jsonb` — single transaction: locks `user_counters` row (`FOR UPDATE`), allocates `BC-XXX`, marks `discovered_jobs.status = 'pipeline'`, inserts `opportunities` row (inheriting `fit_score`, `conversion_score`, `priority_score`, `best_connection_tier`, `remote_verification`, `employment_type`, `healthcare_status`), inserts `job_feedback (signal_kind = 'implicit_promote')`, and inserts `activity_events (event_type = 'job_promoted')`.
3. `public.refresh_daily_activity_rollup(p_user_id uuid, p_start_date date, p_end_date date) RETURNS void` — `SECURITY DEFINER` (restricted to `service_role`), recomputes `daily_activity_rollups` from `activity_events`, `opportunities`, `outreach_messages`, and `tasks` for the user's timezone.

---

## 4. API Routes, Server Actions, Tools & Cron Jobs

### 4.1 Server Data Loaders (`lib/dashboard/queries.ts`)
- `getDashboardData(userId: string)`: Parallelizes Supabase queries (`Promise.all`) for:
  1. `profiles` (`timezone`, `full_name`) + `connected_integrations` (Gmail status banner check)
  2. Latest `morning_briefs` row for user's local `today`
  3. `rpc('get_dashboard_kpis', { p_tz })`
  4. `search_tracks` (active, ordered by `sort_order`)
  5. `daily_activity_rollups` (last 180 days + monthly aggregate for `All`)
  6. Active `opportunities` (projection for `PipelineBreakdownPie` & track rollups)
  7. Top 10 `discovered_jobs` (`status = 'inbox'`, `is_expired = false`, ordered by `priority_score DESC`)
  8. Open + recently completed (last 24h) `tasks` (limit 30)
  9. Active weekly `goals` (for `GoalSnapshot`)

### 4.2 Server Actions (`app/actions/dashboard.ts`)
All Server Actions validate inputs with `zod`, authenticate via `createServerSupabaseClient()`, and call `revalidateTag` / `revalidatePath("/")`:
- `promoteJobFromDashboardAction(jobId: string)` → invokes `rpc('promote_discovered_job')`; if `priority_score >= search_configs.match_score_threshold`, enqueues/triggers background outbound preparation. Revalidates `"/"`, `"/jobs"`, `"/pipeline"`.
- `dismissJobFromDashboardAction(jobId: string)` → updates `discovered_jobs.status = 'dismissed'`, inserts `job_feedback` (`implicit_dismiss`), inserts `activity_events`.
- `restoreDismissedJobsAction(jobIds: string[])` → resets `discovered_jobs.status = 'inbox'` for the user's dismissed IDs.
- `createTaskAction(input: { title: string; company?: string; duePreset: "Today" | "Tomorrow" | "Next Mon" | "Custom"; dueAtIso?: string; category?: TaskCategory })` → resolves `due_at` in `profiles.timezone`, fuzzy-links `opportunity_id` + `target_href`, inserts into `tasks`.
- `toggleTaskAction(taskId: string, completed: boolean)` → sets `completed_at`, records `followup_completed` in `activity_events` if `category === 'Follow-up'`.
- `deleteTaskAction(taskId: string)` → deletes manual task owned by `auth.uid()`.
- `signOutAction()` (`app/actions/auth.ts`) → signs out of Supabase Auth and redirects to `/auth`.

### 4.3 API Route Handlers
1. **`GET /api/search?q={query}&limit={n}`** (`app/api/search/route.ts`)
   - Authenticates user via `@supabase/ssr`.
   - When `q` is empty: returns recent active opportunities (5), unread/waiting threads & ready outbound drafts (4), and all resume variants (up to 5).
   - When `q` is non-empty (`1..100` chars): runs parallel `ilike` / `pg_trgm` similarity queries across `opportunities`, `discovered_jobs`, `contacts`, `email_threads`, `resume_variants`, and `tasks` (capped at 5 per group).
   - **Response Contract**:
     ```ts
     {
       query: string;
       sections: {
         opportunities: SearchResultItem[];
         jobs: SearchResultItem[];
         contacts: SearchResultItem[];
         threads: SearchResultItem[];
         resumes: SearchResultItem[];
         tasks: SearchResultItem[];
       };
     }
     ```
     Each `SearchResultItem` includes `{ id, title, subtitle, meta, href, secondaryHref?, secondaryLabel?, badge? }`.
2. **`POST /api/dashboard/morning-brief/refresh`** (`app/api/dashboard/morning-brief/refresh/route.ts`)
   - Authenticates user, enforces 15-minute cooldown via `morning_briefs.generated_at`, runs `generateMorningBriefForUser(userId)` using OpenRouter `fast` (`provider: { data_collection: "deny" }`), upserts `morning_briefs`, and returns the fresh brief payload.

### 4.4 Vercel Cron Jobs

#### `/api/cron/morning-brief` (`app/api/cron/morning-brief/route.ts`)
- **Schedule (`vercel.json`)**: `0 * * * *` (hourly; checks which users are currently in their **6:00 AM local hour** based on `profiles.timezone` and do not yet have a `morning_briefs` row for today's local date).
- **Auth**: Verifies `Authorization: Bearer ${process.env.CRON_SECRET}` with constant-time compare.
- **Pipeline**:
  1. Queries eligible users via `service_role` Supabase client.
  2. For each user, aggregates overnight metrics (`created_at >= now() - interval '24 hours'`):
     - Top overnight `discovered_jobs` (`status = 'inbox'`, sorted by `priority_score DESC`, noting `best_connection_tier` & EA verification pills)
     - Count + top companies of `outreach_messages` with `status = 'draft_ready'`
     - Count + companies of `email_threads` with `needs_reply = true` (replied in Gmail)
     - Count of `opportunities` / `tasks` with follow-ups due within 48h
     - Weekly goal progress (`goals` table)
  3. Calls **OpenRouter `fast`** with **ZDR** (`provider: { data_collection: "deny" }`) and structured JSON output (`zod` schema) returning `segments: { text: string; strong?: boolean; href?: string }[]` (2–3 crisp, executive-style sentences, zero fluff) + plain `summary_text`.
  4. Falls back to deterministic template assembly if OpenRouter errors or times out so the user always has a 6 AM brief.
  5. Upserts `morning_briefs (user_id, brief_date)` and logs token usage in `ai_usage_logs`.

#### `/api/cron/activity-rollup` (`app/api/cron/activity-rollup/route.ts`)
- **Schedule (`vercel.json`)**: `15 * * * *` (hourly at `:15`).
- **Auth**: Verifies `Authorization: Bearer ${process.env.CRON_SECRET}`.
- **Pipeline**:
  1. Finds users with new `activity_events`, `opportunities`, `outreach_messages`, or `tasks` updates since the last rollup (plus daily full backfill of last 3 days to handle timezone midnight crossings).
  2. Invokes `rpc('refresh_daily_activity_rollup', { p_user_id, p_start_date, p_end_date })` computing per-track and `__all__` daily metrics (`applications_count`, `outreach_count`, `responses_count`, `interviews_count`, `avg_fit_score`, `avg_priority_score`, `follow_up_adherence_pct`).
  3. Idempotent `ON CONFLICT (user_id, metric_date, track_key) DO UPDATE` so re-runs are always safe.

---

## 5. Next.js 16 Compatibility (`cacheComponents: true`)

[`next.config.ts`](../../next.config.ts) enables both `cacheComponents: true` and `partialPrefetching: true`. Under Next.js 16 Cache Components:
1. **Dynamic Request Data Inside `<Suspense>`**: Reading `cookies()` inside `@supabase/ssr` makes a Server Component dynamic. Neither `app/layout.tsx` nor `app/page.tsx` may call `cookies()` directly at the root without a `<Suspense>` boundary.
2. **Dashboard Page Streaming (`app/page.tsx`)**:
   - Keep `app/page.tsx` as a thin static shell rendering `<Suspense fallback={<DashboardSkeleton />}>` wrapping an async `<DashboardContent />` Server Component.
   - Optionally split into two independent `<Suspense>` boundaries (`<MorningBriefSection />` and `<DashboardOverviewSection />`) so the Morning Brief streams immediately while rollup queries resolve.
3. **Shell / `NavUser` Hydration (`app/layout.tsx` + `components/app-shell.tsx`)**:
   - Do **not** make `RootLayout` dynamic by awaiting Supabase auth at the top level.
   - Instead, pass a `<Suspense fallback={<NavUserSkeleton />}><NavUserSlot /></Suspense>` ReactNode prop from `app/layout.tsx` into `<AppShell userSlot={...}>` → `<AppHeader userSlot={...} />`. `NavUserSlot` is an async Server Component that reads the session cookie, fetches `profiles`, and renders `<NavUser name={...} email={...} avatarUrl={...} />`.
4. **Private Caching Rules**:
   - Never use shared `"use cache"` around cookie-reading Supabase queries. Either fetch uncached inside `<Suspense>` or use `"use cache: private"` + `cacheTag(\`dashboard:\${userId}\`)` with `cacheLife("seconds")` and call `revalidateTag(\`dashboard:\${userId}\`, "max")` from Server Actions (`promoteJobFromDashboardAction`, `toggleTaskAction`, `createTaskAction`).

---

## 6. Exact Files to Create / Modify

### Create
- `supabase/migrations/000X_dashboard_tracks_briefs_rollups.sql` — `search_tracks`, `morning_briefs`, `tasks`, `activity_events`, `daily_activity_rollups`, `pg_trgm` indexes, RLS policies, and `get_dashboard_kpis`, `promote_discovered_job`, `refresh_daily_activity_rollup` RPCs.
- `lib/dashboard/types.ts` — Clean, role-agnostic TypeScript interfaces for `DashboardSnapshot`, `MorningBriefData`, `SearchTrackRow`, `DashboardDiscoveredJob` (with EA pills, `fitScore`, `conversionScore`, `priorityScore`, `bestConnectionTier`), `DashboardTask`, and `DashboardKpis`.
- `lib/dashboard/queries.ts` — Live Supabase server loader `getDashboardData(userId)` + date-gap zero-filling for `daily_activity_rollups`.
- `lib/dashboard/morning-brief-generator.ts` — Shared helper used by both `/api/cron/morning-brief` and `POST /api/dashboard/morning-brief/refresh` (OpenRouter `fast` + ZDR + deterministic fallback).
- `app/actions/dashboard.ts` — Server Actions for job triage (`promote`, `dismiss`, `restore`) and task CRUD (`create`, `toggle`, `delete`).
- `app/actions/auth.ts` — `signOutAction`.
- `app/api/search/route.ts` — Live `GET /api/search` endpoint backing `CommandPalette`.
- `app/api/dashboard/morning-brief/refresh/route.ts` — On-demand brief regeneration with cooldown.
- `app/api/cron/morning-brief/route.ts` — 6 AM local-time Vercel Cron brief generator.
- `app/api/cron/activity-rollup/route.ts` — Hourly Vercel Cron `daily_activity_rollups` refresher.
- `components/dashboard/dashboard-skeleton.tsx` — `<Suspense>` loading skeletons matching `MorningBrief`, `SummaryStats`, `SearchActivityChart`, `PipelineBreakdownPie`, and `DashboardWorkPanel`.
- `components/nav-user-slot.tsx` — Async Server Component hydrating `NavUser` inside `<Suspense>` in `app/layout.tsx`.

### Modify
- [`app/page.tsx`](../../app/page.tsx) — Replace `getDashboardSnapshot()` with `<Suspense fallback={<DashboardSkeleton />}><DashboardContent /></Suspense>`.
- [`app/layout.tsx`](../../app/layout.tsx), [`components/app-shell.tsx`](../../components/app-shell.tsx), [`components/app-header.tsx`](../../components/app-header.tsx), [`components/nav-user.tsx`](../../components/nav-user.tsx) — Inject `<Suspense>`-wrapped `<NavUserSlot />`, remove hardcoded `CANDIDATE_PROFILE` fallback, wire `Sign out` action, add optional Gmail reconnect banner slot.
- [`components/dashboard/morning-brief.tsx`](../../components/dashboard/morning-brief.tsx) — Render live `morning_briefs.segments` (with deep-linkable highlights, overnight Fit × Conversion matches, ready drafts, replies waiting, follow-ups due), timestamp, and Refresh action.
- [`components/dashboard/dashboard-overview.tsx`](../../components/dashboard/dashboard-overview.tsx) — Pass 7d & 30d deltas, `draftsReadyCount`, `repliesWaitingCount`, `tracks`, and `timezone` down to children.
- [`components/dashboard/summary-stats.tsx`](../../components/dashboard/summary-stats.tsx) — Support 7d / 30d delta toggle, safe zero-denominator formatting (`—`), and outbound-ready / replies-waiting indicators.
- [`components/dashboard/activity-chart.tsx`](../../components/dashboard/activity-chart.tsx) — Add user-defined `search_tracks` filter dropdown, handle empty/short series safely, bind to real `daily_activity_rollups`.
- [`components/dashboard/pipeline-breakdown-pie.tsx`](../../components/dashboard/pipeline-breakdown-pie.tsx) — Add `By connection tier` breakdown, EA work-mode labels, and deep-link filter query params to `/pipeline`.
- [`components/dashboard/dashboard-work-panel.tsx`](../../components/dashboard/dashboard-work-panel.tsx) — Display EA verification pills, Fit × Conversion score, and Connection/Affinity badges; wire `+` / `X` / `Restore` to Server Actions with optimistic state + rollback.
- [`components/dashboard/dashboard-tasklist.tsx`](../../components/dashboard/dashboard-tasklist.tsx) — Wire toggle and inline add to Server Actions; remove `CANONICAL_OPPORTUNITIES` lookup; format UTC `due_at` in user timezone.
- [`components/command-palette.tsx`](../../components/command-palette.tsx) — Replace static arrays with debounced `GET /api/search`, add new GTM quick actions (Outbound Queue, AI Browser Prompt, Import Connections CSV, Dream Job Prompt), and preserve full keyboard navigation.
- [`lib/dashboard/data.ts`](../../lib/dashboard/data.ts) — Deprecate mock data exports (retain only shared formatters/types or re-export from `lib/dashboard/types.ts` until all legacy imports are removed).
- `vercel.json` — Register `/api/cron/morning-brief` (`0 * * * *`) and `/api/cron/activity-rollup` (`15 * * * *`).

---

## 7. Verification Checklist

- [ ] **Next.js 16 Build**: `npm run build` succeeds with `cacheComponents: true` and `partialPrefetching: true` — zero `Uncached data was accessed outside of <Suspense>` errors on `/` or in `RootLayout`.
- [ ] **Auth & RLS Isolation**: User A cannot read User B's `morning_briefs`, `search_tracks`, `tasks`, `daily_activity_rollups`, or `GET /api/search` results (verified via two Supabase sessions).
- [ ] **Morning Brief Live & Cron**:
  - Calling `/api/cron/morning-brief` without `CRON_SECRET` returns `401`.
  - Calling with valid `CRON_SECRET` generates a structured brief mentioning overnight Fit × Conversion matches, `draft_ready` outbound count, replies waiting, and follow-ups due, with ZDR enabled on OpenRouter.
  - Clicking `Refresh brief` updates the narrative and enforces the cooldown.
- [ ] **SQL KPIs & 7d/30d Deltas**: Submitting a new application or outbound touch increments `Applications & Outbound · 7d`, updates `daily_activity_rollups` via `/api/cron/activity-rollup`, and toggles cleanly between `7d` and `30d` deltas (showing `—` when prior period is 0).
- [ ] **Activity Chart & Tracks**: Switching `search_tracks`, `MetricView`, and `1W`/`1M`/`3M`/`All` updates the curve with zero NaN SVG coordinates, including for a brand-new account with 0 rows.
- [ ] **Pipeline Pie Deep-Links**: Switching between `By stage`, `By work mode`, `By track`, and `By connection tier` updates slices; clicking any slice opens `/pipeline` with the matching filter query param.
- [ ] **Job Triage Persistence**: Promoting a job from `/` creates an `opportunities` row with an atomic `BC-XXX` code, logs `job_feedback (implicit_promote)`, and persists across full page reload. Dismissing + clicking `Restore` flips `discovered_jobs.status` cleanly.
- [ ] **Tasklist Persistence**: Adding a task with a company name resolves the real `opportunity_id` + `due_at` in `profiles.timezone`; toggling completion persists across reload and updates open task count.
- [ ] **Live Command Palette**: Opening `⌘K` fetches recent live entities; typing matches opportunities, discovered jobs, contacts (including SMU affinity notes), threads, resumes, and tasks in `< 200ms` with working `↑`/`↓`/`Enter`/`Esc` keyboard navigation.
- [ ] **NavUser Hydration**: Header displays the logged-in user's name/email/initials (not `Alex Rivera`), and `Sign out` terminates the session and redirects to `/auth`.
