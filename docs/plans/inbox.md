# `/inbox` Implementation Plan — Gmail Sync, Split-Pane Outbound Queue, Sequences & Edit-to-Learn

> Aligned with [BagChase Backend Requirements & Architecture](../backend-requirements.md) (Agentic GTM Job-Search CRM).

---

## 1. Goal & Current State

### Goal
Transform `/inbox` from a static 10-thread SWE mock inbox into a live, Gmail-backed **Agentic Outbound & Reply Workspace** that combines:
1. **Live Gmail Two-Way Sync** via separate Google OAuth 2.0 (independent from Supabase Auth), `historyId` incremental sync, RFC 2822 reply threading, real attachments, drafts, snooze, and scheduled sends.
2. **Split-Pane Outbound Review Queue** where the agent pre-researches, verifies, and pre-drafts every outbound email + companion LinkedIn DM so the user reviews the full dossier on the left, tweaks if desired on the right, and hits **1-Click Send** (with staggered business-hour delivery, daily send cap, and Touch 2–3 enrollment).
3. **Edit-to-Learn Draft Loop** that captures `original_ai_body` vs. `final_body`, extracts concrete voice rules via a `fast` OpenRouter **Style Diff Analyzer** into `agent_memory_rules (category = 'outbound_voice')`, and embeds every sent email into `pgvector` for top-3 few-shot retrieval.
4. **Multi-Touch Sequence Automation with Reply Auto-Stop & Bounce Detection** so active sequences immediately cancel pending follow-ups the moment a prospect replies or bounces.

### Current Codebase State (Audited)

| File | Current Implementation & Mocked Behavior |
| :--- | :--- |
| [`app/inbox/page.tsx`](../../app/inbox/page.tsx) | Renders `<InboxWorkspace />` inside `<Suspense fallback={null}>` with no server-side Supabase data fetch or auth check. |
| [`lib/inbox/data.ts`](../../lib/inbox/data.ts) | Hardcodes `INITIAL_INBOX_THREADS` (10 SWE threads: Stripe, Anthropic, Linear, Modal, Ramp, Cursor, Mercury, Perplexity, Databricks, Scale AI, plus 1 Vercel draft and 1 Ramp snoozed thread), `DEFAULT_LABELS`, `QUICK_ATTACHMENTS` (`Alex_Rivera_*.pdf`), and `buildVoiceDraft()` (regex string replacement for `"Crisp" | "Warm" | "Technical"`). All timestamps (`"9:05 AM"`, `"Yesterday"`, `"Tomorrow, 9:00 AM"`) are plain display strings. |
| [`components/inbox/inbox-workspace.tsx`](../../components/inbox/inbox-workspace.tsx) | Holds `threads` and `labels` solely in React `useState`. `handleSync` runs a fake `window.setTimeout(..., 550)` updating `lastSyncedLabel` to `"just now"`. Resolves `?opportunity=` against hardcoded `CANONICAL_OPPORTUNITIES`. Undo stack stores full client arrays in memory. No Outbound Queue mode, no Gmail connection/reauth banner, and no sequence metadata. |
| [`components/inbox/thread-list.tsx`](../../components/inbox/thread-list.tsx) | Displays mocked threads, snooze/schedule strings (`"Later today, 4:00 PM"`), and local checkbox bulk actions. No sequence status pills (`Draft Ready`, `Sequenced`, `Auto-Stopped: Replied`, `Bounced`). |
| [`components/inbox/thread-reader.tsx`](../../components/inbox/thread-reader.tsx) | `downloadAttachmentStub()` synthesizes a plain-text `Blob` (`Attachment: <name> (<size>)`). Imports `INITIAL_PIPELINE_CARDS` for the "Link role" dropdown. Uses regex `buildVoiceDraft()` for "Use AI draft". `handleFileChange` stores file metadata only without uploading bytes. |
| [`components/inbox/compose-dialog.tsx`](../../components/inbox/compose-dialog.tsx) | Imports `INITIAL_PIPELINE_CARDS` and `CANDIDATE_PROFILE.email`. Creates local `thr-*` / `msg-*` IDs with client-only `composeIdCounter`. Schedule presets (`"In 2 hours"`, `"Tomorrow, 8:00 AM"`) are display strings rather than UTC `timestamptz` values. |
| [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) | Hardcodes `CANDIDATE_PROFILE` (Alex Rivera) and `CANONICAL_OPPORTUNITIES` (`opp-*` string IDs). `bagchaseHref.inbox` supports `thread`, `opportunity`, `composeTo`, `role`, but has no `folder` or `outbound` deep-link parameters. |

---

## 2. UI & UX Changes Required

### 2.1 Dedicated "Outbound Queue" Mode (Split-Pane Review Workspace)
Add **`Outbound Queue`** as the top-pinned item in the left folder rail of [`inbox-workspace.tsx`](../../components/inbox/inbox-workspace.tsx) (and the first item in the compact mobile/tablet folder strip), displaying a live badge count of `outreach_messages` with `status = 'draft_ready'`.

When `folder === "outbound"`, Pane 2 + Pane 3 switch into the **Split-Pane Outbound Review Queue** (retaining a slim queue navigation strip at the top showing `Item 1 of N · Sent today: 4/20`, previous/next arrows, and `J`/`K` keyboard navigation):

- **Left Pane — Account & Contact Dossier (`components/inbox/outbound-dossier-pane.tsx`)**:
  - **Opportunity Header**: Company, role title, link to `/pipeline?card=<uuid>`, and dual-axis score pills: **`Fit 92`** and **`Convert 88`**.
  - **EA Verification Pills**: Structured badges pulled from `opportunities` / `discovered_jobs`: `True Remote` (or state-restricted warning), `W-2 + Healthcare`, normalized comp range (e.g., `$105k–$125k`), and `Direct Hire` (or agency flag).
  - **Connection & Affinity Card**: Color-coded 4-tier badge (`1st-deg`, `2nd-deg bridge`, `Shared Affinity: SMU`, or `Cold`) with exact rationale from `contacts.affinity_reasons` / `contact_relationships` (e.g., *"Both attended SMU · Worked at SMU 2019–2022"* or *"2nd-degree via Jordan Hayes"*).
  - **Exa Research Hooks**: 2–3 concise bullet signals from `company_profiles.outreach_hooks` and `contacts.signals` showing *why* the draft references those hooks.
  - **Contact & Verification Strip**: Contact name, title, persona (`Target Executive`, `Chief of Staff`, `Head of People`, `Recruiter`), **Hunter.io email verification badge** (`Verified 96%`, `Accept-All`, `Unverified`, `Invalid — Send Blocked`, `Bounced`), and 1-click external LinkedIn profile link.
  - **Companion LinkedIn DM Card**: Pre-written short LinkedIn DM (`outreach_messages.companion_linkedin_dm`) with a 1-click **"Copy LinkedIn DM"** button and a **"Mark DM Sent"** toggle so she can run LinkedIn + cold email in tandem without touching any risky LinkedIn automation.

