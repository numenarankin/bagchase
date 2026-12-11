# Implementation Plan: Settings Workspace (`/settings`)

> Aligned with [BagChase Backend Requirements](../backend-requirements.md) — Agentic GTM Job-Search CRM (remote Executive Assistant focus, separate Gmail OAuth 2.0 with incremental scopes & 7-day Testing-mode reconnect UX, Daily Outbound Send Cap, LinkedIn `Connections.csv`, Exa, Hunter.io, unified Supabase state).

---

## 1. Goal & Current State

### Goal
Replace all mocked local React state in `/settings` with live, Zod-validated Supabase persistence, wire real incremental Gmail OAuth 2.0 + deliverability throttling + 7-day Testing-mode reconnect UX, replace the mocked **Unipile / GTM API** placeholders with the actual Agentic GTM stack (**LinkedIn `Connections.csv`**, **Exa**, **Hunter.io**, **LinkedIn Jobs Aggregator**), and eliminate all duplicated configuration state across `/settings`, `/config`, and [`components/network/integrations-dialog.tsx`](../../components/network/integrations-dialog.tsx).

### Current State (Codebase Audit)
| Existing File | Mocked State & Gaps |
| :--- | :--- |
| [`app/settings/page.tsx`](../../app/settings/page.tsx) | Renders `<Suspense fallback={null}><SettingsWorkspace /></Suspense>` with zero server data fetching. |
| [`components/settings/settings-workspace.tsx`](../../components/settings/settings-workspace.tsx) | 964-line pure client component backed entirely by `useState` seeded from hardcoded constants (`CANDIDATE_PROFILE`, `CANONICAL_RESUME_VARIANTS`, `INITIAL_GMAIL_LABELS`, `INITIAL_JOB_SOURCES`, fake keys `"unp_live_9f4a2c8e1d7b3a6042e9"` & `"gtm_prod_4b7e91c0a3f582d16e4c"`). `notifySaved()` flashes a fake 2s `"Saved"` indicator with zero network calls. |
| [`components/settings/settings-workspace.tsx`](../../components/settings/settings-workspace.tsx) (Profile tab, L355–489) | Stores `compFloorK` as `$k` (`50–999`) instead of full USD integers; allows only a single `WorkMode` instead of `work_modes[]`; lacks `timezone`, `headline`, EA hard gates (`requires_healthcare`, `exclude_agencies`), and links/summaries for `affiliations` and `application_profile`. |
| [`components/settings/settings-workspace.tsx`](../../components/settings/settings-workspace.tsx) (Gmail tab, L492–641) | Clicking `"Connect Gmail"` or scope cards (`read-only`, `draft-creation`, `full-send`) only flips local boolean/enum state. Missing: real Google OAuth 2.0, **7-day Testing-mode reconnect banner**, **Daily Send Cap** (`daily_send_limit`), send window, `"Sync Now"` action, `last_synced_at` / `last_error`, and reply auto-stop indicator. |
| [`components/settings/settings-workspace.tsx`](../../components/settings/settings-workspace.tsx) (LinkedIn tab, L644–776) & [`components/network/integrations-dialog.tsx`](../../components/network/integrations-dialog.tsx) | Both duplicate fake **Unipile API Key** and **GTM API Key** plaintext password inputs with mismatched cadence enums (`"Every 6h" \| "Daily" \| "Manual"` vs `"15m" \| "1h" \| "6h" \| "manual"`). Missing: **LinkedIn `Connections.csv`**, **Exa**, **Hunter.io**, and **LinkedIn Jobs Aggregator**. |
| [`components/settings/settings-workspace.tsx`](../../components/settings/settings-workspace.tsx) (Autopilot tab, L779–877) vs [`components/config/config-workspace.tsx`](../../components/config/config-workspace.tsx) | Both maintain independent copies of `discoveryCadence`, `matchThreshold`, `jobSources` (Settings still lists SWE-focused `"YC Work at a Startup"` and disables LinkedIn), `workMode(s)`, `compFloor`, and `defaultVariantId`. Config currently persists to `localStorage` (`bagchase.search-config.v1`), while Settings persists nowhere. |
| [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) | `bagchaseHref.settings()` (L207) types tabs as `"profile" \| "gmail" \| "linkedin" \| "autopilot" \| "autonomy"`. |

---

## 2. UI & UX Changes Required

