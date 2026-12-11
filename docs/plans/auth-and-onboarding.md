# Implementation Plan: Authentication & Onboarding (`/auth`, `/onboarding`)

> Aligned with [BagChase Backend Requirements](../backend-requirements.md) — Agentic GTM Job-Search CRM (remote Executive Assistant focus, Dream Job Prompt, LinkedIn `Connections.csv` + SMU-style affiliations, Hunter.io, Exa, OpenRouter, Gmail API, Supabase Auth/SQL/RLS/pgvector/Storage).

---

## 1. Goal & Current State

### Goal
Establish real multi-tenant Supabase authentication (`@supabase/ssr` + Next.js 16 `proxy.ts`), wire user identity and sign-out into the app chrome, and build a resumable, EA-first `/onboarding` wizard that collects every foundational signal BagChase needs before running its first discovery and outbound cycle:
1. **Dream Job Prompt** + distilled rubric (`pgvector` embedded) and EA hard gates (True Remote, W-2 + Healthcare, Comp Floor, Direct Hire)
2. **Base Resume Upload & Parse** (`.pdf`/`.docx`/`.md`/`.txt` → structured `resume_variants` + initial `candidate_context_notes` + suggested `affiliations`)
3. **Background & Affiliations** (`profiles.affiliations`: schools, past employers like SMU, cities, communities)
4. **Application Profile** (`profiles.application_profile` powering the AI Browser Application Prompt Generator)
5. **LinkedIn `Connections.csv` Import** (zero-ban-risk 1st-degree network seed)
6. **Separate Gmail OAuth 2.0 Connection** (incremental scope selection + daily send cap)