- **Right Pane — Pre-Drafted Editable Email & 1-Click Send (`components/inbox/outbound-draft-pane.tsx`)**:
  - **Editable Fields**: `To` (with Hunter status indicator), editable `Subject`, and plain-text `Body` textarea (monospace/clean prose, live word-count indicator e.g. `82 words`, and subtle `"Edited · Agent will learn your style"` cue when edit distance exceeds 10% from `original_ai_body`).
  - **Attachments Picker**: Pre-attaches the opportunity's recommended tailored resume PDF from `resume_variants` / `exports` Storage bucket (removable, with option to attach tailored cover letter or upload a file).
  - **Multi-Touch Sequence Drawer (Expandable)**: Preview of pre-drafted **Touch 2 (Day 3–4 in-thread bump)** and **Touch 3 (Day 7–8 polite close-the-loop)** with a toggle: **"Enroll Touch 2 & 3 (auto-stops on reply or bounce)"** (default ON) and editable touch bodies/day offsets.
  - **Action Footer**:
    - Primary button: **"Send & Next"** (`⌘↵`) — dispatches via Gmail (immediate or next staggered business-hour slot when queuing multiple items, respecting `daily_send_limit`), enrolls Touch 2–3 into `scheduled_emails`, records `final_body` vs. `original_ai_body`, triggers Edit-to-Learn if edited, and advances to the next queue item.
    - Secondary controls: **"Schedule"** (custom/preset UTC time), **"Regenerate"** (re-draft via OpenRouter `balanced` with voice rules + optional quick steering note like *"shorter"* or *"lead with SMU"*), **"Save Draft"**, and **"Skip / Next"**.
    - Guardrail state: If `contacts.email_verification_status === 'invalid'` or `bounced`, disable Send and show a 1-click **"Find/Verify Alternate Email"** button or **"Use LinkedIn DM Only"**.

### 2.2 Sequence Status Pills & Controls in Standard Mail Views
Extend [`thread-list.tsx`](../../components/inbox/thread-list.tsx) and [`thread-reader.tsx`](../../components/inbox/thread-reader.tsx) to surface sequence lifecycle state directly on threads linked to `sequence_enrollments`:
- **Pills in `ThreadList` & `ThreadReader` header**:
  - `Draft Ready` (primary subtle)
  - `Sequenced · Touch 2/3` (blue/primary with next send time tooltip)
  - `Auto-Stopped: Replied` (emerald badge — confirms remaining touches were automatically canceled)
  - `Bounced` (destructive badge — confirms sequence stopped & contact marked bounced)
  - `Paused` (amber badge)
- **Inline Sequence Strip in `ThreadReader`**: When an active or stopped enrollment exists for the thread, show a quiet contextual strip (matching the existing Snooze/Schedule strip style) with **"Pause Sequence"** / **"Resume"** / **"Cancel Remaining Touches"** buttons.

### 2.3 Gmail Connection & 7-Day Testing Mode Reconnect Banner
Add a slim banner component (`components/inbox/gmail-status-banner.tsx`) at the top of `InboxWorkspace`:
- **`status === 'disconnected'`**: *"Connect Gmail to sync replies, auto-stop sequences, and send from your personal inbox."* → **"Connect Gmail"** button (`GET /api/integrations/gmail/oauth/start?scope=full-send`).
- **`status === 'reauth_required'`**: *"Your Gmail session expired (Google Testing mode refreshes every 7 days). Pending sequences are safely paused until you reconnect."* → 1-click **"Reconnect Gmail"** button.
- **`permission_scope !== 'full-send'`**: When user clicks Send in Outbound Queue, Reply, or Compose, show inline incremental-scope upgrade prompt (*"Upgrade Gmail permission to Send"* → starts OAuth with `gmail.send` added).
- Footer rail link (`Gmail · <relative synced time>`) displays live `last_synced_at` and daily outbound quota (`sent_today / daily_send_limit`).

### 2.4 Real Mail Operations, AI Drafting, Attachments & Timezones
- **Replace `buildVoiceDraft()`** in [`thread-reader.tsx`](../../components/inbox/thread-reader.tsx): Clicking **"Use AI draft"** or switching voice style (`Crisp` / `Warm` / `Executive`) calls `POST /api/inbox/ai-reply` (OpenRouter `balanced` + ZDR, conditioned on `agent_memory_rules` + top-3 `pgvector` sent emails) with a streaming/loading state.
- **Replace `downloadAttachmentStub()`**: Clicking any inbound/outbound attachment calls `GET /api/inbox/attachments/[id]` which either fetches the Gmail attachment payload (`users.messages.attachments.get`) with `Content-Disposition: attachment` or redirects to a short-lived signed Supabase Storage URL.
- **Replace `QUICK_ATTACHMENTS` & `INITIAL_PIPELINE_CARDS`**: Hydrate quick attachments from the user's real `resume_variants` & `cover_letters` (`exports` bucket) and populate the "Link role" / Compose "Role" selects from live `opportunities`.
- **Replace all relative string dates**: Store and transmit ISO-8601 UTC `timestamptz` for `last_message_at`, `sent_at`, `snoozed_until`, `send_at`, and `follow_up_remind_at`. Format on the client using `profiles.timezone` (`Intl.DateTimeFormat`). Convert preset labels (`"Tomorrow, 9:00 AM"`, `"In 2 hours"`) to exact UTC timestamps in the user's timezone before calling the API.
- **Update [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts)**: Extend `bagchaseHref.inbox` to accept `folder?: MailFolder` (including `"outbound"`) and `outbound?: string` (`outreach_messages.id`) so `/jobs`, `/pipeline`, and `/network` can deep-link straight into a specific pre-drafted outbound review item.