### 2.1 Unifying Duplicated State (Single Source of Truth)
Eliminate every duplicate store so `/settings`, `/config`, and `/network` read and mutate the exact same Supabase tables:

| Domain | Canonical Table & Columns | Surfaces Reading/Writing It |
| :--- | :--- | :--- |
| **Candidate Identity & Default Resume** | `profiles` (`full_name`, `reply_to_email`, `headline`, `location`, `timezone`, `default_resume_variant_id`, `affiliations`, `application_profile`) | `/settings?tab=profile`, `/onboarding`, `NavUser`, AI Browser Prompt Generator, `/config` (summary/editor) |
| **Search Criteria, Autopilot & Autonomy** | `search_configs` (`work_modes`, `comp_floor_usd`, `requires_healthcare`, `employment_types`, `exclude_agencies`, `discovery_cadence`, `match_score_threshold`, `job_sources`, `enable_trigger_sourcing`, `autonomy_settings`) | `/settings?tab=profile` (quick summary), `/settings?tab=autopilot`, `/settings?tab=autonomy`, `/config` (full Dream Job + Rubric + Weights + Memory) |
| **Connected Integrations & Secrets** | `connected_integrations` + `integration_secrets` (server-only) | `/settings?tab=gmail`, `/settings?tab=integrations`, `/onboarding` Step 5–6, and refactored [`components/network/integrations-dialog.tsx`](../../components/network/integrations-dialog.tsx) |

- **Comp Normalization**: Replace `compFloorK` (`$215k`) with full USD integers (`comp_floor_usd`, e.g., `$95,000`, step `$1,000`, range `$40,000–$500,000`) with a live annualized/hourly readout (`"$95,000 / yr · ~$45.67/hr"`).
- **Backward-Compatible Tab Routing**: Rename the `LinkedIn` tab label to **`Integrations`** (`id: "integrations"`), while keeping `parseSettingsTab("linkedin") → "integrations"` so any existing `/settings?tab=linkedin` deep links redirect seamlessly.
- **Real Save Status**: Replace the mock `notifySaved()` timer with a real save-state indicator (`Idle` → `Saving…` → `Saved` or inline `Error — Retry` with state rollback on failure), using a 500ms debounce for text/number inputs and immediate persistence for toggles/selects.

### 2.2 Tab-by-Tab UI Specification

#### Tab 1: Profile (`?tab=profile`)
- **Identity Rows**: `full_name`, `reply_to_email`, `headline` (e.g., *"Senior Executive Assistant — C-Suite & Operations"*), `location`, and `timezone` (searchable IANA timezone select, e.g., `America/Chicago`).
- **Default Resume Variant**: Populated dynamically from the user's `resume_variants` table (no longer `CANONICAL_RESUME_VARIANTS`), with a `"Manage in Resumes →"` link.
- **EA Quick-Sync Criteria** (directly synced to `search_configs`):
  - `work_modes` multi-select chips (`Remote`, `Hybrid`, `On-site`)
  - `comp_floor_usd` full USD input + hourly helper
  - `requires_healthcare` (`W-2 + Healthcare Required`) & `exclude_agencies` (`Direct Hire Only — Exclude VA/Staffing Agencies`) switches
  - Quiet cross-link footer: *"Edit your Dream Job Prompt, Background Affiliations (e.g. SMU), and Application Profile in [Search Config →](/config)."*
- **Account & Data Section**: Sign out button, **"Export my data (.json)"** button (`GET /api/account/export`), and guarded **"Delete account"** dialog.

#### Tab 2: Gmail (`?tab=gmail`)
- **7-Day Google Cloud Testing-Mode Reconnect Banner**:
  - Rendered prominently at the top of the Gmail tab whenever:
    1. `gmail.status === "reauth_required"` or `gmail.status === "error"` (destructive/amber alert showing `last_error`), **OR**
    2. `gmail.status === "connected"` and `gmail.config.oauth_testing_mode === true` and token age is `>= 5 days` (proactive warning: *"Google Testing-mode authorization expires in X days — reconnect in 1 click to avoid interrupting sequence dispatch or reply detection."*).
  - Primary CTA: **"Reconnect Gmail"** (`GET /api/integrations/gmail/connect?scope=<current>&prompt=consent&returnTo=/settings?tab=gmail`).
  - **Global Shell Companion**: Add `components/gmail-reconnect-banner.tsx` (rendered via `bannerSlot` in [`components/app-shell.tsx`](../../components/app-shell.tsx)) that shows a slim dismissible-per-session warning strip across the app whenever `gmail.status === "reauth_required"`, with a 1-click **"Reconnect Gmail"** link.
