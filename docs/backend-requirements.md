# BagChase Backend Requirements & Architecture (Agentic GTM Job-Search CRM)

## Product Thesis

BagChase is a **personal Agentic GTM CRM** built to run a targeted outbound sales motion for landing a job — built first for a **remote Executive Assistant (EA)** search (strong pay, W-2 + healthcare benefits, direct-hire roles, no fixed "dream companies" list), optimizing simultaneously for **Job Optimality (Fit)** and **Ability to Convert**.

| Outbound GTM Concept | BagChase Job-Search Equivalent |
| :--- | :--- |
| **ICP (Ideal Customer Profile)** | **Dream Job Prompt** + distilled rubric (True Remote, W-2 + Healthcare, Comp Floor, Direct Hire vs. Agency, Executive Level) |
| **3-Channel Lead Sourcing** | **ATS scraping/feeds** (Greenhouse, Ashby, Lever, Workable, BambooHR, Rippling, SmartRecruiters, Workday) + **LinkedIn Jobs** (via safe external scraper/aggregator) + **Pure Exa semantic searches** |
| **Connections-First & Affinity Graph** | LinkedIn `Connections.csv` + Gmail correspondents + **agent-inferred 2nd-degree bridges & shared affinities** (e.g., shared alma mater or past employer like SMU) cross-referenced against every open role |
| **Clay-Style Enrichment Waterfall** | Exa company/exec research → Exa decision-maker discovery (Exec, Chief of Staff, Head of People, Recruiter) → Gmail check → **Hunter.io Email Finder + Verifier** |
| **Split-Pane Outbound Queue + Sequences** | **Left pane:** full Dossier · **Right pane:** pre-drafted email ready for 1-click **Send** (plus companion LinkedIn DM) → **agent learns from her edits** → staggered Gmail sequences with **reply detection & auto-stop** |
| **Portal Automation Assist** | **AI Browser Application Prompt Generator** — paste any hiring-portal job (or click from a card) to get a ready-to-paste prompt for an AI browser to fill out the application accurately and stop before Submit |

### Target Stack
- **Supabase** — PostgreSQL (SQL + RLS + `pgvector` + `pg_trgm`), Auth (`@supabase/ssr`), Storage, and Vault / AES-256-GCM encrypted token storage
- **OpenRouter** — Tiered LLM calls (`fast` / `balanced` / `deep`), streaming chat/drafting, structured JSON extraction, rubric scoring, edit-diff learning, and tool calling (with Zero Data Retention for Gmail prompts)
- **Exa** — Semantic job discovery, live URL extraction (`/contents`), company/exec research, and decision-maker + affinity discovery
- **LinkedIn Jobs Aggregator** — **JSearch** (RapidAPI, pay-per-use ~$0.005/req) with a hard weekly spend circuit breaker (`JSEARCH_WEEKLY_SPEND_LIMIT_USD=50` + `external_api_usage` ledger) so LinkedIn/Indeed postings are ingested safely with zero risk to her personal LinkedIn account
- **Hunter.io** — On-demand prospect Email Finder + SMTP/MX Email Verifier (to protect personal Gmail deliverability)
- **Vercel Cron** — Scheduled discovery, enrichment, Gmail incremental sync, sequence dispatch, follow-up nudges, morning briefs, and rollups
- **Gmail via Composio** — Managed, Google-verified Gmail OAuth (`COMPOSIO_API_KEY`) behind a clean `lib/gmail/provider.ts` interface (zero Google Cloud Console setup, no 7-day Testing-mode expiry, easy future swap to direct Google OAuth)

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
  UI["Next.js 16 App Router (UI + Server Actions + Route Handlers)"]
  Auth["Supabase Auth (@supabase/ssr + proxy.ts)"]
  DB["Supabase Postgres + RLS + pgvector + Storage"]
  Cron["Vercel Cron (CRON_SECRET)"]
  OR["OpenRouter (Fast / Balanced / Deep + ZDR)"]
  Exa["Exa API (/search, /contents)"]
  JobsAPI["ATS JSON Feeds + LinkedIn Jobs Scraper"]
  Hunter["Hunter.io (Email Finder + Verifier)"]
  Gmail["Gmail API (OAuth 2.0 + historyId)"]

  UI --> Auth
  UI --> DB
  UI --> OR
  UI --> Exa
  UI --> Hunter
  UI --> Gmail
  Cron --> DB
  Cron --> JobsAPI
  Cron --> Exa
  Cron --> Hunter
  Cron --> OR
  Cron --> Gmail