---

## 3. Database Tables, Columns & RLS

All user-owned tables include `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` and enforce RLS:
```sql
ALTER TABLE <table_name> ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage own rows" ON <table_name>
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
```
Cron workers authenticate with `SUPABASE_SERVICE_ROLE_KEY` server-side.

### 3.1 Gmail Integration & Encrypted Secrets

```sql
CREATE TABLE connected_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gmail', 'exa_network', 'hunter', 'linkedin_jobs', 'linkedin_csv', 'unipile')),
  status text NOT NULL DEFAULT 'disconnected' CHECK (status IN ('connected', 'disconnected', 'reauth_required', 'error')),
  external_email text,
  permission_scope text DEFAULT 'read-only' CHECK (permission_scope IN ('read-only', 'draft-creation', 'full-send')),
  sync_cadence text DEFAULT '5m',
  sync_cursor text,                      -- Gmail historyId
  watch_expiration timestamptz,
  sync_lock_until timestamptz,           -- Distributed lease lock for cron/manual sync
  daily_send_limit int NOT NULL DEFAULT 20,
  config jsonb NOT NULL DEFAULT '{}'::jsonb, -- e.g. { sendWindowStart: "08:00", sendWindowEnd: "17:30", jitterMinSec: 300, jitterMaxSec: 900 }
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider)
);

-- SERVER-ONLY TABLE: RLS enabled with ZERO client policies (accessible only via service_role)
CREATE TABLE integration_secrets (
  integration_id uuid PRIMARY KEY REFERENCES connected_integrations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  encrypted_access_token text,           -- AES-256-GCM (v1:<iv_b64>:<tag_b64>:<ct_b64>) or Vault secret_id
  encrypted_refresh_token text,
  encrypted_api_key text,
  key_last4 text,
  token_expires_at timestamptz,
  granted_scopes text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE integration_secrets ENABLE ROW LEVEL SECURITY;
-- Intentionally NO policies on integration_secrets -> blocked for anon & authenticated roles.
```

### 3.2 Email Mirror (`email_labels`, `email_threads`, `email_messages`, `email_attachments`, `ignored_gmail_threads`)

```sql
CREATE TABLE email_labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  gmail_label_id text,
  color text,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

CREATE TABLE email_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  gmail_thread_id text,                  -- NULL for local-only unsent drafts
  gmail_draft_id text,
  opportunity_id uuid REFERENCES opportunities(id) ON DELETE SET NULL,
  contact_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  subject text NOT NULL DEFAULT '(no subject)',
  snippet text NOT NULL DEFAULT '',
  from_name text NOT NULL DEFAULT '',
  from_email text NOT NULL DEFAULT '',
  from_role text NOT NULL DEFAULT '',
  to_emails text[] NOT NULL DEFAULT '{}',
  cc_emails text[] NOT NULL DEFAULT '{}',
  bcc_emails text[] NOT NULL DEFAULT '{}',
  unread boolean NOT NULL DEFAULT false,
  starred boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  trashed boolean NOT NULL DEFAULT false,
  is_draft boolean NOT NULL DEFAULT false,
  draft_body text,
  snoozed_until timestamptz,
  needs_reply boolean NOT NULL DEFAULT false,
  follow_up_remind_at timestamptz,
  labels text[] NOT NULL DEFAULT '{}',
  ai_category text,                      -- 'offer' | 'interview' | 'recruiter' | 'warm_intro' | 'rejection' | 'application_ack' | 'bounce' | 'other'
  detected_signal jsonb,                 -- { summary, suggestedStage, applied, confidence }
  suggested_draft text,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, gmail_thread_id)
);
CREATE INDEX idx_email_threads_user_folder ON email_threads (user_id, trashed, archived, is_draft, last_message_at DESC);
CREATE INDEX idx_email_threads_snoozed ON email_threads (snoozed_until) WHERE snoozed_until IS NOT NULL;
CREATE INDEX idx_email_threads_opportunity ON email_threads (user_id, opportunity_id);

CREATE TABLE email_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  thread_id uuid NOT NULL REFERENCES email_threads(id) ON DELETE CASCADE,
  gmail_message_id text,
  rfc_message_id text,                   -- RFC 2822 Message-ID header for In-Reply-To
  in_reply_to text,
  references_header text,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender_name text NOT NULL,
  sender_email text NOT NULL,
  sender_role text,
  to_emails text[] NOT NULL DEFAULT '{}',
  cc_emails text[] NOT NULL DEFAULT '{}',
  bcc_emails text[] NOT NULL DEFAULT '{}',
  body_text text NOT NULL DEFAULT '',
  body_html_sanitized text,              -- Optional fallback if plain-text absent
  is_bounce boolean NOT NULL DEFAULT false,
  sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, gmail_message_id)
);
CREATE INDEX idx_email_messages_thread_sent ON email_messages (thread_id, sent_at ASC);

CREATE TABLE email_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES email_messages(id) ON DELETE CASCADE,
  gmail_attachment_id text,              -- Populated for inbound Gmail attachments
  storage_bucket text,                   -- 'document-uploads' or 'exports' for outbound/cached attachments
  storage_path text,
  filename text NOT NULL,
  mime_type text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes bigint NOT NULL DEFAULT 0,
  kind text NOT NULL DEFAULT 'file' CHECK (kind IN ('pdf', 'doc', 'md', 'file')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_email_attachments_message ON email_attachments (message_id);

CREATE TABLE ignored_gmail_threads (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  gmail_thread_id text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, gmail_thread_id)
);
```

### 3.3 Scheduled Sends, Multi-Touch Sequences & Edit-to-Learn Outbound Messages