- **Connected Account Row**:
  - Live `external_email`, status indicator (`Connected` / `Reconnect required` / `Disconnected` / `Error`), `last_synced_at` timestamp, **"Sync now"** button (`POST /api/integrations/gmail/sync`), and **"Connect Gmail"** / **"Disconnect"** button.
- **Incremental Permission Scope Cards** (`read-only` → `draft-creation` → `full-send`):
  - Shows which scopes are currently granted in Google (`granted_scopes`) vs active `permission_scope`.
  - Selecting a **higher** scope than currently granted launches real Google OAuth incremental consent (`include_granted_scopes=true`) and updates on callback.
  - Selecting a **lower** scope immediately updates `connected_integrations.permission_scope` (enforced server-side before any Gmail write/send) with an optional *"Revoke extra scopes in Google"* link.
- **Deliverability & Daily Send Cap** (new section aligned with `backend-requirements.md` §2.4):
  - **Daily outbound send cap** (`daily_send_limit`, default `20`, range `1–50`) + live meter (`"6 / 20 outbound emails sent today"` from `scheduled_emails` / `outreach_messages`).
  - **Business-hour delivery window** (`send_window_start` / `send_window_end`, default `08:30–17:30` in `profiles.timezone`) + read-only guardrail indicators (*"5–15 min random stagger · Plain-text MIME · Hunter invalid addresses blocked"*).
- **Synced Labels**: Hydrated from user's Gmail labels (`email_labels` + `connected_integrations.config.synced_label_ids`), with toggles to include/exclude labels in Inbox mirroring.
- **Automation Toggles**:
  - `auto_detect_stage` (*"Flag interview invites, scheduling requests, and offers to update Pipeline cards"*)
  - `auto_stop_sequences_on_reply` (locked ON with explanation: *"Any inbound reply or bounce immediately cancels remaining pending sequence touches."*).

#### Tab 3: Integrations (`?tab=integrations`, alias `?tab=linkedin`)
Replaces the mocked Unipile & GTM API key fields with the real Agentic GTM integrations:
1. **LinkedIn `Connections.csv` (Tier-1 Network Graph — Zero Ban Risk)**:
   - Displays imported contact count (`contacts WHERE source = 'linkedin_csv'`), unique companies count, and `last_synced_at`.
   - Inline **"Upload / Refresh Connections.csv"** dropzone (reuses `POST /api/integrations/linkedin-csv/import`) + link to [`/network`](../../app/network/page.tsx).
2. **Exa (Discovery, Live URL Hydration & Exec/Affinity Research)**:
   - Status badge: `"Workspace key active"` (when `EXA_API_KEY` env var is set) or `"Personal key (••••1234)"` or `"Not configured"`.
   - Write-only optional BYOK API key input (never pre-populates raw secret; only shows `key_last4` mask + `"Replace key"` / `"Clear"` actions) + **"Test connection"** button (`POST /api/integrations/exa_network/test`).
   - `auto_discover_warm_paths` switch (stored in `connected_integrations.config.auto_discover_warm_paths`).
3. **Hunter.io (Decision-Maker Email Finder & Verifier)**:
   - Status badge (`Workspace key active` / `Personal key (••••5678)`), write-only optional BYOK key input, **"Test & check credits"** button (`POST /api/integrations/hunter/test` returning remaining searches/verifications), and **"Block automated sends to invalid emails"** guardrail indicator.
4. **LinkedIn Jobs Aggregator (Channel B Sourcing)**:
   - Provider selector (`Apify LinkedIn Jobs` / `JSearch (RapidAPI)` / `SerpApi Google Jobs`), workspace-env vs BYOK key input (`key_last4`), and **"Test connection"** button.
5. **Refactor [`components/network/integrations-dialog.tsx`](../../components/network/integrations-dialog.tsx)**:
   - Strip all hardcoded Unipile/GTM API keys and `localStorage`/local mocks; display live connection status for **LinkedIn `Connections.csv`**, **Exa**, and **Hunter.io** with inline CSV upload + deep link to `/settings?tab=integrations`.

