# BagChase Page Implementation Plans

Detailed, code-grounded implementation plans aligned with [`../backend-requirements.md`](../backend-requirements.md).

## Index by Page & Feature

| Plan | Route(s) | Scope |
| :--- | :--- | :--- |
| [`auth-and-onboarding.md`](./auth-and-onboarding.md) | `/auth`, `/onboarding`, `proxy.ts` | Supabase Auth (`@supabase/ssr`), 6-step onboarding (Dream Job Prompt, Resume upload, SMU-style Affiliations, Application Profile, `Connections.csv`, Gmail OAuth), base migrations & Storage buckets |
| [`settings.md`](./settings.md) | `/settings` | Profile, separate incremental Gmail OAuth (`read-only` → `draft-creation` → `full-send`), 7-day Testing-mode reconnect banner, daily send cap, LinkedIn CSV + Exa + Hunter.io + LinkedIn Jobs aggregator, Autopilot & Autonomy |
| [`config.md`](./config.md) | `/config` | Dream Job Prompt + OpenRouter rubric distillation + `pgvector` embedding, Background Affiliations, Application Profile, EA-friendly filters, split `agent_memory_rules` (`job_matching` & `outbound_voice`), replacing `localStorage` |
| [`goals.md`](./goals.md) | `/goals` | Auto-tracked outbound/application/reply/interview quotas, timezone-aware period windows & countdowns, `goal_period_snapshots` streaks + cron |
| [`dashboard.md`](./dashboard.md) | `/` | Morning Brief, live SQL KPIs + 7d/30d deltas, `SearchActivityChart` rollups, Work Panel job triage & tasklist, live Command Palette (`GET /api/search`) |
| [`jobs.md`](./jobs.md) | `/jobs` | 3-channel discovery (ATS JSON + Exa ATS, safe LinkedIn Jobs aggregator, pure Exa semantic + triggers), EA verification badges, 4-tier connection/affinity & `Fit × Conversion` scoring, `pgvector` + Memory Consolidator feedback loop |
| [`pipeline.md`](./pipeline.md) | `/pipeline` | Central `opportunities` CRM, atomic `BC-XXX` codes, full-USD comp, fractional drag-reorder, Enrich Decision Makers, Enroll in Sequence, full detail CRUD + `interview_events`, user-defined tracks |
| [`inbox.md`](./inbox.md) | `/inbox` | Gmail `historyId` sync, **Split-Pane Outbound Review Queue** (Left Dossier + Right Editable Draft & 1-Click Send + Companion LinkedIn DM), **Edit-to-Learn Style Diff Analyzer** + `pgvector` sent-email exemplars, multi-touch sequences with **reply auto-stop & bounce detection**, staggered delivery |
| [`network.md`](./network.md) | `/network` | LinkedIn `Connections.csv` import + Gmail correspondent mining, **4-tier Connection & Affinity Engine** (`direct_1st`, `inferred_2nd_bridge`, `shared_affinity`, `cold`), Clay-style Exa decision-maker lookup + **Hunter.io Email Finder & Verifier** |
| [`resumes.md`](./resumes.md) | `/resumes` | Freeform EA archetypes, real PDF/DOCX upload & parsing (`unpdf`/`mammoth` + OpenRouter), unified `candidate_context_notes`, grounded OpenRouter `ResumeTweak[]` generation & lineage, server PDF/DOCX/MD exports |
| [`cover-letters-and-browser-prompts.md`](./cover-letters-and-browser-prompts.md) | `/cover-letters` + drawers | Streaming OpenRouter cover letters with Exa hooks + Voice DNA + `outbound_voice` rules, AND the **AI Browser Application Prompt Generator** (standalone Paste-a-Job + reusable card drawer with STOP-before-Submit guardrails) |
| [`orion.md`](./orion.md) | `/orion` + global `AiDrawer` | OpenRouter `fast`/`balanced`/`deep` SSE streaming, fixing `modelChoice` & real file attachments, `@opportunity`/`@resume` hydration, read-only CRM + Exa tools, 5-domain `ai_action_proposals` Approve/Dismiss/Undo |

---

## Canonical Environment Variable Contract (`.env.local` & Vercel Env)

Use these exact variable names across all routes, server actions, and cron jobs:

```env
# --- App ---
NEXT_PUBLIC_APP_URL=http://localhost:3000

# --- 1. Supabase (SQL, pgvector, Auth, Storage) ---
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# --- 2. OpenRouter (LLM calls + embeddings, ZDR on Gmail) ---
OPENROUTER_API_KEY=
OPENROUTER_MODEL_FAST=anthropic/claude-3.5-haiku
OPENROUTER_MODEL_BALANCED=anthropic/claude-sonnet-4
OPENROUTER_MODEL_DEEP=anthropic/claude-opus-4
OPENROUTER_EMBEDDING_MODEL=openai/text-embedding-3-small

# --- 3. Exa (Job search, URL extraction, company & decision-maker research) ---
EXA_API_KEY=

# --- 4. Hunter.io (Prospect Email Finder & SMTP/MX Verifier) ---
HUNTER_API_KEY=

# --- 5. Gmail via Composio (managed Google-verified OAuth, no GCP Console needed) ---
COMPOSIO_API_KEY=
COMPOSIO_GMAIL_AUTH_CONFIG_ID= # Optional: custom Composio Auth Config ID (or use default Gmail auth config)

# --- 6. LinkedIn Jobs Aggregator (JSearch on RapidAPI + Hard Weekly Spend Cap) ---
LINKEDIN_JOBS_PROVIDER=jsearch
JSEARCH_API_KEY=
JSEARCH_API_HOST=jsearch.p.rapidapi.com
JSEARCH_COST_PER_REQUEST_USD=0.005
JSEARCH_WEEKLY_SPEND_LIMIT_USD=50

# --- 7. Security & Cron (generate locally with openssl / Node crypto) ---
TOKEN_ENCRYPTION_KEY=          # 32-byte hex or base64 key for AES-256-GCM encryption
CRON_SECRET=                   # Random secret for Vercel Cron Bearer auth
```
