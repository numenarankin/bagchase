# Implementation Plan: Cover Letters & AI Browser Application Prompt Generator (`/cover-letters` + Shared Drawer)

> Aligned with [backend-requirements.md](../backend-requirements.md) (**Agentic GTM Job-Search CRM** — remote Executive Assistant first, Voice DNA + edit-learned `outbound_voice` rules, Exa company hooks, and Portal Automation Assist).

---

## 1. Goal & Current State

### Goal
1. **Cover Letters (`/cover-letters`)**: Replace the deterministic, SWE-hardcoded cover-letter mock with a persistent, Supabase-backed studio powered by **streaming OpenRouter (`balanced`) generation** grounded in real Exa company/exec hooks (`company_profiles`), connection/affinity context (`contacts` + `profiles.affiliations`), active **Voice DNA** (`writing_samples`), and **edit-learned `outbound_voice` rules** (`agent_memory_rules`), backed by real PDF/DOCX uploads (`unpdf` / `mammoth`), LLM Voice DNA extraction, version snapshots, and server-rendered **PDF / DOCX / MD** exports.
2. **AI Browser Application Prompt Generator**: Build BagChase's portal-automation assist for Workday, Greenhouse, Lever, Ashby, and LinkedIn Easy/External portals — accessible both as a **standalone Paste-a-Job tab/modal** and as a **1-click reusable drawer** on every Job and Pipeline card — assembling `profiles.application_profile`, the tailored resume filename, Exa hooks, calibrated salary expectations, and OpenRouter pre-written screening answers wrapped in strict **fact-only & STOP-before-Submit** guardrails, with 1-click **Copy** and **"Mark Applied (Touch 0)"**.

### Current State Audit (Exact Files & Gaps)