#### Tab 4: Autopilot (`?tab=autopilot`)
Backed directly by `search_configs` (same row as `/config` → Autopilot & Memory):
- `discovery_cadence` (`Every 6h`, `Daily`, `Manual`)
- `match_score_threshold` slider (`60–95`, presets `70 / 75 / 80 / 85`, default `75`)
- **3-Channel Job Sources** (`search_configs.job_sources jsonb`):
  - `ats_direct` — Direct ATS JSON Feeds (Greenhouse, Ashby, Lever)
  - `exa_ats` — Exa ATS & Career-Page Search (Workable, BambooHR, Rippling, SmartRecruiters, Workday)
  - `linkedin_jobs` — LinkedIn Jobs Aggregator (external safe scraper)
  - `exa_semantic` — Pure Exa Semantic Discovery & Remote Boards (WWR, BuiltIn, Wellfound)
- `enable_trigger_sourcing` switch (*"Surface newly funded Series A–C companies & newly hired C-suite execs before a public EA req opens"*)
- **"Run discovery now"** button + last `discovery_runs` timestamp & match summary.

#### Tab 5: Autonomy (`?tab=autonomy`)
Backed directly by `search_configs.autonomy_settings jsonb`:
- Action permission rows (`ask` vs `auto`):
  - `moveCards` — Advance Pipeline stages when Gmail replies signal interviews/offers
  - `draftReplies` — Pre-draft contextual replies for incoming recruiter/exec threads
  - `prepareOutboundQueue` — Auto-enrich top-threshold roles (Exa + Hunter) & pre-draft Touch 1–3 into Split-Pane Outbound Queue (`draft_ready`)
  - `tailorResumes` — Generate role-specific tailored resume diffs for high-fit roles
  - `logMemory` — Consolidate recurring job feedback into `agent_memory_rules`
  - `learnStyleFromEdits` — Run Style Diff Analyzer when you edit an AI outbound draft (>10% diff)
- Explicit read-only safety callout: *"Hard guardrail: BagChase never auto-sends cold Touch 1 emails or auto-clicks Submit on hiring portals. Sending always happens from your 1-click Split-Pane Review Queue."*

---

## 3. Database Tables, Columns & RLS

All tables enforce `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` and RLS `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`, except `integration_secrets` which has **zero client RLS policies** (server-only via `service_role`).

| Table | Exact Columns Read / Written by `/settings` | Security / Notes |
| :--- | :--- | :--- |
| `profiles` | `id`, `full_name`, `reply_to_email`, `headline`, `location`, `timezone`, `default_resume_variant_id`, `affiliations` (summary read), `application_profile` (summary read), `updated_at` | RLS: `auth.uid() = id`. |
| `search_configs` | `user_id`, `work_modes`, `comp_floor_usd`, `requires_healthcare`, `employment_types`, `exclude_agencies`, `discovery_cadence`, `match_score_threshold`, `job_sources`, `enable_trigger_sourcing`, `autonomy_settings`, `config_version`, `updated_at` | Increment `config_version` whenever scoring/discovery fields change so stale job scores can be re-evaluated. |
| `connected_integrations` | `id`, `user_id`, `provider ('gmail' \| 'exa_network' \| 'hunter' \| 'linkedin_jobs' \| 'linkedin_csv' \| 'unipile')`, `status ('connected' \| 'disconnected' \| 'reauth_required' \| 'error')`, `external_email`, `permission_scope ('read-only' \| 'draft-creation' \| 'full-send')`, `sync_cadence`, `sync_cursor`, `watch_expiration`, `sync_lock_until`, `daily_send_limit int DEFAULT 20`, `config jsonb`, `last_synced_at`, `last_error`, `updated_at` | Safe metadata only — **never** stores OAuth tokens or raw API keys. `config` stores `{ synced_label_ids, auto_detect_stage, send_window_start, send_window_end, oauth_testing_mode, token_issued_at, auto_discover_warm_paths, linkedin_jobs_provider }`. |
| `integration_secrets` | `integration_id PK REFERENCES connected_integrations(id) ON DELETE CASCADE`, `user_id`, `encrypted_access_token text`, `encrypted_refresh_token text`, `encrypted_api_key text`, `key_last4 text`, `token_expires_at timestamptz`, `granted_scopes text[]`, `updated_at` | `ALTER TABLE integration_secrets ENABLE ROW LEVEL SECURITY;` with **NO `CREATE POLICY`** statements. Only `createAdminClient()` reads/writes after verifying `auth.uid()` on the server. |
| `resume_variants` | `id`, `name`, `short_name`, `version`, `is_default` | Read-only dropdown options for `default_resume_variant_id`. |
| `email_labels` | `id`, `gmail_label_id`, `name`, `sync_enabled` | Read/toggled on Gmail tab. |
| `scheduled_emails` & `outreach_messages` | Count of rows sent today (`sent_at >= start_of_day_in_user_tz`) | Read-only meter for `"X / daily_send_limit sent today"`. |
| `contacts` & `discovery_runs` | Count of `linkedin_csv` contacts; latest `discovery_runs` status/timestamp | Read-only telemetry in Integrations & Autopilot tabs. |