### Current State (Codebase Audit)
| Existing File | Current Behavior & Gaps |
| :--- | :--- |
| [`app/layout.tsx`](../../app/layout.tsx) | Renders `<AppShell>{children}</AppShell>` synchronously with no auth check, no user session slot, and no global reconnect banner slot. |
| [`components/app-shell.tsx`](../../components/app-shell.tsx) | Already defines `const BARE_ROUTES = ["/auth", "/onboarding"]` (L18) to omit sidebar/header chrome on those routes, but neither route exists yet. |
| [`components/app-header.tsx`](../../components/app-header.tsx) | Renders `<NavUser />` with no props (L44). |
| [`components/nav-user.tsx`](../../components/nav-user.tsx) | Hardcodes `CANDIDATE_PROFILE` (`"Alex Rivera"`, `"alex.rivera@gmail.com"`, `"AR"`) from [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts). The `"Sign out"` item (L106–112) has no `onClick` handler. |
| [`package.json`](../../package.json) | Running `next@16.5.0`, `react@19.3.1`, `@base-ui/react`, `shadcn`, `@untitledui/icons`, `lucide-react`. **Missing:** `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `googleapis`, `unpdf`, `mammoth`, `papaparse`, `@types/papaparse`, `ai`, `@openrouter/ai-sdk-provider`. |
| `proxy.ts` | Does not exist yet (Next.js 16 uses `proxy.ts` instead of `middleware.ts`). |
| `app/auth/*`, `app/onboarding/*` | Do not exist yet. |

---

## 2. UI & UX Changes Required

### 2.1 Auth Route (`/auth`)
- **Component**: `components/auth/auth-screen.tsx` rendered inside bare layout (`BARE_ROUTES` in [`components/app-shell.tsx`](../../components/app-shell.tsx)).
- **Visual Language**: Centered hairline-bordered card (`max-w-md`), `TieLogo` from [`components/brand/tie-logo.tsx`](../../components/brand/tie-logo.tsx), uppercase `font-mono text-[10px] tracking-widest` labels, dark/light theme support.
- **Auth Modes**:
  - **Sign In / Create Account** toggle (Email + Password; min 8 chars on signup).
  - **Magic Link (Passwordless)** option (`signInWithOtp` with `emailRedirectTo: /auth/callback`).
  - **Continue with Google** button (strictly for **BagChase login identity** via Supabase Auth — includes a quiet footnote: *"Signs you into BagChase. Gmail inbox sync & sending are connected separately with your chosen permissions."*).
  - **Forgot Password** inline state (`resetPasswordForEmail` → `/auth/update-password`).
- **Error & Redirect UX**:
  - Reads `?next=` (validated to relative path starting with `/` and not `//`) and `?error=` / `?message=` query params inside `<Suspense>`.
  - Displays clear inline alert banner on expired magic link, OAuth cancellation, or invalid credentials.

### 2.2 Global Shell & `NavUser` Identity Wiring
- Update [`components/app-shell.tsx`](../../components/app-shell.tsx) and [`components/app-header.tsx`](../../components/app-header.tsx) to accept two ReactNode slots from [`app/layout.tsx`](../../app/layout.tsx):
  - `userSlot: React.ReactNode` (replaces bare `<NavUser />` call in `AppHeader`).
  - `bannerSlot?: React.ReactNode` (renders global Gmail 7-day Testing-mode reconnect banner above `AppMain` when needed — see [`settings.md`](./settings.md)).
- Update [`components/nav-user.tsx`](../../components/nav-user.tsx):
  - Remove hardcoded `CANDIDATE_PROFILE` defaults; accept hydrated `{ name, email, avatarUrl }` props from a Server Component (`NavUserServer`).
  - Wire `"Sign out"` `DropdownMenuItem` to `signOutAction()` with pending disabled state.
  - Add `"Resume onboarding"` menu item if `onboardingCompleted === false` (edge-case recovery).

### 2.3 Onboarding Wizard (`/onboarding`)
- **Component**: `components/onboarding/onboarding-wizard.tsx` rendered inside bare layout with top progress hairline (`Step 1 of 6`), `TieLogo`, and `"Sign out"` link.
- **Resumability**: Every step persists immediately to Supabase on `"Continue"`. Current step is synced with `?step=1..6` and derived from persisted state on reload (critical so Google OAuth redirect in Step 6 returns cleanly to `/onboarding?step=6&gmail=connected`).

| Step | Title & UX | Fields & Interactions |
| :--- | :--- | :--- |
| **1** | **Your Dream Job** | Large `"My Dream Job"` textarea pre-loaded with an editable remote EA example prompt (*"Remote full-time W-2 Executive Assistant supporting a CEO, Founder, or C-suite exec at a high-growth company, $90k+ base, comprehensive healthcare benefits, direct hire — no VA agencies or 1099 contracts"*). Below it: EA hard-gate controls — `work_modes` (default `["Remote"]`), `requires_healthcare` switch (default `true`), `employment_types` (`w2_full_time`), `exclude_agencies` switch (default `true`), and `comp_floor_usd` (full USD integer input with live hourly preview, e.g., `$95,000 / yr · ~$45.67/hr`). Clicking **Distill & Continue** calls `POST /api/config/distill-dream-job` and displays editable distilled rubric chips (`Must-Haves`, `Ideal Traits`, `Red Flags`, `Search Queries`) before advancing. |
| **2** | **Base Resume** | Drag-and-drop uploader (`.pdf`, `.docx`, `.md`, `.txt`, max 10 MB) + optional *"Paste resume text instead"* tab. Uploads to `resume-uploads` bucket, parses into a structured `resume_variants` row (`is_default = true`), extracts starter highlights/skills into `candidate_context_notes`, and extracts candidate schools/past employers as **pre-filled suggestions for Step 3**. Shows parsed summary preview (name, role count, skills count) with `"Skip for now"` option. |
| **3** | **Background & Affiliations** | Structured tag/card builder for `profiles.affiliations` (`schools`, `pastEmployers`, `cities`, `communities`). Each school/employer supports `name`, `aliases[]` (e.g., `Southern Methodist University` → aliases `["SMU", "SMU Cox"]`), `role`, and `years`. Pre-populated with accept/dismiss chips extracted from Step 2's resume. Microcopy explains how this powers **Tier-3 Shared Affinity** scoring and warm openers (*"Fellow SMU Mustang…"*). |
| **4** | **Application Profile** | Structured form for `profiles.full_name`, `reply_to_email`, `headline`, `location`, `timezone` (auto-detected via `Intl.DateTimeFormat().resolvedOptions().timeZone`), and `profiles.application_profile`: `phone`, `city`, `state`, `zip`, `linkedinUrl`, `portfolioUrl`, `workAuthorizedUs` (default `true`), `requiresSponsorship` (default `false`), `noticePeriod` (e.g. `"2 weeks"`), `earliestStartDate`, `pronouns`, and `eeoPreference`. Explains this powers the 1-click **AI Browser Application Prompt Generator**. |
| **5** | **LinkedIn Connections** | Collapsible 3-step export guide (`LinkedIn → Settings & Privacy → Data Privacy → Get a copy of your data → Connections`). Drag-and-drop `Connections.csv` uploader (handles LinkedIn's 3-line preamble notes automatically). Calls `POST /api/integrations/linkedin-csv/import`, displays live import summary (*"482 1st-degree contacts imported across 310 companies"*), and allows `"Skip — I'll upload later in Settings"`. |
| **6** | **Connect Gmail & Launch** | Scope selector cards (`read-only`, `draft-creation` [recommended], `full-send`) + Daily Outbound Send Cap stepper (default `20/day`, range `1–50`). **"Connect Gmail"** button redirects to `GET /api/integrations/gmail/connect?scope=<selected>&returnTo=/onboarding?step=6`. Upon return, shows connected email badge + brief Testing-mode note (*"Reconnect takes 1 click every 7 days while in private testing"*). Final CTA: **"Enter BagChase"** (also allows skipping Gmail for now) — marks `onboarding_completed_at = now()` and redirects to `/`. |

---

## 3. Database Tables, Columns & RLS

### 3.1 Supabase Auth + `proxy.ts` (`@supabase/ssr`) Architecture
Next.js 16 replaces `middleware.ts` with root [`proxy.ts`](../../proxy.ts).

- **Client Helpers**:
  - `lib/supabase/client.ts` — `createBrowserClient()` for client components (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`).
  - `lib/supabase/server.ts` — async `createServerClient()` reading/writing `await cookies()` (with try/catch on `setAll` for Server Components).
  - `lib/supabase/admin.ts` — `createAdminClient()` using `SUPABASE_SERVICE_ROLE_KEY` (server-only, never imported in client code; used for `integration_secrets` and auth bootstrap checks).
  - `lib/supabase/proxy.ts` — `updateSession(request: NextRequest)` called by root `proxy.ts`.
- **Route Protection Rules in `proxy.ts`**:
  1. **Bypass**: `/_next/*`, `/favicon.ico`, `/icon.svg`, static images, `/api/cron/*` (authenticated via `CRON_SECRET` header), `/auth/callback`, `/api/integrations/gmail/callback`.
  2. **Session Refresh**: Calls `supabase.auth.getUser()` (authoritative JWT verification on server; never trust `getSession()` alone).
  3. **Unauthenticated user**:
     - Requesting `/api/*` → return `401 JSON { error: "Unauthorized" }`.
     - Requesting any non-`/auth` page → `307` redirect to `/auth?next=<encodedPathnameAndSearch>`.
  4. **Authenticated user**:
     - Check onboarding completion via fast JWT `user.user_metadata?.onboarding_completed === true` first; if absent/false, check `profiles.onboarding_completed_at` via RLS-scoped query (avoids stale metadata loops).
     - If `onboarding_completed_at IS NULL` and path is not `/onboarding` and not `/api/*` → redirect to `/onboarding`.
     - If `onboarding_completed_at IS NOT NULL` and path is `/auth` → redirect to `/`.

### 3.2 Tables & Columns Touched

All user-owned tables enforce `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` and RLS:
```sql
USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)
```

| Table | Columns Read / Written by Auth & Onboarding | Notes & Constraints |
| :--- | :--- | :--- |
| `profiles` | `id (PK FK auth.users)`, `full_name`, `reply_to_email`, `headline`, `avatar_url`, `location`, `timezone`, `default_resume_variant_id`, `affiliations jsonb`, `application_profile jsonb`, `onboarding_completed_at`, `created_at`, `updated_at` | RLS uses `auth.uid() = id`. Auto-created by `handle_new_user()` trigger on `auth.users` insert. |
| `search_configs` | `user_id (UNIQUE)`, `dream_job_prompt text NOT NULL DEFAULT ''`, `dream_job_rubric jsonb`, `dream_job_embedding vector(1536)`, `work_modes text[]`, `requires_healthcare boolean DEFAULT true`, `employment_types text[] DEFAULT '{w2_full_time}'`, `exclude_agencies boolean DEFAULT true`, `comp_floor_usd int`, `comp_target_usd int`, `config_version int DEFAULT 1` | 1:1 per user. Auto-seeded with EA defaults by `handle_new_user()`. `comp_floor_usd` stored as **full USD integer** (e.g., `95000`). |
| `resume_variants` | `id`, `user_id`, `name`, `short_name`, `version`, `archetype`, `is_default`, `source_storage_path`, `parsed_json jsonb`, `raw_text` | Step 2 inserts default variant and sets `profiles.default_resume_variant_id`. |
| `candidate_context_notes` | `id`, `user_id`, `category`, `title`, `detail`, `tags[]`, `match_keywords[]`, `impact_weight`, `severity`, `active`, `embedding vector(1536)` | Step 2 seeds initial `'highlights'` and `'skills'` extracted from resume. |
| `contacts` | `id`, `user_id`, `name`, `initials`, `title`, `company`, `company_domain`, `connection_tier`, `affinity_score`, `affinity_reasons jsonb`, `strength`, `linkedin_url`, `email`, `source`, `outreach_status` | Step 5 bulk-upserts `Connections.csv` rows with `connection_tier = 'direct_1st'`, `source = 'linkedin_csv'`, deduplicated on `(user_id, linkedin_url)` / `(user_id, lower(name), lower(company))`. |
| `connected_integrations` | `id`, `user_id`, `provider ('gmail' \| 'linkedin_csv' \| ...)`, `status`, `external_email`, `permission_scope`, `daily_send_limit`, `config jsonb`, `last_synced_at`, `last_error` | Unique `(user_id, provider)`. Step 5 updates `linkedin_csv`; Step 6 upserts `gmail`. |
| `integration_secrets` | `integration_id PK`, `user_id`, `encrypted_access_token`, `encrypted_refresh_token`, `token_expires_at`, `granted_scopes text[]` | **RLS ENABLED with ZERO client policies** — server-only via `createAdminClient()`. |
| `user_counters`, `outreach_sequences` | `user_counters(user_id, next_opportunity_number DEFAULT 101)`, default 3-touch `outreach_sequences` row | Bootstrapped atomically inside `handle_new_user()` trigger. |

### 3.3 Storage Buckets & Policies
Create private buckets `resume-uploads` and `document-uploads` with RLS enforcing folder prefix ownership:
```sql
-- Objects must live under {auth.uid()}/...
(bucket_id IN ('resume-uploads', 'document-uploads'))
AND (storage.foldername(name))[1] = auth.uid()::text
```

### 3.4 JSONB Schemas (Validated via Zod)
```ts
// profiles.affiliations
export interface CandidateAffiliations {
  schools: { name: string; aliases: string[]; degree?: string; years?: string }[];
  pastEmployers: { name: string; aliases: string[]; role?: string; years?: string }[];
  cities: string[];
  communities: string[];
}

// profiles.application_profile
export interface ApplicationProfile {
  phone: string;
  city: string;
  state: string;
  zip: string;
  linkedinUrl: string;
  portfolioUrl?: string;
  workAuthorizedUs: boolean;
  requiresSponsorship: boolean;
  noticePeriod: string;
  earliestStartDate?: string;
  pronouns?: string;
  eeoPreference?: "prefer_not_to_say" | "custom";
}
```

---

## 4. API Routes & Server Actions

### 4.1 Auth Server Actions & Callback Route
| Endpoint / Action | Method / Type | Input → Output | Auth & Error Handling |
| :--- | :--- | :--- | :--- |
| `app/auth/actions.ts` → `signInWithPasswordAction` | Server Action | `{ email, password, next? }` → redirects or `{ error }` | Zod email/password validation; maps Supabase auth errors to safe user messages (no user enumeration). |
| `app/auth/actions.ts` → `signUpWithPasswordAction` | Server Action | `{ fullName, email, password }` → `{ needsEmailConfirmation }` or redirects `/onboarding` | Passes `options.data.full_name` so `handle_new_user()` populates `profiles.full_name`. |
| `app/auth/actions.ts` → `sendMagicLinkAction` | Server Action | `{ email, next? }` → `{ sent: true }` or `{ error }` | Uses `emailRedirectTo: ${APP_URL}/auth/callback?next=...`. |
| `app/auth/actions.ts` → `signInWithGoogleAction` | Server Action | `{ next? }` → redirects to Google OAuth via Supabase Auth | Requests only `openid email profile` (never Gmail scopes). |
| `app/auth/actions.ts` → `signOutAction` | Server Action | `void` → `supabase.auth.signOut()`, redirects `/auth` | Clears session cookies; invoked from `NavUser` and `/onboarding` header. |
| `GET /auth/callback` | Route Handler | `?code=...&next=...` → `302` to safe `next` (or `/onboarding` if `onboarding_completed_at IS NULL`) | Validates `next` starts with `/` and not `//`; on `exchangeCodeForSession` failure redirects `/auth?error=callback_failed`. |

### 4.2 Onboarding Server Actions & API Routes
All onboarding endpoints require an authenticated user (`const { data: { user } } = await supabase.auth.getUser()`, returning `401` if absent).

| Endpoint / Action | Purpose | Request Shape | Response Shape |
| :--- | :--- | :--- | :--- |
| `POST /api/config/distill-dream-job` | Distill Dream Job Prompt via OpenRouter `fast` JSON mode + generate `vector(1536)` embedding; save Step 1 gates. | `{ dreamJobPrompt: string, workModes: string[], requiresHealthcare: boolean, employmentTypes: string[], excludeAgencies: boolean, compFloorUsd: number, compTargetUsd?: number }` | `{ rubric: { mustHaves: string[], idealTraits: string[], redFlags: string[], searchQueries: string[] }, configVersion: number }` |
| `POST /api/resumes/upload` | Upload `.pdf`/`.docx`/`.md`/`.txt` to `resume-uploads/{userId}/{uuid}.{ext}`, extract text (`unpdf` / `mammoth`), parse via OpenRouter `fast` into `resume_variants` + `candidate_context_notes`. | `multipart/form-data` (`file` or `rawText`, `setAsDefault=true`) | `{ variant: { id, name, version }, parsedSummary: { headline, experienceCount, skillCount }, suggestedAffiliations: CandidateAffiliations }` |
| `saveAffiliationsStepAction` | Persist Step 3 `profiles.affiliations` (`schools`, `pastEmployers`, `cities`, `communities`). | `CandidateAffiliations` (Zod-validated) | `{ ok: true }` / `{ error: string }` |
| `saveApplicationProfileStepAction` | Persist Step 4 `profiles` identity fields + `application_profile` JSONB. | `{ fullName, replyToEmail, headline, location, timezone, applicationProfile }` | `{ ok: true }` / `{ error: string }` |
| `POST /api/integrations/linkedin-csv/import` | Upload `Connections.csv` to `document-uploads/{userId}/connections-{ts}.csv`, skip LinkedIn's 3-line preamble, parse with `papaparse`, batch-upsert `contacts` (`connection_tier = 'direct_1st'`, `source = 'linkedin_csv'`), update `connected_integrations`. | `multipart/form-data` (`file`: CSV ≤ 15 MB) | `{ importedCount: number, updatedCount: number, uniqueCompanies: number, skippedRows: number, lastImportedAt: string }` |
| `GET /api/integrations/gmail/connect` | Start separate Gmail OAuth 2.0 flow (shared with `/settings`). | `?scope=read-only\|draft-creation\|full-send&returnTo=/onboarding?step=6&dailySendLimit=20` | `302` to Google OAuth consent screen with `access_type=offline`, `prompt=consent`, `include_granted_scopes=true`, and HMAC-signed `HttpOnly` `gmail_oauth_state` cookie. |
| `GET /api/integrations/gmail/callback` | Verify signed `state` + active user, exchange code for tokens, AES-256-GCM encrypt into `integration_secrets`, upsert `connected_integrations`. | `?code=...&state=...` | `302` to `returnTo` (`?gmail=connected` or `?gmail=error&reason=...`). Full scope & encryption spec in [`settings.md`](./settings.md#42-gmail-oauth-20-incremental-scopes--token-encryption). |
| `completeOnboardingAction` | Finalize wizard: set `profiles.onboarding_completed_at = now()`, set `user_metadata.onboarding_completed = true`, revalidate profile cache, redirect `/`. | `{ triggerInitialDiscovery?: boolean }` | Redirects to `/` (and if `triggerInitialDiscovery`, fires non-blocking discovery kickoff). |

---

## 5. Next.js 16 Compatibility (`cacheComponents: true` & `partialPrefetching: true`)

[`next.config.ts`](../../next.config.ts) enables both `cacheComponents: true` and `partialPrefetching: true`. These rules are mandatory to avoid build-time prerender errors:

1. **Never call `cookies()` directly in [`app/layout.tsx`](../../app/layout.tsx)**:
   - Keep `RootLayout` completely static.
   - Mount `<Suspense fallback={<NavUserFallback />}><NavUserServer /></Suspense>` and `<Suspense fallback={null}><GmailReconnectBannerServer /></Suspense>` as props (`userSlot`, `bannerSlot`) passed into `<AppShell>`.
   - `NavUserServer` is an async Server Component that calls `createServerClient()` (reads `cookies()`), fetches the user's `profiles` row, and renders `<NavUser name={...} email={...} avatarUrl={...} />`.
2. **Wrap dynamic reads and `useSearchParams()` in `<Suspense>`**:
   - `app/auth/page.tsx`: static brand shell outside, `<Suspense fallback={<AuthCardSkeleton />}><AuthScreen /></Suspense>` around `useSearchParams()`.
   - `app/onboarding/page.tsx`: `<Suspense fallback={<OnboardingSkeleton />}><OnboardingLoader /></Suspense>` where `OnboardingLoader` fetches existing `profiles`, `search_configs`, `resume_variants`, `connected_integrations`, and imported contact count from Supabase so the wizard resumes accurately.
3. **Never mix cookie-based Supabase reads inside shared `"use cache"`**:
   - Use uncached Server Component queries inside `<Suspense>` for auth/onboarding, or `"use cache: private"` with `cacheTag(\`user:${userId}:profile\`)` invalidated by `revalidateTag(...)` in Server Actions.
4. **Use `proxy.ts`, not `middleware.ts`**:
   - Next.js 16.5 uses root `proxy.ts` exporting `export async function proxy(request: NextRequest)` and `export const config = { matcher: [...] }`.

---

## 6. Exact Files to Create / Modify

### Create
- `supabase/migrations/0001_auth_profiles_config_core.sql` — extensions (`pgvector`, `pg_trgm`), `profiles`, `search_configs`, `connected_integrations`, `integration_secrets` (zero client RLS), `user_counters`, `outreach_sequences`, storage buckets + policies, and `handle_new_user()` trigger.
- `proxy.ts` — Next.js 16 request proxy for session refresh, auth gating, and onboarding redirect.
- `lib/supabase/client.ts` — browser Supabase client.
- `lib/supabase/server.ts` — server Supabase client (`@supabase/ssr`).
- `lib/supabase/admin.ts` — server-only `service_role` client (`import "server-only"`).
- `lib/supabase/proxy.ts` — session refresh + route guard logic.
- `lib/security/crypto.ts` — AES-256-GCM encrypt/decrypt helpers (`TOKEN_ENCRYPTION_KEY`) + HMAC state signing for OAuth.
- `lib/schemas/onboarding.ts` — Zod schemas for Dream Job, `CandidateAffiliations`, `ApplicationProfile`, and `Connections.csv` row normalization.
- `lib/integrations/linkedin-csv.ts` — LinkedIn `Connections.csv` parser (handles 3-line preamble, domain inference, deduplication).
- `app/auth/page.tsx` & `app/auth/actions.ts` & `app/auth/callback/route.ts` & `app/auth/update-password/page.tsx`.
- `components/auth/auth-screen.tsx` — Sign In / Sign Up / Magic Link / Google Login UI.
- `app/onboarding/page.tsx` & `app/onboarding/actions.ts`.
- `components/onboarding/onboarding-wizard.tsx` + step subcomponents (`step-dream-job.tsx`, `step-resume.tsx`, `step-affiliations.tsx`, `step-application-profile.tsx`, `step-connections-csv.tsx`, `step-gmail-launch.tsx`).
- `components/nav-user-server.tsx` — async Server Component fetching real profile for `NavUser`.
- `app/api/config/distill-dream-job/route.ts` — OpenRouter `fast` rubric distillation + `pgvector` embedding.
- `app/api/resumes/upload/route.ts` — Storage upload + `unpdf`/`mammoth` + OpenRouter parse.
- `app/api/integrations/linkedin-csv/import/route.ts` — CSV upload + `contacts` batch upsert.

### Modify
- [`package.json`](../../package.json) — install `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `googleapis`, `unpdf`, `mammoth`, `papaparse`, `@types/papaparse`, `ai`, `@openrouter/ai-sdk-provider`, `server-only`.
- [`app/layout.tsx`](../../app/layout.tsx) — pass `<Suspense>`-wrapped `<NavUserServer />` and `<GmailReconnectBannerServer />` slots to `<AppShell>`.
- [`components/app-shell.tsx`](../../components/app-shell.tsx) — accept and forward `userSlot` and `bannerSlot`.
- [`components/app-header.tsx`](../../components/app-header.tsx) — render `userSlot` instead of hardcoded `<NavUser />`.
- [`components/nav-user.tsx`](../../components/nav-user.tsx) — remove `CANDIDATE_PROFILE` defaults; wire `signOutAction`.
- [`lib/config/types.ts`](../../lib/config/types.ts) — add `DreamJobRubric`, `CandidateAffiliations`, `ApplicationProfile`, EA fields (`requiresHealthcare`, `employmentTypes`, `excludeAgencies`, `compFloorUsd`).

---

## 7. Verification Checklist

1. **Build & Next.js 16 PPR Check**: Run `npm run build` with `cacheComponents: true` and `partialPrefetching: true` enabled — verify zero dynamic-access outside `<Suspense>` errors on `/`, `/auth`, `/onboarding`, and `/settings`.
2. **Unauthenticated Gating**: Visit `/`, `/pipeline`, and `/settings` in an incognito window → `proxy.ts` redirects to `/auth?next=...`. Call `POST /api/config/distill-dream-job` without cookies → receives `401`.
3. **Account Creation & Bootstrap Trigger**: Sign up with email/password → verify `profiles`, `search_configs` (EA defaults), `user_counters` (`101`), and default `outreach_sequences` rows are created automatically in Supabase, and user is redirected to `/onboarding`.
4. **Magic Link & Google Login**: Test `/auth/callback` with valid code (redirects to `/onboarding` for new user, `/` for onboarded user) and invalid `next=//evil.com` (sanitized to `/`).
5. **Step 1 (Dream Job Distillation)**: Enter an EA Dream Job Prompt + `$95,000` comp floor → verify OpenRouter returns structured `dream_job_rubric` chips, `dream_job_embedding` is non-null (`1536` dims), and `comp_floor_usd = 95000`.
6. **Step 2 (Resume Upload)**: Upload a `.pdf` and a `.docx` resume → verify object exists in private `resume-uploads/{userId}/`, `resume_variants` row created with `is_default = true`, `profiles.default_resume_variant_id` updated, and schools/past employers pre-populate Step 3.
7. **Step 3 & 4 (Affiliations & Application Profile)**: Add `"SMU"` (aliases `["Southern Methodist University"]`) + past employers and fill Application Profile → reload page → verify state hydrates cleanly from `profiles.affiliations` and `profiles.application_profile`.
8. **Step 5 (`Connections.csv` Import)**: Upload a real LinkedIn `Connections.csv` (with 3-line preamble) → verify `contacts` rows created with `connection_tier = 'direct_1st'`, `source = 'linkedin_csv'`, and re-uploading the same file is idempotent (no duplicate rows).
9. **Step 6 (Gmail OAuth + Completion)**: Select `draft-creation`, click **Connect Gmail** → complete Google consent → confirm redirect back to `/onboarding?step=6&gmail=connected`, verify encrypted tokens exist in `integration_secrets` (and cannot be read via anon/authenticated Supabase client due to zero client RLS policies). Click **Enter BagChase** → verify `onboarding_completed_at` is set, redirect lands on `/`, and `NavUser` displays real name/email.
10. **Sign Out & RLS Isolation**: Sign out from `NavUser` → redirected to `/auth`. Log in as a second test user → verify zero rows from User A are visible in any table or Storage bucket.