```sql
CREATE TABLE outreach_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  steps jsonb NOT NULL,                  -- [{ stepIndex: 0, delayDays: 0, kind: "initial" }, { stepIndex: 1, delayDays: 3, kind: "in_thread_bump" }, { stepIndex: 2, delayDays: 7, kind: "close_loop" }]
  stop_on_reply boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sequence_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sequence_id uuid REFERENCES outreach_sequences(id) ON DELETE SET NULL,
  opportunity_id uuid REFERENCES opportunities(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  thread_id uuid REFERENCES email_threads(id) ON DELETE SET NULL,
  current_step int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft_ready' CHECK (
    status IN ('draft_ready', 'active', 'paused', 'replied', 'completed', 'bounced', 'canceled')
  ),
  enrolled_at timestamptz,
  stopped_reason text,                   -- e.g. 'inbound_reply_on_thread' | 'inbound_reply_from_contact' | 'mailer_daemon_bounce' | 'manual_cancel'
  stopped_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_seq_enrollments_active ON sequence_enrollments (user_id, status) WHERE status IN ('draft_ready', 'active');
CREATE INDEX idx_seq_enrollments_contact ON sequence_enrollments (user_id, contact_id);
CREATE INDEX idx_seq_enrollments_thread ON sequence_enrollments (user_id, thread_id) WHERE thread_id IS NOT NULL;

CREATE TABLE scheduled_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  thread_id uuid REFERENCES email_threads(id) ON DELETE SET NULL,
  enrollment_id uuid REFERENCES sequence_enrollments(id) ON DELETE CASCADE,
  outreach_message_id uuid,              -- Linked below after outreach_messages creation
  step_index int,                        -- 0 = Touch 1, 1 = Touch 2, 2 = Touch 3
  reply_mode text NOT NULL DEFAULT 'new' CHECK (reply_mode IN ('new', 'reply', 'reply-all', 'forward')),
  to_emails text[] NOT NULL,
  cc_emails text[] NOT NULL DEFAULT '{}',
  bcc_emails text[] NOT NULL DEFAULT '{}',
  subject text NOT NULL,
  body_text text NOT NULL,
  attachment_storage_paths jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{ bucket, path, filename, mimeType }]
  send_at timestamptz NOT NULL,
  follow_up_remind_at timestamptz,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'canceled', 'failed')),
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_scheduled_emails_due ON scheduled_emails (status, send_at ASC) WHERE status = 'pending';
CREATE INDEX idx_scheduled_emails_enrollment ON scheduled_emails (enrollment_id) WHERE status = 'pending';

CREATE TABLE outreach_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  recipient_contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, -- Bridge contact for 2nd-deg intros, else target
  opportunity_id uuid REFERENCES opportunities(id) ON DELETE SET NULL,
  enrollment_id uuid REFERENCES sequence_enrollments(id) ON DELETE SET NULL,
  email_thread_id uuid REFERENCES email_threads(id) ON DELETE SET NULL,
  step_index int NOT NULL DEFAULT 0,
  mode text NOT NULL DEFAULT 'direct' CHECK (mode IN ('direct', 'warm-intro', 'referral', 'shared-affinity', 'follow-up')),
  voice_profile text DEFAULT 'default',
  channel text NOT NULL DEFAULT 'gmail' CHECK (channel IN ('gmail', 'linkedin_dm', 'manual')),
  -- Edit-to-Learn fields
  original_ai_subject text NOT NULL DEFAULT '',
  original_ai_body text NOT NULL DEFAULT '',
  final_subject text,
  final_body text,
  edit_distance_ratio real,              -- 0.0 (unedited) to 1.0 (completely rewritten)
  style_diff_analyzed boolean NOT NULL DEFAULT false,
  embedding vector(1536),                -- Embedded final_body for top-3 pgvector few-shot retrieval
  -- Companion LinkedIn DM
  companion_linkedin_dm text,
  linkedin_dm_copied_at timestamptz,
  linkedin_dm_sent_at timestamptz,
  -- Follow-up previews (Touch 2 & 3 stored on Touch 1 draft_ready row until enrolled)
  followup_drafts jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft_ready' CHECK (status IN ('draft_ready', 'queued', 'sent', 'replied', 'bounced', 'skipped')),
  sent_at timestamptz,
  replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE scheduled_emails
  ADD CONSTRAINT fk_scheduled_outreach_msg
  FOREIGN KEY (outreach_message_id) REFERENCES outreach_messages(id) ON DELETE SET NULL;

CREATE INDEX idx_outreach_messages_queue ON outreach_messages (user_id, status, created_at DESC) WHERE status = 'draft_ready';
CREATE INDEX idx_outreach_messages_embedding ON outreach_messages
  USING hnsw (embedding vector_cosine_ops) WHERE embedding IS NOT NULL AND status IN ('sent', 'replied');
```

### 3.4 Shared Edit-to-Learn Memory Table Reference
The Style Diff Analyzer writes extracted outbound writing rules into the shared `agent_memory_rules` table defined in [`docs/backend-requirements.md`](../backend-requirements.md):
- `category = 'outbound_voice'`
- `origin = 'draft_edit'`
- `summary`: e.g. `"Drops 'Hope you're doing well' and opens immediately with the shared SMU or Exa hook."`
- `evidence_count`: incremented whenever subsequent edits reinforce an existing rule.
- `active`: user-editable/toggleable in `/config` → Writing & Voice.

---

## 4. API Routes, Server Actions & Cron Jobs

### 4.1 Gmail OAuth 2.0 Routes (Separate from Supabase Auth)

| Route | Method | Behavior |
| :--- | :--- | :--- |
| `/api/integrations/gmail/oauth/start` | `GET` | Authenticates Supabase user; accepts `?scope=read-only|draft-creation|full-send&returnTo=/inbox`. Generates signed CSRF `state` in an `HttpOnly`, `SameSite=Lax` cookie and redirects to Google OAuth consent with `access_type=offline`, `prompt=consent`, `include_granted_scopes=true`. Maps scopes: `read-only` → `gmail.readonly`, `draft-creation` → `+ gmail.compose`, `full-send` → `+ gmail.send + gmail.modify`. |
| `/api/integrations/gmail/oauth/callback` | `GET` | Verifies CSRF `state`, exchanges `code` via `googleapis` `OAuth2Client`, reads Gmail profile (`users.getProfile`) for `external_email` and initial `historyId`, encrypts `access_token` & `refresh_token` via AES-256-GCM into `integration_secrets`, upserts `connected_integrations (status='connected')`, kicks off bounded initial sync (last 30 days of job-related/known-contact threads), and redirects to `returnTo`. |
| `/api/integrations/gmail/disconnect` | `POST` | Revokes Google token, deletes row in `integration_secrets`, sets `connected_integrations.status = 'disconnected'`, and pauses any `active` `sequence_enrollments`. |