---

## 4. API Routes & Server Actions

### 4.1 Settings Read & Mutation Actions
Every Server Action and Route Handler validates session via `supabase.auth.getUser()` (returning `401` if unauthenticated) and validates payloads via Zod.

| Route / Action | Method / Type | Request Shape | Response Shape |
| :--- | :--- | :--- | :--- |
| `lib/settings/loader.ts` → `getSettingsSnapshot(userId)` | Server Loader | `userId: string` | Sanitized `SettingsSnapshot` DTO (Profile, SearchConfig subset, `resumeVariants`, `integrations` with `hasPersonalKey` + `keyLast4` + `hasWorkspaceEnvKey`, `gmailSentToday`, `linkedinCsvStats`, `lastDiscoveryRun`). **Zero secrets returned.** |
| `app/settings/actions.ts` → `updateProfileSettingsAction` | Server Action | `{ fullName, replyToEmail, headline, location, timezone, defaultResumeVariantId, workModes, compFloorUsd, requiresHealthcare, excludeAgencies }` | `{ ok: true, updatedAt: string }` or `{ error: string }`. Updates `profiles` + synced `search_configs` fields atomically and calls `revalidateTag(\`user:${user.id}:profile\`)` + `revalidateTag(\`user:${user.id}:config\`)`. |
| `app/settings/actions.ts` → `updateAutopilotSettingsAction` | Server Action | `{ discoveryCadence, matchScoreThreshold, jobSources, enableTriggerSourcing }` | `{ ok: true, configVersion: number }` or `{ error: string }`. |
| `app/settings/actions.ts` → `updateAutonomySettingsAction` | Server Action | `{ autonomySettings: { moveCards, draftReplies, prepareOutboundQueue, tailorResumes, logMemory, learnStyleFromEdits } }` | `{ ok: true }` or `{ error: string }`. |
| `PATCH /api/integrations/gmail/config` | Route Handler | `{ dailySendLimit?: number (1–50), sendWindowStart?: string, sendWindowEnd?: string, syncedLabelIds?: string[], autoDetectStage?: boolean, permissionScope?: GmailScope }` | If `permissionScope` requires scopes not in `integration_secrets.granted_scopes`, returns `{ requiresOAuth: true, authUrl: "/api/integrations/gmail/connect?..." }`; otherwise updates `connected_integrations` and returns `{ ok: true }`. |
| `POST /api/integrations/gmail/sync` | Route Handler | `{}` | Acquires `sync_lock_until` lease lock, runs incremental `historyId` sync (or initial 30-day backfill if cursor null), returns `{ syncedThreads: number, repliesDetected: number, lastSyncedAt: string }`. |
| `POST /api/integrations/gmail/disconnect` | Route Handler | `{}` | Decrypts token, calls `https://oauth2.googleapis.com/revoke`, deletes `integration_secrets` row, sets `connected_integrations.status = 'disconnected'`, clears `sync_cursor`. |
| `PUT /api/integrations/[provider]/key` | Route Handler (`exa_network \| hunter \| linkedin_jobs`) | `{ apiKey: string, config?: Record<string, unknown> }` | Encrypts `apiKey` via AES-256-GCM into `integration_secrets`, stores `key_last4 = apiKey.slice(-4)`, updates `connected_integrations.status = 'connected'`, returns `{ status: "connected", keyLast4 }`. |
| `DELETE /api/integrations/[provider]/key` | Route Handler | `{}` | Clears `encrypted_api_key` & `key_last4`; status becomes `'connected'` (if workspace env var exists) or `'disconnected'`. |
| `POST /api/integrations/[provider]/test` | Route Handler | `{}` | Resolves key (user BYOK → fallback workspace env var) server-side, runs lightweight ping (Exa `/search` `numResults: 1`; Hunter `/v2/account`; LinkedIn Jobs health check), returns `{ ok: boolean, latencyMs: number, quota?: { used: number, limit: number }, error?: string }`. |
| `POST /api/integrations/linkedin-csv/import` | Route Handler | `multipart/form-data` (`file`) | Shared with `/onboarding` Step 5 — upserts 1st-degree contacts & updates `connected_integrations`. |
| `GET /api/account/export` | Route Handler | — | Streams authenticated user's JSON export (excluding `integration_secrets`). |
| `DELETE /api/account` | Route Handler | `{ confirmEmail: string }` | Verifies `confirmEmail === user.email`, revokes Gmail token, purges user Storage folders, calls `admin.auth.admin.deleteUser(user.id)` (cascades all rows). |

