# Orion AI (`/orion`) & Global `AiDrawer` Implementation Plan

> Aligned with [`docs/backend-requirements.md`](../backend-requirements.md) — **Agentic GTM Job-Search CRM** architecture (Supabase SQL/RLS/Storage/`pgvector`, OpenRouter `fast`/`balanced`/`deep` streaming + tool calling + ZDR, Exa `search_company_web` research tool, human-in-the-loop `ai_action_proposals` with transactional execution & Undo respecting `autonomy_settings`).

---

## 1. Goal & Current State

### Goal
Turn `/orion` and the global slide-in `AiDrawer` into a live, streaming agentic copilot backed by Supabase persistence, OpenRouter tiered routing (`fast` / `balanced` / `deep`), Supabase Storage file uploads + server-side text extraction, server-hydrated `@opportunity` / `@resume` (plus `@contact` / `@job`) context chips, route-aware drawer context, read-only CRM + Exa research tools, and transactional human-in-the-loop `ai_action_proposals` (Approve / Dismiss / Undo) across all 5 domains (`pipeline`, `inbox`, `resume`, `memory`, `network`).

### Current State (Code Audit)

| File | Current Implementation & Gaps |
| :--- | :--- |
| [`app/orion/page.tsx`](../../app/orion/page.tsx) | Static Server Component deriving `FIRST_NAME` from hardcoded `CANDIDATE_PROFILE` (`"Alex"`) and rendering `<OrionWorkspace firstName={FIRST_NAME} />` with zero auth, zero DB hydration, and no `<Suspense>` boundary. |
| [`components/ai/orion-workspace.tsx`](../../components/ai/orion-workspace.tsx) | Stores `conversations` only in React `useState` (starts with an empty `"draft-0"`, lost on reload). Uses synchronous keyword-matching `buildOrionReply()` over static `CANONICAL_OPPORTUNITIES` and `CANONICAL_RESUME_VARIANTS` (Stripe, Anthropic, Ramp, Cursor). `handleResolveProposal` only flips a client-side `status` string — executes zero DB mutations and performs zero Undo rollback. |
| [`components/ai/orion-chat.tsx`](../../components/ai/orion-chat.tsx) | **Bug 1 (`modelChoice` dropped):** Declares `const [modelChoice, setModelChoice] = useState<ModelChoice>(DEFAULT_MODEL_CHOICE)` (lines 179–180) and binds `<ModelPicker>`, but `handleSend()` (lines 260–271) **never passes `modelChoice`** to `onSendMessage`. **Bug 2 (`File` objects dropped):** Holds `attachments: Attachment[]` (`{ key, file: File }`) in state, but `handleSend()` discards `a.file` and only passes `attachments.map((a) => a.file.name)` (`string[]`). **Bug 3 (Static context picker):** `OPPORTUNITY_CONTEXT_ITEMS`, `RESUME_CONTEXT_ITEMS`, `STARTER_PROMPTS`, and header counts are hardcoded to SWE mocks. No streaming UI, no abort/stop button, no tool-call indicator, no drag-and-drop/paste file handling. |
| [`components/ai/orion-conversation-list.tsx`](../../components/ai/orion-conversation-list.tsx) | Clean collapsible history sidebar with client-side search, delete, print, and `ConversationListSkeleton`, but currently receives empty in-memory state instead of persisted `ai_conversations` rows. |
| [`components/ai/ai-drawer.tsx`](../../components/ai/ai-drawer.tsx) | Global resizable sidekick drawer rendering internal `OrionSidekickPanel`. Uses hardcoded `getRouteContext(pathname)` strings (`alex.rivera@gmail.com`, `8 canonical roles`, `$215k floor`, `Stripe vs Anthropic`), synchronous keyword-matching `buildSidekickReply()`, zero streaming, no `ModelPicker`, no URL query-param entity awareness (`?card=`, `?job=`, `?thread=`), no action proposals, and ephemeral `useState` messages wiped on refresh. |
| [`components/ai/chat-panel.tsx`](../../components/ai/chat-panel.tsx) | **Unused dead code** (0 imports anywhere in `app/`, `components/`, or `lib/`). Leftover Wildcat-ported drawer prototype outputting `"UI preview mode — Orion backend is not connected yet."` Should be **deleted** after moving its useful drag-and-drop/paste composer UX (`useStagedFiles` + `DropOverlay` from [`components/ai/composer.tsx`](../../components/ai/composer.tsx)) into `OrionChat`. |
| [`components/ai/composer.tsx`](../../components/ai/composer.tsx) & [`components/ai/use-composer-shape.ts`](../../components/ai/use-composer-shape.ts) | `OrionChat` only imports `COMPOSER_RING`, `SendButton`, and `useTextareaAutoGrow`. `useStagedFiles` and `DropOverlay` were only used by dead `ChatPanel`; we should adopt them in `OrionChat` and remove unused `COMPOSER_SHELL_DENSE` / `COMPOSER_ROW` / `COMPOSER_TEXTAREA_DENSE` / `useComposerShape`. |
| [`lib/ai/model-choice.ts`](../../lib/ai/model-choice.ts) | Defines `MODEL_CHOICES` (`fast`, `balanced`, `deep`) and `DEFAULT_MODEL_CHOICE = "balanced"`, with no server-side OpenRouter model ID mapping yet. |

