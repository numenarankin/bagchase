-- =============================================================================
-- BagChase Migration 0003: Inbox, Orion AI, Resumes, Cover Letters & Analytics
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Gmail Mirror & Scheduled Emails
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_labels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  gmail_label_id text NULL,
  color text NULL,
  is_system boolean NOT NULL DEFAULT false,
  sync_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS public.email_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  gmail_thread_id text NULL,
  gmail_draft_id text NULL,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  contact_id uuid NULL REFERENCES public.contacts(id) ON DELETE SET NULL,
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
  draft_body text NULL,
  snoozed_until timestamptz NULL,
  needs_reply boolean NOT NULL DEFAULT false,
  follow_up_remind_at timestamptz NULL,
  labels text[] NOT NULL DEFAULT '{}',
  ai_category text NULL,
  detected_signal jsonb NULL,
  suggested_draft text NULL,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, gmail_thread_id)
);

CREATE INDEX IF NOT EXISTS idx_email_threads_user_folder
  ON public.email_threads (user_id, trashed, archived, is_draft, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_threads_snoozed
  ON public.email_threads (snoozed_until) WHERE snoozed_until IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_threads_opportunity
  ON public.email_threads (user_id, opportunity_id) WHERE opportunity_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.email_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  thread_id uuid NOT NULL REFERENCES public.email_threads(id) ON DELETE CASCADE,
  gmail_message_id text NULL,
  rfc_message_id text NULL,
  in_reply_to text NULL,
  references_header text NULL,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  sender_name text NOT NULL,
  sender_email text NOT NULL,
  sender_role text NULL,
  to_emails text[] NOT NULL DEFAULT '{}',
  cc_emails text[] NOT NULL DEFAULT '{}',
  bcc_emails text[] NOT NULL DEFAULT '{}',
  body_text text NOT NULL DEFAULT '',
  body_html_sanitized text NULL,
  is_bounce boolean NOT NULL DEFAULT false,
  sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, gmail_message_id)
);

CREATE INDEX IF NOT EXISTS idx_email_messages_thread_sent
  ON public.email_messages (thread_id, sent_at ASC);

CREATE TABLE IF NOT EXISTS public.email_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.email_messages(id) ON DELETE CASCADE,
  gmail_attachment_id text NULL,
  storage_bucket text NULL,
  storage_path text NULL,
  filename text NOT NULL,
  mime_type text NOT NULL DEFAULT 'application/octet-stream',
  size_bytes bigint NOT NULL DEFAULT 0,
  kind text NOT NULL DEFAULT 'file' CHECK (kind IN ('pdf', 'doc', 'md', 'file')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_attachments_message
  ON public.email_attachments (message_id);

CREATE TABLE IF NOT EXISTS public.scheduled_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  thread_id uuid NULL REFERENCES public.email_threads(id) ON DELETE SET NULL,
  enrollment_id uuid NULL REFERENCES public.sequence_enrollments(id) ON DELETE CASCADE,
  outreach_message_id uuid NULL REFERENCES public.outreach_messages(id) ON DELETE SET NULL,
  step_index int NULL,
  reply_mode text NOT NULL DEFAULT 'new' CHECK (reply_mode IN ('new', 'reply', 'reply-all', 'forward')),
  to_emails text[] NOT NULL,
  cc_emails text[] NOT NULL DEFAULT '{}',
  bcc_emails text[] NOT NULL DEFAULT '{}',
  subject text NOT NULL,
  body_text text NOT NULL,
  attachment_storage_paths jsonb NOT NULL DEFAULT '[]'::jsonb,
  send_at timestamptz NOT NULL,
  follow_up_remind_at timestamptz NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'canceled', 'failed')),
  attempts int NOT NULL DEFAULT 0,
  last_error text NULL,
  sent_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scheduled_emails_due
  ON public.scheduled_emails (status, send_at ASC) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_scheduled_emails_enrollment
  ON public.scheduled_emails (enrollment_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.ignored_gmail_threads (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  gmail_thread_id text NOT NULL,
  reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, gmail_thread_id)
);