### 4.2 Gmail OAuth 2.0, Incremental Scopes & Token Encryption

#### Scope Mapping (`lib/integrations/gmail-scopes.ts`)
| BagChase `permission_scope` | Google OAuth Scopes Requested | Capability Unlocked |
| :--- | :--- | :--- |
| `read-only` | `openid email https://www.googleapis.com/auth/gmail.readonly` | Thread sync, inbox mirroring, reply & bounce detection (auto-stop sequences), stage detection, Gmail correspondent mining |
| `draft-creation` | Above + `https://www.googleapis.com/auth/gmail.compose` + `https://www.googleapis.com/auth/gmail.modify` | Above + saving AI drafts into Gmail Drafts, marking threads read/archived/labeled |
| `full-send` | Above + `https://www.googleapis.com/auth/gmail.send` | Above + 1-click Send from Split-Pane Outbound Queue and staggered Touch 2–3 sequence delivery |

#### Incremental OAuth Handshake
1. **`GET /api/integrations/gmail/connect`**:
   - Authenticates Supabase user (`401` if missing).
   - Validates `scope` (`read-only | draft-creation | full-send`) and relative `returnTo` (allowlist: `/settings`, `/onboarding`, `/inbox`).
   - Generates random 32-byte `nonce`, signs `{ nonce, userId, scope, returnTo, exp: now + 10m }` with HMAC-SHA256 (`TOKEN_ENCRYPTION_KEY`) and stores it in an `HttpOnly; Secure; SameSite=Lax; Path=/` cookie (`gmail_oauth_state`).
   - Redirects to Google OAuth URL via `googleapis` (`oauth2Client.generateAuthUrl({ access_type: "offline", prompt: "consent", include_granted_scopes: true, scope: GOOGLE_SCOPES[scope], state: nonce })`).
2. **`GET /api/integrations/gmail/callback`**:
   - Verifies signed `gmail_oauth_state` cookie matches `?state=` nonce, is unexpired, and matches active Supabase `user.id` (prevents CSRF and account-mixup attacks). Clears cookie immediately.
   - Exchanges `?code=` for `{ access_token, refresh_token, expiry_date, scope }` via `oauth2Client.getToken(code)`.
   - Fetches authenticated mailbox address via `gmail.users.getProfile({ userId: "me" })`.
   - Encrypts `access_token` and `refresh_token` with **AES-256-GCM** (`lib/security/crypto.ts`):
     - Key: 32-byte binary derived from `TOKEN_ENCRYPTION_KEY` (64-char hex or base64 env var).
     - Format: `v1:<base64_12byte_iv>:<base64_16byte_authTag>:<base64_ciphertext>` (supports future key rotation via `v2:` prefix).
   - Preserves existing `encrypted_refresh_token` if Google omits `refresh_token` on a same-session re-consent.
   - Upserts `connected_integrations` (`status = 'connected'`, `external_email`, `permission_scope`, `last_error = null`, `config.token_issued_at = now()`) and `integration_secrets` (`granted_scopes`, `token_expires_at`).
   - Redirects to `returnTo` with `?gmail=connected`.