| File | Current Implementation & Concrete Gaps |
| :--- | :--- |
| [`app/cover-letters/page.tsx`](../../app/cover-letters/page.tsx) | Static shell wrapping `<CoverLettersWorkspace />` in `<Suspense fallback={null}>`. Fetches no server data. |
| [`components/cover-letters/cover-letters-workspace.tsx`](../../components/cover-letters/cover-letters-workspace.tsx) | 1,761-line client component storing all drafts, templates, samples, and avoided clichés in ephemeral `useState` with module-level `let nextLetterSeq = 1`. **Stubbed PDF/DOCX uploads (L671–691):** checks `/\.(pdf\|docx)$/i` and injects fake placeholder strings (`[Imported template structure from ${file.name}]` / `Imported writing sample from ${file.name}...`) instead of reading file bytes. `handleAddSample()` (L731–759) hardcodes `directnessScore: 86` and `detectedPatterns: ["Direct opening"]`. Exports are client-only `.md` `Blob` (`handleDownloadMd`, L646–662) and `window.print()` (L821). Uses a hardcoded `OPP_TO_JOB_ID` dictionary (L69–75) to bridge disjoint IDs (`opp-stripe` → `stripe-staff-product`), and `buildCustomTargetJob()` (L100–130) hardcodes SWE fallbacks (`Staff Software Engineer`, `Engineering`, `TypeScript/React craft`, `p95 latency by 60%+`). |
| [`lib/cover-letters/engine.ts`](../../lib/cover-letters/engine.ts) | `generateCoverLetter()` (L55–221) is pure deterministic template concatenation with hardcoded `"Alex Rivera"` sign-offs (L125, L173, L217) and SWE-only branches (`technical-memo`, `systems-depth`). Notably, `activeSamples` is declared in `GenerateDraftParams` (L17) but **never destructured or used** in generation. On the positive side, pure text-analysis helpers (`countWords`, `countSentences`, `computeAvgSentenceWords`, `formatReadTime`, `detectCliches`, `scrubClichesFromText`, `analyzeVoiceAndDraft`) are clean and reusable for instant client feedback. |
| [`lib/cover-letters/types.ts`](../../lib/cover-letters/types.ts) & [`lib/cover-letters/data.ts`](../../lib/cover-letters/data.ts) | SWE-only `StyleProfileId` (`crisp-operator \| warm-craftsman \| technical-memo`), SWE-only `SampleSourceType` (`Technical Note`), SWE-only `EMPHASIS_OPTIONS` (`systems-depth`, `p95 latency`), and 5 static `TARGET_JOBS` with pre-baked `productObservation` / `proofAngle` / `technicalDepth`. |
| [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) | `CanonicalOpportunityRef` maintains disjoint `coverLetterJobId` slugs (`stripe-staff-product`, `anthropic-product-eng`, etc.) instead of unifying on `opportunities.id` UUIDs. |
| [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) & [`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) | Pipeline panel links to `/cover-letters?job=${card.id}` (L1003); Job drawer has no Cover Letter link and **neither component has an AI Browser Application Prompt button or drawer yet**. |

---

## 2. UI & UX Changes Required

### 2.1 Part A — Cover Letters Studio (`/cover-letters`)

#### 1. Role-Agnostic & EA-Friendly Voice Presets and Controls
- Keep the 3 clean style preset IDs in storage (`crisp-operator`, `warm-craftsman`, `executive-brief` — mapping legacy `technical-memo` → `executive-brief`) with EA-friendly, role-agnostic labels and guidance:
  - **Crisp & Executive** (`crisp-operator`) — tight declarative sentences, outcome-anchored proof, zero filler.
  - **Warm & Polished** (`warm-craftsman`) — human, calm, high-EQ executive partnership tone.
  - **Structured Brief** (`executive-brief`) — scannable 3-bullet impact summary for busy executives/founders.
- Generalize `SampleSourceType` to `"Cover Letter" | "Email" | "Executive Bio" | "Memo / Note"` (migrating `"Technical Note"` → `"Memo / Note"`).
- Generalize `EMPHASIS_OPTIONS` (and expose them cleanly in a collapsible studio drawer/chips) to:
  - `quantified-impact` ("Quantified impact" — executive time saved, event/budget scope, operational metrics)
  - `company-hook` ("Exa company / exec hook" — lead with a real news/leadership signal)
  - `warm-affinity` ("Connection / shared affinity" — weave 1st-degree bridge or shared affiliation like SMU naturally)
  - `exec-partnership` ("Executive support scope" — calendar, travel, board prep, cross-functional ops)
  - `ultra-concise` ("Ultra-concise (<200w)")

#### 2. Streaming OpenRouter Generation Grounded in Exa + Voice DNA + Learned Rules
- Replace synchronous `synthesize()` with a real **streaming generation flow** (`POST /api/cover-letters/generate` via Vercel AI SDK `streamText`):
  - **Target selector**: Lists real user **`opportunities`** (with stage + `Fit × Conversion` badge), optional inbox `discovered_jobs`, and `Custom role / Paste JD…`.
  - **Context pill bar** inside the studio showing exactly what grounds the generation (expandable to inspect):
    - Linked **Resume Variant** (defaults to `opportunities.tailored_resume_id ?? opportunities.resume_variant_id ?? profiles.default_resume_variant_id`, switchable inline).
    - **Exa Company / Exec Hooks** pulled from `company_profiles.outreach_hooks` (with 1-click **"Refresh Exa hooks"** if stale/missing).
    - **Connection / Affinity Signal** (e.g., `Shared Affinity · SMU alum` or `1st-degree · Jane Smith` from `opportunity_contacts` / `contacts`).
    - **Voice DNA**: `{N} active samples` + `{M} learned voice rules` (`agent_memory_rules WHERE category = 'outbound_voice' AND active = true`) + synced `search_configs.avoid_phrases`.
  - **Streaming UX**: Tokens stream live into the canvas with a `"Stop"` button; preserves manual edits (`isDirty` guard asks before overwriting unless user clicks **Regenerate**); records `original_ai_content` alongside user-edited `content`.
  - **Edit-to-Learn Voice Feedback**: When the user edits a generated letter (>10% diff) and saves or marks it `Sent`, optionally run the async `fast` OpenRouter **Style Diff Analyzer** to propose/add a rule in `agent_memory_rules` (`category = 'outbound_voice'`, `origin = 'draft_edit'`) — viewable right in the **Voice** tab alongside `/config` → Writing & Voice.

#### 3. Real PDF/DOCX Upload + LLM Writing Sample DNA Extraction
- **Templates Tab (`cover_letter_templates`)**:
  - Uploading `.pdf`, `.docx`, `.md`, or `.txt` uploads the source file to `document-uploads/{userId}/templates/{uuid}/{filename}`, extracts full text server-side via `unpdf` / `mammoth`, and (for templates) optionally runs OpenRouter `fast` to infer `description`, `structure[]` steps, `word_target`, and reusable `{{placeholders}}`.
- **Voice Tab (`writing_samples`)**:
  - Uploading `.pdf`, `.docx`, `.md`, or `.txt` (or pasting prose) uploads to `document-uploads/{userId}/writing-samples/{uuid}/{filename}`, extracts text server-side, and runs **OpenRouter `fast` Voice DNA Extraction** (`POST /api/cover-letters/samples/extract-dna`) producing:
    - Exact `word_count`, `avg_sentence_words` (deterministic)
    - LLM-analyzed `directness_score` (0–100), `detected_patterns[]` (3–5 concrete stylistic habits), `tone_summary`, `signature_openers[]`, `signoff_style`, and `embedding vector(1536)`.
  - Display an **"Active Learned Voice Rules (`outbound_voice`)"** section directly below Writing Samples (synced with `agent_memory_rules` and `/config`), with active toggles and delete buttons so the candidate has full transparency into what her ghostwriter has learned from past email & letter edits.
  - Sync **Avoided clichés** (`search_configs.avoid_phrases`) and default **Prose tone / Mirroring intensity** (`search_configs.prose_tone`, `mirroring_intensity`) bidirectionally with `/config`.

#### 4. Versioning, Status & Server Exports
- **Version History**: Every save appends a row in `cover_letter_versions` (with version switcher and 1-click restore).
- **Status sync**: Updating status (`Polishing` / `Ready` / `Sent`) updates `cover_letters.status` and syncs `opportunities.cover_letter_draft_id` + `opportunities.cover_letter_status`.
- **Export Dropdown**: Replaces client-only `.md` / `window.print()` with `POST /api/cover-letters/[id]/export` generating clean letterhead **PDF**, editable **DOCX**, or **Markdown** stored in `exports` bucket and returned via 10-minute signed URL (retaining 1-click Copy and Print).

---

### 2.2 Part B — AI Browser Application Prompt Generator

Designed so she can delegate tedious Workday, Greenhouse, Lever, Ashby, BambooHR, or LinkedIn portal forms to any AI browser (Comet, Operator/Atlas, Claude in Chrome) with **zero hallucination risk** and a **mandatory stop before final Submit**.

#### 1. Entry Points
1. **Standalone "Browser Prompts" (Paste-a-Job) Tab on `/cover-letters`**:
   - Add a 4th tab to [`components/cover-letters/cover-letters-workspace.tsx`](../../components/cover-letters/cover-letters-workspace.tsx): `Letters` | `Templates` | `Voice` | **`Browser Prompts`** (deep-linkable via `/cover-letters?tab=browser-prompt` and `/cover-letters?tab=browser-prompt&opportunity=<uuid>`).
   - **Paste-a-Job Card** at the top of the tab:
     - Segmented mode: **`Paste Portal URL`** (Workday, Greenhouse, Lever, Ashby, LinkedIn, etc.) **or** **`Paste Raw JD`** **or** **`Pick from Pipeline`**.
     - When a URL is pasted and submitted: calls `POST /api/applications/resolve-job` which tries **direct ATS JSON hydration** first (Greenhouse / Ashby / Lever public APIs), then falls back to **Exa `/contents` (`livecrawl: "preferred"`)** + OpenRouter `fast` extraction of `company`, `role`, `location`, `salary_min_usd`, `salary_max_usd`, `apply_url`, `description`, `detected_screening_questions[]`, plus cached/live Exa `company_profiles.outreach_hooks`.
     - Shows an optional checkbox: **"Also save as Opportunity in Pipeline"** (if not already tracked).
   - **Recent Application Prompts History Table** below the generator: lists past `application_prompts` rows (`Company · Role`, `Resume Used`, `Status`: `Drafted` / `Copied` / `Applied`, `Created`), with 1-click **Copy Prompt**, **Re-open**, and **Mark Applied (Touch 0)**.
2. **Global Paste-a-Job Modal + Reusable Card Drawer (`BrowserPromptDrawer`)**:
   - **Reusable Sheet/Drawer** (`components/applications/browser-prompt-drawer.tsx`) wrapping the exact same core generator (`components/applications/browser-prompt-generator.tsx`):
     - Triggered via a 1-click **"AI Browser Prompt"** button on:
       - [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) (action bar next to Promote/Apply)
       - [`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) (next to `Tailor CV` and `Letter`)
       - [`components/resumes/resumes-workspace.tsx`](../../components/resumes/resumes-workspace.tsx) (post-tailoring confirmation banner)
     - Opens pre-populated with that Job / Opportunity's URL, JD, Exa hooks, tailored resume, and saved cover letter (if any) — generating or loading the latest saved `application_prompts` record in 1 click.