### 4.2 Inbox CRUD, Attachments & AI Reply Routes

| Route | Method | Behavior |
| :--- | :--- | :--- |
| `/api/inbox/threads` | `GET` | Query params: `folder`, `label`, `quickFilter`, `q`, `cursor`, `limit`. Returns threads hydrated with linked `opportunities` summary (`fit_score`, `conversion_score`, `stage`, `comp_range`), `sequence_enrollments` status pill, folder counts, and Gmail `connected_integrations` health + daily send counter. |
| `/api/inbox/threads/[id]` | `GET` / `PATCH` | `GET`: full message stack + attachments + active enrollment details. `PATCH`: mutates `unread`, `starred`, `archived`, `trashed`, `snoozed_until` (UTC ISO), `needs_reply`, `labels`, `opportunity_id`, `stage` (syncs to `opportunities.stage` + logs `stage_transitions`), `applyDetectedSignal`, or `sequenceAction` (`pause` / `resume` / `cancel`). Mirrors read/archive/trash/star/label changes back to Gmail (`users.threads.modify` / `trash`) when `gmail.modify` is granted. |
| `/api/inbox/threads/bulk` | `POST` | Atomic bulk action (`read`, `unread`, `archive`, `snooze`, `label`, `trash`, `restore`, `empty_trash`) across `threadIds[]` + batch Gmail modify. |
| `/api/inbox/sync` | `POST` | Manual sync button handler. Acquires `sync_lock_until` lease (60s), executes `syncGmailForUser(userId)`, and returns `{ syncedCount, newReplies, autoStoppedSequences, lastSyncedAt }`. |
| `/api/inbox/send` | `POST` | Handles Reply, Reply-All, Forward, and New Compose. Validates recipient emails & Hunter `invalid` block. If `scheduledFor` is null: checks `daily_send_limit`, builds RFC 2822 plain-text-first MIME (`In-Reply-To`, `References`, `Message-ID`, `threadId`, MIME attachments fetched from Supabase Storage), sends via `gmail.users.messages.send`, inserts `email_messages`, updates `email_threads` & `opportunities.last_activity_at`. If `scheduledFor` is set: inserts into `scheduled_emails (status='pending')`. |
| `/api/inbox/drafts` | `POST` / `PATCH` / `DELETE` | Persists drafts to `email_threads (is_draft=true)` and mirrors to Gmail `users.drafts.create/update/delete` when `gmail.compose` scope is present. |
| `/api/inbox/attachments/upload` | `POST` | Accepts multipart file upload (max 10 MB), stores in private `document-uploads/${userId}/attachments/${uuid}-${safeName}`, returns `{ bucket, path, filename, sizeBytes, mimeType, kind }`. |
| `/api/inbox/attachments/[id]` | `GET` | Verifies ownership via RLS; if `storage_path` exists returns 60s signed Storage URL or streams bytes; if `gmail_attachment_id` exists calls `gmail.users.messages.attachments.get`, decodes base64url, and streams with `Content-Disposition: attachment; filename="..."` and `X-Content-Type-Options: nosniff`. |
| `/api/inbox/ai-reply` | `POST` | Generates contextual reply draft using OpenRouter **`balanced`** with **ZDR enforced** (`provider: { data_collection: "deny" }`). Prompt includes thread history, linked `opportunities` context, active `agent_memory_rules (category='outbound_voice')`, and top-3 similar sent emails from `outreach_messages` via `pgvector`. |

### 4.3 Split-Pane Outbound Queue & Edit-to-Learn Routes

| Route | Method | Behavior |
| :--- | :--- | :--- |
| `/api/outbound/queue` | `GET` | Returns all `outreach_messages` where `status = 'draft_ready'` ordered by `opportunities.priority_score DESC`, joined with full left-pane Dossier (`opportunities` Fit/Conversion/EA verification flags, `contacts` tier/affinity/Hunter status/signals, `company_profiles.outreach_hooks`, `contact_relationships` bridge info, `followup_drafts`, and `companion_linkedin_dm`). |
| `/api/outbound/[id]/send` | `POST` | Payload: `{ finalSubject, finalBody, attachments, sendMode: 'now' | 'staggered' | 'scheduled', scheduledAt?, enrollFollowUps: boolean, followupDrafts?, companionDmSent?: boolean }`. 1. Hard-blocks if `contacts.email_verification_status IN ('invalid', 'bounced')`. 2. Computes `edit_distance_ratio` (normalized Levenshtein/word-diff between `original_ai_body` and `final_body`). 3. Updates `outreach_messages` with `final_subject`, `final_body`, `edit_distance_ratio`. 4. Sends Touch 1 immediately (if under `daily_send_limit` & `sendMode === 'now'`) or inserts staggered `scheduled_emails (step_index = 0)`. 5. If `enrollFollowUps === true`, activates `sequence_enrollments (status = 'active')` and inserts Touch 2 (Day +3–4) & Touch 3 (Day +7–8) into `scheduled_emails` with randomized business-hour timestamps. 6. Updates `contacts.outreach_status = 'Sequenced'` and `opportunities.stage = 'Outreach'` (if currently `Saved`/`Applied`). 7. Fires async `analyzeOutboundEditAndEmbed(outreachMessageId)` via Next.js `after()`. |
| `/api/outbound/[id]/regenerate` | `POST` | Re-generates Touch 1–3 + companion LinkedIn DM using OpenRouter **`balanced`** conditioned on `writing_style_rules`, top-3 `pgvector` sent emails, Exa hooks, and optional user instruction (`hint`). Updates `original_ai_subject` and `original_ai_body`. |
| `/api/outbound/[id]/skip` | `POST` | Marks `outreach_messages.status = 'skipped'` and `sequence_enrollments.status = 'canceled'`. |
| `/api/outbound/[id]/dm-status` | `PATCH` | Records `linkedin_dm_copied_at` / `linkedin_dm_sent_at` and logs an `opportunity_activities` event. |
| `lib/inbox/style-diff.ts` | Internal (`after()`) | **Edit-to-Learn Pipeline**: 1. Generates `vector(1536)` embedding of `final_body` and saves to `outreach_messages.embedding`. 2. If `edit_distance_ratio >= 0.10`, invokes OpenRouter **`fast`** (`Style Diff Analyzer`) comparing `original_ai_subject/body` vs `final_subject/body` alongside existing `agent_memory_rules (category='outbound_voice')` → outputs structured JSON `{ newRules[], reinforcedRuleIds[], supersededRuleIds[] }` → upserts into `agent_memory_rules (category='outbound_voice', origin='draft_edit')` and sets `style_diff_analyzed = true`. |