#### Token Refresh & 7-Day Testing-Mode Expiry Handling (`lib/integrations/gmail-auth.ts`)
- Every server-side Gmail call (sync, draft, send, cron) acquires an authenticated client via `getAuthorizedGmailClient(userId, requiredScope)`:
  1. Verifies `connected_integrations.status === 'connected'` and `permission_scope` satisfies `requiredScope`.
  2. Decrypts `encrypted_access_token` / `encrypted_refresh_token` via `createAdminClient()`.
  3. If `token_expires_at` is within 5 minutes, refreshes via `oauth2Client.refreshAccessToken()` and re-encrypts the new access token into `integration_secrets`.
  4. If Google returns `invalid_grant` (including Google Cloud Testing-mode 7-day refresh token expiration or manual revocation in Google Account settings):
     - Immediately updates `connected_integrations` to `status = 'reauth_required'` and `last_error = 'Gmail authorization expired (7-day Testing-mode limit). Click Reconnect Gmail to resume.'`.
     - Pauses Gmail sync/dispatch for that user cleanly without failing the cron batch for other users, and surfaces the 1-click **Reconnect Gmail** banner in both the global shell and `/settings?tab=gmail`.

---

## 5. Next.js 16 Compatibility (`cacheComponents: true` & `partialPrefetching: true`)

1. **PPR-Friendly Settings Page Split ([`app/settings/page.tsx`](../../app/settings/page.tsx))**:
   - Render the static page header (`<h1>Settings</h1>` + description) outside `<Suspense>` so the shell prerenders instantly.
   - Wrap the dynamic server data loader inside `<Suspense fallback={<SettingsWorkspaceSkeleton />}>`:
     ```tsx
     <Suspense fallback={<SettingsWorkspaceSkeleton />}>
       <SettingsLoader />
     </Suspense>
     ```
   - `SettingsLoader` calls `createServerClient()` (reads `cookies()`), runs `getSettingsSnapshot(user.id)` using `Promise.all(...)`, and passes `initialData` into the client component `<SettingsWorkspace initialData={snapshot} />`.
   - `SettingsWorkspace` keeps `useSearchParams()` inside that same `<Suspense>` boundary for `?tab=` and `?gmail=connected|error` toast feedback.
2. **Global Reconnect Banner Slot**:
   - `GmailReconnectBannerServer` in [`app/layout.tsx`](../../app/layout.tsx) MUST be wrapped in its own `<Suspense fallback={null}>` so checking `connected_integrations.status` never de-opts static layout prerendering.
3. **Cache Isolation**:
   - Never call `createServerClient()` inside a shared `"use cache"` function. Tag user-scoped loaders with `user:${userId}:settings` / `user:${userId}:integrations` inside `"use cache: private"` (or keep them dynamically rendered inside `<Suspense>`) and call `revalidateTag` on every Settings mutation and OAuth callback.

---

## 6. Exact Files to Create / Modify

### Create
- `lib/settings/types.ts` — `SettingsSnapshot`, `GmailIntegrationView`, `ApiKeyIntegrationView`, `AutonomySettings`, `JobSourceConfig` (aligned with `search_configs`).
- `lib/settings/loader.ts` — server-only `getSettingsSnapshot(userId)` (parallel Supabase reads, zero secrets returned).
- `lib/integrations/gmail-scopes.ts` — `read-only` / `draft-creation` / `full-send` scope map + upgrade check helper.
- `lib/integrations/gmail-auth.ts` — `getAuthorizedGmailClient(userId, requiredScope)` with AES-256-GCM decryption, automatic token refresh, and `invalid_grant` → `reauth_required` handling.
- `lib/integrations/provider-keys.ts` — server-only key resolver (user encrypted BYOK in `integration_secrets` → fallback workspace env var) + provider health-check testers (`exa_network`, `hunter`, `linkedin_jobs`).
- `app/settings/actions.ts` — Server Actions (`updateProfileSettingsAction`, `updateAutopilotSettingsAction`, `updateAutonomySettingsAction`).
- `components/settings/settings-loader.tsx` & `components/settings/settings-skeleton.tsx` — async Server Component loader + skeleton.
- `components/settings/gmail-reconnect-banner.tsx` — shared banner used in both Gmail tab and global `AppShell` (`bannerSlot`).
- `app/api/integrations/gmail/connect/route.ts`
- `app/api/integrations/gmail/callback/route.ts`
- `app/api/integrations/gmail/config/route.ts`
- `app/api/integrations/gmail/sync/route.ts`
- `app/api/integrations/gmail/disconnect/route.ts`
- `app/api/integrations/[provider]/key/route.ts` (`PUT`, `DELETE`)
- `app/api/integrations/[provider]/test/route.ts` (`POST`)
- `app/api/account/export/route.ts` & `app/api/account/route.ts` (`DELETE`)