#### 2. Context Assembly & Inline Controls
Before or after generation, the user can review/adjust:
- **Application Profile Check** (from `profiles.application_profile`):
  - Full name, email, phone, city/state/zip, timezone, LinkedIn URL, portfolio URL, US work authorization (`Yes`), visa sponsorship required (`No`), notice period / earliest start date, remote work confirmation, optional pronouns / EEO preference.
  - If any required application field is blank (e.g., `phone` or `linkedinUrl`), displays a compact amber callout with inline quick-fill inputs that save directly back to `profiles.application_profile` (also editable in `/config`).
- **Resume Attachment Selector**:
  - Defaults to `opportunities.tailored_resume_id ?? opportunities.resume_variant_id ?? profiles.default_resume_variant_id`.
  - Displays the exact PDF filename referenced in the prompt (e.g., `Jane_Doe_Acme_Executive_Assistant.pdf`) alongside a **1-click `"Download PDF"`** button (`POST /api/resumes/[id]/export`) so the exact file is in her Downloads folder ready for the AI browser to upload.
- **Salary Expectation Calibration**:
  - Automatically computes a smart, truthful expectation string from `discovered_jobs`/`opportunities` (`salary_min_usd`–`salary_max_usd`) calibrated against `search_configs.comp_floor_usd` and `search_configs.comp_target_usd` (editable inline before copying).
- **Optional Cover Letter & Custom Portal Questions**:
  - Toggle to attach/include the latest saved `cover_letters` draft for this opportunity.
  - Optional textarea **"Extra portal screening questions (optional)"** where she can paste specific questions seen on the portal (e.g., *"Describe a time you managed conflicting C-suite calendars across 3+ time zones"*).

#### 3. Deterministic Prompt Structure & Hard Safety Guardrails
OpenRouter (`balanced`, `generateObject`) generates structured `preanswered_questions: Array<{ question, answer, groundingSource }>` and role highlights, and the server **deterministically wraps** the final `prompt_markdown` template so safety instructions can never be paraphrased or omitted by the LLM:

```markdown
# AI Browser Job Application Instructions

## 1. Target Portal & Role Verification
- **Portal URL:** {{apply_url}}
- **Company:** {{company}}
- **Role:** {{role}}
- First verify the open browser tab matches this exact company and role title. If the posting is closed or mismatched, STOP and notify me.

## 2. Candidate Application Profile (Use Exactly As Written)
- **Full Name:** {{full_name}}
- **Email:** {{reply_to_email}}
- **Phone:** {{phone}}
- **Location / Timezone:** {{city}}, {{state}} {{zip}} ({{timezone}})
- **LinkedIn:** {{linkedin_url}}
- **Work Authorization (US):** {{work_authorized_us}} | **Requires Sponsorship:** {{requires_sponsorship}}
- **Remote Work Confirmation:** Yes — seeking full-time remote W-2 role
- **Earliest Start / Notice Period:** {{notice_period}} ({{earliest_start_date}})
- **Salary Expectation:** {{calibrated_salary_expectation}}
- **EEO / Voluntary Disclosures:** {{eeo_preference}}

## 3. Resume & Document Upload
- **Resume file to upload:** `{{resume_export_filename}}`
- **Cover letter (if requested):** {{cover_letter_instruction_or_paste}}
- **Verified Experience Highlights (grounded in my resume):**
  {{grounded_resume_bullets}}

## 4. Pre-Written Screening Question Answers
(Editable inline in UI before copying — grounded in resume + active candidate_context_notes + Exa company hooks + Voice DNA)
- **Q: Why are you interested in {{company}}?**
  A: {{answer_1}}
- **Q: Describe your experience supporting C-suite executives / founders.**
  A: {{answer_2}}
...

## 5. HARD SAFETY GUARDRAILS (MANDATORY)
1. **USE ONLY THE FACTS PROVIDED ABOVE.** Never invent employers, dates, job titles, degrees, tools, references, or metrics.
2. **IF A REQUIRED FIELD IS NOT COVERED ABOVE**, leave it blank or pause and ask me — do not guess.
3. **UPLOAD `{{resume_export_filename}}`** when the portal asks for a resume/CV.
4. **HARD STOP BEFORE SUBMIT:** Complete all form fields and advance to the final review page, then **STOP BEFORE CLICKING THE FINAL "SUBMIT" / "SUBMIT APPLICATION" BUTTON** so I can review every answer and submit manually.
```

#### 4. Post-Copy Workflow: 1-Click Copy & "Mark Applied (Touch 0)"
- **Primary Button — `"Copy AI Browser Prompt"`**: Copies `prompt_markdown` to clipboard, shows `"Copied"` confirmation, and calls `PATCH /api/applications/prompts/[id]` setting `copied_at = now()`.
- **Secondary CTA — `"Mark Applied (Touch 0)"`**:
  - Calls `POST /api/applications/prompts/[id]/mark-applied`.
  - Transactionally:
    1. Sets `application_prompts.marked_applied_at = now()`.
    2. If no `opportunity_id` exists yet (e.g. from Paste-a-Job or unpromoted Inbox job), creates an `opportunities` row (allocating atomic `BC-XXX` via `user_counters`, `stage = 'Applied'`, `applied_at = now()`) and links `application_prompts.opportunity_id`.
    3. If already linked to an `opportunity`, transitions `stage = 'Applied'` (if currently `'Saved'`), sets `applied_at = COALESCE(applied_at, now())`, logs `stage_transitions`, appends an `opportunity_activities` entry (`"Submitted portal application via AI Browser Prompt (Touch 0)"`), records an implicit `job_feedback` signal (`signal_kind = 'implicit_apply'`), and refreshes activity/goal counts.
  - Immediately displays a follow-up prompt: **"Queue Touch 1 outreach to hiring manager / exec →"** linking directly to `/inbox?opportunity=<uuid>` or `/pipeline?card=<uuid>`.

---

## 3. Database Tables, Columns, Storage Buckets & RLS

All user-owned tables enforce `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`, `updated_at` trigger, and owner RLS (`auth.uid() = user_id`).