### 4.4 Vercel Cron Jobs (`vercel.json`)

All cron routes verify `Authorization: Bearer ${CRON_SECRET}` (constant-time compare) and operate per-user with lease locks so overlapping runs are no-ops.

| Route | Schedule | Core Algorithm & Guarantees |
| :--- | :--- | :--- |
| `/api/cron/gmail-sync` | `*/5 * * * *` | 1. Select `connected_integrations WHERE provider = 'gmail' AND status = 'connected' AND (sync_lock_until IS NULL OR sync_lock_until < now())`. 2. Atomically claim lease (`sync_lock_until = now() + interval '4 minutes'`). 3. Refresh OAuth access token if expired; on `invalid_grant` (7-day Testing mode expiry), set `status = 'reauth_required'`, pause active enrollments, and skip. 4. Call `gmail.users.history.list({ startHistoryId: sync_cursor })`; if Gmail returns `404` (stale `historyId`), fall back to bounded 14-day `messages.list` resync. 5. Upsert `email_threads`, `email_messages`, `email_attachments` idempotently via `ON CONFLICT (user_id, gmail_message_id)`. 6. **Bounce Detection**: For inbound messages matching `mailer-daemon@`, `postmaster@`, `Auto-Submitted: auto-replied`, or RFC 3464 DSN `5.x.x` status → set `is_bounce = true`, pause/stop matching `sequence_enrollments (status = 'bounced')`, cancel all `pending` `scheduled_emails`, and set `contacts.email_verification_status = 'bounced'`, `contacts.outreach_status = 'Bounced'`. 7. **Reply Detection & Auto-Stop**: For any non-bounce inbound message whose `gmail_thread_id` OR `sender_email` (or same domain + linked opportunity) matches an `active` `sequence_enrollments` row → **immediately** `UPDATE scheduled_emails SET status = 'canceled' WHERE enrollment_id = $1 AND status = 'pending'`, set `sequence_enrollments.status = 'replied'`, `stopped_reason = 'inbound_reply'`, `stopped_at = now()`, set `outreach_messages.status = 'replied'`, `contacts.outreach_status = 'Replied'`, `opportunities.responded = true`. 8. **AI Classification (ZDR)**: Call OpenRouter `fast` (`data_collection: "deny"`) to classify thread (`offer` / `interview` / `recruiter` / `rejection`), populate `detected_signal`, propose/apply `Interviewing`/`Offer`/`Lost` stage move per autonomy settings, and pre-draft a reply. 9. Feed new external correspondents to `mineGmailCorrespondents()` for `/network`. 10. Advance `sync_cursor = newHistoryId`, clear `sync_lock_until`. |
| `/api/cron/dispatch-scheduled` | `*/2 * * * *` | 1. **Unsnooze**: `UPDATE email_threads SET snoozed_until = NULL, unread = true WHERE snoozed_until <= now()`. 2. **Daily Cap & Window Check**: For each user with due `scheduled_emails`, verify `connected_integrations.status = 'connected'`, verify current time in `profiles.timezone` is within business hours (for sequence touches; explicit user-scheduled replies send on time), and verify `sent_today < daily_send_limit` (count `email_messages` where `direction='outbound'` sent since local midnight). 3. **Atomic Claim**: Run SQL RPC `claim_due_scheduled_emails(p_limit int)` using `SELECT id FROM scheduled_emails WHERE status = 'pending' AND send_at <= now() ORDER BY send_at ASC FOR UPDATE SKIP LOCKED` → `UPDATE ... SET status = 'processing', attempts = attempts + 1 RETURNING *`. 4. **Pre-Send Re-Check**: Re-verify `sequence_enrollments.status = 'active'` (guards against race with reply auto-stop) and `contacts.email_verification_status NOT IN ('invalid', 'bounced')`. 5. **Deliverability-Safe MIME Send**: Construct plain-text-first RFC 2822 email (no tracking pixels, no marketing HTML wrapper; for Touch 2/3 attach `In-Reply-To` + `References` + `threadId` from Touch 1). Send via Gmail API. 6. Mark `scheduled_emails.status = 'sent'`, insert `email_messages`, update `sequence_enrollments.current_step` (mark `'completed'` if final step), and stagger any remaining same-user sequence touches by 5–15 min random jitter. On transient 429/5xx error with `attempts < 3`, reset `status = 'pending'` with exponential backoff; else `'failed'`. |
| `/api/cron/follow-up-nudges` | `0 * * * *` | Finds `email_threads` where `follow_up_remind_at <= now()` or outbound threads awaiting reply past `search_configs.follow_up_{application,recruiter,interview}_days` without an active sequence. Sets `needs_reply = true`, generates a concise bump `suggested_draft` via OpenRouter `fast` (ZDR), clears `follow_up_remind_at`, and inserts a reminder row in `tasks`. |
| `/api/cron/prepare-outbound` | `20 */6 * * *` | Selects top-priority / newly promoted `opportunities` without an existing `sequence_enrollments` row (respecting per-run budget). Runs Exa company/exec research + decision-maker & 4-tier affinity lookup + Hunter.io Email Finder/Verifier (shared with `/network` pipeline), then calls OpenRouter `balanced` (with `agent_memory_rules (category='outbound_voice')` + top-3 `pgvector` sent emails) to pre-draft Touch 1, Touch 2–3 (`followup_drafts`), and `companion_linkedin_dm` into `outreach_messages (status = 'draft_ready')` + `sequence_enrollments (status = 'draft_ready')`. |