### Modify
- [`app/settings/page.tsx`](../../app/settings/page.tsx) — render static header + `<Suspense fallback={<SettingsWorkspaceSkeleton />}><SettingsLoader /></Suspense>`.
- [`components/settings/settings-workspace.tsx`](../../components/settings/settings-workspace.tsx) — accept `initialData: SettingsSnapshot`, remove all hardcoded mocks and Unipile/GTM keys, implement real debounced saves, Gmail incremental OAuth + 7-day reconnect banner + Daily Send Cap, Integrations tab (`Connections.csv`, Exa, Hunter.io, LinkedIn Jobs), 3-channel Autopilot, and unified Autonomy tab.
- [`components/network/integrations-dialog.tsx`](../../components/network/integrations-dialog.tsx) — replace mocked Unipile/GTM key form with live `connected_integrations` view (`Connections.csv` + Exa + Hunter.io) + deep link to `/settings?tab=integrations`.
- [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) — update `bagchaseHref.settings()` tab union to `"profile" | "gmail" | "integrations" | "linkedin" | "autopilot" | "autonomy"`.
- [`lib/config/types.ts`](../../lib/config/types.ts) & [`components/config/config-workspace.tsx`](../../components/config/config-workspace.tsx) — remove `localStorage` config persistence in favor of the same `profiles` / `search_configs` rows used by `/settings`, and standardize `comp_floor_usd` to full USD integers.

---

## 7. Verification Checklist

1. **Profile & Cross-Page State Unification**: Edit `full_name`, `timezone`, `comp_floor_usd` (`$95,000`), `work_modes`, and `default_resume_variant_id` in `/settings?tab=profile` → reload page → confirm persistence. Navigate to `/config` and check `NavUser` → confirm identical values appear everywhere with zero stale `localStorage` drift.
2. **Gmail Incremental OAuth Upgrade**:
   - Connect Gmail with `read-only` scope → verify `integration_secrets.granted_scopes` only contains `gmail.readonly`, `connected_integrations.permission_scope = 'read-only'`, and tokens are stored encrypted (`v1:...`).
   - Click `draft-creation` → verify redirect to Google incremental consent (`include_granted_scopes=true`) → returns to `/settings?tab=gmail&gmail=connected` with `gmail.compose` added.
   - Click `full-send` → verify redirect and `gmail.send` added.
   - Downgrade back to `read-only` → updates immediately without forcing Google OAuth; verify server rejects any send attempt with `403 Scope insufficient`.
3. **7-Day Testing-Mode Reconnect UX**:
   - Simulate `invalid_grant` (or set `connected_integrations.status = 'reauth_required'` in DB) → confirm both the global `AppShell` warning strip and the `/settings?tab=gmail` reconnect banner appear immediately.
   - Click **Reconnect Gmail** → complete OAuth → confirm both banners vanish and `status` returns to `'connected'`.
4. **Daily Send Cap & Sync Now**: Update `daily_send_limit` to `15` and business hours → verify persisted in `connected_integrations` and respected by send/dispatch check. Click **Sync now** → verify `last_synced_at` updates and concurrent double-clicks respect `sync_lock_until`.
5. **Integrations Tab & Secret Hygiene**:
   - Upload `Connections.csv` from `/settings?tab=integrations` → verify imported contact count updates and appears on `/network`.
   - Save a personal Hunter.io or Exa API key → reload page → inspect network response and DOM to confirm **only `keyLast4` is ever sent to the browser** (never the raw key).
   - Click **Test connection** on Exa and Hunter.io → verify live latency/quota response.
   - Visit `/settings?tab=linkedin` → verify it seamlessly opens the `Integrations` tab.
   - Open [`IntegrationsDialog`](../../components/network/integrations-dialog.tsx) on `/network` → confirm no Unipile/GTM key mocks remain.
6. **Autopilot & Autonomy Persistence**: Toggle 3-channel job sources, `enable_trigger_sourcing`, `match_score_threshold`, and `autonomy_settings` → verify `search_configs.config_version` increments and changes reflect immediately on `/config`.
7. **Zero Secret Leakage & Build Check**: Query `integration_secrets` using the browser/authenticated Supabase client → confirm Postgres RLS returns 0 rows / denies access. Run `npm run build` → verify clean build with `cacheComponents: true` and `partialPrefetching: true`.