### 3.1 `cover_letter_templates`
| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Template ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `name` | `text NOT NULL` | Display name |
| `kind` | `text NOT NULL DEFAULT 'template' CHECK (kind IN ('template','example'))` | Reusable template vs. past winning example |
| `description` | `text NOT NULL DEFAULT ''` | Short summary |
| `structure` | `text[] NOT NULL DEFAULT '{}'` | Structural beats (`['Hook', 'Proof', 'Partnership Fit', 'Close']`) |
| `tags` | `text[] NOT NULL DEFAULT '{}'` | Filter tags |
| `outcome_badge` | `text NULL` | Optional badge for winning examples (`'Won Offer'`, `'Final Round'`) |
| `word_target` | `text NOT NULL DEFAULT '200–250 words'` | Target word count hint |
| `use_count` | `int NOT NULL DEFAULT 0` | Increment on generation |
| `body` | `text NOT NULL` | Template text with optional `{{placeholders}}` or full winning example text |
| `source_storage_path` | `text NULL` | Optional uploaded file path in `document-uploads` |
| `source_file_name` | `text NULL` | Original uploaded filename |
| `is_system_seed` | `boolean NOT NULL DEFAULT false` | True for starter templates cloned on onboarding |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Created time |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | Updated time |

### 3.2 `writing_samples`
| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Sample ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `title` | `text NOT NULL` | Sample title |
| `source_type` | `text NOT NULL DEFAULT 'Cover Letter' CHECK (source_type IN ('Cover Letter','Email','Executive Bio','Memo / Note'))` | Source category |
| `active` | `boolean NOT NULL DEFAULT true` | Included in Voice DNA conditioning |
| `excerpt` | `text NOT NULL` | First ~140 chars preview |
| `full_text` | `text NOT NULL` | Extracted/pasted full text |
| `word_count` | `int NOT NULL DEFAULT 0` | Exact word count |
| `avg_sentence_words` | `real NOT NULL DEFAULT 15.0` | Average sentence length |
| `directness_score` | `smallint NOT NULL DEFAULT 85 CHECK (directness_score BETWEEN 0 AND 100)` | LLM-extracted directness rating |
| `detected_patterns` | `text[] NOT NULL DEFAULT '{}'` | LLM-extracted stylistic patterns |
| `voice_dna` | `jsonb NOT NULL DEFAULT '{}'` | `{ toneSummary, signatureOpeners[], signoffStyle, sentenceRhythm, preferredTransitions[], vocabularyNotes }` |
| `dna_extracted_at` | `timestamptz NULL` | When OpenRouter `fast` extracted Voice DNA |
| `source_storage_path` | `text NULL` | Uploaded file in `document-uploads` |
| `source_file_name` | `text NULL` | Original filename |
| `embedding` | `vector(1536) NULL` | Semantic retrieval for style matching |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Created time |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | Updated time |

### 3.3 `cover_letters`
| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Cover letter ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `opportunity_id` | `uuid NULL REFERENCES opportunities(id) ON DELETE SET NULL` | Unified target opportunity |
| `discovered_job_id` | `uuid NULL REFERENCES discovered_jobs(id) ON DELETE SET NULL` | Optional target inbox job |
| `resume_variant_id` | `uuid NULL REFERENCES resume_variants(id) ON DELETE SET NULL` | Grounding resume variant |
| `template_id` | `uuid NULL REFERENCES cover_letter_templates(id) ON DELETE SET NULL` | Template used |
| `template_name` | `text NOT NULL DEFAULT ''` | Snapshot name in case template is deleted |
| `title` | `text NOT NULL` | Letter title (e.g., `Acme — Executive Assistant to CEO`) |
| `company` | `text NOT NULL` | Target company |
| `role` | `text NOT NULL` | Target role |
| `hiring_manager` | `text NOT NULL DEFAULT 'Hiring Team'` | Addressed recipient name |
| `style_profile_id` | `text NOT NULL DEFAULT 'crisp-operator'` | `'crisp-operator' \| 'warm-craftsman' \| 'executive-brief'` |
| `intensity` | `text NOT NULL DEFAULT 'balanced' CHECK (intensity IN ('subtle','balanced','strict'))` | Voice mirroring intensity |
| `emphasis_ids` | `text[] NOT NULL DEFAULT '{}'` | Selected emphasis chips |
| `custom_points` | `text NOT NULL DEFAULT ''` | User talking points woven in |
| `original_ai_content` | `text NULL` | Unedited AI output (for edit-diff voice learning) |
| `content` | `text NOT NULL` | Current cover letter body |
| `edit_distance_ratio` | `real NULL` | Ratio of user edits vs `original_ai_content` |
| `style_diff_analyzed` | `boolean NOT NULL DEFAULT false` | True once `fast` Style Diff Analyzer processed edits |
| `voice_match_pct` | `smallint NOT NULL DEFAULT 0` | Computed voice alignment score |
| `word_count` | `int NOT NULL DEFAULT 0` | Word count |
| `status` | `text NOT NULL DEFAULT 'Polishing' CHECK (status IN ('Polishing','Ready','Sent'))` | Draft status |
| `grounding_meta` | `jsonb NOT NULL DEFAULT '{}'` | `{ exaHooksUsed[], sampleIdsUsed[], voiceRuleIdsUsed[], connectionTier, modelId }` |
| `content_hash` | `text NOT NULL DEFAULT ''` | SHA-256 for export caching |
| `latest_export_pdf_path` | `text NULL` | Cached PDF in `exports` bucket |
| `latest_export_docx_path` | `text NULL` | Cached DOCX in `exports` bucket |
| `version_number` | `int NOT NULL DEFAULT 1` | Current version |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Created time |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | Last edit time |

**Indexes**:
- `CREATE INDEX idx_cover_letters_user_updated ON cover_letters(user_id, updated_at DESC);`
- `CREATE INDEX idx_cover_letters_opp ON cover_letters(user_id, opportunity_id) WHERE opportunity_id IS NOT NULL;`

### 3.4 `cover_letter_versions`
| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Version ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `cover_letter_id` | `uuid NOT NULL REFERENCES cover_letters(id) ON DELETE CASCADE` | Parent letter |
| `version_number` | `int NOT NULL` | Monotonic version (`1, 2, 3…`) |
| `source_kind` | `text NOT NULL DEFAULT 'manual'` | `'ai_generated' \| 'manual' \| 'cliche_scrub' \| 'restored'` |
| `content` | `text NOT NULL` | Snapshot text |
| `word_count` | `int NOT NULL DEFAULT 0` | Snapshot word count |
| `voice_match_pct` | `smallint NOT NULL DEFAULT 0` | Snapshot voice match |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Timestamp |