---

## 5. Next.js 16 Compatibility & Security

1. **Next.js 16 `cacheComponents: true` + `partialPrefetching: true`** ([`next.config.ts`](../../next.config.ts)):
   - Keep `app/inbox/page.tsx` wrapping an async Server Component (`InboxServerLoader`) inside `<Suspense fallback={<InboxSkeleton />}>`.
   - Perform all `cookies()` / `@supabase/ssr` queries inside that `<Suspense>` boundary. Never place user-scoped Gmail or outbound queue queries inside a shared `"use cache"` function; use dynamic per-request fetching or `"use cache: private"` with `cacheTag(\`inbox-${userId}\`)`.
   - Use Next.js `after()` (from `next/server`) for post-send **Style Diff Analyzer** + `pgvector` embedding so 1-Click Send responds in <500ms.
2. **OpenRouter Zero Data Retention (ZDR) on Gmail Data**:
   - Create a dedicated helper `createZdrOpenRouterCall()` in `lib/ai/openrouter.ts` that forces `provider: { data_collection: "deny" }` on **every** OpenRouter request that includes Gmail bodies, snippets, subjects, or email addresses (`/api/inbox/ai-reply`, `/api/cron/gmail-sync`, `/api/cron/follow-up-nudges`, Style Diff Analyzer).
3. **Token Encryption (`integration_secrets`)**:
   - Encrypt `access_token` and `refresh_token` with **AES-256-GCM** using a 32-byte server env key `INTEGRATION_ENCRYPTION_KEY` (unique 12-byte IV per write + GCM auth tag), or store via Supabase Vault.
   - `integration_secrets` has RLS enabled with **zero** client policies and is only queried through `createSupabaseAdminClient()` (`SUPABASE_SERVICE_ROLE_KEY`). Tokens are never serialized to Client Components or logs.
4. **Idempotent Sync & Atomic Sequence Claims**:
   - `UNIQUE (user_id, gmail_thread_id)` and `UNIQUE (user_id, gmail_message_id)` make repeated Gmail syncs strictly idempotent.
   - `sync_lock_until` prevents concurrent manual + cron syncs for the same mailbox.
   - `claim_due_scheduled_emails` uses `FOR UPDATE SKIP LOCKED` + a pre-send `sequence_enrollments.status = 'active'` check so overlapping cron triggers never double-send or race past a newly detected reply.
5. **Personal Gmail Deliverability & Testing-Mode Safety**:
   - Plain-text-first MIME (`Content-Type: text/plain; charset="UTF-8"` or `multipart/mixed` when attaching resumes) — zero open-tracking pixels, zero click-wrapping links, zero marketing HTML wrappers.
   - Hard server-side send block when `contacts.email_verification_status IN ('invalid', 'bounced')`.
   - Enforce `daily_send_limit` (default `20/day`) and business-hour jitter in `/api/cron/dispatch-scheduled`.
   - Gracefully catch Google `invalid_grant` (7-day Testing mode token expiry) → mark `status = 'reauth_required'`, pause sequences, and surface the 1-click Reconnect Gmail banner.