---

## 2. UI & UX Changes Required

### 2.1 Streaming OpenRouter SSE Responses (`OrionChat` & `AiDrawer`)
- **Live token streaming**: Append an optimistic user bubble + streaming assistant bubble (`status: "streaming"`), updating `message.text` incrementally from SSE `token` events via `ReadableStream` reader.
- **Tool-call activity strip**: While Orion invokes read-only tools (e.g., `search_company_web` via Exa, `get_opportunity_dossier`, `search_gmail_threads`, `check_network_affinities`), render subtle mono status pills above the streaming text (e.g., `Searching company signals via Exa…`, `Reading Gmail thread…`) that collapse into a compact `Used 2 tools` disclosure once finished.
- **Stop / Abort control**: Swap `SendButton` into a `Stop` square button during active streaming (`AbortController.abort()`), gracefully finalizing whatever partial response arrived and persisting it.
- **Markdown rendering**: Replace raw `whitespace-pre-wrap` text for assistant bubbles with a lightweight, safe markdown renderer (headings, bullet lists, bold, inline code, links, tables) matching the BagChase typography tokens; keep `CopyButton` copying raw markdown.
- **Error recovery**: Inline error state inside the assistant bubble with a 1-click **Retry** button on OpenRouter timeout / rate-limit / network interruption.

### 2.2 Wiring `modelChoice` (`fast` / `balanced` / `deep`)
- Update `OrionChatProps.onSendMessage` signature to pass `modelChoice: ModelChoice` and `uploadedFiles: UploadedOrionAttachment[]` alongside `text` and `contextItems`:
  ```ts
  onSendMessage: (payload: {
    text: string;
    modelChoice: ModelChoice;
    attachments: UploadedOrionAttachment[];
    contextItems: OrionContextItem[];
  }) => Promise<void>;
  ```
- Persist the last-used `model_tier` on `ai_conversations` so reopening a deep interview-prep thread defaults back to `deep`, while new `/orion` chats default to `balanced`.
- Add a compact `dense` `<ModelPicker />` to `AiDrawer`'s composer bar (defaulting to `fast` for snappy sidekick latency, upgradeable to `balanced` / `deep` on demand).
- Show subtle tooltip hints inside `ModelPicker` (`Fast · Quick triage & sidekick`, `Balanced · Drafting, scoring & actions`, `Deep · Interview prep & offer strategy`).

### 2.3 Real File Upload to Supabase Storage + Text Extraction
- **Consolidation with `composer.tsx`**: Delete [`components/ai/chat-panel.tsx`](../../components/ai/chat-panel.tsx) and wire `useStagedFiles` + `DropOverlay` directly into [`components/ai/orion-chat.tsx`](../../components/ai/orion-chat.tsx) so users can attach files via `+` button, drag-and-drop, or clipboard paste.
- **Upload lifecycle**:
  1. Client validates file type (`.pdf`, `.docx`, `.md`, `.txt`, `.csv`, `.png`/`.jpg` up to 10 MB, max 5 files/message).
  2. Immediately on stage (or on Send with an uploading spinner chip), POST `FormData` to `POST /api/ai/attachments`.
  3. Server uploads raw file to private Supabase Storage bucket **`document-uploads`** under `{user_id}/orion/{conversation_id}/{attachment_id}-{safe_filename}`.
  4. Server extracts text (`unpdf` for PDF, `mammoth` for DOCX, UTF-8 text/CSV preview capped at 40k chars), stores `ai_attachments` metadata + `extracted_text`, and returns `{ id, name, mimeType, sizeBytes, storagePath, extractionStatus }`.
  5. `POST /api/ai/chat` receives `attachmentIds: string[]`, loads `extracted_text` server-side from `ai_attachments` (RLS-enforced), and injects it into the OpenRouter prompt (never trusting client-submitted text).

