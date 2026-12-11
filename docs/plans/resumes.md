# Implementation Plan: Resumes (`/resumes`)

> Aligned with [backend-requirements.md](../backend-requirements.md) (**Agentic GTM Job-Search CRM** — remote Executive Assistant first, role-agnostic architecture).

---

## 1. Goal & Current State

### Goal
Transform `/resumes` from an ephemeral, SWE-hardcoded prototype into a persistent, Supabase-backed resume library and AI tailoring studio where a candidate can:
1. Upload real `.pdf`, `.docx`, `.md`, or `.txt` resumes into Supabase Storage (`resume-uploads`), parse them into structured sections via `unpdf` / `mammoth` + OpenRouter (`fast`), and edit them inline with full revision history.
2. Organize variants using **freeform, EA-friendly archetypes** rather than fixed software-engineering categories.
3. Tailor any base resume on demand against any real **Opportunity** (or discovered job) using OpenRouter (`balanced`) grounded strictly in the real job description, Exa company profile, and active **`candidate_context_notes`** (shared 1:1 with `/config`).
4. Export polished, ATS-clean **PDF**, **DOCX**, and **Markdown** files via server-side generation (`exports` Storage bucket + signed URLs) and deep-link seamlessly into `/cover-letters`, `/pipeline`, and the **AI Browser Application Prompt Generator** via unified `opportunities.id` UUIDs.

### Current State Audit (Exact Files & Gaps)

