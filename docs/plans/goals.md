# Implementation Plan: `/goals` (Live GTM Output Quotas, Timezone Countdowns & Shared Criteria)

Aligned with [Backend Requirements & Architecture](../backend-requirements.md) (**Agentic GTM Job-Search CRM**, remote Executive Assistant first-class workflow).

---

## 1. Goal & Current State

### Goal
Turn `/goals` from an isolated, hardcoded accountability mock into a **live GTM outbound & job-search accountability engine** that:
1. Auto-tracks real weekly and monthly output quotas from live Supabase CRM activity (outbound emails sent, replies received, applications submitted, interviews, follow-ups, plus custom manual quotas).
2. Computes **timezone-aware period boundaries, live countdowns, and real elapsed-period pacing** from `profiles.timezone`.
3. Persists closed weekly/monthly attainment snapshots in `goal_period_snapshots` via a daily Vercel Cron job (`/api/cron/goal-snapshots`) to power genuine accountability streaks (`≥ 80%`).
4. Binds the **"Target roles & search criteria"** panel directly to `search_configs` — eliminating the 3-way state drift across `/goals`, `/config`, and `/settings`.

### Current State Audit

| File | Current Implementation & Gaps |
| :--- | :--- |
| [`app/goals/page.tsx`](../../app/goals/page.tsx) | Renders `<GoalsWorkspace />` directly (L5–7) with **no `<Suspense>` boundary** and no server data fetching. Will fail Next.js 16 `cacheComponents: true` as soon as auth/cookies are introduced unless wrapped in `<Suspense>`. |
| [`components/goals/goals-workspace.tsx`](../../components/goals/goals-workspace.tsx) | Pure client `useState` initialized from mock arrays (`INITIAL_QUOTAS` L199, `INITIAL_TARGET_ROLES` L208, `INITIAL_DREAM_COMPANIES` L212, `INITIAL_COMP_FLOOR_K` L218, `INITIAL_WORK_MODE` L219). Every quota allows manual `+/-` (`adjustActual`, L280–286) with no database backing. **Hardcodes period remaining** in JSX: `cadence === "weekly" ? "3d" : "28d"` and `"Ends Sun"` / `"Ends Dec 31"` (L419–423). Uses static `WEEKLY_HISTORY` / `MONTHLY_HISTORY` arrays (L247–259) and `$k`-based `EditableCompFloor` (`min={50} max={999}`, L132–195). |
| [`lib/goals/data.ts`](../../lib/goals/data.ts) | **Hardcodes `periodElapsedFraction()`** to `4 / 7` (weekly) and `0.6` (monthly) (L303–306) regardless of actual date or timezone. Hardcodes SWE defaults: `INITIAL_TARGET_ROLES` (`"Staff Product Engineer"`, L36–40), `INITIAL_DREAM_COMPANIES` (`"Anthropic"`, `"Stripe"`, L42–48), `INITIAL_COMP_FLOOR_K` (`215`, L50–52). Default quotas focus on manual LinkedIn messages rather than live GTM outbound emails & replies (L79–182). `dreamCompanyHref()` (L295–301) scans static `CANONICAL_OPPORTUNITIES` instead of live DB opportunities. |
| [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) | Supplies static `CANDIDATE_PROFILE` (`compFloor: 215_000`, `preferredWorkMode: "Remote / Hybrid"`, L7–16) and `CANONICAL_OPPORTUNITIES` (L58–163). |
| [`components/dashboard/summary-stats.tsx`](../../components/dashboard/summary-stats.tsx) | Reads weekly goal (`goals.weeklyApps.done/target`, L87) and follow-up adherence (`goals.followUpAdherencePct`, L92) from static dashboard fixtures — must share the same server-side goal aggregation helper so Dashboard and `/goals` always agree. |

### 3-Way State Overlap to Resolve
Currently, editing Target Roles, Dream Companies, Compensation Floor, or Work Mode on `/goals` mutates only local component state and drifts immediately from `/config` (`localStorage`) and `/settings` (`useState`):