### 2.4 `@opportunity` / `@resume` Server-Side Hydration & Dynamic Starter Prompts
- Replace hardcoded `OPPORTUNITY_CONTEXT_ITEMS` and `RESUME_CONTEXT_ITEMS` in `OrionChat` with live user lists loaded by `app/orion/page.tsx` (and refreshable via `GET /api/ai/context-options`).
- Extend the `@ Context` picker dropdown with:
  - **Opportunities** (active pipeline cards showing `company`, `role`, `stage`, `priority_score%`, and connection tier pill)
  - **Resume Variants** (user's `resume_variants` showing `name`, `version`, `Default`)
  - **Discovered Jobs (Top Inbox)** (optional 3rd group for triaging/researching overnight matches directly)
  - Quick search input inside the dropdown when the user has `> 8` items.
- **Dynamic Starter Prompts**: Replace hardcoded Anthropic/Stripe/Cursor SWE prompts with role-agnostic / user-data-driven starters computed from the user's real state (e.g., if `draftsReadyCount > 0` → *"Review my 4 ready-to-send outbound drafts"*; if an opportunity is in `Interviewing` → *"Prep me for my {company} {role} interview"*; if `overnightMatches > 0` → *"Triage my top overnight Fit × Conversion matches"*; plus *"Draft an AI browser application prompt for a job URL"*).
- **Authoritative Server-Side Hydration**: Client sends only `{ id, kind }` refs (`contextRefs`); `/api/ai/chat` fetches the full rows from Postgres (`opportunities`, linked `company_profiles`, `opportunity_contacts` + `affinity_reasons`, recent `email_threads`, `outreach_messages`, or full structured `resume_variants` JSON + `candidate_context_notes` + `dream_job_prompt`) before invoking OpenRouter.

### 2.5 Route-Aware Global `AiDrawer` Live Context
- Replace hardcoded `getRouteContext(pathname)` in [`components/ai/ai-drawer.tsx`](../../components/ai/ai-drawer.tsx) with live hydration:
  - Read both `usePathname()` and `useSearchParams()` (`card`, `job`, `thread`, `contact`, `role`, `variant`) inside a `<Suspense>` boundary.
  - When the drawer opens (or when pathname / focused entity ID changes while open), call `GET /api/ai/drawer-context?pathname=...&card=...&job=...&thread=...&contact=...&variant=...`.
  - Renders real live summary (e.g., on `/pipeline?card=uuid`: *"Viewing Executive Assistant at Acme Corp · Fit 92 / Conv 84 · SMU affinity with Chief of Staff"*; on `/inbox`: *"3 replies waiting · 5 outbound drafts ready to send"*; on `/jobs`: *"Scored against your Dream Job Prompt · 6 new True Remote W-2 roles"*), live route-specific quick prompts, and real footer counts.
- **Session persistence & handoff**:
  - Back `AiDrawer` with a real `ai_conversations` row (`surface = 'drawer'`, `route_context = pathname`).
  - Clicking **`Open full Orion →`** links to `/orion?conversation={drawerConversationId}` so the user can seamlessly continue the same thread in full-screen Orion with full history and `@ Context` controls.
  - Render compact **`ActionProposalCard`** inside `AiDrawer` too (reusing a shared component extracted from `OrionChat`), so the user can approve/dismiss/undo proposals directly from the sidekick without switching routes.

### 2.6 Full `OrionActionProposal` Approve / Dismiss / Undo Flow (All 5 Domains + `autonomy_settings`)
- Extract `ActionProposalCard` into `components/ai/action-proposal-card.tsx` shared by `OrionChat` and `AiDrawer`.
- **Proposal Lifecycle States**:
  - `pending` → shows **Approve** + **Dismiss** buttons.
  - `executing` → optimistic loading spinner on button (prevents double-click).
  - `approved` → shows emerald `Approved` badge (or `Auto-applied` badge when executed automatically under `autonomy_settings`), execution summary, **Undo** button (when reversible and within undo window / not externally sent), and deep link (`Open in Pipeline →`, `Open in Inbox →`, etc.).
  - `dismissed` → muted state with **Restore** (`pending`) action.
  - `undone` → shows `Undone` badge with option to re-approve.
  - `failed` → shows concise error reason + **Retry**.
- **Autonomy Guardrails (`search_configs.autonomy_settings`)**:
  Mirror the exact keys in [`components/settings/settings-workspace.tsx`](../../components/settings/settings-workspace.tsx):
  | Proposal `kind` | Autonomy Setting Key | When `"ask"` (default safe) | When `"auto"` | Hard Safety Cap |
  | :--- | :--- | :--- | :--- | :--- |
  | `pipeline` | `moveCards` | Created as `pending`; awaits Approve | Auto-executed server-side with `undo_snapshot`; rendered as `Auto-applied` + `Undo` | Never deletes opportunities automatically |
  | `inbox` | `draftReplies` | Created as `pending` draft proposal | Auto-creates draft in `outreach_messages` (`draft_ready`) / Gmail draft + `Undo` | **NEVER auto-sends external Gmail emails** — sending always requires explicit user action |
  | `resume` | `tailorResumes` | Created as `pending` tailoring suggestion | Auto-saves `resume_tailoring_suggestions` / revision snapshot + `Undo` | Never overwrites base resume without creating a `resume_variant_revisions` snapshot |
  | `memory` | `logMemory` | Created as `pending` memory rule | Auto-inserts `agent_memory_rules` + `Undo` (deactivates rule) | Hard dealbreakers still show clear Undo pill |
  | `network` | `draftReplies` | Created as `pending` intro/outbound draft | Auto-queues `outreach_messages` (`draft_ready`) + companion LinkedIn DM + `Undo` | **NEVER auto-sends emails or external messages** |

---

## 3. Database Tables, Columns & RLS

All tables enforce `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` and RLS `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`.

### 3.1 `ai_conversations`
```sql
CREATE TABLE public.ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New chat',
  surface text NOT NULL DEFAULT 'orion' CHECK (surface IN ('orion', 'drawer')),
  route_context text NULL, -- e.g. '/pipeline?card=...'
  model_tier text NOT NULL DEFAULT 'balanced' CHECK (model_tier IN ('fast', 'balanced', 'deep')),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_conversations_user_recent ON public.ai_conversations (user_id, surface, last_message_at DESC);
```

### 3.2 `ai_messages`
```sql
CREATE TABLE public.ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content text NOT NULL DEFAULT '',
  model_tier text NULL CHECK (model_tier IN ('fast', 'balanced', 'deep')),
  model_id text NULL, -- exact OpenRouter model slug used
  context_refs jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{ id, kind, label, shortLabel, meta }]
  tool_calls jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{ id, name, argsSummary, status, durationMs }]
  deep_link jsonb NULL,                            -- { label, href } (primarily for drawer quick replies)
  status text NOT NULL DEFAULT 'complete' CHECK (status IN ('streaming', 'complete', 'aborted', 'error')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_messages_conv_created ON public.ai_messages (conversation_id, created_at ASC);
```

### 3.3 `ai_attachments`
Links uploaded files in Supabase Storage (`document-uploads`) to conversations and messages with extracted text for prompt grounding.
```sql
CREATE TABLE public.ai_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  message_id uuid NULL REFERENCES public.ai_messages(id) ON DELETE SET NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes int NOT NULL,
  storage_bucket text NOT NULL DEFAULT 'document-uploads',
  storage_path text NOT NULL, -- '{user_id}/orion/{conv_id}/{id}-{safe_name}'
  extracted_text text NULL,
  extraction_status text NOT NULL DEFAULT 'pending' CHECK (extraction_status IN ('pending', 'ready', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_attachments_msg ON public.ai_attachments (message_id);
CREATE INDEX idx_ai_attachments_user_conv ON public.ai_attachments (user_id, conversation_id);
```

### 3.4 `ai_action_proposals`
Persists every proposed CRM mutation across the 5 domains, including structured `action_payload`, execution metadata, and `undo_snapshot` for lossless rollback.
```sql
CREATE TABLE public.ai_action_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.ai_messages(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('pipeline', 'inbox', 'resume', 'memory', 'network')),
  action_type text NOT NULL, -- e.g. 'pipeline.move_stage', 'pipeline.set_followup', 'inbox.queue_reply_draft', 'resume.save_tailoring_tweaks', 'memory.add_rule', 'network.queue_outbound_draft'
  label text NOT NULL,
  detail text NOT NULL,
  action_payload jsonb NOT NULL, -- validated by domain zod schema before execution
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'auto_applied', 'dismissed', 'undone', 'failed')),
  auto_executed boolean NOT NULL DEFAULT false,
  undo_snapshot jsonb NULL,      -- exact prior DB state / created entity IDs required to revert
  execution_result jsonb NULL,   -- created IDs, summary message, or error
  deep_link_label text NULL,
  deep_link_href text NULL,
  resolved_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_proposals_msg ON public.ai_action_proposals (message_id);
CREATE INDEX idx_ai_proposals_user_status ON public.ai_action_proposals (user_id, status, created_at DESC);
```

### 3.5 `ai_usage_logs`
Tracks OpenRouter latency, tokens, and ZDR enforcement per call across Orion, Drawer, Morning Brief, Discovery, and Drafting.
```sql
CREATE TABLE public.ai_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feature text NOT NULL, -- 'orion_chat' | 'ai_drawer' | 'morning_brief' | 'job_scoring' | etc.
  model_tier text NOT NULL,
  model_id text NOT NULL,
  zdr_enforced boolean NOT NULL DEFAULT true,
  prompt_tokens int NULL,
  completion_tokens int NULL,
  estimated_cost_usd numeric(10,6) NULL,
  latency_ms int NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_usage_user_time ON public.ai_usage_logs (user_id, created_at DESC);
```

### 3.6 Supabase Storage Bucket RLS (`document-uploads`)
```sql
-- Users can only read/insert/delete objects inside their own '{auth.uid()}/...' folder
CREATE POLICY "User scoped document-uploads"
  ON storage.objects FOR ALL
  USING (
    bucket_id = 'document-uploads'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'document-uploads'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
```

---

## 4. API Routes, Server Actions, Tools & Cron Jobs

### 4.1 OpenRouter Model Routing & ZDR (`lib/ai/openrouter.ts`)
Map `ModelChoice` from [`lib/ai/model-choice.ts`](../../lib/ai/model-choice.ts) to env-configured OpenRouter models using Vercel AI SDK (`ai` + `@openrouter/ai-sdk-provider`):
- `fast` → `process.env.OPENROUTER_MODEL_FAST ?? "anthropic/claude-3.5-haiku"`
- `balanced` → `process.env.OPENROUTER_MODEL_BALANCED ?? "anthropic/claude-sonnet-4"`
- `deep` → `process.env.OPENROUTER_MODEL_DEEP ?? "anthropic/claude-opus-4"`
- **Zero Data Retention (ZDR)**: Always set `provider: { data_collection: "deny" }` on Orion/Drawer calls whenever Gmail threads, contacts, or personal resume data are in context (default `true` for all Orion & Drawer calls).

### 4.2 API Route Handlers

#### 1. `POST /api/ai/chat` (`app/api/ai/chat/route.ts`) — Streaming SSE Endpoint
- **Request Body (`zod` validated)**:
  ```ts
  {
    conversationId?: string;        // creates a new ai_conversations row if omitted
    surface: "orion" | "drawer";
    routeContext?: string;          // e.g. "/pipeline?card=uuid"
    text: string;
    modelChoice: "fast" | "balanced" | "deep";
    contextRefs?: { id: string; kind: "opportunity" | "resume" | "job" | "contact" }[];
    attachmentIds?: string[];       // IDs returned by POST /api/ai/attachments
  }
  ```
- **Execution Steps**:
  1. Authenticate user via `@supabase/ssr`.
  2. Create or verify ownership of `ai_conversations` row; auto-derive concise title on first turn.
  3. Persist user `ai_messages` row and link `ai_attachments.message_id`.
  4. **Server-side hydration**: Fetch user's `profiles` (incl. `affiliations`, `timezone`), `search_configs` (`dream_job_prompt`, `dream_job_rubric`, `autonomy_settings`, voice rules), active `agent_memory_rules`, hydrated `contextRefs`, and `ai_attachments.extracted_text`. If `surface === "drawer"`, also hydrate the entity implied by `routeContext` (`?card=`, `?job=`, `?thread=`, `?contact=`).
  5. Stream OpenRouter response via `streamText()` with multi-step tool calling (`maxSteps: 5`), translating chunks into a strict SSE contract (`Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`).
  6. If the model invokes `propose_action`, persist the `ai_action_proposals` row; check `search_configs.autonomy_settings` — if that domain is `"auto"` (and not a hard-gated external email send), execute it immediately inside a transaction storing `undo_snapshot` and emit `proposal` with `status: "auto_applied"`; otherwise emit `status: "pending"`.
  7. On stream completion/abort, persist final `ai_messages` content, `tool_calls`, and `ai_usage_logs`.

- **Exact SSE Event Contract**:
  ```text
  event: meta
  data: {"conversationId":"uuid","userMessageId":"uuid","assistantMessageId":"uuid","title":"...","modelTier":"balanced"}

  event: tool_start
  data: {"toolCallId":"tc_1","name":"search_company_web","label":"Researching Acme Corp via Exa…"}

  event: tool_end
  data: {"toolCallId":"tc_1","name":"search_company_web","status":"ok","summary":"Found Series B announcement & Chief of Staff profile"}

  event: token
  data: {"delta":"Acme Corp recently raised..."}

  event: proposal
  data: {"id":"uuid","kind":"network","actionType":"network.queue_outbound_draft","label":"Queue outbound draft to Sarah Chen (Acme Corp)","detail":"...","status":"pending","autoExecuted":false,"deepLinkLabel":"Open Outbound Queue","deepLinkHref":"/inbox?view=outbound-queue"}

  event: deep_link
  data: {"label":"Inspect Acme in Pipeline","href":"/pipeline?card=uuid"}

  event: done
  data: {"messageId":"uuid","usage":{"promptTokens":1420,"completionTokens":380}}

  event: error
  data: {"code":"OPENROUTER_ERROR","message":"Model request timed out. Try again."}
  ```

#### 2. `POST /api/ai/attachments` (`app/api/ai/attachments/route.ts`)
- Accepts `multipart/form-data` (`file`, optional `conversationId`).
- Validates MIME type + `<= 10MB` size limit.
- Uploads binary to `document-uploads/{userId}/orion/{conversationId ?? 'staging'}/{uuid}-{safeName}`.
- Extracts plain text (`unpdf` for PDF, `mammoth` for DOCX, UTF-8 for `.txt`/`.md`/`.csv`; images stored with metadata for multimodal OpenRouter models).
- Inserts `ai_attachments` row and returns `{ id, name, mimeType, sizeBytes, extractionStatus }`.

#### 3. `GET /api/ai/conversations` & `DELETE /api/ai/conversations/[id]` (`app/api/ai/conversations/...`)
- Lists user's persisted `/orion` conversations (paginated, newest first, with optional `?q=` search across titles and message text) and fetches messages + attachments + proposals for a selected conversation (`GET /api/ai/conversations/[id]`).
- `DELETE` cascades messages, proposals, and schedules Storage cleanup of linked `ai_attachments`.

#### 4. `GET /api/ai/drawer-context` (`app/api/ai/drawer-context/route.ts`)
- Accepts `?pathname=...&card=...&job=...&thread=...&contact=...&variant=...`.
- Runs fast indexed SQL lookups returning:
  ```ts
  {
    routeLabel: string;
    summary: string;
    focusedEntity?: { kind: string; id: string; label: string; meta: string };
    prompts: [string, string, string];
    counts: { activeRoles: number; interviewing: number; offers: number; draftsReady: number; repliesWaiting: number };
    activeDrawerConversationId?: string;
  }
  ```

#### 5. `GET /api/ai/context-options` (`app/api/ai/context-options/route.ts`)
- Returns live `@ Context` picker options (`opportunities`, `resumeVariants`, top `discoveredJobs`) for `OrionChat`.

#### 6. `POST /api/ai/proposals/[id]/resolve` (`app/api/ai/proposals/[id]/resolve/route.ts`)
- Body: `{ action: "approve" | "dismiss" | "undo" | "restore" }`.
- Authenticates user, locks `ai_action_proposals` row, runs the domain executor or Undo rollback handler (see §4.4), updates `status`, `undo_snapshot`, `execution_result`, `resolved_at`, and returns the updated proposal + cache tags to refresh.

### 4.3 OpenRouter Read-Only Tools (`lib/ai/tools.ts`)
Every tool is strictly scoped to `userId` (RLS / explicit `.eq("user_id", userId)`) and read-only — mutations **only** go through `propose_action`:

| Tool Name | Source | Description |
| :--- | :--- | :--- |
| `get_pipeline_summary` | Supabase (`opportunities`, `search_tracks`) | Lists active opportunities filterable by `stage`, `trackKey`, `staleOnly`, or `bestConnectionTier`, returning `fit_score`, `conversion_score`, `priority_score`, comp, and `follow_up_state`. |
| `get_opportunity_dossier` | Supabase (`opportunities`, `company_profiles`, `opportunity_contacts`, `email_threads`, `outreach_messages`) | Full GTM dossier for a single opportunity: EA verification pills, Exa hooks, contacts + `affinity_reasons` (e.g., SMU overlap), and recent email/outbound history. |
| `get_top_discovered_jobs` | Supabase (`discovered_jobs`) | Queries inbox jobs ranked by `priority_score` (`fit_score × conversion_score`), filterable by `remote_verification`, `healthcare_status`, `best_connection_tier`, and `minCompUsd`. |
| `search_gmail_threads` | Supabase (`email_threads`, `email_messages`) | Searches synced recruiter/exec threads by company, sender, `needs_reply`, or keyword; returns concise excerpts (ZDR enforced). |
| `find_network_paths` | Supabase (`contacts`, `contact_relationships`, `profiles.affiliations`) | Returns 1st-degree contacts, inferred 2nd-degree bridges, and shared-affinity contacts (`SMU`, past employers, cities) for a target company, including Hunter verification status. |
| `get_resume_and_context` | Supabase (`resume_variants`, `candidate_context_notes`, `search_configs`) | Loads a specific resume variant's structured JSON, `dream_job_prompt`, and matching highlights/dealbreakers. |
| `get_goals_and_velocity` | Supabase (`goals`, `daily_activity_rollups`) | Returns current weekly/monthly quota progress, 7d/30d response & interview rates, and follow-up adherence. |
| **`search_company_web`** | **Exa API** (`/search` + `/contents`) + `company_profiles` cache | Live web research tool: checks `company_profiles` cache first (7-day TTL); on cache miss or explicit `fresh: true`, queries Exa for company news, funding/exec changes, hiring-manager/Chief of Staff profiles, and potential shared affinities, caches results in `company_profiles`, and returns grounded citations/hooks. |
| `generate_browser_prompt_preview` | Supabase (`profiles.application_profile`, `opportunities`/`discovered_jobs`) | Reads application profile + tailored resume facts so Orion can draft a portal-ready AI browser application prompt (with mandatory *"STOP before Submit"* guardrail) directly in chat. |
| `propose_action` | Supabase (`ai_action_proposals`) | Structured write-proposal emitter across the 5 domains (`pipeline`, `inbox`, `resume`, `memory`, `network`). Never mutates directly unless allowed by `autonomy_settings`. |

### 4.4 Proposal Execution & Undo Handlers (`lib/ai/proposal-executor.ts`)
Each `action_type` defines a `zod` payload schema, an atomic `execute(supabase, userId, payload)` returning `{ undoSnapshot, executionResult, deepLinkHref }`, and an atomic `undo(supabase, userId, undoSnapshot)`:

| Domain (`kind`) | Supported `action_type`s | Approve Execution | Undo Rollback (`undo_snapshot`) |
| :--- | :--- | :--- | :--- |
| **`pipeline`** | `pipeline.move_stage`, `pipeline.set_followup`, `pipeline.promote_job`, `pipeline.create_task` | Updates `opportunities.stage` / `follow_up_due_at` + inserts `stage_transitions` & `opportunity_activities`; or calls `promote_discovered_job`; or inserts `tasks`. | Restores prior `stage`, `stage_changed_at`, `follow_up_due_at`, `follow_up_state`, deletes added transition/task, or reverts promoted job back to `inbox` & deletes newly created empty opportunity. |
| **`inbox`** | `inbox.queue_reply_draft`, `inbox.unsnooze_thread`, `inbox.set_reminder` | Creates a `draft_ready` record in `outreach_messages` (and optionally a Gmail Draft via Gmail API if `draft-creation` scope is granted — **never sends**); or updates `email_threads.snoozed_until` / `remind_at`. | Deletes created `outreach_messages` draft (+ Gmail draft ID if created) or restores prior `email_threads` snooze/reminder columns. |
| **`resume`** | `resume.save_tailoring_tweaks`, `resume.set_opportunity_variant` | Inserts `resume_tailoring_suggestions` rows linked to `opportunity_id` / `resume_variant_id` (or creates a `resume_variant_revisions` snapshot before applying tweaks); updates `opportunities.resume_variant_id`. | Deletes inserted suggestion IDs, restores prior revision JSON from `resume_variant_revisions`, or restores prior `opportunities.resume_variant_id`. |
| **`memory`** | `memory.add_rule`, `memory.deactivate_rule`, `memory.update_dealbreaker` | Inserts `agent_memory_rules` (`origin = 'orion'`, `structured_rule jsonb`) or updates `active = false` / `candidate_context_notes`. | Sets created rule `active = false` (or deletes if unused) / restores prior `active` flag and `superseded_by`. |
| **`network`** | `network.queue_outbound_draft`, `network.queue_intro_request`, `network.log_contact_note` | Creates `outreach_messages` (`status = 'draft_ready'`) + `companion_linkedin_dm` linked to `target_contact_id` & `opportunity_id` (surfaces in Split-Pane Outbound Queue) and updates `contacts.outreach_status = 'Draft Ready'`. | Deletes created `outreach_messages` row and restores `contacts.outreach_status` from `undo_snapshot`. |

### 4.5 Cron Job Synergy
- **`/api/cron/cleanup-storage`** (from [`docs/backend-requirements.md`](../backend-requirements.md)): Purges orphaned `document-uploads/{userId}/orion/staging/*` objects older than 24 hours (where `ai_attachments.message_id IS NULL`) and deleted conversation attachments.
- **`/api/cron/morning-brief`**: Links deep actions directly into `/orion` or `/inbox?view=outbound-queue`.

---

## 5. Next.js 16 Compatibility (`cacheComponents: true`)

With `cacheComponents: true` + `partialPrefetching: true` in [`next.config.ts`](../../next.config.ts):
1. **`app/orion/page.tsx` `<Suspense>` Boundary**:
   - Keep `app/orion/page.tsx` as a thin shell rendering `<Suspense fallback={<OrionWorkspaceSkeleton />}>` around an async `<OrionWorkspaceLoader searchParams={searchParams} />` Server Component.
   - Inside `<OrionWorkspaceLoader>`, await `searchParams` (Next.js 16 async `searchParams` for `?conversation=...`), authenticate via `createServerSupabaseClient()`, and load:
     - `profiles.full_name` (real `firstName`, replacing hardcoded `"Alex"`)
     - Initial `ai_conversations` list (last 30 `/orion` chats + selected conversation messages/proposals/attachments)
     - Initial `@ Context` options (`opportunities`, `resume_variants`, top `discovered_jobs`)
     - Dynamic starter prompts derived from live user state.
2. **Global `AiDrawer` Inside `AppShell` (`app/layout.tsx`)**:
   - Because `AiDrawer` lives inside `AppShell` on every route, wrap `OrionSidekickPanel`'s `useSearchParams()` reader inside `<Suspense fallback={null}>` so static/partial-prefetched routes never de-opt or throw missing-Suspense errors during `next build`.
   - Keep `AiDrawer` data fetching **lazy on open** (`GET /api/ai/drawer-context` fires only when `open === true`) so closed drawers add zero DB queries or hydration cost to page loads.
3. **SSE Streaming Route Config**:
   - Route Handlers (`app/api/ai/chat/route.ts`) are dynamic by default; export `maxDuration = 60` (or `120` on Vercel Pro for `deep` reasoning) and return `new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } })`.

---

## 6. Exact Files to Create / Modify

### Create
- `supabase/migrations/000Y_orion_ai_tables.sql` — `ai_conversations`, `ai_messages`, `ai_attachments`, `ai_action_proposals`, `ai_usage_logs`, indexes, RLS policies, and `document-uploads` Storage RLS policy.
- `lib/ai/openrouter.ts` — OpenRouter client wrapper (`@openrouter/ai-sdk-provider`), `MODEL_TIER_MAP` (`fast`/`balanced`/`deep`), ZDR enforcement (`provider: { data_collection: "deny" }`), and usage logger.
- `lib/ai/types.ts` — Shared TypeScript types for SSE events, `OrionContextRef`, `UploadedOrionAttachment`, `OrionActionProposal`, `DrawerContextPayload`, and `OrionConversation`.
- `lib/ai/context-hydrator.ts` — Server-side loader hydrating `Dream Job Prompt`, `affiliations`, `autonomy_settings`, `@opportunity`/`@resume`/`@job` refs, `ai_attachments.extracted_text`, and `AiDrawer` route/entity context.
- `lib/ai/tools.ts` — OpenRouter read-only CRM tools + Exa `search_company_web` (with `company_profiles` caching) + `propose_action` tool definition.
- `lib/ai/proposal-executor.ts` — Transactional `executeProposal()` and `undoProposal()` handlers for all 5 domains (`pipeline`, `inbox`, `resume`, `memory`, `network`) + `autonomy_settings` evaluator.
- `lib/ai/extract-attachment.ts` — Server-side text extraction (`unpdf`, `mammoth`, UTF-8/CSV truncation).
- `lib/ai/queries.ts` — Server loaders for `app/orion/page.tsx` (`getOrionInitialState`, `getContextOptions`).
- `lib/ai/stream-client.ts` — Reusable client SSE parser hook/helper (`useOrionStream`) shared by `OrionWorkspace` and `AiDrawer` (supports `AbortController`, tool status pills, incremental tokens, and proposal events).
- `app/api/ai/chat/route.ts` — Streaming OpenRouter SSE endpoint.
- `app/api/ai/attachments/route.ts` — Private Storage upload + server extraction endpoint.
- `app/api/ai/conversations/route.ts` & `app/api/ai/conversations/[id]/route.ts` — List, fetch, and delete persisted conversations.
- `app/api/ai/drawer-context/route.ts` — Route-aware & entity-aware live `AiDrawer` context endpoint.
- `app/api/ai/context-options/route.ts` — Live `@ Context` options endpoint.
- `app/api/ai/proposals/[id]/resolve/route.ts` — Approve / Dismiss / Undo / Restore transactional endpoint.
- `components/ai/action-proposal-card.tsx` — Extracted shared proposal card (`pending`, `executing`, `approved`, `auto_applied`, `dismissed`, `undone`, `failed`, with Undo & deep-link).
- `components/ai/orion-workspace-skeleton.tsx` — `<Suspense>` skeleton matching `OrionConversationList` + `OrionChat`.

### Modify
- [`app/orion/page.tsx`](../../app/orion/page.tsx) — Replace static `CANDIDATE_PROFILE` with `<Suspense fallback={<OrionWorkspaceSkeleton />}><OrionWorkspaceLoader /></Suspense>`.
- [`components/ai/orion-workspace.tsx`](../../components/ai/orion-workspace.tsx) — Hydrate from initial DB conversations, wire streaming `POST /api/ai/chat`, conversation load/create/delete endpoints, and `POST /api/ai/proposals/[id]/resolve` with optimistic state + rollback. Remove mocked `buildOrionReply()`.
- [`components/ai/orion-chat.tsx`](../../components/ai/orion-chat.tsx) — Pass `modelChoice` and real uploaded `UploadedOrionAttachment[]` handles in `onSendMessage`; replace hardcoded `CANONICAL_OPPORTUNITIES`/`CANONICAL_RESUME_VARIANTS`/`STARTER_PROMPTS` with live props; integrate `useStagedFiles` + `DropOverlay` + upload progress chips; render streaming tokens, tool-call pills, Stop button, markdown, and shared `ActionProposalCard`.
- [`components/ai/orion-conversation-list.tsx`](../../components/ai/orion-conversation-list.tsx) — Support server-backed conversation selection (lazy-loading messages if only metadata was fetched) and persisted delete with loading indicator.
- [`components/ai/ai-drawer.tsx`](../../components/ai/ai-drawer.tsx) — Replace static `getRouteContext()` and `buildSidekickReply()` with live `GET /api/ai/drawer-context` (reading pathname + search params inside `<Suspense>`), streaming `POST /api/ai/chat` (`surface: "drawer"`), compact `ModelPicker` (default `fast`), shared `ActionProposalCard`, and `"Open full Orion →"` continuity link (`/orion?conversation=...`).
- [`components/ai/composer.tsx`](../../components/ai/composer.tsx) & [`components/ai/use-composer-shape.ts`](../../components/ai/use-composer-shape.ts) — Remove dead exports only referenced by deleted `ChatPanel`.
- [`lib/ai/model-choice.ts`](../../lib/ai/model-choice.ts) — Add concise UI descriptions per tier (`fast`, `balanced`, `deep`).

### Delete
- [`components/ai/chat-panel.tsx`](../../components/ai/chat-panel.tsx) — Unused prototype dead code replaced by `AiDrawer` + `OrionChat`.

---

## 7. Verification Checklist

- [ ] **Next.js 16 Build & Dead Code Cleanup**: `components/ai/chat-panel.tsx` removed with zero broken imports; `npm run build` passes under `cacheComponents: true` with `<Suspense>` around `app/orion/page.tsx` and `AiDrawer`'s `useSearchParams()`.
- [ ] **Model Tier Routing**: Selecting `Fast`, `Balanced`, or `Deep` in `OrionChat` (or `AiDrawer`) sends the chosen `modelChoice` to `/api/ai/chat`, routes to the corresponding OpenRouter model env var, logs the exact `model_id` in `ai_usage_logs` with `zdr_enforced = true`, and persists `model_tier` on `ai_conversations`.
- [ ] **Streaming & Abort**: Tokens stream smoothly without full-message buffering; tool-call pills appear while `search_company_web` (Exa) or CRM tools run; clicking **Stop** aborts the OpenRouter stream cleanly and saves partial output.
- [ ] **Real File Upload & Extraction**: Uploading a `.pdf` or `.docx` (via button, drag-and-drop, or paste) writes to private Supabase Storage `document-uploads/{userId}/orion/...`, extracts text server-side, and lets Orion accurately quote/analyze the file's contents. Unauthorized users cannot access another user's storage path.
- [ ] **Server-Side `@ Context` Hydration**: Attaching a real `@opportunity` or `@resume` hydrates the full DB record (including EA flags, Exa hooks, and SMU/shared-affinity contacts) server-side; refreshing `/orion` preserves conversation history, context chips, and attachment badges.
- [ ] **Route-Aware `AiDrawer` Continuity**: Opening `AiDrawer` on `/pipeline?card={id}`, `/jobs?job={id}`, `/inbox?thread={id}`, and `/` shows live entity-specific summaries and prompts; clicking `"Open full Orion →"` opens the exact drawer conversation in `/orion`.
- [ ] **5-Domain Proposals, Autonomy & Undo**:
  - Approve + Undo verified end-to-end for all 5 kinds: `pipeline` (stage move reverts), `inbox` (reply draft created & deleted on undo), `resume` (tailoring tweaks saved & reverted), `memory` (rule created & deactivated on undo), and `network` (outbound draft + companion LinkedIn DM queued & reverted).
  - Setting `autonomy_settings.logMemory = "auto"` auto-applies `memory` proposals with an `Auto-applied` badge and working `Undo`.
  - Setting `autonomy_settings.draftReplies = "auto"` only creates drafts (`draft_ready`) and **never** automatically sends an external Gmail email.
- [ ] **Exa `search_company_web` Tool**: Asking Orion to research a target company calls Exa on cache miss, writes to `company_profiles`, and reuses the cached dossier on repeat questions within TTL.