| File | Current Implementation & Concrete Gaps |
| :--- | :--- |
| [`app/resumes/page.tsx`](../../app/resumes/page.tsx) | Static shell wrapping `<ResumesWorkspace />` in `<Suspense fallback={null}>`. Fetches no server data. |
| [`components/resumes/resumes-workspace.tsx`](../../components/resumes/resumes-workspace.tsx) | 1,443-line client component holding all state in ephemeral `useState` initialized from `INITIAL_RESUME_VARIANTS`, `INITIAL_CONTEXT_ITEMS`, and `TARGET_ROLES`. Uses module-level `let nextResumeSeq = 1` (non-UUID IDs like `var-tailored-1`, `ctx-custom-1`). Exports are client-only `.md` `Blob` download (`handleDownload`, L360–375) and `window.print()` (L521). Deep-link resolution (`resolveRoleId`, L68–95; `resolveCoverLetterJobParam`, L108–113) hacks around disjoint IDs by company-name string matching. Inline editor cannot edit `candidateName`, `contactLine`, `education`, or experience metadata (`company`/`role`/`period`), and has no revision history or "Set as default" control. |
| [`components/resumes/new-resume-dialog.tsx`](../../components/resumes/new-resume-dialog.tsx) | **Stubbed PDF/DOCX uploads (L87–107):** checks `/\.(pdf\|docx)$/i` and populates fake placeholder strings (`"Structured draft imported from ${file.name}"` + 3 hardcoded engineering bullets) without reading file bytes. Only `.md`/`.txt` are parsed via browser `FileReader.readAsText`. Form defaults hardcode `RelayDB`, `Staff Software Engineer`, `Full-Stack & 0→1`, `TypeScript, React, Next.js, Node.js, PostgreSQL`, `University of Washington`, and `github.com/arivera-eng` (L42–51, L178–201). |
| [`lib/resumes/types.ts`](../../lib/resumes/types.ts) | Hardcodes closed SWE-only `ResumeArchetype` union (`"Systems & Platform" \| "Full-Stack & 0→1" \| "AI & Applied ML" \| "Frontend & DX"`, L1–5). `TargetRole` embeds static `tweaks: ResumeTweak[]` and uses `compMidK` (`$k`) instead of full USD integers. `MatchEvaluation` hardcodes `technicalScore` naming. |
| [`lib/resumes/data.ts`](../../lib/resumes/data.ts) | Hardcodes `ARCHETYPE_OPTIONS`, 4 Alex Rivera SWE resume variants, 9 SWE `INITIAL_CONTEXT_ITEMS` (duplicated/disconnected from `/config`'s `SearchConfigState`), and 4 static `TARGET_ROLES` (`role-stripe`, `role-linear`, `role-vercel`, `role-anthropic`) with hand-authored static tweaks. |
| [`lib/resumes/scoring.ts`](../../lib/resumes/scoring.ts) | Pure client heuristic `evaluateResumeForRole()` checks SWE-only phrases (`"staff" \| "architected" \| "led a"`, L89–92) and naive substring inclusion against static `requiredSkills`. Contains `createTailoredVariant()` and `resumeToMarkdown()` which are useful pure helpers to preserve/refactor. |
| [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) | Disjoint role/job IDs: e.g., `opp-stripe` defines `resumeRoleId: "role-stripe-staff"` and `coverLetterJobId: "stripe-staff-product"`, whereas [`lib/resumes/data.ts`](../../lib/resumes/data.ts) uses `id: "role-stripe"`, and `opp-ramp` points to `role-ramp-product` which doesn't exist in `TARGET_ROLES`. |
| [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) (L543) & [`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) (L996) | Link to `/resumes?tab=tailor&role=...` using inconsistent IDs (`resolveCanonicalRoleId(job)` vs. `card.id`). |

---

## 2. UI & UX Changes Required

### 2.1 Freeform, EA-Friendly Archetypes
- Replace the closed SWE `ResumeArchetype` union with `type ResumeArchetype = string` (trimmed, max 60 chars).
- In [`components/resumes/new-resume-dialog.tsx`](../../components/resumes/new-resume-dialog.tsx) and the Variant detail header, replace the fixed `<Select>` with a **freeform combobox / input + suggested presets**:
  - Default EA / role-agnostic presets:
    - `"Executive Assistant · C-Suite"`
    - `"Executive Assistant · Founder / CoS"`
    - `"Operations & Executive Support"`
    - `"Chief of Staff / Business Ops"`
    - `"Generalist"`
  - Also include any custom archetypes the user has already created on existing `resume_variants`.
  - Allow typing any custom archetype directly (e.g., `"Board & Investor Relations EA"`, `"Remote Family Office EA"`).
- Remove all hardcoded SWE form defaults (`RelayDB`, `Staff Software Engineer`, `TypeScript...`, `University of Washington`, `github.com/arivera-eng`). Hydrate `candidateName`, `contactLine` (email, location, LinkedIn URL), and default placeholders from the authenticated user's `profiles` row (`full_name`, `reply_to_email`, `location`, `application_profile.linkedinUrl`).

### 2.2 Real PDF/DOCX Upload & Structured Parse Progress (`NewResumeDialog`)
Replace the stubbed dropzone in [`components/resumes/new-resume-dialog.tsx`](../../components/resumes/new-resume-dialog.tsx) with a real 3-stage server pipeline:
1. **File Drop / Select** (`.pdf`, `.docx`, `.md`, `.txt`, max 10 MB, validated client + server).
2. **Inline Progress Stepper**:
   - Step 1: `Uploading file securely…` (direct upload to Supabase Storage `resume-uploads/{userId}/{uploadId}/{filename}` via signed upload URL or `multipart/form-data` POST).
   - Step 2: `Extracting text…` (`unpdf` for `.pdf`, `mammoth` for `.docx`, UTF-8 decode for `.md`/`.txt`). Show a clear error banner if a PDF is image-only/scanned with 0 extractable characters, offering a paste-text fallback.
   - Step 3: `Structuring resume with AI…` (OpenRouter `fast` structured JSON extraction into `candidateName`, `headline`, `contactLine`, `summary`, `skills[]`, `highlights[]`, `experience[]`, `education[]`).
3. **Editable Review Form before Save**:
   - Hydrate all parsed sections (including **multiple** experience entries and education rows, not just a single company/role).
   - Show an `"Original file attached"` badge (`source_storage_path`) and allow the user to refine any field or archetype before clicking **Save variant** (which inserts into `resume_variants` + initial `resume_variant_revisions` snapshot).

### 2.3 Variants Tab & Distraction-Free Document Editor
- **Variants Table** (`activeTab === "variants"`):
  - Show `Resume` (with default dot + `"Set as default"` action synced to `profiles.default_resume_variant_id`), `Focus` (freeform archetype or `Tailored · {Company}` linking to `/pipeline?card={opportunityId}`), `Version`, `Updated` (formatted in `profiles.timezone`), and row actions (`Tailor`, `Export ▾`, `Duplicate`, `Copy`, `Delete`).
  - Add an empty state when a brand-new user has 0 variants: prominent **"Upload your resume (PDF / DOCX)"** CTA + **"Start from blank"**.
- **Document Reader & Inline Editor** (`inspectingVariant`):
  - Make **all** document sections inline-editable (headline, contact line, summary, experience role/company/period/location/bullets + add/remove experience block, skills, and education).
  - Debounced auto-save (`PATCH /api/resumes/[id]`) with quiet `"Saving…"` / `"Saved"` indicator, plus an explicit **"Save revision"** button & collapsible **Revision History** drawer (`resume_variant_revisions`) with 1-click restore.
  - **Export Dropdown** replacing the static `.md` button:
    - `Download PDF` (ATS-clean typographic PDF rendered server-side, cached in `exports` bucket)
    - `Download DOCX` (editable Word document rendered server-side via `docx`, cached in `exports` bucket)
    - `Download Markdown (.md)`
    - `Copy Markdown` / `Print`

### 2.4 Tailor Tab (On-Demand OpenRouter Grounded Diffs)
- **Role Selector**: Populated from real user **`opportunities`** (ordered by `priority_score DESC, updated_at DESC`) with an opt-in `"Inbox Jobs"` group from `discovered_jobs` (`status = 'inbox'`). Display company, title, stage pill, and `Fit × Conversion` badges.
- **Role-Agnostic Evaluation Strip**:
  - Rename `"Technical"` → **`"Skills & Domain"`**, `"Scope"` → **`"Scope & Impact"`**, `"Context"` → **`"Context Fit"`** so scores read naturally for Executive Assistants and non-SWE roles.
  - Show instant client-side deterministic estimate immediately while fetching/reading cached LLM rubric score from `resume_scores` (`scored_at`, invalidated when resume revision or active `candidate_context_notes` hash changes).
- **On-Demand AI Tailoring (`ResumeTweak[]`)**:
  - Replace static `selectedRole.tweaks` with persisted `resume_tailoring_suggestions` for `(base_variant_id, opportunity_id | discovered_job_id)`.
  - Toolbar includes **"Generate AI tweaks"** (or **"Regenerate"** when suggestions already exist) + a compact indicator showing active `tailoring_aggressiveness` (`Light polish` / `Targeted tweaks` / `Deep rewrite` from `search_configs`) and count of active `candidate_context_notes` feeding the prompt.
  - Each generated tweak row displays:
    - Checkbox, title, target section label, estimated `+lift%`, expandable inline `before` / `after` diff, rationale, and **Grounding Chip** (e.g., `Context · Board Deck & Travel Coordination` or `JD · Calendar Management for C-Suite`).
    - Explicit **Truthfulness Guardrail**: OpenRouter is instructed never to invent employers, titles, tools, or metrics not present in the base resume or active `candidate_context_notes`.
  - Clicking **"Generate tailored version (N)"**:
    - Applies checked tweaks server-side (`POST /api/resumes/[id]/tailor-apply`), saves a new `resume_variants` row with `parent_variant_id` + `target_opportunity_id`, marks applied suggestions `status = 'applied'`, updates `opportunities.tailored_resume_id`, and displays a confirmation strip with:
      - `Open resume`
      - `Download PDF` (ready to upload into portals)
      - `Write cover letter →` (`/cover-letters?opportunity={opportunityId}`)
      - `AI Browser Prompt →` (opens the shared `BrowserPromptDrawer` preloaded with this opportunity + newly tailored resume)

### 2.5 Context Tab (Unified with `/config`)
- Back the **Context** tab directly with the unified `candidate_context_notes` table shared with `/config` → Context Library.
- Add inline editing for `tags`, `impact_weight` (1–4), and `severity` (`hard` / `soft` for `dealbreakers`) inside an expandable edit row while keeping the default table calm and scannable.
- Show a subtle link `"Also synced with Config & Job Scoring →"` (`/config?section=context`) so the user understands toggling a note affects job discovery, resume tailoring, cover letters, and browser prompts everywhere.

### 2.6 Unified `opportunities.id` Deep Links
- Standardize `bagchaseHref.resumes()` in [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts):
  - Primary parameter: `/resumes?tab=tailor&role=<opportunity_uuid>` (and optional `job=<discovered_job_uuid>` when triggered from an unpromoted Jobs Inbox card).
  - Variant deep-link: `/resumes?variant=<resume_variant_uuid>`.
  - Context deep-link: `/resumes?tab=context`.
- Update callers in [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) (pass `job.opportunityId` if promoted, else `job.id` via `job=` param) and [`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) (pass `opportunity.id` UUID).

---

## 3. Database Tables, Columns, Storage Buckets & RLS

All user-owned tables enforce `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`, `updated_at` trigger, and RLS:
```sql
ALTER TABLE <table_name> ENABLE ROW LEVEL SECURITY;
CREATE POLICY "<table_name>_owner_all" ON <table_name>
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
```

### 3.1 `resume_variants`
Stores base and tailored structured resumes.

| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Canonical variant ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `name` | `text NOT NULL` | Display name (e.g. `Executive Assistant · C-Suite` or `Acme · EA C-Suite`) |
| `version` | `text NOT NULL DEFAULT 'v1.0'` | Human version tag (`v1.0`, `v1.0-acme`) |
| `archetype` | `text NOT NULL DEFAULT 'Generalist'` | **Freeform** role-agnostic / EA-friendly archetype |
| `candidate_name` | `text NOT NULL` | Candidate display name on resume header |
| `headline` | `text NOT NULL DEFAULT ''` | Resume sub-headline |
| `contact_line` | `text NOT NULL DEFAULT ''` | Formatted contact bar (location · email · phone · LinkedIn) |
| `summary` | `text NOT NULL DEFAULT ''` | Executive summary paragraph |
| `skills` | `text[] NOT NULL DEFAULT '{}'` | Core skills list |
| `highlights` | `text[] NOT NULL DEFAULT '{}'` | Top 3 summary proof points |
| `experience` | `jsonb NOT NULL DEFAULT '[]'` | `Array<{ id, company, role, period, location, bullets: string[] }>` |
| `education` | `jsonb NOT NULL DEFAULT '[]'` | `Array<{ id, school, degree, year, detail? }>` |
| `parent_variant_id` | `uuid NULL REFERENCES resume_variants(id) ON DELETE SET NULL` | Lineage parent for tailored variants |
| `target_opportunity_id` | `uuid NULL REFERENCES opportunities(id) ON DELETE SET NULL` | Linked opportunity when tailored |
| `target_discovered_job_id` | `uuid NULL REFERENCES discovered_jobs(id) ON DELETE SET NULL` | Linked inbox job if tailored prior to promotion |
| `lineage_meta` | `jsonb NULL` | `{ parentName, targetCompany, targetRoleTitle, appliedTweaksCount, projectedScore }` |
| `is_default` | `boolean NOT NULL DEFAULT false` | Default variant flag (partial unique index per user) |
| `source_storage_path` | `text NULL` | Original uploaded file path in `resume-uploads` bucket |
| `source_file_name` | `text NULL` | Original uploaded filename |
| `source_mime_type` | `text NULL` | Original MIME type (`application/pdf`, `application/vnd.openxmlformats-...`) |
| `parse_status` | `text NOT NULL DEFAULT 'ready'` | `'uploading' \| 'parsing' \| 'ready' \| 'failed'` |
| `parse_error` | `text NULL` | Error message if parsing failed |
| `latest_export_pdf_path` | `text NULL` | Cached path in `exports` bucket (invalidated on content edit) |
| `latest_export_docx_path` | `text NULL` | Cached path in `exports` bucket (invalidated on content edit) |
| `content_hash` | `text NOT NULL DEFAULT ''` | SHA-256 of structured resume JSON (cache key for exports & `resume_scores`) |
| `revision_number` | `int NOT NULL DEFAULT 1` | Monotonic revision counter |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Creation timestamp |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | Last edit timestamp |

**Indexes**:
- `CREATE INDEX idx_resume_variants_user_updated ON resume_variants(user_id, updated_at DESC);`
- `CREATE UNIQUE INDEX idx_resume_variants_one_default ON resume_variants(user_id) WHERE is_default = true;`
- `CREATE INDEX idx_resume_variants_opportunity ON resume_variants(user_id, target_opportunity_id) WHERE target_opportunity_id IS NOT NULL;`

### 3.2 `resume_variant_revisions`
Immutable edit snapshots enabling undo/restore and revision history.

| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Revision ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `variant_id` | `uuid NOT NULL REFERENCES resume_variants(id) ON DELETE CASCADE` | Parent variant |
| `revision_number` | `int NOT NULL` | Sequence number (`1, 2, 3…`) |
| `change_summary` | `text NOT NULL DEFAULT 'Manual edit'` | E.g. `'Initial PDF import'`, `'Inline bullet edits'`, `'Applied 3 AI tweaks'` |
| `snapshot` | `jsonb NOT NULL` | Full structured resume payload (`headline`, `summary`, `skills`, `experience`, `education`, etc.) |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Snapshot time |

**Index**: `CREATE UNIQUE INDEX idx_resume_revisions_variant_num ON resume_variant_revisions(variant_id, revision_number DESC);`

### 3.3 `resume_tailoring_suggestions`
Persists OpenRouter-generated `ResumeTweak[]` suggestions per `(base_variant_id, target)`.

| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Tweak ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `base_variant_id` | `uuid NOT NULL REFERENCES resume_variants(id) ON DELETE CASCADE` | Source variant evaluated |
| `base_content_hash` | `text NOT NULL` | Hash of base variant when generated (detects stale diffs) |
| `opportunity_id` | `uuid NULL REFERENCES opportunities(id) ON DELETE CASCADE` | Target opportunity |
| `discovered_job_id` | `uuid NULL REFERENCES discovered_jobs(id) ON DELETE CASCADE` | Target inbox job (when not yet promoted) |
| `section_label` | `text NOT NULL` | Display label (e.g., `Summary`, `Experience · Acme Corp`) |
| `title` | `text NOT NULL` | Crisp edit headline |
| `rationale` | `text NOT NULL` | Why this change improves role fit |
| `grounded_in` | `text NOT NULL` | Provenance label (e.g., `Candidate Context · Board Deck Prep` or `JD Requirement`) |
| `source_context_note_id` | `uuid NULL REFERENCES candidate_context_notes(id) ON DELETE SET NULL` | Explicit FK when grounded in a context note |
| `score_lift` | `smallint NOT NULL DEFAULT 2` | Projected score delta (`1–10`) |
| `before_text` | `text NOT NULL` | Exact original text from base variant |
| `after_text` | `text NOT NULL` | Proposed truthful replacement |
| `target_spec` | `jsonb NOT NULL` | Discriminated union: `{ kind: "summary" } \| { kind: "experience", experienceId, bulletIndex, label } \| { kind: "skills", addSkills: string[] }` |
| `status` | `text NOT NULL DEFAULT 'pending'` | `'pending' \| 'applied' \| 'dismissed'` |
| `applied_variant_id` | `uuid NULL REFERENCES resume_variants(id) ON DELETE SET NULL` | Tailored variant created from this tweak |
| `model_id` | `text NULL` | OpenRouter model used |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Generation timestamp |

**Constraint**: `CHECK (opportunity_id IS NOT NULL OR discovered_job_id IS NOT NULL)`.
**Index**: `CREATE INDEX idx_tailoring_lookup ON resume_tailoring_suggestions(user_id, base_variant_id, opportunity_id, discovered_job_id, status);`

### 3.4 `resume_scores`
Caches deterministic + LLM-enriched match evaluations for `(variant_id, opportunity_id | discovered_job_id)`.

| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Score record ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `variant_id` | `uuid NOT NULL REFERENCES resume_variants(id) ON DELETE CASCADE` | Evaluated variant |
| `opportunity_id` | `uuid NULL REFERENCES opportunities(id) ON DELETE CASCADE` | Target opportunity |
| `discovered_job_id` | `uuid NULL REFERENCES discovered_jobs(id) ON DELETE CASCADE` | Target inbox job |
| `variant_content_hash` | `text NOT NULL` | Cache invalidation key for resume edits |
| `context_hash` | `text NOT NULL` | Hash of active `candidate_context_notes` IDs + `updated_at` |
| `overall_score` | `smallint NOT NULL` | `0–100` composite score |
| `skills_score` | `smallint NOT NULL` | `0–100` role skills & domain fit (replaces SWE `technicalScore`) |
| `scope_score` | `smallint NOT NULL` | `0–100` seniority, executive scope & quantified impact |
| `context_score` | `smallint NOT NULL` | `0–100` active `candidate_context_notes` alignment |
| `matched_context_ids` | `uuid[] NOT NULL DEFAULT '{}'` | Matched active context note UUIDs |
| `strengths` | `jsonb NOT NULL DEFAULT '[]'` | `MatchSignalItem[]` |
| `gaps` | `jsonb NOT NULL DEFAULT '[]'` | `MatchSignalItem[]` |
| `evaluator_kind` | `text NOT NULL DEFAULT 'heuristic'` | `'heuristic' \| 'llm'` |
| `scored_at` | `timestamptz NOT NULL DEFAULT now()` | Timestamp |

**Unique Indexes**:
- `CREATE UNIQUE INDEX idx_resume_scores_opp ON resume_scores(user_id, variant_id, opportunity_id) WHERE opportunity_id IS NOT NULL;`
- `CREATE UNIQUE INDEX idx_resume_scores_job ON resume_scores(user_id, variant_id, discovered_job_id) WHERE discovered_job_id IS NOT NULL;`

### 3.5 `candidate_context_notes` (Unified Across `/resumes`, `/config`, `/jobs`, `/cover-letters`)
Matches [backend-requirements.md §3.1](../backend-requirements.md#31-core-identity-integrations--dream-job-config):

| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Note ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `category` | `text NOT NULL CHECK (category IN ('highlights','skills','preferences','dealbreakers','goals','notes'))` | Unified context bucket |
| `title` | `text NOT NULL` | Short summary label |
| `detail` | `text NOT NULL DEFAULT ''` | Full context description / proof story |
| `tags` | `text[] NOT NULL DEFAULT '{}'` | Searchable chips |
| `match_keywords` | `text[] NOT NULL DEFAULT '{}'` | Extracted/user keywords for fast client & SQL matching |
| `impact_weight` | `smallint NOT NULL DEFAULT 2 CHECK (impact_weight BETWEEN 1 AND 4)` | Scoring influence weight |
| `severity` | `text NOT NULL DEFAULT 'soft' CHECK (severity IN ('hard','soft'))` | Used for `dealbreakers` (`hard` vs `soft`) |
| `impact_metric` | `text NULL` | Optional metric callout (replaces `/config` `ExperienceHighlightItem.impactMetric`) |
| `active` | `boolean NOT NULL DEFAULT true` | Toggle switch controlling inclusion in scoring/tailoring |
| `embedding` | `vector(1536) NULL` | Semantic retrieval during tailoring & job scoring |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Creation time |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | Last edit time |

### 3.6 Cross-Table Foreign Key Links
- `profiles.default_resume_variant_id uuid REFERENCES resume_variants(id) ON DELETE SET NULL` — synced whenever `is_default` changes.
- `opportunities.resume_variant_id` & `opportunities.tailored_resume_id` — updated automatically when a tailored variant is created for an opportunity.

### 3.7 Supabase Storage Buckets & RLS Policies
Both buckets are **private** (`public = false`) and enforce user-prefix folder isolation `(storage.foldername(name))[1] = auth.uid()::text`:

| Bucket | Path Convention | Allowed MIME / Max Size | Retention |
| :--- | :--- | :--- | :--- |
| `resume-uploads` | `{user_id}/{upload_uuid}/{safe_filename}` | `application/pdf`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `text/markdown`, `text/plain` · **10 MB** | Kept while linked to a `resume_variants` row; orphaned uploads purged by `/api/cron/cleanup-storage` after 30d |
| `exports` | `{user_id}/resumes/{variant_id}/{content_hash}.{pdf\|docx\|md}` | `application/pdf`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `text/markdown` · **15 MB** | Cached per `content_hash`; stale exports (>30d) purged by `/api/cron/cleanup-storage` |

---

## 4. API Routes & Server Actions

### 4.1 Client vs. Server Split (`lib/resumes/scoring.ts`)
- **Keep client-safe in [`lib/resumes/scoring.ts`](../../lib/resumes/scoring.ts)** (zero Node/DB imports):
  - `evaluateResumeForRole()` — refactor to remove SWE-only checks (`"staff" | "architected" | "led a"`), add role-agnostic executive/impact/leadership heuristics (e.g., executive support / stakeholder management / quantified metrics / scope verbs), rename `technicalScore` → `skillsScore`, and use for **instant optimistic preview** in the UI before the cached LLM score resolves.
  - `rankVariantsForRole()` — ranks variants using cached `resume_scores` when present, falling back to `evaluateResumeForRole()`.
  - `applyTweaksPreview()` (refactored from `createTailoredVariant()`) — pure function for previewing diff merges client-side and executing identical merges server-side.
  - `resumeToMarkdown()` — shared between client Copy button and server `.md` export.
- **Move all heavy/privileged logic to server-only modules (`import "server-only"`)**:
  - `lib/resumes/server/parse-file.ts` — extracts plain text via `unpdf` (`.pdf`) and `mammoth` (`.docx`), validates minimum character threshold, calls OpenRouter `fast` (`generateObject` with Zod schema) to produce a structured `ParsedResumePayload`.
  - `lib/resumes/server/tailor.ts` — gathers `resume_variants`, target `opportunities` / `discovered_jobs`, `company_profiles`, active `candidate_context_notes`, and `search_configs.tailoring_aggressiveness`; invokes OpenRouter `balanced` (`generateObject`) to return grounded `ResumeTweak[]` + updated `MatchEvaluation` (`resume_scores`).
  - `lib/resumes/server/export-pdf.tsx` — renders an ATS-friendly, single-column/clean typographic PDF buffer (`@react-pdf/renderer` or `pdf-lib`) with selectable text (never rasterized).
  - `lib/resumes/server/export-docx.ts` — builds a clean, editable `.docx` buffer using the `docx` npm package matching the resume structure.
  - `lib/resumes/server/queries.ts` — typed Supabase server queries for `app/resumes/page.tsx` hydration and hash computation (`computeResumeContentHash`, `computeContextHash`).

### 4.2 Route Handlers & Server Actions

| Surface | Endpoint / Action | Runtime / Model | Responsibility |
| :--- | :--- | :--- | :--- |
| **Upload & Parse** | `POST /api/resumes/upload-parse` | `nodejs` · OpenRouter `fast` | Accepts `multipart/form-data` (`file`, optional `archetype`), uploads original to `resume-uploads` bucket, extracts raw text via `unpdf` / `mammoth`, parses structured JSON via OpenRouter `fast`, returns `{ storagePath, fileName, mimeType, parsed, warnings }` for review in `NewResumeDialog`. |
| **Create Variant** | `POST /api/resumes` (or Server Action `createResumeVariantAction`) | Server | Validates with Zod, computes `content_hash`, inserts `resume_variants` + rev 1 in `resume_variant_revisions`, optionally sets `profiles.default_resume_variant_id`. |
| **Update / Inline Edit** | `PATCH /api/resumes/[id]` | Server | Persists inline edits (headline, contact, summary, experience, skills, education, archetype, name, `isDefault`), recomputes `content_hash`, clears stale `latest_export_*_path`, optionally writes a `resume_variant_revisions` snapshot when `createRevision: true` or revision interval exceeded. |
| **Delete Variant** | `DELETE /api/resumes/[id]` | Server | Deletes variant (preventing deleting the last remaining variant unless confirmed), removes orphaned `resume-uploads` / `exports` objects, reassigns default if needed. |
| **Revision History & Restore** | `GET /api/resumes/[id]/revisions` & `POST /api/resumes/[id]/revisions/[revId]/restore` | Server | Lists snapshots and restores a chosen snapshot as a new revision number. |
| **Generate AI Tweaks & Score** | `POST /api/resumes/tailor/suggest` | `nodejs` · OpenRouter `balanced` | Body: `{ baseVariantId, opportunityId?, discoveredJobId?, forceRegenerate? }`. Reads real JD + `company_profiles` + active `candidate_context_notes` + `tailoring_aggressiveness`. Persists `resume_tailoring_suggestions` and upserts `resume_scores` (`evaluator_kind = 'llm'`). Logs tokens to `ai_usage_logs`. |
| **Apply Tweaks → New Variant** | `POST /api/resumes/tailor/apply` | Server | Body: `{ baseVariantId, opportunityId?, discoveredJobId?, tweakIds: uuid[] }`. Server-side merges selected tweaks into a new `resume_variants` row with `parent_variant_id` + `target_opportunity_id`, marks tweaks `'applied'`, updates `opportunities.tailored_resume_id`, writes rev 1 + `opportunity_activities` event. |
| **Server Export (PDF/DOCX/MD)** | `POST /api/resumes/[id]/export` | `nodejs` | Body: `{ format: 'pdf' \| 'docx' \| 'md' }`. Checks `exports` cache by `(variant_id, content_hash)`; if missing, generates buffer via `export-pdf.tsx` / `export-docx.ts` / `resumeToMarkdown()`, uploads to `exports` bucket, updates `latest_export_*_path`, and returns a 10-minute signed download URL + deterministic filename (e.g. `Jane_Doe_Acme_EA_v1.0.pdf`). |
| **Context Notes CRUD** | Server Actions in `app/resumes/actions.ts` (`createContextNoteAction`, `updateContextNoteAction`, `toggleContextNoteAction`, `deleteContextNoteAction`) | Server + async embedding (`fast`) | CRUD against unified `candidate_context_notes`, revalidating `/resumes`, `/config`, and `/cover-letters`, and asynchronously updating `embedding` (`vector(1536)`). |

---

## 5. Next.js 16 Compatibility

[`next.config.ts`](../../next.config.ts) enables both `cacheComponents: true` and `partialPrefetching: true`. To avoid build/runtime errors:

1. **`<Suspense>` Boundary for Cookies + `useSearchParams()`**:
   - In [`app/resumes/page.tsx`](../../app/resumes/page.tsx), keep the top-level page shell static and wrap an async Server Component (`ResumesLoader`) inside `<Suspense fallback={<ResumesWorkspaceSkeleton />}>`.
   - `ResumesLoader` calls `createClient()` (`@supabase/ssr`, which reads `cookies()`), fetches initial `profiles`, `resume_variants`, `candidate_context_notes`, `opportunities` (with joined `discovered_jobs` JD fields), `resume_scores`, and `search_configs.tailoring_aggressiveness`, and passes them as serializable props into `<ResumesWorkspace initialData={...} />`.
   - Because `ResumesWorkspace` calls `useSearchParams()`, keeping it inside the same `<Suspense>` boundary satisfies Next.js 16 prerendering rules.
2. **Cache Tag Discipline**:
   - Never call cookie-reading Supabase clients inside shared `"use cache"`. Either keep `ResumesLoader` dynamically rendered inside `<Suspense>` (simplest and safest for single-user CRM freshness) or use `"use cache: private"` keyed by `userId` with `cacheTag(\`user:${userId}:resumes\`)` and `cacheTag(\`user:${userId}:context-notes\`)`.
3. **Deep-Link Query Parameter Contract**:
   - `/resumes?tab=tailor&role=<opportunity_uuid>` — opens Tailor tab with that opportunity selected.
   - `/resumes?tab=tailor&job=<discovered_job_uuid>` — opens Tailor tab for an unpromoted inbox job (if already promoted, automatically resolves to its `opportunity_id`).
   - `/resumes?variant=<resume_variant_uuid>` — opens the inline reader/editor directly on that variant.
   - `/resumes?tab=context` — opens the Context tab.
   - Keep `key={searchParams.toString()}` or a controlled sync effect so navigating from Orion Drawer / Pipeline / Jobs updates the active tab and selected role without losing unsaved edits (prompting if dirty).
4. **Node.js Runtime & `serverExternalPackages`**:
   - Export `export const runtime = "nodejs";` on `app/api/resumes/upload-parse/route.ts` and `app/api/resumes/[id]/export/route.ts`.
   - Add `serverExternalPackages: ["unpdf", "mammoth", "@react-pdf/renderer"]` (or `pdf-lib` if used) to [`next.config.ts`](../../next.config.ts) so Turbopack does not attempt to bundle native/PDF worker assets into client/edge chunks.

---

## 6. Exact Files to Create / Modify

### Files to Create
| File | Purpose |
| :--- | :--- |
| `supabase/migrations/2026xxxx_resumes_and_context.sql` | Tables (`resume_variants`, `resume_variant_revisions`, `resume_tailoring_suggestions`, `resume_scores`, `candidate_context_notes`), RLS policies, indexes, `profiles`/`opportunities` FKs, and Storage bucket policies (`resume-uploads`, `exports`). |
| `lib/resumes/schemas.ts` | Zod schemas for upload/parse payload, variant create/update, tailoring suggestions, context notes, and export requests. |
| `lib/resumes/server/queries.ts` | Server-side Supabase data loaders (`getResumesWorkspaceData`), content/context hashing helpers. |
| `lib/resumes/server/parse-file.ts` | `unpdf` + `mammoth` text extraction and OpenRouter `fast` structured resume JSON parser. |
| `lib/resumes/server/tailor.ts` | OpenRouter `balanced` grounded `ResumeTweak[]` generator and LLM rubric evaluator (`resume_scores`). |
| `lib/resumes/server/export-pdf.tsx` | Server-side ATS-clean PDF renderer for `ResumeVariant`. |
| `lib/resumes/server/export-docx.ts` | Server-side `.docx` builder via `docx`. |
| `app/resumes/actions.ts` | Server Actions for `resume_variants` CRUD, set-default, revision restore, and `candidate_context_notes` CRUD. |
| `app/api/resumes/upload-parse/route.ts` | `POST` multipart upload to `resume-uploads` + parse pipeline. |
| `app/api/resumes/[id]/route.ts` | `PATCH` (debounced inline edits) and `DELETE` variant handlers. |
| `app/api/resumes/[id]/revisions/route.ts` | `GET` revision list + `POST` restore revision. |
| `app/api/resumes/[id]/export/route.ts` | `POST` PDF / DOCX / MD export with `exports` bucket caching & signed URL response. |
| `app/api/resumes/tailor/suggest/route.ts` | `POST` on-demand OpenRouter tweak generation + LLM rubric scoring. |
| `app/api/resumes/tailor/apply/route.ts` | `POST` apply checked tweaks into a new lineage-linked `resume_variants` row. |
| `components/resumes/resumes-skeleton.tsx` | Clean loading skeleton for `<Suspense>` fallback in `app/resumes/page.tsx`. |
| `components/resumes/revision-history-sheet.tsx` | Collapsible sheet to inspect and restore `resume_variant_revisions`. |

### Files to Modify
| File | Changes |
| :--- | :--- |
| [`next.config.ts`](../../next.config.ts) | Add `serverExternalPackages` for `unpdf`, `mammoth`, and PDF renderer. |
| [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) | Update `bagchaseHref.resumes()` to support `role` (opportunity UUID), `job` (discovered job UUID), `variant`, and `tab`; remove disjoint slug dependencies once DB is wired. |
| [`lib/resumes/types.ts`](../../lib/resumes/types.ts) | Make `ResumeArchetype = string`; replace `TargetRole` with DB-aligned `TailorTarget` (opportunity or discovered job with full USD salary ints & JD text); rename `technicalScore` → `skillsScore`; add storage/export/revision fields. |
| [`lib/resumes/data.ts`](../../lib/resumes/data.ts) | Replace SWE `ARCHETYPE_OPTIONS` with EA-friendly `SUGGESTED_ARCHETYPES`; keep `CONTEXT_CATEGORY_META` generalized (remove SWE jargon like `"production stacks"`, `"Leveling"`); deprecate/remove hardcoded `INITIAL_*` mock arrays once wired. |
| [`lib/resumes/scoring.ts`](../../lib/resumes/scoring.ts) | Remove SWE-only heuristics (`hasStaffSignal`); rename `technicalScore` → `skillsScore`; make `applyTweaks()` reusable on both client preview and server apply. |
| [`app/resumes/page.tsx`](../../app/resumes/page.tsx) | Add `<Suspense fallback={<ResumesWorkspaceSkeleton />}>` wrapping an async `ResumesLoader` Server Component. |
| [`components/resumes/resumes-workspace.tsx`](../../components/resumes/resumes-workspace.tsx) | Hydrate from server props; wire inline edits, revision history, server PDF/DOCX/MD exports, on-demand OpenRouter tailoring (`POST /api/resumes/tailor/suggest` + `apply`), unified `candidate_context_notes` CRUD, EA-friendly copy, and post-tailor CTA to Cover Letters + AI Browser Prompt drawer. |
| [`components/resumes/new-resume-dialog.tsx`](../../components/resumes/new-resume-dialog.tsx) | Replace stubbed PDF/DOCX handler with real `POST /api/resumes/upload-parse` + 3-step progress UI, freeform archetype combobox, multi-experience/education review, and profile-hydrated defaults. |
| [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) | Pass unified `opportunityId` (or `job=` UUID) into `bagchaseHref.resumes()`. |
| [`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) | Pass unified `opportunity.id` UUID into `bagchaseHref.resumes()` and display linked `tailored_resume_id` status. |

---

## 7. Verification Checklist

- [ ] **Dependencies & Env**: `unpdf`, `mammoth`, `docx`, PDF renderer, `zod`, `ai`, `@openrouter/ai-sdk-provider`, `@supabase/supabase-js`, `@supabase/ssr` installed; `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL_FAST`, `OPENROUTER_MODEL_BALANCED` configured.
- [ ] **Schema & RLS**: Migration applies cleanly; RLS blocks cross-user reads/writes on all 5 tables; partial unique index enforces at most 1 `is_default = true` variant per user; Storage policies on `resume-uploads` and `exports` reject paths outside `{auth.uid()}/...`.
- [ ] **PDF & DOCX Upload Parsing**:
  - Uploading a real `.pdf` and a real `.docx` EA resume uploads to `resume-uploads`, extracts text server-side, populates all experience/education/skills sections in `NewResumeDialog` with progress states, and persists to `resume_variants` + rev 1.
  - Uploading a scanned/empty PDF shows a graceful error and paste fallback without crashing.
- [ ] **Freeform Archetypes**: User can pick an EA preset (`Executive Assistant · C-Suite`) OR type a brand-new custom archetype (e.g., `Remote Family Office EA`), save, reload, and see it persisted.
- [ ] **Inline Editing & Revisions**: Editing summary, bullets, skills, or experience metadata persists across reload, clears stale export cache, creates revision snapshots, and restores an older revision cleanly.
- [ ] **Grounded AI Tailoring**:
  - Clicking **Generate AI tweaks** for a real Opportunity calls OpenRouter `balanced` with the actual JD + active `candidate_context_notes`, persists `resume_tailoring_suggestions` and `resume_scores`, and grounds every tweak in real user facts (no fabricated employers/metrics).
  - Toggling a `candidate_context_notes` item on `/resumes?tab=context` immediately reflects on `/config?section=context` and updates the context hash.
  - Clicking **Generate tailored version** creates a lineage-linked variant, sets `opportunities.tailored_resume_id`, and links cleanly to `/cover-letters?opportunity=<uuid>`.
- [ ] **Server Exports**: Downloading `.pdf`, `.docx`, and `.md` returns signed URLs from `exports`, produces selectable-text PDF and valid Word `.docx`, and reuses cached files when `content_hash` is unchanged.
- [ ] **Next.js 16 Build**: `npm run build` succeeds with `cacheComponents: true` and `partialPrefetching: true` (no uncaught `cookies()` or `useSearchParams()` Suspense errors); deep links `?tab=tailor&role=<uuid>`, `?variant=<uuid>`, and `?tab=context` resolve cleanly on hard reload.