```

### Core Architectural Decisions
1. **Dream Job Prompt as the ICP Anchor**: Instead of tech-recruiting knobs (`dreamCompanies`, `L5/L6`, `equityPreference`), she writes a plain-English **Dream Job Prompt** at the top of `/config` (and `/onboarding`, with quick access in `/jobs`). On save, OpenRouter distills it into transparent, editable must-haves, red flags, and search queries, and embeds it into `pgvector`.
2. **Dual-Axis Scoring (`Job Fit × Conversion Probability`)**: Every job receives both a **`fit_score`** (how well it matches her Dream Job Prompt + EA gates) and a **`conversion_score`** (connection/affinity tier, verified decision-maker email, freshness, direct-hire status), rolled into a **`priority_score`** so high-fit *and* high-conversion roles surface first.
3. **Gmail via Composio (Behind `lib/gmail/provider.ts`)**: Use **Composio** (`COMPOSIO_API_KEY`) for managed, Google-verified Gmail OAuth — eliminating Google Cloud Console setup and Google's 7-day Testing-mode refresh token expiry, while keeping all Gmail operations behind a clean `lib/gmail/provider.ts` adapter (`syncMessages`, `sendEmail`, `createDraft`, `modifyLabels`) so direct Google OAuth can be swapped in later without touching app routes.
4. **Hard External API Spend Guardrails**: Track every JSearch call (and optionally Exa/Hunter/OpenRouter) in `external_api_usage`. Before dispatching any JSearch query, check the rolling 7-day spend against `JSEARCH_WEEKLY_SPEND_LIMIT_USD` (default `50` at `JSEARCH_COST_PER_REQUEST_USD=0.005`, ~10,000 requests/wk) and short-circuit cleanly with a warning in `discovery_runs` if the cap is reached.

---

## 2. Agentic GTM Pipelines

### 2.1 Three-Channel Job Discovery (ATS + LinkedIn Jobs + Pure Exa)
Designed to uncover remote, well-paid, healthcare-backed W-2 EA roles across *all* industries while aggressively filtering VA mills, 1099 contracts, and "fake remote" listings:

1. **Channel A — ATS Scraping & Public JSON Feeds**:
   - **Direct JSON hydration** for Greenhouse (`boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true`), Ashby (`api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true`), and Lever (`api.lever.co/v0/postings/{slug}?mode=json`) — exact fields, structured comp, and exact req-ID expiry checks.
   - **Exa ATS-domain search** across Greenhouse, Ashby, Lever, Workable, BambooHR, Rippling, SmartRecruiters, Jobvite, and Workday (`boards.greenhouse.io`, `jobs.ashbyhq.com`, `jobs.lever.co`, `apply.workable.com`, `*.bamboohr.com/careers`, `jobs.rippling.com`, `jobs.smartrecruiters.com`, `*.myworkdayjobs.com`).
2. **Channel B — LinkedIn Jobs (External Aggregator / Actor)**:
   - Scheduled query via a safe third-party provider (**Apify LinkedIn Jobs actor**, **JSearch / RapidAPI**, or **SerpApi Google Jobs**) for fresh remote Executive Assistant postings — never touching her personal LinkedIn session.
   - Deduplicates against ATS URLs (canonical URL + `(company_domain, normalized_title, location)` fingerprint) before LLM scoring; when a LinkedIn posting links out to Greenhouse/Ashby/Lever, hydrate from the ATS JSON feed.
3. **Channel C — Pure Exa Semantic Searches (+ Optional Buying Triggers)**:
   - Run natural-language Exa `/search` queries directly from her **Dream Job Prompt** and evolved positive job exemplars across company career pages and remote boards (`weworkremotely.com`, `builtin.com`, `wellfound.com`).
   - Optional toggle for **trigger-based account discovery** (recent Series A–C fundraises or newly hired C-suite execs who may need an EA before a public listing floods).
   - **Manual URL / JD Paste**: Paste any LinkedIn or portal URL (`POST /api/jobs/import-url`) → Exa `/contents` (`livecrawl: "preferred"`) or ATS JSON hydration → instant scoring + enrichment.
4. **EA-Specific Extraction & Hard Filters**:
   - Normalize hourly & annual pay (`$45/hr` → `$93,600/yr`).
   - Extract explicit verification flags stored as structured columns:
     - `remote_verification`: `'true_remote' | 'state_restricted' | 'hybrid_disguised' | 'onsite' | 'unclear'`
     - `employment_type`: `'w2_full_time' | 'w2_part_time' | 'contract_1099' | 'fractional' | 'unclear'`
     - `healthcare_status`: `'confirmed' | 'unlisted' | 'none'`
     - `employer_kind`: `'direct_hire' | 'staffing_agency' | 'va_agency'`

### 2.2 Connections-First & Agent-Inferred Affinity Engine
Cross-references every discovered job and decision-maker against her real network **and** her personal background affiliations (`profiles.affiliations`: schools, past employers, cities, communities — e.g., **SMU** alum + former **SMU** staff):

1. **Seed Her Base Graph (Zero Ban Risk)**:
   - Upload LinkedIn's official **`Connections.csv`** (Settings → Data Privacy → Get a copy of your data → Connections) into `contacts` (`degree = 1`, `source = 'linkedin_csv'`).
   - Automatically mine **Gmail correspondents** into 1st-degree contacts with recency/frequency `strength` (0–100) and CC/intro edges.
   - Store her **Background Affiliations** (`affiliations jsonb` on `profiles`: schools, past companies, locations, organizations).
   - *(Optional v2)*: Schema stays ready to plug in **Unipile** later if direct LinkedIn DM / live 2nd-degree mutual sync is ever wanted.
2. **4-Tier Connection & Affinity Ladder (Agent-Inferred)**:
   For each high-fit open job at Company X, Exa finds 1–3 decision-makers (**Target Executive**, **Chief of Staff / Hiring Manager**, **Head of People / Recruiter**) and reads their public profiles/career history. OpenRouter + SQL matching assigns each contact and opportunity a connection tier:

   | Tier | Code | How It's Detected | Conversion Boost & Outreach Angle |
   | :--- | :--- | :--- | :--- |
   | **Tier 1** | `direct_1st` | Contact in `Connections.csv` / Gmail works at Company X today | Highest boost — ask directly for referral/intro or message warmly |
   | **Tier 2** | `inferred_2nd_bridge` | A 1st-degree contact shares a past employer/org with a decision-maker at Company X | High boost — ask 1st-degree bridge for warm intro or name-drop |
   | **Tier 3** | `shared_affinity` | No mutual contact needed, but decision-maker shares a background affiliation with her (e.g., **both went to / worked at SMU**, same past employer, same city/community) | Meaningful nonzero boost — natural high-conversion cold-warm opener (*"Fellow SMU Mustang…"*) |
   | **Tier 4** | `cold` | No known connection or affiliation | Baseline — relies on Exa company/exec hook + verified email + Dream Job fit |

3. **Email Resolution & Verification Waterfall**:
   - Check Gmail / existing `contacts` first (free) → **Hunter.io Email Finder** (`first + last + company_domain`) → **Hunter.io Email Verifier** (`valid` / `accept_all` / `invalid`). Block automated sends to `invalid` emails.

### 2.3 Split-Pane Outbound Review Queue & Edit-to-Learn Draft Loop
Designed so **all outbound drafts are pre-written and ready — she just reviews, tweaks if desired, and hits Send**:

- **Split-Pane Workspace UX** (replaces/enhances the outreach modal & inbox draft flow):
  - **Left Pane — Account & Contact Dossier**:
    - Job summary + `Fit Score`, `Conversion Score`, and EA verification pills (`True Remote`, `W-2 + Healthcare`, `Comp`, `Direct Hire`)
    - **Connection / Affinity Card**: Exact tier (`1st-degree`, `2nd-degree bridge`, or `Shared Affinity` like *"SMU alum"*) + why they're the right person
    - **Exa Research Hooks**: 2–3 concise company/exec signals that grounded the draft
    - **Contact Details**: Verified Hunter.io email badge + 1-click LinkedIn profile button + **Companion LinkedIn DM** (copy-to-clipboard so she runs LinkedIn + cold email in tandem)
  - **Right Pane — Editable Draft + 1-Click Send**:
    - Editable Subject + plain-text Email body (plus expandable preview of Touch 2 & Touch 3 follow-ups)
    - Primary **"Send"** button (sends now or queues with staggered business-hour timing + enrolls Touch 2 & 3) and **"Skip / Next"** to fly through the queue
- **Agent Learns from Her Edits (Self-Improving Ghostwriter)**:
  1. When she sends an AI-drafted email, persist both **`original_ai_draft`** and **`final_sent_draft`** (and `edit_distance_ratio`) in `outreach_messages`.
  2. When she meaningfully edits a draft (>~10% changed), run an async `fast` OpenRouter **Style Diff Analyzer** comparing `original_ai_draft` → `final_sent_draft` to extract/update concrete rules in **`writing_style_rules`** (editable in `/config` → Writing & Voice, e.g. *"Drops 'Hope you're doing well' and opens directly with the SMU/company hook"*, *"Keeps cold emails under 85 words"*, *"Signs off with 'Best,'"*).
  3. Embed every `final_sent_draft` (`embedding vector(1536)`) in `pgvector` so future drafts retrieve her **top 3 most similar actually-sent emails** as exact few-shot exemplars.

### 2.4 Multi-Touch Sequences, Reply Detection & Gmail Deliverability
- **Multi-Touch Playbook**: Touch 1 (Day 0 personalized hook + resume) → Touch 2 (Day 3–4 short in-thread `In-Reply-To` bump) → Touch 3 (Day 7–8 polite close-the-loop or pivot to 2nd decision-maker).
- **Auto-Stop on Reply & Bounce**: `/api/cron/gmail-sync` checks Gmail `historyId` every 5 minutes. Any inbound reply on an enrolled thread or from that contact/domain **immediately cancels all remaining `pending` `scheduled_emails`**, marks `sequence_enrollments.status = 'replied'`, updates `opportunities.responded = true`, moves/proposes stage → `Interviewing`, and drafts a reply in her voice. Any `mailer-daemon` bounce pauses the sequence and marks `contacts.email_verification_status = 'bounced'`.
- **Personal Gmail Deliverability Guardrails**: Configurable daily outbound send cap (default `20/day`), business-hour delivery window with 5–15 min random jitter, plain-text-first MIME (no tracking pixels or marketing HTML), and Hunter.io `invalid` send block.

### 2.5 AI Browser Application Prompt Generator
For filling out tedious Workday / Greenhouse / Lever / LinkedIn hiring portals using an AI browser (Comet, Operator/Atlas, Claude in Chrome, etc.):

- **Entry Points**:
  1. **1-click `"Copy AI Browser Prompt"` button** on every Job and Pipeline card.
  2. **Standalone Paste-a-Job Panel** (paste any hiring portal URL or raw job description → fetches JD via Exa/ATS if URL → outputs a copy-ready prompt in seconds).
- **Generated Prompt Structure** (`POST /api/applications/browser-prompt`, OpenRouter `balanced`):
  1. **Target Portal URL & Role Check**: Verifies the browser is on the exact job application page.
  2. **Candidate Application Profile** (pulled from `profiles.application_profile`): Full name, email, phone, city/state/timezone, LinkedIn URL, work authorization / sponsorship (`No`), notice period / start date, remote confirmation, and salary expectation calibrated to the job's range + her floor.
  3. **Tailored Resume & Cover Letter**: Exact tailored filename to upload + key highlights grounded in her real resume.
  4. **Pre-Written Portal Screening Answers**: Concise, truthful answers tailored to *that* company's Exa hooks and JD (e.g., *"Why are you interested in this company?"*, *"Describe supporting C-suite executives"*, *"Calendar & travel tools you use"*).
  5. **Hard Safety Guardrails**: *"Use ONLY the facts below — never invent employers, dates, or metrics. Upload `[filename]` when prompted. **STOP before clicking the final Submit button** so I can review the filled form."*
- Persists generated prompts in `application_prompts` linked to `opportunity_id` / `discovered_job_id` with a 1-click **"Mark Applied (Touch 0)"** button afterward.

### 2.6 Compounding Job-Rec Feedback Loop (`Dream Job` + `pgvector` + Memory)
1. **Explicit + Implicit Signals**: Explicit ratings/tags/notes in [`job-swipe-up-drawer.tsx`](../components/jobs/job-swipe-up-drawer.tsx) + implicit outcomes (Promoted `+1`, Applied `+2`, Replied/Interviewed `+3`, Dismissed `-1` with recency decay).
2. **Memory Consolidator (`fast` OpenRouter)**: Merges recurring feedback into `agent_memory_rules` (`evidence_count++`), resolves contradictions (`superseded_by`), extracts deterministic `structured_rule jsonb` predicates, and proposes promoting repeated negative patterns (`evidence_count >= 3`) to hard dealbreakers.
3. **Upstream Query Evolution + `pgvector` Calibration**: Expands Exa/LinkedIn queries from positive exemplars; embeds every `discovered_job` (`vector(1536)`) so OpenRouter scoring always receives the **top 3 most similar liked/promoted jobs** and **top 3 most similar disliked/dismissed jobs** (with actual user scores, tags, and notes) alongside the verbatim `dream_job_prompt`.

---

## 3. Unified Supabase Database Schema

All user-owned tables enforce `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` and RLS `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`. Cron workers use `service_role` server-side.

### 3.1 Core Identity, Integrations & Dream-Job Config

| Table | Purpose & Key Columns |
| :--- | :--- |
| `profiles` | `id (FK auth.users)`, `full_name`, `reply_to_email`, `headline`, `avatar_url`, `location`, `timezone`, `default_resume_variant_id`, **`affiliations jsonb`** (`{ schools: [{ name, aliases, years }], pastEmployers: [{ name, role, years }], cities: [], communities: [] }` — powers SMU-style shared-affinity matching), **`application_profile jsonb`** (`{ phone, city, state, zip, linkedinUrl, portfolioUrl, workAuthorizedUs, requiresSponsorship, noticePeriod, earliestStartDate, pronouns, eeoPreference }` — powers AI Browser Prompt Generator), `onboarding_completed_at` |
| `connected_integrations` | `id`, `user_id`, `provider ('gmail' \| 'exa_network' \| 'hunter' \| 'jsearch' \| 'linkedin_csv' \| 'unipile')`, `status ('connected' \| 'disconnected' \| 'reauth_required' \| 'error')`, `external_account_id` *(Composio `connectedAccountId` for Gmail)*, `external_email`, `permission_scope`, `sync_cadence`, `sync_cursor (Gmail historyId)`, `watch_expiration`, `sync_lock_until`, `daily_send_limit int DEFAULT 20`, `config jsonb`, `last_synced_at`, `last_error` |
| `external_api_usage` | **Spend-cap & quota ledger**: `id`, `user_id NULL`, `provider ('jsearch' \| 'exa' \| 'hunter' \| 'openrouter')`, `endpoint`, `request_units int DEFAULT 1`, `estimated_cost_usd numeric(10,5)`, `metadata jsonb`, `created_at` — checked against `JSEARCH_WEEKLY_SPEND_LIMIT_USD` (rolling 7-day sum) before every JSearch call |
| `integration_secrets` | **Server-only (zero client RLS)**: `integration_id PK`, `user_id`, `encrypted_access_token`, `encrypted_refresh_token`, `encrypted_api_key`, `key_last4`, `token_expires_at`, `granted_scopes text[]` |
| `search_configs` | 1:1 per user: **`dream_job_prompt text NOT NULL DEFAULT ''`**, **`dream_job_rubric jsonb`** (`{ mustHaves, idealTraits, redFlags, searchQueries }`), **`dream_job_embedding vector(1536)`**, `target_titles[]`, `work_modes[]`, `preferred_locations[]`, `timezone_window`, `work_authorization`, `requires_healthcare boolean DEFAULT true`, `employment_types text[] DEFAULT '{w2_full_time}'`, `exclude_agencies boolean DEFAULT true`, `comp_floor_usd int`, `comp_target_usd int`, `target_industries[]`, `dream_companies[]` *(optional)*, `excluded_companies[]`, `primary_skills[]`, `secondary_skills[]`, `career_goals`, `availability_note`, `recruiter_notes`, `resume_export_format`, `tailoring_aggressiveness`, `prose_tone`, `mirroring_intensity`, `avoid_phrases[]`, `elevator_pitch`, `discovery_cadence`, `match_score_threshold`, `job_sources jsonb`, `custom_career_urls[]`, `enable_trigger_sourcing boolean DEFAULT false`, `scoring_weights jsonb`, `autonomy_settings jsonb`, `follow_up_{application,recruiter,interview}_days`, `config_version int`, `discovery_lock_until` |
| `candidate_context_notes` | Unified context bank: `id`, `user_id`, `category ('highlights' \| 'skills' \| 'preferences' \| 'dealbreakers' \| 'goals' \| 'notes')`, `title`, `detail`, `tags[]`, `match_keywords[]`, `impact_weight (1-4)`, `severity ('hard' \| 'soft')`, `impact_metric`, `active`, `embedding vector(1536)` |
| `agent_memory_rules` | `id`, `user_id`, `category ('job_matching' \| 'outbound_voice')`, `sentiment ('positive' \| 'negative')`, `summary`, `source_label`, `origin ('manual' \| 'job_feedback' \| 'draft_edit' \| 'calibration' \| 'orion' \| 'dream_job')`, `source_feedback_id`, `structured_rule jsonb`, `evidence_count int DEFAULT 1`, `superseded_by uuid NULL`, `active boolean DEFAULT true` |

### 3.2 Jobs Discovery, Enrichment & Pipeline CRM

| Table | Purpose & Key Columns |
| :--- | :--- |
| `company_ats_sources` | Shared ATS slug cache: `company_domain PK`, `company_name`, `ats_provider ('greenhouse' \| 'ashby' \| 'lever' \| 'workable' \| 'smartrecruiters' \| 'bamboohr' \| 'rippling' \| 'custom')`, `board_slug`, `last_checked_at` |
| `company_profiles` | Shared Exa research cache (`7–14d` TTL): `company_domain PK`, `company_name`, `company_stage`, `summary`, `recent_signals jsonb`, `outreach_hooks jsonb`, `exa_raw jsonb`, `refreshed_at` |
| `discovery_runs` | `id`, `user_id`, `trigger_kind ('cron' \| 'manual' \| 'url_import' \| 'trigger_scan')`, `channels_used text[]` (`ats`, `linkedin_jobs`, `exa`), `status`, `evaluated_count`, `matched_count`, `deduped_count`, `exa_queries jsonb`, `error_message`, `started_at`, `completed_at` |
| `discovered_jobs` | `id`, `user_id`, `canonical_url (UNIQUE per user)`, `dedupe_hash`, `apply_url`, `external_job_id`, `source_kind ('job_posting' \| 'buying_trigger')`, `discovery_channel ('ats_feed' \| 'exa_ats' \| 'linkedin_jobs' \| 'exa_general' \| 'manual_url')`, `title`, `company`, `company_domain`, `company_stage`, `remote_status`, `remote_verification`, `employment_type`, `healthcare_status`, `employer_kind`, `location`, `salary_min_usd`, `salary_max_usd`, `comp_raw_text`, `benefits_summary`, `source`, `status ('inbox' \| 'pipeline' \| 'dismissed')`, `is_expired`, **`fit_score smallint`**, **`conversion_score smallint`**, **`priority_score smallint`**, `match_breakdown jsonb`, `score_explanations jsonb`, `best_connection_tier ('direct_1st' \| 'inferred_2nd_bridge' \| 'shared_affinity' \| 'cold')`, `connection_summary text`, `scored_config_version`, `recommended_resume_variant_id`, `agent_summary`, `agent_rationale`, `match_strengths[]`, `match_gaps[]`, `description`, `responsibilities[]`, `requirements[]`, `skills[]`, `embedding vector(1536)`, `exa_document_id`, `exa_published_date`, `scan_run_id` |
| `job_feedback` | `id`, `user_id`, `job_id`, `job_label`, `signal_kind ('explicit' \| 'implicit_promote' \| 'implicit_apply' \| 'implicit_interview' \| 'implicit_dismiss')`, `sentiment`, `user_score`, `agent_score`, `tags[]`, `note`, `created_at` |
| `user_counters` | `user_id PK`, `next_opportunity_number int DEFAULT 101` (atomic `BC-XXX` codes) |
| `opportunities` | **Central CRM Hub**: `id`, `user_id`, `code`, `discovered_job_id (UNIQUE)`, `track_key`, `stage ('Saved' \| 'Applied' \| 'Outreach' \| 'Interviewing' \| 'Offer' \| 'Closed' \| 'Lost')`, `board_position float8`, `priority`, `company`, `company_domain`, `role`, `location`, `remote_status`, `remote_verification`, `employment_type`, `healthcare_status`, `job_url`, `salary_min_usd`, `salary_max_usd`, `target_comp_usd`, `fit_score`, `conversion_score`, `priority_score`, `best_connection_tier`, `connection_summary`, `strengths[]`, `gaps[]`, `tags[]`, `enrichment_status ('none' \| 'running' \| 'done' \| 'failed')`, `resume_variant_id`, `tailored_resume_id`, `cover_letter_draft_id`, `cover_letter_status`, `primary_contact_id`, `primary_thread_id`, `gmail_synced`, `responded`, `last_email_subject`, `last_email_preview`, `applied_at`, `stage_changed_at`, `last_activity_at`, `follow_up_label`, `follow_up_due_at`, `follow_up_state` |
| `opportunity_subtasks`, `opportunity_contacts`, `opportunity_activities`, `stage_transitions`, `interview_events` | Checklist items, role-linked contacts (`persona`: `target_exec \| chief_of_staff \| hiring_manager \| recruiter \| warm_bridge`), unified activity timeline, stage conversion log, and structured interview rounds + Orion prep |
| `application_prompts` | **AI Browser Prompt Generator history**: `id`, `user_id`, `opportunity_id NULL`, `discovered_job_id NULL`, `source_url`, `company`, `role`, `resume_variant_id`, `prompt_markdown text NOT NULL`, `preanswered_questions jsonb`, `copied_at`, `marked_applied_at`, `created_at` |

### 3.3 Gmail Inbox, Contacts, Affinities & Outbound Sequences

| Table | Purpose & Key Columns |
| :--- | :--- |
| `email_labels`, `email_threads`, `email_messages`, `email_attachments`, `ignored_gmail_threads` | Full Gmail mirror (`gmail_thread_id`, `gmail_message_id`, `rfc_message_id`, `in_reply_to`, `references_header`), folder/label/snooze/reminder state, AI classification & `detected_signal` |
| `scheduled_emails` | `id`, `user_id`, `thread_id`, `enrollment_id NULL`, `step_index NULL`, `reply_mode`, `to_emails[]`, `cc_emails[]`, `bcc_emails[]`, `subject`, `body_text`, `attachment_storage_paths jsonb`, `send_at`, `follow_up_remind_at`, `status ('pending' \| 'processing' \| 'sent' \| 'canceled' \| 'failed')`, `attempts`, `last_error` |
| `contacts` | `id`, `user_id`, `name`, `initials`, `title`, `company`, `company_domain`, `target_company`, `bridged_companies[]`, `location`, `connection_tier ('direct_1st' \| 'inferred_2nd_bridge' \| 'shared_affinity' \| 'cold')`, `affinity_score smallint DEFAULT 0` (0–100), **`affinity_reasons jsonb DEFAULT '[]'`** (e.g., `[{ kind: "school", label: "SMU alum", detail: "Both attended SMU" }, { kind: "past_employer", label: "Worked at SMU" }]`), `role_category`, `persona`, `strength (0-100)`, `shared_context`, `target_role`, `opportunity_id`, `outreach_status ('Not Contacted' \| 'Draft Ready' \| 'Sequenced' \| 'Intro Requested' \| 'Replied' \| 'Bounced')`, `last_touchpoint_label`, `last_touchpoint_at`, `linkedin_handle`, `linkedin_url`, `email`, `email_verification_status ('unverified' \| 'valid' \| 'accept_all' \| 'invalid' \| 'bounced')`, `hunter_confidence smallint`, `hunter_verified_at`, `source ('gmail' \| 'exa' \| 'hunter' \| 'linkedin_csv' \| 'manual')`, `signals jsonb`, `exa_enrichment jsonb`, `preferred_bridge_id` |
| `contact_relationships` | `id`, `user_id`, `bridge_contact_id`, `target_contact_id`, `weight`, `relation_label`, `source`, `confidence` |
| `outreach_sequences` | Reusable GTM sequence templates: `id`, `user_id`, `name`, `steps jsonb`, `stop_on_reply boolean DEFAULT true`, `is_default boolean` |
| `sequence_enrollments` | `id`, `user_id`, `sequence_id`, `opportunity_id`, `contact_id`, `thread_id NULL`, `current_step int DEFAULT 0`, `status ('draft_ready' \| 'active' \| 'paused' \| 'replied' \| 'completed' \| 'bounced' \| 'canceled')`, `enrolled_at`, `stopped_reason`, `stopped_at` |
| `outreach_messages` | Tracks every drafted/sent email & LinkedIn DM + **edit learning**: `id`, `user_id`, `target_contact_id`, `recipient_contact_id`, `opportunity_id`, `enrollment_id`, `email_thread_id`, `mode`, `voice_profile`, `channel ('gmail' \| 'linkedin_dm' \| 'manual')`, **`original_ai_subject text`**, **`original_ai_body text`**, `final_subject text`, `final_body text`, `edit_distance_ratio real`, `style_diff_analyzed boolean DEFAULT false`, `embedding vector(1536)`, `companion_linkedin_dm text`, `status ('draft_ready' \| 'queued' \| 'sent' \| 'replied' \| 'bounced')`, `sent_at`, `replied_at` |

### 3.4 Orion AI, Resumes, Cover Letters, Dashboard & Goals

| Table | Purpose & Key Columns |
| :--- | :--- |
| `ai_conversations`, `ai_messages`, `ai_action_proposals`, `ai_usage_logs` | Streaming Orion & Drawer conversations, `@opportunity`/`@resume` context refs, human-in-the-loop proposals with `undo_snapshot`, and OpenRouter token/cost logs |
| `resume_variants`, `resume_variant_revisions`, `resume_tailoring_suggestions`, `resume_scores` | Structured resumes (freeform `archetype`), edit history, OpenRouter tailoring diffs, and cached evaluations |
| `cover_letters`, `cover_letter_versions`, `cover_letter_templates`, `writing_samples` | Saved cover letters, versions, templates, and Voice DNA writing samples |
| `search_tracks`, `goals`, `goal_period_snapshots`, `tasks`, `morning_briefs`, `activity_events`, `daily_activity_rollups` | User-defined tracks, weekly/monthly outbound & application quotas, action tasks, 6 AM briefs, and time-series rollups |

### 3.5 Supabase Storage Buckets (Private, User-Scoped RLS)
- `resume-uploads` (source `.pdf`/`.docx`/`.md`/`.txt` for server parsing via `unpdf` / `mammoth` + OpenRouter)
- `document-uploads` (LinkedIn `Connections.csv`, cover letter templates/samples, Orion files, outbound Gmail attachments)
- `exports` (generated `.pdf` / `.docx` / `.md` resumes and cover letters via signed URLs)

---

## 4. OpenRouter Model Routing

Map `MODEL_CHOICES` ([`lib/ai/model-choice.ts`](../lib/ai/model-choice.ts)) via env vars, enforcing Zero Data Retention (`provider: { data_collection: "deny" }`) on Gmail-grounded calls:

| Tier | Suggested Models | Workloads |
| :--- | :--- | :--- |
| **`fast`** | `anthropic/claude-3.5-haiku` / `google/gemini-2.5-flash` | Dream Job rubric distillation, JD extraction (remote/W-2/healthcare/comp/agency), connection & shared-affinity inference (e.g., SMU overlap), **Draft Edit Style Diff Analyzer**, Gmail classification & reply auto-stop signal extraction, Memory Consolidator, resume parsing, AI Drawer sidekick, Morning Brief |
| **`balanced`** *(default)* | `anthropic/claude-sonnet-4` / `openai/gpt-4.1` | Dual-axis Dream Job + `pgvector` scoring, **ready-to-send split-pane outbound drafts** (conditioned on `writing_style_rules` + top 3 `pgvector` sent emails + Exa hooks + affinity openers), **AI Browser Application Prompt generation**, Orion Chat + tool proposals, resume tailoring diffs, cover letters & inbox replies |
| **`deep`** | `anthropic/claude-opus-4` / `openai/o3` | Executive interview prep, offer/benefits negotiation strategy, multi-offer comparison |

---

## 5. Vercel Cron Schedule (`vercel.json`)

All cron handlers authenticate `Authorization: Bearer ${CRON_SECRET}` and use lease locks (`sync_lock_until` / `discovery_lock_until`) + atomic claims.

| Route | Schedule | Services | Responsibility |
| :--- | :--- | :--- | :--- |
| `/api/cron/dispatch-scheduled` | `*/2 * * * *` | Supabase, Gmail | Respect daily send cap + business-hour jitter; atomically claim & send due `scheduled_emails` (single & sequence touches); unsnooze expired threads. |
| `/api/cron/gmail-sync` | `*/5 * * * *` | Supabase, Gmail, OpenRouter | Incremental `historyId` sync; detect replies & bounces → **auto-stop active `sequence_enrollments`**; classify threads; link to opportunities & contacts; propose/apply stage moves. |
| `/api/cron/follow-up-nudges` | `0 * * * *` | Supabase, OpenRouter | Trigger due reminders & detect stalled threads; draft bump replies. |
| `/api/cron/morning-brief` | `0 * * * *` | Supabase, OpenRouter | Generate 6:00 AM local-time `morning_briefs` (top Fit × Conversion matches, ready-to-send outbound drafts, replies waiting, follow-ups). |
| `/api/cron/activity-rollup` | `15 * * * *` | Supabase | Refresh `daily_activity_rollups` for Dashboard charts & funnel metrics. |
| `/api/cron/discover-jobs` | `0 */6 * * *` | Supabase, ATS JSON, LinkedIn Jobs API, Exa, OpenRouter | Run 3-channel discovery, dedupe, cross-reference against her `Connections.csv` + `affiliations`, embed (`pgvector`), score `fit_score` + `conversion_score` → `priority_score`. |
| `/api/cron/prepare-outbound` | `20 */6 * * *` | Supabase, Exa, Hunter.io, OpenRouter | For newly promoted / top-threshold opportunities, run Exa research + decision-maker & affinity lookup + Hunter verification + pre-draft Touch 1–3 & companion LinkedIn DM into the **Split-Pane Outbound Queue** (`status = 'draft_ready'`). |
| `/api/cron/stale-pipeline-check` | `30 */6 * * *` | Supabase | Update `follow_up_state`, create overdue follow-up tasks, sweep expired postings. |
| `/api/cron/goal-snapshots` | `5 0 * * *` | Supabase | Lock weekly/monthly `goal_period_snapshots` per user timezone. |
| `/api/cron/cleanup-storage` | `0 4 * * 0` | Supabase Storage | Purge orphaned temp uploads & stale exports (>30d). |

---

## 6. Codebase Refactors & Next.js 16 Gotchas Before Wiring

> [!WARNING]
> **Next.js 16 `cacheComponents: true` + `partialPrefetching: true`** ([`next.config.ts`](../next.config.ts))
> Dynamic `cookies()` / `@supabase/ssr` reads must live inside `<Suspense>` boundaries (`app/page.tsx`, `app/goals/page.tsx`, workspace pages, and `NavUser` slot in `app/layout.tsx`). Never mix cookie-based Supabase reads inside shared `"use cache"` — use `"use cache: private"` or `userId`-tagged caches.

### Frontend Additions & Generalizations Needed
1. **Dream Job Prompt + Background Affiliations + Application Profile**:
   - Top of [`components/config/config-workspace.tsx`](../components/config/config-workspace.tsx) (and `/onboarding` + quick pill on `/jobs`): **"My Dream Job"** textarea + live distilled rubric chips.
   - **My Background & Affiliations** card (schools, past employers like SMU, cities/orgs) so the agent automatically spots nonzero affinity with decision-makers.
   - **Application Profile** section (phone, city/state, LinkedIn URL, work auth, notice period) powering the AI Browser Prompt Generator.
2. **Split-Pane Outbound Review Queue**:
   - Dedicated queue view (inside `/inbox` or `/network` / Pipeline) with **Left Pane = Dossier** (role fit, connection/affinity tier, Exa hooks, Hunter verified contact, companion LinkedIn DM) and **Right Pane = Editable Draft + 1-Click Send** (recording `original_ai_body` vs. `final_body` for edit-learning).
3. **AI Browser Application Prompt Generator**:
   - 1-click button on [`job-swipe-up-drawer.tsx`](../components/jobs/job-swipe-up-drawer.tsx) and [`opportunity-detail-panel.tsx`](../components/pipeline/opportunity-detail-panel.tsx), plus a quick Paste-a-Job modal/panel with 1-click Copy & "Mark Applied".
4. **Generalize SWE Assumptions ([`lib/config/types.ts`](../lib/config/types.ts), [`lib/jobs/types.ts`](../lib/jobs/types.ts), [`lib/pipeline/data.ts`](../lib/pipeline/data.ts), [`lib/resumes/types.ts`](../lib/resumes/types.ts))**:
   - Replace SWE-only unions (`L5/L6/Staff`, `EquityPreference`, `Builder Memo`, hardcoded `ai-infra` tracks & `Systems & Platform` archetypes) with role-agnostic / EA-friendly defaults (`requiresHealthcare`, `employmentTypes`, `excludeAgencies`, `$50k–$250k` comp + hourly normalization, optional `dreamCompanies`).
   - Show dual **Fit × Conversion** scores + **Connection/Affinity** badges + EA verification pills (`True Remote`, `W-2 + Healthcare`, `Direct Hire`) on Job & Pipeline cards.
   - Replace mocked Unipile/GTM key fields in [`integrations-dialog.tsx`](../components/network/integrations-dialog.tsx) and [`settings-workspace.tsx`](../components/settings/settings-workspace.tsx) with **Gmail Sync + Daily Cap**, **LinkedIn `Connections.csv` Upload**, **Exa**, and **Hunter.io**.
5. **Data Hygiene Fixes**:
   - Standardize all salary columns to **full USD integers** (fixing `$k` vs. USD mismatch).
   - Unify disjoint IDs in [`lib/bagchase/canonical.ts`](../lib/bagchase/canonical.ts) onto `opportunities.id` UUID + atomic `user_counters` for `BC-XXX`.
   - Replace hardcoded relative date strings with UTC `timestamptz` + `profiles.timezone`.
   - Pass `modelChoice` and real uploaded file handles in [`components/ai/orion-chat.tsx`](../components/ai/orion-chat.tsx).

---

## 7. Phased Implementation Order

1. **Phase 1 — Foundation (Supabase Auth, Core Schema, Dream Job, Affiliations & Application Profile)**:
   - Install `@supabase/supabase-js`, `@supabase/ssr`, `zod`, `ai`, `@openrouter/ai-sdk-provider`, `exa-js`, `googleapis`.
   - Create Supabase SQL migrations (`pgvector` + `pg_trgm`, RLS, Storage buckets), `proxy.ts`, `/auth` & `/onboarding`.
   - Build the **Dream Job Prompt** + rubric distillation, **Background Affiliations** (SMU-style), **Application Profile**, **LinkedIn `Connections.csv` import**, and unified `profiles` / `search_configs` / `candidate_context_notes` / `agent_memory_rules`.
2. **Phase 2 — 3-Channel Discovery + Connections-First `Fit × Conversion` Scoring**:
   - Wire ATS JSON hydration + Exa ATS/general searches + LinkedIn Jobs aggregator + manual URL import.
   - Wire `Connections.csv` + `affiliations` cross-referencing, EA verification extraction, and `pgvector` + Dream Job dual-axis scoring (`fit_score × conversion_score`) + Memory Consolidator.
3. **Phase 3 — Split-Pane Outbound Queue, Hunter.io, Edit-Learning & Gmail Sequences**:
   - Wire Gmail OAuth 2.0 + encrypted tokens + `/api/cron/gmail-sync` (reply auto-stop + bounce detection) + deliverability-throttled `/api/cron/dispatch-scheduled`.
   - Wire Exa + Hunter.io decision-maker & email verification waterfall + **Split-Pane Outbound Review Queue** (Dossier left, Editable Draft + 1-Click Send right, companion LinkedIn DM) + **Draft Edit Style Diff Analyzer** (`original_ai_body` vs. `final_body` + `pgvector` sent-email few-shot retrieval).
4. **Phase 4 — AI Browser Prompt Generator, Core CRM, Resumes, Cover Letters, Dashboard & Goals**:
   - Wire **AI Browser Application Prompt Generator** (card button + Paste-a-Job tool).
   - Wire `opportunities` CRUD, Dashboard rollups & Morning Brief, Goals quotas & snapshots, Resume PDF/DOCX parsing + tailoring diffs, and streaming Cover Letters + Voice DNA.
5. **Phase 5 — Full Orion AI Agent & Global Drawer**:
   - Wire streaming OpenRouter chat (`fast`/`balanced`/`deep`), `@opportunity`/`@resume` hydration, read-only tools (including Exa research), and transactional `ai_action_proposals` execution + Undo.