6. **Input & Attachment Hygiene**:
   - Validate all route payloads with `zod`.
   - Sanitize RFC 2822 headers (`Subject`, `To`, `Cc`, `Bcc`) by stripping `\r` and `\n` to prevent CRLF header injection.
   - Stream inbound Gmail attachments with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`; render message bodies as plain text (or DOMPurify-sanitized HTML in a sandboxed container if HTML fallback is ever shown).

---

## 6. Exact Files to Create / Modify

### Files to Create
- **Migrations & SQL**:
  - `supabase/migrations/20260101000010_inbox_and_sequences.sql` — `connected_integrations`, `integration_secrets`, `email_labels`, `email_threads`, `email_messages`, `email_attachments`, `ignored_gmail_threads`, `outreach_sequences`, `sequence_enrollments`, `scheduled_emails`, `outreach_messages`, RLS policies, HNSW `pgvector` index, and `claim_due_scheduled_emails()` RPC.
- **Server Libraries**:
  - `lib/security/crypto.ts` — AES-256-GCM encrypt/decrypt utilities for `integration_secrets`.
  - `lib/gmail/oauth.ts` — Google OAuth 2.0 client, incremental scope builder, token refresh + `invalid_grant` handler.
  - `lib/gmail/mime.ts` — CRLF-safe RFC 2822 plain-text / multipart attachment builder & `In-Reply-To`/`References` threader.
  - `lib/gmail/sync.ts` — `syncGmailForUser()` (`historyId` incremental sync, reply auto-stop, bounce detector, ZDR classifier).
  - `lib/inbox/style-diff.ts` — Edit distance calculator, OpenRouter `fast` Style Diff Analyzer → `agent_memory_rules`, and `pgvector` sent-email embedding + top-3 similarity retrieval (`match_sent_outreach_messages` RPC).
  - `lib/inbox/queries.ts` — Server-side Supabase loaders for initial `/inbox` render & Outbound Queue hydration.
  - `lib/inbox/types.ts` — Shared TypeScript types for `EmailThread`, `OutboundQueueItem`, `SequenceStatus`, `GmailHealth` (replacing mock-only types in `lib/inbox/data.ts`).
- **API Routes**:
  - `app/api/integrations/gmail/oauth/start/route.ts`
  - `app/api/integrations/gmail/oauth/callback/route.ts`
  - `app/api/integrations/gmail/disconnect/route.ts`
  - `app/api/inbox/threads/route.ts`
  - `app/api/inbox/threads/[id]/route.ts`
  - `app/api/inbox/threads/bulk/route.ts`
  - `app/api/inbox/sync/route.ts`
  - `app/api/inbox/send/route.ts`
  - `app/api/inbox/drafts/route.ts`
  - `app/api/inbox/attachments/upload/route.ts`
  - `app/api/inbox/attachments/[id]/route.ts`
  - `app/api/inbox/ai-reply/route.ts`
  - `app/api/outbound/queue/route.ts`
  - `app/api/outbound/[id]/send/route.ts`
  - `app/api/outbound/[id]/regenerate/route.ts`
  - `app/api/outbound/[id]/skip/route.ts`
  - `app/api/outbound/[id]/dm-status/route.ts`
  - `app/api/cron/gmail-sync/route.ts`
  - `app/api/cron/dispatch-scheduled/route.ts`
  - `app/api/cron/follow-up-nudges/route.ts`
  - `app/api/cron/prepare-outbound/route.ts`
- **UI Components**:
  - `components/inbox/gmail-status-banner.tsx` — Disconnected / 7-day Testing-mode reconnect / scope-upgrade banner.
  - `components/inbox/outbound-queue-view.tsx` — Split-Pane Outbound Queue coordinator (queue nav strip + left/right panes + keyboard flow).
  - `components/inbox/outbound-dossier-pane.tsx` — Left pane: Fit/Conversion/EA pills, 4-tier Connection/Affinity card, Exa hooks, Hunter badge, Companion LinkedIn DM copy box.
  - `components/inbox/outbound-draft-pane.tsx` — Right pane: editable subject/body, attachments, expandable Touch 2–3 preview, 1-Click Send & Next, Regenerate, Skip.
  - `components/inbox/sequence-status-pill.tsx` — Shared status pill (`Draft Ready`, `Sequenced`, `Auto-Stopped: Replied`, `Bounced`, `Paused`).
  - `components/inbox/inbox-skeleton.tsx` — `<Suspense>` fallback matching the 3-pane workspace layout.

### Files to Modify
- [`app/inbox/page.tsx`](../../app/inbox/page.tsx) — Load initial threads, Outbound Queue, opportunities, resume attachments, and Gmail status via server component inside `<Suspense fallback={<InboxSkeleton />}>`.
- [`components/inbox/inbox-workspace.tsx`](../../components/inbox/inbox-workspace.tsx) — Add `"outbound"` folder & Split-Pane view, mount `GmailStatusBanner`, replace local `useState(INITIAL_INBOX_THREADS)` and fake `setTimeout` sync with live API/optimistic mutations, persist undoable actions via API.
- [`components/inbox/thread-list.tsx`](../../components/inbox/thread-list.tsx) — Render `SequenceStatusPill` per thread and format UTC `last_message_at` / `snoozed_until` using user timezone.
- [`components/inbox/thread-reader.tsx`](../../components/inbox/thread-reader.tsx) — Replace `downloadAttachmentStub` with real `/api/inbox/attachments/[id]`, replace `buildVoiceDraft` with `/api/inbox/ai-reply`, replace `INITIAL_PIPELINE_CARDS` & `QUICK_ATTACHMENTS` with live props, add Sequence status strip + pause/resume controls, upload real attachments.
- [`components/inbox/compose-dialog.tsx`](../../components/inbox/compose-dialog.tsx) — Wire to `/api/inbox/send`, `/api/inbox/drafts`, `/api/inbox/attachments/upload`, live opportunities list, real UTC schedule picker, and Hunter warning if recipient is invalid.
- [`lib/inbox/data.ts`](../../lib/inbox/data.ts) — Remove hardcoded Alex Rivera threads/attachments/regex drafting; keep only shared constants (`DEFAULT_LABELS`, timezone-aware preset resolvers) or deprecate in favor of `lib/inbox/types.ts`.
- [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) — Add `folder` and `outbound` params to `bagchaseHref.inbox`.
- `vercel.json` — Register `/api/cron/dispatch-scheduled`, `/api/cron/gmail-sync`, `/api/cron/follow-up-nudges`, and `/api/cron/prepare-outbound`.

---

## 7. Verification Checklist

- [ ] **OAuth & Reconnect Flow**: Complete Gmail OAuth (`read-only` → upgrade to `full-send`), verify `integration_secrets` stores AES-256-GCM ciphertext and returns `0` rows to an authenticated Supabase browser client (RLS check). Simulate `invalid_grant` → verify `status = 'reauth_required'`, pending sequences pause, and **Reconnect Gmail** banner appears.
- [ ] **Incremental Sync & Threading**: Send a reply from `/inbox` → confirm `In-Reply-To` and `References` keep it inside the same Gmail thread on the recipient's client; verify `/api/cron/gmail-sync` advances `sync_cursor` (`historyId`) and handles duplicate runs idempotently.
- [ ] **Split-Pane Outbound Queue**: Open `/inbox?folder=outbound` → confirm Left Pane renders Fit/Conversion scores, EA pills, 4-tier Affinity card, Exa hooks, Hunter status, and Companion LinkedIn DM copy action; confirm Right Pane sends Touch 1 and schedules Touch 2 & 3 with business-hour jitter.
- [ ] **Reply Auto-Stop & Bounce Detection**: Reply from a test recipient inbox to an active Touch 1 email → trigger `/api/cron/gmail-sync` → verify all `pending` `scheduled_emails` for that enrollment flip to `canceled`, `sequence_enrollments.status = 'replied'`, `opportunities.responded = true`, and `Auto-Stopped: Replied` pill displays. Repeat with a simulated `mailer-daemon` bounce → verify `status = 'bounced'` and `contacts.email_verification_status = 'bounced'`.
- [ ] **Edit-to-Learn Draft Loop**: Edit >15% of an AI-drafted outbound email and click **Send** → verify `original_ai_body`, `final_body`, `edit_distance_ratio`, and `embedding` persist on `outreach_messages`, and that the `fast` OpenRouter Style Diff Analyzer inserts/reinforces a rule in `agent_memory_rules (category = 'outbound_voice')` which is then retrieved on the next draft generation.
- [ ] **Deliverability & Atomic Dispatch**: Trigger two concurrent requests to `/api/cron/dispatch-scheduled` with a due email → verify `FOR UPDATE SKIP LOCKED` sends exactly once, respects `daily_send_limit`, blocks `invalid` Hunter addresses, and emits plain-text-first MIME with no tracking pixels.
- [ ] **Attachments & Timezones**: Upload a real PDF resume, send via Gmail, and download an inbound Gmail PDF attachment without stubbed text blobs. Verify snooze/schedule timestamps match `profiles.timezone`.
- [ ] **Next.js 16 Build**: Run `npm run build` with `cacheComponents: true` and `partialPrefetching: true` enabled — verify zero dynamic-access outside `<Suspense>` errors on `/inbox`.