-- Wire deferred email_threads FKs from 0002
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_opportunities_primary_thread') THEN
    ALTER TABLE public.opportunities
      ADD CONSTRAINT fk_opportunities_primary_thread
      FOREIGN KEY (primary_thread_id) REFERENCES public.email_threads(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_seq_enrollments_thread') THEN
    ALTER TABLE public.sequence_enrollments
      ADD CONSTRAINT fk_seq_enrollments_thread
      FOREIGN KEY (thread_id) REFERENCES public.email_threads(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_outreach_messages_thread') THEN
    ALTER TABLE public.outreach_messages
      ADD CONSTRAINT fk_outreach_messages_thread
      FOREIGN KEY (email_thread_id) REFERENCES public.email_threads(id) ON DELETE SET NULL;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Orion AI Conversations, Messages, Attachments, Proposals & Usage Logs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New chat',
  surface text NOT NULL DEFAULT 'orion' CHECK (surface IN ('orion', 'drawer')),
  route_context text NULL,
  model_tier text NOT NULL DEFAULT 'balanced' CHECK (model_tier IN ('fast', 'balanced', 'deep')),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_user_recent
  ON public.ai_conversations (user_id, surface, last_message_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content text NOT NULL DEFAULT '',
  model_tier text NULL CHECK (model_tier IS NULL OR model_tier IN ('fast', 'balanced', 'deep')),
  model_id text NULL,
  context_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  tool_calls jsonb NOT NULL DEFAULT '[]'::jsonb,
  deep_link jsonb NULL,
  status text NOT NULL DEFAULT 'complete' CHECK (status IN ('streaming', 'complete', 'aborted', 'error')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conv_created
  ON public.ai_messages (conversation_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.ai_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  message_id uuid NULL REFERENCES public.ai_messages(id) ON DELETE SET NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes int NOT NULL DEFAULT 0,
  storage_bucket text NOT NULL DEFAULT 'document-uploads',
  storage_path text NOT NULL,
  extracted_text text NULL,
  extraction_status text NOT NULL DEFAULT 'pending' CHECK (extraction_status IN ('pending', 'ready', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_attachments_msg
  ON public.ai_attachments (message_id);
CREATE INDEX IF NOT EXISTS idx_ai_attachments_user_conv
  ON public.ai_attachments (user_id, conversation_id);

CREATE TABLE IF NOT EXISTS public.ai_action_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.ai_messages(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('pipeline', 'inbox', 'resume', 'memory', 'network')),
  action_type text NOT NULL,
  label text NOT NULL,
  detail text NOT NULL DEFAULT '',
  action_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'approved', 'auto_applied', 'dismissed', 'undone', 'failed')
  ),
  auto_executed boolean NOT NULL DEFAULT false,
  undo_snapshot jsonb NULL,
  execution_result jsonb NULL,
  deep_link_label text NULL,
  deep_link_href text NULL,
  resolved_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_proposals_msg
  ON public.ai_action_proposals (message_id);
CREATE INDEX IF NOT EXISTS idx_ai_proposals_user_status
  ON public.ai_action_proposals (user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  feature text NOT NULL,
  model_tier text NOT NULL,
  model_id text NOT NULL,
  zdr_enforced boolean NOT NULL DEFAULT true,
  prompt_tokens int NULL,
  completion_tokens int NULL,
  estimated_cost_usd numeric(10, 6) NULL,
  latency_ms int NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_user_time
  ON public.ai_usage_logs (user_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. Resumes, Revisions, Tailoring Suggestions & Scores
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resume_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  short_name text NOT NULL DEFAULT '',
  version text NOT NULL DEFAULT 'v1.0',
  archetype text NOT NULL DEFAULT 'Executive Assistant',
  candidate_name text NOT NULL DEFAULT '',
  headline text NOT NULL DEFAULT '',
  contact_line text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  skills text[] NOT NULL DEFAULT '{}',
  highlights text[] NOT NULL DEFAULT '{}',
  experience jsonb NOT NULL DEFAULT '[]'::jsonb,
  education jsonb NOT NULL DEFAULT '[]'::jsonb,
  parsed_json jsonb NULL,
  raw_text text NULL,
  parent_variant_id uuid NULL REFERENCES public.resume_variants(id) ON DELETE SET NULL,
  target_opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  target_discovered_job_id uuid NULL REFERENCES public.discovered_jobs(id) ON DELETE SET NULL,
  lineage_meta jsonb NULL,
  is_default boolean NOT NULL DEFAULT false,
  source_storage_path text NULL,
  source_file_name text NULL,
  source_mime_type text NULL,
  parse_status text NOT NULL DEFAULT 'ready' CHECK (parse_status IN ('uploading', 'parsing', 'ready', 'failed')),
  parse_error text NULL,
  latest_export_pdf_path text NULL,
  latest_export_docx_path text NULL,
  content_hash text NOT NULL DEFAULT '',
  revision_number int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_resume_variants_user_updated
  ON public.resume_variants (user_id, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_resume_variants_one_default
  ON public.resume_variants (user_id) WHERE is_default = true;
CREATE INDEX IF NOT EXISTS idx_resume_variants_opportunity
  ON public.resume_variants (user_id, target_opportunity_id) WHERE target_opportunity_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.resume_variant_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.resume_variants(id) ON DELETE CASCADE,
  revision_number int NOT NULL,
  change_summary text NOT NULL DEFAULT 'Manual edit',
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_resume_revisions_variant_num
  ON public.resume_variant_revisions (variant_id, revision_number DESC);

CREATE TABLE IF NOT EXISTS public.resume_tailoring_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  base_variant_id uuid NOT NULL REFERENCES public.resume_variants(id) ON DELETE CASCADE,
  base_content_hash text NOT NULL DEFAULT '',
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  discovered_job_id uuid NULL REFERENCES public.discovered_jobs(id) ON DELETE CASCADE,
  section_label text NOT NULL,
  title text NOT NULL,
  rationale text NOT NULL,
  grounded_in text NOT NULL DEFAULT '',
  source_context_note_id uuid NULL REFERENCES public.candidate_context_notes(id) ON DELETE SET NULL,
  score_lift smallint NOT NULL DEFAULT 2,
  before_text text NOT NULL,
  after_text text NOT NULL,
  target_spec jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'dismissed')),
  applied_variant_id uuid NULL REFERENCES public.resume_variants(id) ON DELETE SET NULL,
  model_id text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (opportunity_id IS NOT NULL OR discovered_job_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_tailoring_lookup
  ON public.resume_tailoring_suggestions (user_id, base_variant_id, opportunity_id, discovered_job_id, status);

CREATE TABLE IF NOT EXISTS public.resume_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.resume_variants(id) ON DELETE CASCADE,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  discovered_job_id uuid NULL REFERENCES public.discovered_jobs(id) ON DELETE CASCADE,
  variant_content_hash text NOT NULL DEFAULT '',
  context_hash text NOT NULL DEFAULT '',
  overall_score smallint NOT NULL CHECK (overall_score BETWEEN 0 AND 100),
  skills_score smallint NOT NULL CHECK (skills_score BETWEEN 0 AND 100),
  scope_score smallint NOT NULL CHECK (scope_score BETWEEN 0 AND 100),
  context_score smallint NOT NULL CHECK (context_score BETWEEN 0 AND 100),
  matched_context_ids uuid[] NOT NULL DEFAULT '{}',
  strengths jsonb NOT NULL DEFAULT '[]'::jsonb,
  gaps jsonb NOT NULL DEFAULT '[]'::jsonb,
  evaluator_kind text NOT NULL DEFAULT 'heuristic' CHECK (evaluator_kind IN ('heuristic', 'llm')),
  scored_at timestamptz NOT NULL DEFAULT now(),
  CHECK (opportunity_id IS NOT NULL OR discovered_job_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_resume_scores_opp
  ON public.resume_scores (user_id, variant_id, opportunity_id) WHERE opportunity_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_resume_scores_job
  ON public.resume_scores (user_id, variant_id, discovered_job_id) WHERE discovered_job_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 4. Cover Letters, Versions, Templates (with System Seeds) & Writing Samples
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cover_letter_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE CASCADE, -- NULL = system default template
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'template' CHECK (kind IN ('template', 'example')),
  description text NOT NULL DEFAULT '',
  structure text[] NOT NULL DEFAULT '{}',
  tags text[] NOT NULL DEFAULT '{}',
  outcome_badge text NULL,
  word_target text NOT NULL DEFAULT '200–250 words',
  use_count int NOT NULL DEFAULT 0,
  body text NOT NULL,
  source_storage_path text NULL,
  source_file_name text NULL,
  is_system_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cover_letter_templates_owner
  ON public.cover_letter_templates (user_id, is_system_seed);

-- Seed system default cover letter templates (user_id IS NULL) idempotently
INSERT INTO public.cover_letter_templates (
  user_id, name, kind, description, structure, tags, word_target, body, is_system_seed
)
SELECT
  NULL,
  v.name,
  v.kind,
  v.description,
  v.structure,
  v.tags,
  v.word_target,
  v.body,
  true
FROM (
  VALUES
    (
      'Executive Partner Brief',
      'template',
      'Crisp, high-trust note tailored for CEO, Founder, and C-suite EA roles.',
      ARRAY['Company Hook', 'Operational Proof', 'Executive Leverage', 'Direct Close'],
      ARRAY['C-Suite EA', 'Remote', 'Concise'],
      '180–220 words',
      E'Dear {{hiring_manager}},\n\n{{company_hook}}\n\nAs an Executive Assistant who thrives as a force multiplier for senior leaders, I specialize in turning complex schedules, board preparation, and cross-functional priorities into calm, predictable execution. {{proof_paragraph}}\n\nWhat excites me most about supporting {{company}}''s leadership team as {{role}} is the chance to bring proactive calendar ownership, discreet communication, and smooth remote operations from day one.\n\nI would welcome a brief conversation about how I can give your executive team meaningful hours back every week.\n\nBest regards,\n{{candidate_name}}'
    ),
    (
      'Warm Affinity Opener',
      'template',
      'Leads naturally with a shared alma mater, past employer, or community connection.',
      ARRAY['Shared Affinity Hook', 'Relevant Experience', 'Why This Team', 'Warm Close'],
      ARRAY['Shared Affinity', 'Warm Outreach', 'Direct'],
      '170–210 words',
      E'Hi {{hiring_manager}},\n\n{{affinity_hook}} I was excited to see {{company}} hiring a {{role}}.\n\n{{proof_paragraph}}\n\nI am looking for a long-term, remote W-2 partnership where I can take ownership of executive workflows, travel logistics, and stakeholder coordination so leadership stays focused on highest-leverage decisions.\n\nWould love to connect if my background aligns with what you need.\n\nWarmly,\n{{candidate_name}}'
    ),
    (
      'Operations & Chief of Staff Bridge',
      'template',
      'Positions an experienced EA for hybrid EA / Operations / Chief of Staff scope.',
      ARRAY['Strategic Context', 'Systems & Projects', 'Exec Support Track Record', 'Close'],
      ARRAY['Chief of Staff / Ops', 'High Growth', 'Systems'],
      '210–260 words',
      E'Dear {{hiring_manager}},\n\n{{company_hook}}\n\nAcross my career supporting senior executives, I have paired airtight day-to-day calendar and travel management with operational systems—board decks, leadership offsites, vendor coordination, and internal comms—that keep fast-moving teams aligned.\n\n{{proof_paragraph}}\n\nI would love to bring that same blend of executive judgment and operational follow-through to the {{role}} role at {{company}}.\n\nBest,\n{{candidate_name}}'
    ),
    (
      'Remote Reliability & Trust Note',
      'template',
      'Emphasizes async excellence, multi-timezone calendaring, and discretion in distributed orgs.',
      ARRAY['Remote Fit Hook', 'Async & Timezone Proof', 'Tooling & Discretion', 'Close'],
      ARRAY['True Remote', 'Async', 'Distributed'],
      '180–220 words',
      E'Hello {{hiring_manager}},\n\n{{company_hook}}\n\nSupporting executives in a distributed environment requires anticipating bottlenecks before they land on a calendar. {{proof_paragraph}}\n\nI bring deep fluency in remote executive workflows—multi-timezone scheduling, clear async briefs, and confidential board and people operations—and am eager to contribute to {{company}} as {{role}}.\n\nThank you for your time and consideration.\n\nBest regards,\n{{candidate_name}}'
    )
) AS v(name, kind, description, structure, tags, word_target, body)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.cover_letter_templates existing
  WHERE existing.user_id IS NULL
    AND existing.is_system_seed = true
    AND existing.name = v.name
);

CREATE TABLE IF NOT EXISTS public.cover_letters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  discovered_job_id uuid NULL REFERENCES public.discovered_jobs(id) ON DELETE SET NULL,
  resume_variant_id uuid NULL REFERENCES public.resume_variants(id) ON DELETE SET NULL,
  template_id uuid NULL REFERENCES public.cover_letter_templates(id) ON DELETE SET NULL,
  template_name text NOT NULL DEFAULT '',
  title text NOT NULL,
  company text NOT NULL,
  role text NOT NULL,
  hiring_manager text NOT NULL DEFAULT 'Hiring Team',
  style_profile_id text NOT NULL DEFAULT 'crisp-operator',
  intensity text NOT NULL DEFAULT 'balanced' CHECK (intensity IN ('subtle', 'balanced', 'strict')),
  emphasis_ids text[] NOT NULL DEFAULT '{}',
  custom_points text NOT NULL DEFAULT '',
  original_ai_content text NULL,
  content text NOT NULL DEFAULT '',
  edit_distance_ratio real NULL,
  style_diff_analyzed boolean NOT NULL DEFAULT false,
  voice_match_pct smallint NOT NULL DEFAULT 0 CHECK (voice_match_pct BETWEEN 0 AND 100),
  word_count int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'Polishing' CHECK (status IN ('Polishing', 'Ready', 'Sent')),
  grounding_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  content_hash text NOT NULL DEFAULT '',
  latest_export_pdf_path text NULL,
  latest_export_docx_path text NULL,
  version_number int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cover_letters_user_updated
  ON public.cover_letters (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_cover_letters_opp
  ON public.cover_letters (user_id, opportunity_id) WHERE opportunity_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.cover_letter_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cover_letter_id uuid NOT NULL REFERENCES public.cover_letters(id) ON DELETE CASCADE,
  version_number int NOT NULL,
  source_kind text NOT NULL DEFAULT 'manual' CHECK (
    source_kind IN ('ai_generated', 'manual', 'cliche_scrub', 'restored')
  ),
  content text NOT NULL,
  word_count int NOT NULL DEFAULT 0,
  voice_match_pct smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_cl_versions_letter_num
  ON public.cover_letter_versions (cover_letter_id, version_number DESC);

CREATE TABLE IF NOT EXISTS public.writing_samples (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  source_type text NOT NULL DEFAULT 'Cover Letter' CHECK (
    source_type IN ('Cover Letter', 'Email', 'Executive Bio', 'Memo / Note')
  ),
  active boolean NOT NULL DEFAULT true,
  excerpt text NOT NULL DEFAULT '',
  full_text text NOT NULL,
  word_count int NOT NULL DEFAULT 0,
  avg_sentence_words real NOT NULL DEFAULT 15.0,
  directness_score smallint NOT NULL DEFAULT 85 CHECK (directness_score BETWEEN 0 AND 100),
  detected_patterns text[] NOT NULL DEFAULT '{}',
  voice_dna jsonb NOT NULL DEFAULT '{}'::jsonb,
  dna_extracted_at timestamptz NULL,
  source_storage_path text NULL,
  source_file_name text NULL,
  embedding vector(1536) NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_writing_samples_user_active
  ON public.writing_samples (user_id, active, updated_at DESC);

-- Wire deferred resume_variants & cover_letters FKs from 0001 and 0002
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_profiles_default_resume') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT fk_profiles_default_resume
      FOREIGN KEY (default_resume_variant_id) REFERENCES public.resume_variants(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_discovered_jobs_recommended_resume') THEN
    ALTER TABLE public.discovered_jobs
      ADD CONSTRAINT fk_discovered_jobs_recommended_resume
      FOREIGN KEY (recommended_resume_variant_id) REFERENCES public.resume_variants(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_opportunities_resume_variant') THEN
    ALTER TABLE public.opportunities
      ADD CONSTRAINT fk_opportunities_resume_variant
      FOREIGN KEY (resume_variant_id) REFERENCES public.resume_variants(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_opportunities_tailored_resume') THEN
    ALTER TABLE public.opportunities
      ADD CONSTRAINT fk_opportunities_tailored_resume
      FOREIGN KEY (tailored_resume_id) REFERENCES public.resume_variants(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_opportunities_cover_letter') THEN
    ALTER TABLE public.opportunities
      ADD CONSTRAINT fk_opportunities_cover_letter
      FOREIGN KEY (cover_letter_draft_id) REFERENCES public.cover_letters(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_application_prompts_resume') THEN
    ALTER TABLE public.application_prompts
      ADD CONSTRAINT fk_application_prompts_resume
      FOREIGN KEY (resume_variant_id) REFERENCES public.resume_variants(id) ON DELETE SET NULL;
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 5. Search Tracks, Goals, Tasks, Morning Briefs & Activity Analytics
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.search_tracks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  track_key text NOT NULL,
  name text NOT NULL,
  short_name text NOT NULL DEFAULT '',
  tone text NOT NULL DEFAULT 'emerald' CHECK (tone IN ('emerald', 'sky', 'violet', 'amber', 'rose')),
  sort_order smallint NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, track_key)
);

CREATE INDEX IF NOT EXISTS idx_search_tracks_user_sort
  ON public.search_tracks (user_id, sort_order) WHERE archived = false;

CREATE TABLE IF NOT EXISTS public.goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cadence text NOT NULL CHECK (cadence IN ('weekly', 'monthly')),
  label text NOT NULL,
  metric_key text NOT NULL DEFAULT 'custom' CHECK (
    metric_key IN (
      'outbound_emails_sent',
      'replies_received',
      'applications_submitted',
      'interviews_completed',
      'follow_ups_sent',
      'companion_dms_sent',
      'tailored_resumes',
      'custom'
    )
  ),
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

CREATE UNIQUE INDEX IF NOT EXISTS idx_goals_user_cadence_metric_unique
  ON public.goals (user_id, cadence, metric_key)
  WHERE metric_key <> 'custom' AND active = true;
CREATE INDEX IF NOT EXISTS idx_goals_user_cadence_active
  ON public.goals (user_id, cadence, sort_order)
  WHERE active = true;

CREATE TABLE IF NOT EXISTS public.goal_period_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cadence text NOT NULL CHECK (cadence IN ('weekly', 'monthly')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  period_label text NOT NULL,
  timezone text NOT NULL DEFAULT 'America/Chicago',
  attainment_pct smallint NOT NULL CHECK (attainment_pct BETWEEN 0 AND 100),
  hit_count smallint NOT NULL DEFAULT 0,
  on_pace_count smallint NOT NULL DEFAULT 0,
  total_count smallint NOT NULL DEFAULT 0,
  per_goal_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  locked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, cadence, period_start)
);

CREATE INDEX IF NOT EXISTS idx_goal_snapshots_user_cadence_recent
  ON public.goal_period_snapshots (user_id, cadence, period_start DESC);

CREATE TABLE IF NOT EXISTS public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  discovered_job_id uuid NULL REFERENCES public.discovered_jobs(id) ON DELETE SET NULL,
  email_thread_id uuid NULL REFERENCES public.email_threads(id) ON DELETE SET NULL,
  title text NOT NULL,
  company text NULL,
  category text NOT NULL DEFAULT 'Follow-up' CHECK (
    category IN ('Follow-up', 'Outreach', 'Application', 'Prep', 'Custom')
  ),
  source_tag text NOT NULL DEFAULT 'Manual',
  origin text NOT NULL DEFAULT 'manual' CHECK (
    origin IN ('manual', 'cron_followup', 'cron_stale', 'orion', 'inbox')
  ),
  dedupe_key text NULL,
  due_at timestamptz NULL,
  completed_at timestamptz NULL,
  target_href text NOT NULL DEFAULT '/pipeline',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_user_dedupe
  ON public.tasks (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_user_open_due
  ON public.tasks (user_id, completed_at NULLS FIRST, due_at ASC NULLS LAST);

CREATE TABLE IF NOT EXISTS public.morning_briefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  brief_date date NOT NULL,
  summary_text text NOT NULL,
  segments jsonb NOT NULL DEFAULT '[]'::jsonb,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  model_used text NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, brief_date)
);

CREATE INDEX IF NOT EXISTS idx_morning_briefs_user_date
  ON public.morning_briefs (user_id, brief_date DESC);

CREATE TABLE IF NOT EXISTS public.activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (
    event_type IN (
      'application_submitted',
      'outreach_sent',
      'reply_received',
      'interview_scheduled',
      'offer_received',
      'job_promoted',
      'job_dismissed',
      'followup_completed',
      'followup_missed'
    )
  ),
  track_key text NULL,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_events_user_time
  ON public.activity_events (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_events_user_type_time
  ON public.activity_events (user_id, event_type, occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.daily_activity_rollups (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  metric_date date NOT NULL,
  track_key text NOT NULL,
  applications_count int NOT NULL DEFAULT 0,
  outreach_count int NOT NULL DEFAULT 0,
  responses_count int NOT NULL DEFAULT 0,
  interviews_count int NOT NULL DEFAULT 0,
  avg_fit_score numeric(5, 2) NULL,
  avg_priority_score numeric(5, 2) NULL,
  followups_due_count int NOT NULL DEFAULT 0,
  followups_completed_on_time int NOT NULL DEFAULT 0,
  follow_up_adherence_pct numeric(5, 2) NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, metric_date, track_key)
);

CREATE INDEX IF NOT EXISTS idx_daily_rollups_user_track_date
  ON public.daily_activity_rollups (user_id, track_key, metric_date DESC);