| Shared Criterion | Current `/goals` State | Current `/config` State | Current `/settings` State | **Unified Persistence Target** |
| :--- | :--- | :--- | :--- | :--- |
| Target titles | `targetRoles` (`useState`, L208) | `targetTitles` (`localStorage`) | — | `search_configs.target_titles` |
| Dream companies *(optional)* | `dreamCompanies` (`useState`, L212) | `dreamCompanies` (`localStorage`) | — | `search_configs.dream_companies` |
| Compensation floor | `compFloorK` in `$k` (`useState`, L218) | `compFloorK` in `$k` (`localStorage`) | `compFloorK` in `$k` (`useState`) | `search_configs.comp_floor_usd` *(full USD)* |
| Work mode | `workMode` single cycle (`useState`, L219) | `workModes[]` multi-select (`localStorage`) | `workMode` single (`useState`) | `search_configs.work_modes` |

---

## 2. UI & UX Changes Required

### 2.1 Top Accountability Strip (Timezone-Aware Countdowns & Real Streaks)
Upgrade the 4 `StatBox` cards in [`components/goals/goals-workspace.tsx`](../../components/goals/goals-workspace.tsx#L401-L424):
1. **`{Cadence} attainment`**: Live average capped attainment % across active goals in the selected cadence (`weekly` / `monthly`), highlighted in primary accent when `≥ 80%`.
2. **`On pace`**: `{onPaceCount}/{total}` with subtext `{hitCount} hit` computed against **real elapsed period fraction** (not hardcoded `4/7` or `0.6`).
3. **`Accountability streak`**: Consecutive closed periods in `goal_period_snapshots` with `attainment_pct >= 80` (plus the current period if already `≥ 80%`, without prematurely breaking an active streak if the current period is still in progress).
4. **`Period remaining`**: Live timezone-aware countdown computed from `profiles.timezone` (e.g., `"2d 11h"` with subtext `"Ends Sun, Dec 13 (CST)"` for weekly; `"19d"` with subtext `"Ends Dec 31 (CST)"` for monthly). Update client-side every 60s via lightweight timer without refetching.

### 2.2 Live Auto-Tracked Quotas Ledger (GTM Outbound + Job-Search CRM)
Replace the static SWE quota list with **auto-tracked GTM CRM quotas** alongside user-created manual quotas:

| Default `metric_key` | Default Label | Cadence (Wk / Mo Target) | Tracking Mode | Live Supabase Source Query | Source Link |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `outbound_emails_sent` | Outbound emails sent | `15 / 60` emails | `auto` | `outreach_messages` where `channel = 'gmail'` and `status IN ('sent','replied')` and `sent_at` in period | `/inbox` |
| `replies_received` | Replies received | `4 / 15` replies | `auto` | `outreach_messages` where `replied_at` in period (deduped by `email_thread_id` / `enrollment_id`) | `/inbox` |
| `applications_submitted` | Applications submitted | `8 / 30` roles | `auto` | `opportunities` where `applied_at` in period (includes AI Browser Prompt `"Mark Applied"` actions) | `/pipeline` |
| `interviews_completed` | Interviews | `3 / 10` rounds | `auto` | `interview_events` where `scheduled_at` in period (or `stage_transitions` into `'Interviewing'`) | `/pipeline` |
| `follow_ups_sent` | Follow-ups sent | `6 / 24` threads | `auto` | `scheduled_emails` (`step_index > 0` and `status = 'sent'`) + outbound reply `email_messages` in period | `/inbox` |
| `companion_dms_sent` *(optional preset)* | Companion LinkedIn DMs | `10 / 40` DMs | `auto` | `outreach_messages` where `channel = 'linkedin_dm'` and `sent_at` in period | `/network` |
| `custom` | User-defined standard | User-defined | `manual` | `goals.manual_actual` (resets at period boundary) | `null` |

**UX Details for Each Row**:
- **Auto-tracked rows**: Render a crisp `AUTO` micro-badge next to the source link (`Gmail`, `Pipeline`, `Network`). Hide the `-` / `+` stepper buttons on `auto` rows (replace with a clean tabular count + tooltip showing the exact live source, e.g., *"Auto-counted from 11 sent outbound emails this week"*), preventing accidental desync between ledger and real CRM events.
- **Manual (`custom`) rows**: Keep the existing `-` / `+` inline buttons calling `adjustManualGoalActualAction` with optimistic UI (`useOptimistic`).
- **Inline Target Editing**: Keep `EditableTarget` click-to-edit on every row (auto and manual) wired to `updateGoalTargetAction`.
- **Add Quota Form**: Allow selecting from either a **Preset Auto-Tracked Metric** (any preset not yet active for the current cadence, e.g., *Companion LinkedIn DMs*, *Tailored Resumes*, *Warm Intros Requested*) or a **Custom Manual Quota** (`label`, `target`, `unit`).

### 2.3 Shared Search Criteria Panel (Bound to `search_configs`)
Refactor the **"Target roles & companies"** section ([`goals-workspace.tsx`](../../components/goals/goals-workspace.tsx#L668-L852)) so it reads and mutates the exact same `search_configs` row as `/config`:
- **Section Header**: Add a quiet `"Synced with Search Config"` link (`href={bagchaseHref.config("roles")}`) so users immediately understand edits propagate everywhere.
- **Dream Job Anchor Strip** *(compact read-only summary above Target Roles)*: Shows the first 2 lines of `search_configs.dream_job_prompt` (or a CTA to set one) + EA gate badges (`W-2 + Healthcare`, `Direct Hire Only`, `True Remote`) with an `"Edit Dream Job →"` link to `/config`.
- **Target Roles**: Bound to `search_configs.target_titles`. Adding/removing a chip calls `updateSharedSearchCriteriaAction`.
- **Dream Companies *(Optional)***: Label as `Dream companies (optional)` with subtle empty-state text (`"None pinned — searching all industries"`). Bound to `search_configs.dream_companies`. Resolve chip links against real user `opportunities` (passed from Server Component) rather than static `CANONICAL_OPPORTUNITIES`.
- **Target Comp Floor (Full USD)**: Upgrade `EditableCompFloor` from `$k` (`valueK`, `min={50} max={999}`) to **full USD** (`compFloorUsd`, formatted `$95,000+`, editable in `$5,000` increments with `$50,000–$250,000` friendly EA defaults), persisted to `search_configs.comp_floor_usd`.
- **Preferred Work Mode**: Replace the 3-state string cycle (`"Remote" | "Hybrid" | "Remote / Hybrid"`) with multi-select toggles bound directly to `search_configs.work_modes` (`Remote`, `Hybrid`, `On-site`) so `/goals`, `/config`, and `/settings` never disagree on enum representation.

### 2.4 Accountability History Grid (Backed by `goal_period_snapshots`)
- Render the last 5 closed periods from `goal_period_snapshots` (ordered oldest → newest) plus the 6th **live current-period card** (`This week` / `This month`).
- Handle new users gracefully: when fewer than 5 historical snapshots exist, show clean empty/dashed placeholder slots (`"No prior week yet"`) instead of fabricated Oct/Nov data.
- Clicking a past snapshot card opens a compact popover/drawer showing that period's frozen `per_goal_breakdown jsonb` (exact actual vs. target per quota when the period closed).

---

## 3. Database Tables, Columns & RLS

### 3.1 `goals` (User Quotas Configuration & Manual Counter)
```sql
CREATE TABLE public.goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cadence text NOT NULL CHECK (cadence IN ('weekly', 'monthly')),
  label text NOT NULL,
  metric_key text NOT NULL DEFAULT 'custom' CHECK (metric_key IN (
    'outbound_emails_sent',
    'replies_received',
    'applications_submitted',
    'interviews_completed',
    'follow_ups_sent',
    'companion_dms_sent',
    'tailored_resumes',
    'custom'
  )),
  tracking_mode text NOT NULL DEFAULT 'auto' CHECK (tracking_mode IN ('auto', 'manual')),
  source_label text NOT NULL DEFAULT 'Custom',
  target_value int NOT NULL CHECK (target_value BETWEEN 1 AND 999),
  manual_actual int NOT NULL DEFAULT 0 CHECK (manual_actual >= 0),
  last_reset_period_start date NULL,
  unit text NOT NULL DEFAULT 'items',
  sort_order smallint NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Prevent duplicate active auto-tracked metrics in the same cadence
CREATE UNIQUE INDEX idx_goals_user_cadence_metric_unique
  ON public.goals (user_id, cadence, metric_key)
  WHERE metric_key <> 'custom' AND active = true;

CREATE INDEX idx_goals_user_cadence_active
  ON public.goals (user_id, cadence, sort_order)
  WHERE active = true;

ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "goals_own_rows" ON public.goals
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
```

### 3.2 `goal_period_snapshots` (Immutable Closed Period History & Streaks)
```sql
CREATE TABLE public.goal_period_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cadence text NOT NULL CHECK (cadence IN ('weekly', 'monthly')),
  period_start date NOT NULL,           -- Local date (Monday for weekly, 1st of month for monthly)
  period_end date NOT NULL,             -- Inclusive local end date (Sunday or last day of month)
  period_label text NOT NULL,           -- e.g. "Dec 7" or "Nov 2026"
  timezone text NOT NULL,               -- Snapshot of profiles.timezone at close
  attainment_pct smallint NOT NULL CHECK (attainment_pct BETWEEN 0 AND 100),
  hit_count smallint NOT NULL DEFAULT 0,
  on_pace_count smallint NOT NULL DEFAULT 0,
  total_count smallint NOT NULL DEFAULT 0,
  per_goal_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Breakdown shape: [{ goalId, label, metricKey, actual, target, unit, ratio, met }]
  locked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, cadence, period_start)
);

CREATE INDEX idx_goal_snapshots_user_cadence_recent
  ON public.goal_period_snapshots (user_id, cadence, period_start DESC);

ALTER TABLE public.goal_period_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "goal_snapshots_own_rows" ON public.goal_period_snapshots
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
```

### 3.3 Shared & Aggregated Tables Touched by `/goals`
- **Read + Write**: `search_configs` (`target_titles`, `dream_companies`, `comp_floor_usd`, `work_modes`, read-only `dream_job_prompt`, `requires_healthcare`, `exclude_agencies`, `employment_types`).
- **Read Only (Live Auto-Tracked Counts & Links)**:
  - `profiles` (`timezone`)
  - `outreach_messages` (`channel`, `status`, `sent_at`, `replied_at`, `email_thread_id`)
  - `opportunities` (`id`, `company`, `applied_at`, `stage`)
  - `application_prompts` (`marked_applied_at`, `opportunity_id`)
  - `interview_events` (`scheduled_at`, `status`)
  - `stage_transitions` (`to_stage`, `created_at`)
  - `scheduled_emails` (`step_index`, `status`, `updated_at`)
  - `email_messages` (`direction`, `in_reply_to`, `sent_at`)
  - `resume_variant_revisions` (`created_at`)

---

## 4. API Routes, Server Actions & Cron Jobs

### 4.1 Live Aggregation & Timezone Helper (`lib/goals/period.ts` & `lib/goals/server.ts`)
- **`getPeriodWindow(cadence, timezone, now = new Date())`**:
  - Uses standard `Intl.DateTimeFormat` / `date-fns-tz` (or Temporal-safe TZ offset conversion) to compute exact `[startUtc, endUtc)` boundaries for the user's local ISO week (Monday `00:00:00` → next Monday `00:00:00`) or calendar month (1st `00:00:00` → 1st of next month `00:00:00`).
  - Returns `{ periodStartDate, periodEndDate, startUtc, endUtc, elapsedFraction, remainingLabel, endsLabel }`.
  - `elapsedFraction = clamp((nowMs - startMs) / (endMs - startMs), 0.05, 1.0)` — replaces hardcoded `4 / 7` and `0.6` in [`lib/goals/data.ts`](../../lib/goals/data.ts#L304-L306).
- **`computeLiveGoalCounts(supabase, userId, startUtc, endUtc)`**:
  - Executes parallel, indexed `COUNT(*)` / `COUNT(DISTINCT ...)` queries over `outreach_messages`, `opportunities`, `interview_events`, `scheduled_emails`, `email_messages`, and `resume_variant_revisions` constrained to `[startUtc, endUtc)` (or calls a single PostgreSQL RPC `get_goal_period_metrics(p_user_id, p_start, p_end)` for 1 round-trip!).
  - **Recommended**: Define a `SECURITY INVOKER` SQL RPC `public.get_goal_period_metrics(p_start timestamptz, p_end timestamptz)` so both `/goals`, `/api/cron/goal-snapshots`, and Dashboard [`summary-stats.tsx`](../../components/dashboard/summary-stats.tsx) execute identical aggregation math in one database round-trip.

### 4.2 Server Actions (`app/goals/actions.ts`)
All actions authenticate via `supabase.auth.getUser()`, validate with `zod`, enforce RLS, and call Next.js 16 `updateTag(...)`:
1. **`createGoalAction({ cadence, metricKey, label, targetValue, unit, sourceLabel })`**: Inserts into `goals` (`tracking_mode = metricKey === 'custom' ? 'manual' : 'auto'`). Calls `updateTag(\`goals-${user.id}\`)` and `updateTag(\`dashboard-${user.id}\`)`.
2. **`updateGoalTargetAction({ goalId, targetValue })`**: Updates `goals.target_value`. Calls `updateTag(\`goals-${user.id}\`)` and `updateTag(\`dashboard-${user.id}\`)`.
3. **`adjustManualGoalActualAction({ goalId, delta })`**: Atomically updates `goals.manual_actual = GREATEST(0, manual_actual + delta)` **only** where `tracking_mode = 'manual'`. Calls `updateTag(\`goals-${user.id}\`)` and `updateTag(\`dashboard-${user.id}\`)`.
4. **`deleteGoalAction({ goalId })`**: Soft-deletes (`active = false`) or deletes from `goals`. Calls `updateTag(\`goals-${user.id}\`)` and `updateTag(\`dashboard-${user.id}\`)`.
5. **`seedDefaultGoalsAction()`**: Idempotently seeds the 5 weekly + 5 monthly EA/GTM default auto-tracked quotas during onboarding or first visit to `/goals` if `goals` table is empty for the user.
6. **`updateGoalsCriteriaAction(patch)`**: Thin wrapper delegating to `updateSharedSearchCriteria(user.id, patch)` in `lib/config/server.ts` for `target_titles`, `dream_companies`, `comp_floor_usd`, and `work_modes`. Calls `updateTag` on `goals-${user.id}`, `config-${user.id}`, `settings-${user.id}`, and `jobs-${user.id}`.

### 4.3 Vercel Cron: `/api/cron/goal-snapshots` (`5 0 * * *`)
Configured in `vercel.json` per [Backend Requirements §5](../backend-requirements.md#L233):
- **Auth**: Verifies `request.headers.get("authorization") === \`Bearer ${process.env.CRON_SECRET}\``. Uses `service_role` Supabase client.
- **Timezone-Safe Catch-Up Logic**:
  - Because `5 0 * * *` runs once daily at `00:05 UTC` while users live in `America/Chicago` (`UTC-6`/`UTC-5`), `America/Los_Angeles`, etc., the handler does **not** assume UTC Monday/1st-of-month.
  - Instead, for each active user (reading `profiles.timezone`), it computes the **most recently completed** weekly period (`prevWeekStart..prevWeekEnd` where `prevWeekEndUtc <= now`) and **most recently completed** monthly period (`prevMonthStart..prevMonthEnd` where `prevMonthEndUtc <= now`).
  - Checks if a snapshot already exists for `(user_id, cadence, period_start)`. Because of `UNIQUE (user_id, cadence, period_start)`, missed boundaries are caught cleanly on the very next run with **zero duplicate snapshots**.
  - For each un-snapshotted closed period:
    1. Calls `get_goal_period_metrics` over `[prevStartUtc, prevEndUtc)` and combines with `manual_actual` for `custom` goals.
    2. Computes `attainment_pct` (mean capped ratio × 100), `hit_count` (`ratio >= 1`), `on_pace_count`, `total_count`, and `per_goal_breakdown jsonb`.
    3. Inserts into `goal_period_snapshots` with `ON CONFLICT DO NOTHING`.
    4. Resets `manual_actual = 0` and sets `last_reset_period_start = currentPeriodStart` on `tracking_mode = 'manual'` goals for that cadence when `last_reset_period_start IS DISTINCT FROM currentPeriodStart`.
    5. Calls `revalidateTag(\`goals-${userId}\`, "max")` and `revalidateTag(\`dashboard-${userId}\`, "max")`.
- *(Optional refinement)*: If near-midnight local rollover is desired for US timezones, `vercel.json` can optionally run `5 * * * *` (hourly) using the exact same idempotent check with negligible query cost.

---

## 5. Next.js 16 Compatibility

[`next.config.ts`](../../next.config.ts) has `cacheComponents: true` and `partialPrefetching: true`.

1. **Mandatory `<Suspense>` Boundary**:
   - [`app/goals/page.tsx`](../../app/goals/page.tsx) currently has **no `<Suspense>`**. Wrap an async `GoalsDataLoader` Server Component inside `<Suspense fallback={<GoalsSkeleton />}>` so `cookies()` (via `@supabase/ssr`) and `new Date()` (for live period countdowns) execute strictly inside the dynamic boundary.
2. **Scoped Caching & Cross-Page Cache Tags**:
   - Resolve `user.id` in `GoalsDataLoader`, then load cached slices with `"use cache: private"` (never calling `cookies()` inside shared `"use cache"`):
     - `goals-${userId}` (active goals, live period metrics, recent snapshots)
     - `config-${userId}` (shared `search_configs` criteria: `target_titles`, `dream_companies`, `comp_floor_usd`, `work_modes`, `dream_job_prompt`, EA flags)
     - `profile-${userId}` (`profiles.timezone`)
     - `pipeline-${userId}` (lightweight `opportunities(id, company)` map for `dreamCompanyHref`)
   - **Cross-Feature Tag Invalidation**: Whenever outbound emails are sent (`/api/cron/dispatch-scheduled` or Split-Pane Send), replies arrive (`/api/cron/gmail-sync`), applications are marked applied (Pipeline / AI Browser Prompt), or interviews are logged, those mutations call `updateTag(\`goals-${userId}\`)` (in Server Actions) or `revalidateTag(\`goals-${userId}\`, "max")` (in Cron/Route Handlers) so `/goals` stays fresh automatically.
3. **Hydration Determinism**:
   - Pass `serverNowIso` and precomputed `periodWindow` from `GoalsDataLoader` into `GoalsWorkspace` so initial SSR and client hydration render identical `"Period remaining"` strings without React hydration mismatch warnings.

---

## 6. Exact Files to Create / Modify

### Files to Create
| Path | Purpose |
| :--- | :--- |
| `supabase/migrations/0002_goals_and_snapshots.sql` | Creates `goals`, `goal_period_snapshots`, indexes, RLS policies, and `public.get_goal_period_metrics(p_start, p_end)` SQL RPC. |
| `lib/goals/period.ts` | Timezone-aware ISO week / calendar month window calculator (`getPeriodWindow`, real `periodElapsedFraction`, human countdown formatter, streak calculator). |
| `lib/goals/schema.ts` | `zod` schemas for creating/updating goals, adjusting manual counts, and updating shared search criteria. |
| `lib/goals/server.ts` | Server-only loader (`getGoalsWorkspaceData(userId)`) using `"use cache: private"` + `cacheTag`, calling `get_goal_period_metrics`, loading snapshots, shared `search_configs`, and active company-to-opportunity links. |
| `app/goals/actions.ts` | `"use server"` actions: `createGoalAction`, `updateGoalTargetAction`, `adjustManualGoalActualAction`, `deleteGoalAction`, `seedDefaultGoalsAction`, `updateGoalsCriteriaAction`. |
| `app/api/cron/goal-snapshots/route.ts` | `CRON_SECRET`-authenticated Vercel Cron handler that locks closed weekly/monthly periods per user timezone, resets manual counters, and revalidates `goals-${userId}` + `dashboard-${userId}`. |
| `components/goals/goals-skeleton.tsx` | Suspense loading skeleton matching the 4 stat boxes, quota table, criteria rows, and 6-card accountability grid. |
| `vercel.json` | Registers `/api/cron/goal-snapshots` (`"5 0 * * *"`) alongside the rest of the BagChase cron schedule. |

### Files to Modify
| Path | Changes |
| :--- | :--- |
| [`app/goals/page.tsx`](../../app/goals/page.tsx) | Wrap async `GoalsDataLoader` in `<Suspense fallback={<GoalsSkeleton />}>` and pass hydrated server props (`goals`, `snapshots`, `periodWindows`, `sharedCriteria`, `opportunityLinks`, `timezone`) to `GoalsWorkspace`. |
| [`components/goals/goals-workspace.tsx`](../../components/goals/goals-workspace.tsx) | Replace mock `useState` fixtures with server-hydrated props + `useOptimistic` Server Actions; distinguish `AUTO` vs `Manual` quotas; render live timezone countdowns & real elapsed-fraction pacing; bind Target Roles, optional Dream Companies, full-USD Comp Floor, and Work Modes to `search_configs`; add Dream Job summary link to `/config`; replace static history cards with `goal_period_snapshots` + breakdown popover. |
| [`lib/goals/data.ts`](../../lib/goals/data.ts) | Replace hardcoded `periodElapsedFraction()` with delegated timezone-aware calculation from `lib/goals/period.ts`; replace SWE `INITIAL_QUOTAS` / `INITIAL_TARGET_ROLES` / `INITIAL_DREAM_COMPANIES` with EA/GTM default quota templates (`DEFAULT_AUTO_QUOTAS`); update `quotaPace(item, elapsedFraction)` signature to accept live elapsed fraction; update `dreamCompanyHref(company, opportunityLinks)` to use real DB opportunities. |
| [`components/dashboard/summary-stats.tsx`](../../components/dashboard/summary-stats.tsx) | Consume live weekly goal summary from `lib/goals/server.ts` so Dashboard and `/goals` share identical numbers. |

---

## 7. Verification Checklist

- [ ] **Auth & RLS**: Unauthenticated visit to `/goals` redirects to `/auth`. User B cannot read or mutate User A's `goals` or `goal_period_snapshots`.
- [ ] **Live Auto-Tracked Quotas**:
  - Sending an outbound email (`outreach_messages.status = 'sent'`) increments `Outbound emails sent` on `/goals` without manual clicking.
  - Recording an inbound reply increments `Replies received`; marking an opportunity Applied increments `Applications submitted`; adding an `interview_events` row increments `Interviews`; sending a sequence follow-up increments `Follow-ups sent`.
  - Auto-tracked rows show the `AUTO` indicator and disallow manual `+/-` tampering; custom manual rows retain optimistic `+/-` persisted to `goals.manual_actual`.
- [ ] **Timezone-Aware Pacing & Countdowns**:
  - Changing `profiles.timezone` (e.g., `America/Chicago` vs `America/Los_Angeles` vs `UTC`) updates the `"Period remaining"` countdown and local end-date label accurately with zero React hydration mismatch.
  - On Monday morning (early in the week), a quota at `0/15` does not falsely show `"Behind"` when `elapsedFraction` is near `0.05`.
- [ ] **Goal Snapshots Cron & Streaks**:
  - Invoking `GET /api/cron/goal-snapshots` without `Authorization: Bearer ${CRON_SECRET}` returns `401`.
  - Invoking with valid `CRON_SECRET` creates exactly one `goal_period_snapshots` row per closed period with accurate `per_goal_breakdown jsonb` and resets `manual_actual = 0` on custom goals.
  - Re-running the cron immediately is idempotent (no duplicate snapshots, no double reset).
  - Accountability streak increments for consecutive `≥ 80%` closed snapshots and does not prematurely break during an active in-progress period.
- [ ] **3-Way Shared Criteria Sync**:
  - Updating `target_titles`, optional `dream_companies`, full-USD `comp_floor_usd` (e.g. `$105,000`), or `work_modes` on `/goals` persists to `search_configs` and immediately reflects on `/config` and `/settings`.
  - Clicking a Dream Company chip routes to `/pipeline?card=<uuid>` when an active `opportunities` row exists, or `/network?company=...` otherwise.
- [ ] **Next.js 16 Build**: `npm run build` passes cleanly with `cacheComponents: true` and `partialPrefetching: true` after wrapping `app/goals/page.tsx` in `<Suspense>`.