**Index**: `CREATE UNIQUE INDEX idx_cl_versions_letter_num ON cover_letter_versions(cover_letter_id, version_number DESC);`

### 3.5 `application_prompts` (AI Browser Application Prompt Generator)
Matches [backend-requirements.md §3.2](../backend-requirements.md#32-jobs-discovery-enrichment--pipeline-crm) with practical columns for Paste-a-Job + Touch 0 tracking:

| Column | Type & Constraints | Purpose |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Prompt ID |
| `user_id` | `uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` | Owner (RLS) |
| `opportunity_id` | `uuid NULL REFERENCES opportunities(id) ON DELETE SET NULL` | Linked pipeline opportunity |
| `discovered_job_id` | `uuid NULL REFERENCES discovered_jobs(id) ON DELETE SET NULL` | Linked inbox job |
| `source_url` | `text NULL` | Target hiring portal URL (Workday, Greenhouse, Lever, Ashby, LinkedIn, etc.) |
| `company` | `text NOT NULL` | Target company |
| `role` | `text NOT NULL` | Target role title |
| `resume_variant_id` | `uuid NULL REFERENCES resume_variants(id) ON DELETE SET NULL` | Selected resume variant |
| `resume_export_filename` | `text NULL` | Exact PDF filename instructed for upload |
| `cover_letter_id` | `uuid NULL REFERENCES cover_letters(id) ON DELETE SET NULL` | Optional attached cover letter |
| `salary_expectation_text` | `text NULL` | Calibrated salary answer used in prompt |
| `extra_questions_input` | `text NULL` | Any extra portal questions pasted by user |
| `prompt_markdown` | `text NOT NULL` | Full copy-ready AI browser prompt (with deterministic guardrails) |
| `preanswered_questions` | `jsonb NOT NULL DEFAULT '[]'` | `Array<{ id, question, answer, groundingSource }>` (editable inline) |
| `grounding_meta` | `jsonb NOT NULL DEFAULT '{}'` | `{ exaHooksUsed[], profileFieldsUsed[], jdSource: 'opportunity'\|'ats_json'\|'exa_contents'\|'raw_paste', modelId }` |
| `copied_at` | `timestamptz NULL` | Stamped on 1-click Copy |
| `marked_applied_at` | `timestamptz NULL` | Stamped on 1-click "Mark Applied (Touch 0)" |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Generation time |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | Last edit time |

**Indexes**:
- `CREATE INDEX idx_app_prompts_user_created ON application_prompts(user_id, created_at DESC);`
- `CREATE INDEX idx_app_prompts_opp ON application_prompts(user_id, opportunity_id) WHERE opportunity_id IS NOT NULL;`
- `CREATE INDEX idx_app_prompts_job ON application_prompts(user_id, discovered_job_id) WHERE discovered_job_id IS NOT NULL;`

### 3.6 Cross-Table Reads & Syncs (Defined in Core Schema)
- **`agent_memory_rules`**: Read `WHERE category = 'outbound_voice' AND active = true` during cover letter & screening-answer generation; write new rules (`origin = 'draft_edit'`) when user meaningfully edits a generated cover letter.
- **`profiles`**: Read `full_name`, `reply_to_email`, `location`, `timezone`, `affiliations`, `default_resume_variant_id`, and **`application_profile`** (`{ phone, city, state, zip, linkedinUrl, portfolioUrl, workAuthorizedUs, requiresSponsorship, noticePeriod, earliestStartDate, pronouns, eeoPreference }`); allow quick inline updates to `application_profile` from the Browser Prompt drawer.
- **`search_configs`**: Sync `prose_tone`, `mirroring_intensity`, `avoid_phrases`, `elevator_pitch`, `comp_floor_usd`, `comp_target_usd`.
- **`company_profiles`**: Read cached Exa `summary`, `recent_signals`, and `outreach_hooks` (`7–14d` TTL); refresh on demand via Exa if absent/stale.
- **`outreach_messages`**: Optional `pgvector` top-3 retrieval of user's past `final_body` emails for even tighter voice grounding.
- **`opportunities` + `user_counters` + `stage_transitions` + `opportunity_activities` + `job_feedback`**: Updated atomically on `cover_letters` save/status change and on **"Mark Applied (Touch 0)"**.

### 3.7 Supabase Storage Buckets & RLS Policies
Private buckets (`public = false`) enforcing `(storage.foldername(name))[1] = auth.uid()::text`:

| Bucket | Path Convention | Allowed MIME / Max Size | Retention |
| :--- | :--- | :--- | :--- |
| `document-uploads` | `{user_id}/templates/{upload_uuid}/{safe_filename}` and `{user_id}/writing-samples/{upload_uuid}/{safe_filename}` | `application/pdf`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `text/markdown`, `text/plain` · **10 MB** | Retained while linked to template/sample; orphans cleaned weekly by `/api/cron/cleanup-storage` |
| `exports` | `{user_id}/cover-letters/{cover_letter_id}/{content_hash}.{pdf\|docx\|md}` | `application/pdf`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `text/markdown` · **10 MB** | Cached by `content_hash`; stale exports (>30d) cleaned by `/api/cron/cleanup-storage` |

---

## 4. API Routes & Server Actions

### 4.1 Client vs. Server Split (`lib/cover-letters/engine.ts`)
- **Keep client-safe in [`lib/cover-letters/engine.ts`](../../lib/cover-letters/engine.ts)** (pure TypeScript, zero Node/DB/LLM imports):
  - `countWords()`, `countSentences()`, `computeAvgSentenceWords()`, `formatReadTime()`
  - `detectCliches()`, `scrubClichesFromText()` (generalize replacements — e.g., `"rockstar": "operator"` instead of `"engineer"`)
  - `analyzeVoiceAndDraft()` — instant live metrics (`voiceMatchPct`, `wordCount`, `detectedCliches`, `corpusAvgSentenceWords`) as the user types or as tokens stream in.
  - **Deprecate/remove `generateCoverLetter()`** deterministic string concatenation (replace with server streaming).
- **Create server-only modules (`import "server-only"`)**:
  - `lib/cover-letters/server/queries.ts` — Supabase loaders for `/cover-letters` initial hydration (`cover_letters`, `cover_letter_templates`, `writing_samples`, `application_prompts`, active `outbound_voice` rules, `opportunities`, `resume_variants`, `profiles`, `search_configs`).
  - `lib/cover-letters/server/generate.ts` — builds the grounded system + user prompt from Exa `company_profiles.outreach_hooks`, `contacts` affinity/connection tier, linked `resume_variants`, active `candidate_context_notes`, active `writing_samples` (Voice DNA + excerpts), active `agent_memory_rules` (`outbound_voice`), top-3 `pgvector` sent `outreach_messages`, and `avoid_phrases`; streams via OpenRouter `balanced` (`streamText`).
  - `lib/cover-letters/server/extract-document.ts` — `unpdf` / `mammoth` text extraction + OpenRouter `fast` **Voice DNA Extractor** (for writing samples) and template structure extractor (for templates).
  - `lib/cover-letters/server/style-diff.ts` — OpenRouter `fast` Style Diff Analyzer comparing `original_ai_content` → `content` when `edit_distance_ratio > 0.10`, upserting concrete rules into `agent_memory_rules` (`category = 'outbound_voice'`, `origin = 'draft_edit'`).
  - `lib/cover-letters/server/export-pdf.tsx` & `export-docx.ts` — clean letterhead PDF & Word `.docx` exporters cached in `exports` bucket.
  - `lib/applications/server/resolve-job.ts` — resolves a pasted portal URL via ATS JSON feeds (Greenhouse/Ashby/Lever) or Exa `/contents` (`livecrawl: "preferred"`) + OpenRouter `fast` structured extraction + Exa company hooks lookup.
  - `lib/applications/server/browser-prompt.ts` — assembles `profiles.application_profile` + chosen `resume_variants` + calibrated salary expectation + Exa hooks + active `candidate_context_notes` + Voice DNA; invokes OpenRouter `balanced` (`generateObject`) for `preanswered_questions[]` & highlights; **deterministically renders** `prompt_markdown` with the mandatory fact-only + **STOP before final Submit** guardrail block.

### 4.2 Route Handlers & Server Actions

| Surface | Endpoint / Action | Runtime / Model | Responsibility |
| :--- | :--- | :--- | :--- |
| **Streaming Cover Letter** | `POST /api/cover-letters/generate` | `nodejs` · OpenRouter `balanced` | Streams generated cover letter text (`toTextStreamResponse` / AI SDK data stream) grounded in opportunity JD, Exa hooks, connection/affinity tier, resume, active Voice DNA samples, and `outbound_voice` rules. Returns `X-Grounding-Meta` header (or stream data annotation) + logs to `ai_usage_logs`. |
| **Upload Template / Sample** | `POST /api/cover-letters/upload-parse` | `nodejs` · OpenRouter `fast` | Accepts `multipart/form-data` (`file`, `target: 'template' \| 'sample'`). Uploads to `document-uploads`, extracts text via `unpdf`/`mammoth`, extracts template structure OR Voice DNA (`directness_score`, `detected_patterns`, `voice_dna`, `embedding`), returns structured preview. |
| **Extract Voice DNA (Pasted Sample)** | `POST /api/cover-letters/samples/analyze` | `nodejs` · OpenRouter `fast` | Analyzes pasted `writing_samples.full_text` via OpenRouter `fast` to populate `directness_score`, `detected_patterns`, `voice_dna`, and `embedding`. |
| **Cover Letter CRUD & Versions** | Server Actions in `app/cover-letters/actions.ts` (`saveCoverLetterAction`, `updateCoverLetterStatusAction`, `deleteCoverLetterAction`, `restoreCoverLetterVersionAction`, `saveTemplateAction`, `deleteTemplateAction`, `saveWritingSampleAction`, `toggleWritingSampleAction`, `deleteWritingSampleAction`, `toggleVoiceRuleAction`, `updateAvoidPhrasesAction`) | Server + async `fast` diff | Persists to Postgres, appends `cover_letter_versions`, syncs `opportunities.cover_letter_draft_id` & `cover_letter_status`, syncs `search_configs.avoid_phrases`, and triggers async `style-diff.ts` when manual edit ratio >10%. |
| **Export Cover Letter** | `POST /api/cover-letters/[id]/export` | `nodejs` | Body: `{ format: 'pdf' \| 'docx' \| 'md' }`. Checks `exports` cache by `content_hash`, renders PDF/DOCX/MD if missing, uploads to `exports`, returns 10-minute signed URL. |
| **Resolve Pasted Job URL / Text** | `POST /api/applications/resolve-job` | `nodejs` · Exa + ATS + OpenRouter `fast` | Body: `{ url?, rawText? }`. Hydrates ATS JSON or Exa `/contents` (`livecrawl: "preferred"`), extracts structured job fields + detected portal screening questions, fetches/caches Exa `company_profiles.outreach_hooks`. |
| **Generate AI Browser Prompt** | `POST /api/applications/browser-prompt` | `nodejs` · OpenRouter `balanced` | Body: `{ opportunityId?, discoveredJobId?, resolvedJob?, resumeVariantId?, coverLetterId?, salaryExpectationOverride?, extraQuestions?, saveToPipeline? }`. Runs OpenRouter `balanced` for truthful screening answers, deterministically composes `prompt_markdown` with hard guardrails, persists to `application_prompts`, returns `{ prompt, missingProfileFields }`. |
| **Update / Copy Browser Prompt** | `PATCH /api/applications/prompts/[id]` | Server | Persists inline edits to `preanswered_questions` (re-rendering deterministic `prompt_markdown` so guardrails stay intact) or stamps `copied_at = now()`. |
| **Mark Applied (Touch 0)** | `POST /api/applications/prompts/[id]/mark-applied` | Server | Transactionally stamps `marked_applied_at`, creates or transitions `opportunities` → `'Applied'` (`applied_at = now()`), logs `stage_transitions` + `opportunity_activities` + `job_feedback` (`implicit_apply`). |
| **Quick-Update Application Profile** | Server Action `updateApplicationProfileAction` | Server | Patches `profiles.application_profile` inline from the Browser Prompt drawer/tab without forcing navigation away to `/config`. |

---

## 5. Next.js 16 Compatibility

Aligned with [`next.config.ts`](../../next.config.ts) (`cacheComponents: true`, `partialPrefetching: true`):

1. **`<Suspense>` Boundary for Cookies + `useSearchParams()`**:
   - Keep [`app/cover-letters/page.tsx`](../../app/cover-letters/page.tsx) as a static outer shell wrapping an async `CoverLettersLoader` Server Component inside `<Suspense fallback={<CoverLettersWorkspaceSkeleton />}>`.
   - `CoverLettersLoader` reads authenticated Supabase data via `@supabase/ssr` (`cookies()`) and passes serializable props into `<CoverLettersWorkspace initialData={...} />`, which reads `useSearchParams()`.
   - Never invoke cookie-backed Supabase clients inside shared `"use cache"` — keep `CoverLettersLoader` dynamic inside `<Suspense>` or use `"use cache: private"` tagged per `userId` (`user:${userId}:cover-letters`, `user:${userId}:application-prompts`, `user:${userId}:voice`).
2. **Deep-Link Query Parameter Contract**:
   - `/cover-letters?opportunity=<opportunity_uuid>` (canonical) and `/cover-letters?job=<opportunity_uuid | discovered_job_uuid>` (backward-compatible alias used by existing links): opens Draft Studio preloaded for that opportunity/job (re-opening an existing draft for that opportunity if one exists, or ready to stream a new draft).
   - `/cover-letters?draft=<cover_letter_uuid>`: opens Draft Studio on that saved draft.
   - `/cover-letters?tab=letters | templates | voice | browser-prompt`: activates the specified tab directly.
   - `/cover-letters?tab=browser-prompt&opportunity=<opportunity_uuid>` (or `&url=<encoded_portal_url>`): opens the standalone **Browser Prompts** tab preloaded for that opportunity or portal URL.
3. **Streaming & Node.js Runtime**:
   - Export `export const runtime = "nodejs";` on `app/api/cover-letters/generate/route.ts`, `app/api/cover-letters/upload-parse/route.ts`, `app/api/cover-letters/[id]/export/route.ts`, `app/api/applications/resolve-job/route.ts`, and `app/api/applications/browser-prompt/route.ts`.
   - Set `export const maxDuration = 60;` on streaming generation and Exa + OpenRouter browser-prompt endpoints for Vercel deployment safety.
   - Ensure `serverExternalPackages` in [`next.config.ts`](../../next.config.ts) includes `unpdf`, `mammoth`, and the PDF renderer package.

---

## 6. Exact Files to Create / Modify

### Files to Create
| File | Purpose |
| :--- | :--- |
| `supabase/migrations/2026xxxx_cover_letters_and_browser_prompts.sql` | Tables (`cover_letter_templates`, `writing_samples`, `cover_letters`, `cover_letter_versions`, `application_prompts`), RLS policies, indexes, `opportunities` FKs, and Storage bucket policies (`document-uploads`, `exports`). |
| `lib/cover-letters/schemas.ts` | Zod schemas for generation requests, upload/parse, Voice DNA extraction, templates, samples, exports, and browser prompt generation/updates. |
| `lib/cover-letters/server/queries.ts` | Server-side Supabase loaders for `/cover-letters` and shared browser-prompt context hydration. |
| `lib/cover-letters/server/generate.ts` | OpenRouter `balanced` streaming cover letter prompt builder & Exa/Voice DNA/outbound-rules conditioner. |
| `lib/cover-letters/server/extract-document.ts` | `unpdf`/`mammoth` extraction + OpenRouter `fast` Voice DNA & template structure extractors. |
| `lib/cover-letters/server/style-diff.ts` | OpenRouter `fast` edit-diff analyzer writing learned rules to `agent_memory_rules` (`category = 'outbound_voice'`). |
| `lib/cover-letters/server/export-pdf.tsx` | Server-side letterhead PDF renderer for saved cover letters. |
| `lib/cover-letters/server/export-docx.ts` | Server-side `.docx` exporter via `docx`. |
| `lib/applications/types.ts` | Shared types for `ApplicationPromptRecord`, `PreansweredQuestion`, `ResolvedExternalJob`, and `ApplicationProfile`. |
| `lib/applications/server/resolve-job.ts` | ATS JSON + Exa `/contents` (`livecrawl: "preferred"`) URL resolver & Exa company hooks loader. |
| `lib/applications/server/browser-prompt.ts` | OpenRouter `balanced` screening-answer generator + deterministic markdown builder with hard fact-only & STOP-before-Submit guardrails. |
| `app/cover-letters/actions.ts` | Server Actions for cover letters, versions, templates, writing samples, voice rules, avoided phrases, and quick `application_profile` edits. |
| `app/api/cover-letters/generate/route.ts` | `POST` streaming OpenRouter cover letter generation. |
| `app/api/cover-letters/upload-parse/route.ts` | `POST` multipart upload to `document-uploads` + `unpdf`/`mammoth` + OpenRouter `fast` extraction. |
| `app/api/cover-letters/samples/analyze/route.ts` | `POST` Voice DNA extraction for pasted writing samples. |
| `app/api/cover-letters/[id]/export/route.ts` | `POST` PDF / DOCX / MD export with `exports` bucket cache & signed URL. |
| `app/api/applications/resolve-job/route.ts` | `POST` Paste-a-Job URL / raw JD resolver. |
| `app/api/applications/browser-prompt/route.ts` | `POST` generate & persist AI Browser Application Prompt. |
| `app/api/applications/prompts/[id]/route.ts` | `PATCH` inline screening-answer edits & `copied_at` tracking; `DELETE` history entry. |
| `app/api/applications/prompts/[id]/mark-applied/route.ts` | `POST` transactional "Mark Applied (Touch 0)" action. |
| `components/cover-letters/cover-letters-skeleton.tsx` | `<Suspense>` fallback skeleton for `/cover-letters`. |
| `components/applications/browser-prompt-generator.tsx` | Core reusable AI Browser Application Prompt UI (Paste-a-Job / Pipeline mode, Application Profile completeness check, resume selector + 1-click PDF download, inline editable screening answers, deterministic guardrail preview, 1-click Copy, "Mark Applied (Touch 0)"). |
| `components/applications/browser-prompt-drawer.tsx` | Reusable Sheet/Drawer wrapper triggered from Job cards, Pipeline cards, and Resumes post-tailor bar. |

### Files to Modify
| File | Changes |
| :--- | :--- |
| [`next.config.ts`](../../next.config.ts) | Ensure `serverExternalPackages` covers `unpdf`, `mammoth`, and PDF renderer. |
| [`lib/bagchase/canonical.ts`](../../lib/bagchase/canonical.ts) | Extend `bagchaseHref.coverLetters()` to support `{ tab?: "letters" \| "templates" \| "voice" \| "browser-prompt", opportunity?: string, job?: string, draft?: string }`; unify on `opportunities.id` UUIDs. |
| [`lib/cover-letters/types.ts`](../../lib/cover-letters/types.ts) | Update `StyleProfileId` (`executive-brief`), `SampleSourceType` (`Executive Bio`, `Memo / Note`), add `VoiceDna`, `CoverLetterVersion`, `GroundingMeta`, and DB-backed `TargetOpportunityOption`. |
| [`lib/cover-letters/data.ts`](../../lib/cover-letters/data.ts) | Replace SWE `STYLE_PROFILES` copy and `EMPHASIS_OPTIONS` with EA/role-agnostic defaults; deprecate hardcoded `TARGET_JOBS` / `INITIAL_*` mock arrays once wired. |
| [`lib/cover-letters/engine.ts`](../../lib/cover-letters/engine.ts) | Keep pure client analytics (`countWords`, `detectCliches`, `scrubClichesFromText`, `analyzeVoiceAndDraft`); generalize cliché replacements; remove hardcoded SWE/Alex Rivera `generateCoverLetter()`. |
| [`app/cover-letters/page.tsx`](../../app/cover-letters/page.tsx) | Wrap async `CoverLettersLoader` Server Component inside `<Suspense fallback={<CoverLettersWorkspaceSkeleton />}>`. |
| [`components/cover-letters/cover-letters-workspace.tsx`](../../components/cover-letters/cover-letters-workspace.tsx) | Hydrate from server props; wire streaming OpenRouter generation, Exa hooks & affinity context pills, real PDF/DOCX uploads with Voice DNA extraction, `outbound_voice` learned rules panel, version history, server PDF/DOCX/MD exports, unified `opportunities.id` deep links, and the 4th **`Browser Prompts`** tab (Paste-a-Job + history table). |
| [`components/jobs/job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) | Add 1-click **"AI Browser Prompt"** button opening `<BrowserPromptDrawer discoveredJobId={job.id} opportunityId={job.opportunityId} />` plus Cover Letter deep link. |
| [`components/pipeline/opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) | Add 1-click **"AI Browser Prompt"** button next to `Tailor CV` / `Letter` opening `<BrowserPromptDrawer opportunityId={opportunity.id} />`; update `bagchaseHref.coverLetters({ opportunity: opportunity.id })`. |
| [`components/resumes/resumes-workspace.tsx`](../../components/resumes/resumes-workspace.tsx) | Add **"AI Browser Prompt →"** button to the post-tailoring confirmation banner launching `<BrowserPromptDrawer>` with the newly created tailored resume preselected. |

---

## 7. Verification Checklist

- [ ] **Dependencies & Env**: `unpdf`, `mammoth`, `docx`, PDF renderer, `zod`, `ai`, `@openrouter/ai-sdk-provider`, `exa-js`, `@supabase/supabase-js`, `@supabase/ssr` installed; `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL_FAST`, `OPENROUTER_MODEL_BALANCED`, `EXA_API_KEY` configured.
- [ ] **Schema & RLS**: Migration applies cleanly; owner RLS verified across `cover_letter_templates`, `writing_samples`, `cover_letters`, `cover_letter_versions`, and `application_prompts`; Storage RLS on `document-uploads` and `exports` blocks cross-user access.
- [ ] **Streaming Cover Letter Generation**:
  - Opening `/cover-letters?opportunity=<uuid>` (or legacy `?job=<uuid>`) loads the real Opportunity, streams a cover letter via OpenRouter `balanced`, grounds it in Exa `company_profiles.outreach_hooks`, active `writing_samples`, and active `outbound_voice` rules, and obeys `search_configs.avoid_phrases`.
  - Editing a generated letter (>10% changed) and saving creates a `cover_letter_versions` snapshot and asynchronously proposes/adds an `outbound_voice` rule in `agent_memory_rules`.
- [ ] **Real PDF/DOCX Template & Writing Sample Upload + Voice DNA**:
  - Uploading a `.pdf` or `.docx` writing sample stores it in `document-uploads`, extracts real text (no placeholder strings), runs OpenRouter `fast` Voice DNA extraction, and updates `avg_sentence_words`, `directness_score`, and `detected_patterns` in the Voice tab.
  - Uploading a `.pdf` or `.docx` template populates real template text and structure beats.
- [ ] **Server Exports**: Exporting a cover letter as PDF, DOCX, or MD returns a signed URL from `exports` and renders cleanly without relying on `window.print()`.
- [ ] **AI Browser Application Prompt Generator (Standalone Paste-a-Job)**:
  - Pasting a real Greenhouse/Ashby/Lever/Workday URL in `/cover-letters?tab=browser-prompt` resolves the JD via ATS JSON or Exa `/contents`, populates company/role/salary/hooks, and generates a prompt containing `profiles.application_profile`, exact tailored resume PDF filename (with working 1-click PDF download), and truthful pre-answered screening questions.
  - Pasting raw JD text works identically without requiring a URL.
  - Missing `application_profile` fields show an inline quick-fill callout that persists back to `profiles`.
  - Final `prompt_markdown` ALWAYS includes the deterministic *"USE ONLY THE FACTS PROVIDED ABOVE"* and *"STOP BEFORE CLICKING THE FINAL SUBMIT BUTTON"* guardrails, even after inline edits to screening answers.
- [ ] **Reusable Card Drawer & Touch 0**:
  - Clicking **"AI Browser Prompt"** from both [`job-swipe-up-drawer.tsx`](../../components/jobs/job-swipe-up-drawer.tsx) and [`opportunity-detail-panel.tsx`](../../components/pipeline/opportunity-detail-panel.tsx) opens `<BrowserPromptDrawer>` pre-populated for that role.
  - Clicking **Copy** stamps `application_prompts.copied_at`.
  - Clicking **"Mark Applied (Touch 0)"** stamps `marked_applied_at`, creates or transitions the linked `opportunities` row to `Applied` (`applied_at` set), logs `stage_transitions` + `opportunity_activities` + `job_feedback (implicit_apply)`, and persists across reload.
- [ ] **Next.js 16 Build**: `npm run build` passes cleanly with `cacheComponents: true` and `partialPrefetching: true`; hard-reloading `/cover-letters?tab=browser-prompt`, `/cover-letters?opportunity=<uuid>`, `/cover-letters?job=<uuid>`, and `/cover-letters?draft=<uuid>` produces zero Suspense/prerender errors.
