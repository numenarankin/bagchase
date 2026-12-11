-- =============================================================================
-- BagChase Migration 0002: Jobs Discovery, Pipeline CRM, Network & Outbound
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Shared Company Caches (ATS Slugs & Exa Research)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_ats_sources (
  company_domain text PRIMARY KEY,
  company_name text NOT NULL,
  ats_provider text NOT NULL CHECK (
    ats_provider IN (
      'greenhouse', 'ashby', 'lever', 'workable',
      'smartrecruiters', 'bamboohr', 'rippling', 'workday', 'custom'
    )
  ),
  board_slug text NOT NULL,
  last_checked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.company_profiles (
  company_domain text PRIMARY KEY,
  company_name text NOT NULL,
  company_stage text NULL,
  summary text NULL,
  recent_signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  outreach_hooks jsonb NOT NULL DEFAULT '[]'::jsonb,
  exa_raw jsonb NULL,
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. discovery_runs & discovered_jobs (3-Channel Discovery + Dual-Axis Scoring)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.discovery_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trigger_kind text NOT NULL CHECK (trigger_kind IN ('cron', 'manual', 'url_import', 'trigger_scan')),
  channels_used text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'partial', 'failed')),
  evaluated_count int NOT NULL DEFAULT 0,
  matched_count int NOT NULL DEFAULT 0,
  deduped_count int NOT NULL DEFAULT 0,
  exa_queries jsonb NOT NULL DEFAULT '[]'::jsonb,
  error_message text NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_discovery_runs_user_started
  ON public.discovery_runs (user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.discovered_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  canonical_url text NOT NULL,
  dedupe_hash text NOT NULL,
  apply_url text NOT NULL,
  external_job_id text NULL,
  source_kind text NOT NULL DEFAULT 'job_posting' CHECK (source_kind IN ('job_posting', 'buying_trigger')),
  discovery_channel text NOT NULL CHECK (
    discovery_channel IN ('ats_feed', 'exa_ats', 'linkedin_jobs', 'exa_general', 'manual_url')
  ),
  source text NOT NULL DEFAULT 'Direct',
  title text NOT NULL,
  company text NOT NULL,
  company_domain text NOT NULL DEFAULT '',
  company_stage text NULL,
  remote_status text NOT NULL DEFAULT 'Remote' CHECK (remote_status IN ('Remote', 'Hybrid', 'On-site')),
  remote_verification public.remote_verification_status NOT NULL DEFAULT 'unclear',
  employment_type public.employment_type_kind NOT NULL DEFAULT 'unclear',
  healthcare_status public.healthcare_coverage_status NOT NULL DEFAULT 'unlisted',
  employer_kind public.employer_kind NOT NULL DEFAULT 'direct_hire',
  location text NOT NULL DEFAULT '',
  salary_min_usd int NULL CHECK (salary_min_usd IS NULL OR salary_min_usd >= 0),
  salary_max_usd int NULL CHECK (salary_max_usd IS NULL OR salary_max_usd >= 0),
  comp_raw_text text NULL,
  benefits_summary text NULL,
  status text NOT NULL DEFAULT 'inbox' CHECK (status IN ('inbox', 'pipeline', 'dismissed')),
  is_expired boolean NOT NULL DEFAULT false,
  fit_score smallint NOT NULL DEFAULT 0 CHECK (fit_score BETWEEN 0 AND 100),
  conversion_score smallint NOT NULL DEFAULT 0 CHECK (conversion_score BETWEEN 0 AND 100),
  priority_score smallint NOT NULL DEFAULT 0 CHECK (priority_score BETWEEN 0 AND 100),
  match_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  score_explanations jsonb NOT NULL DEFAULT '{}'::jsonb,
  best_connection_tier public.connection_tier NOT NULL DEFAULT 'cold',
  connection_summary text NULL,
  scored_config_version int NOT NULL DEFAULT 1,
  recommended_resume_variant_id uuid NULL, -- FK to resume_variants added in 0003
  agent_summary text NOT NULL DEFAULT '',
  agent_rationale text NOT NULL DEFAULT '',
  match_strengths text[] NOT NULL DEFAULT '{}',
  match_gaps text[] NOT NULL DEFAULT '{}',
  description text NOT NULL DEFAULT '',
  responsibilities text[] NOT NULL DEFAULT '{}',
  requirements text[] NOT NULL DEFAULT '{}',
  skills text[] NOT NULL DEFAULT '{}',
  embedding vector(1536) NULL,
  exa_document_id text NULL,
  exa_published_date timestamptz NULL,
  scan_run_id uuid NULL REFERENCES public.discovery_runs(id) ON DELETE SET NULL,
  discovered_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, canonical_url)
);

CREATE INDEX IF NOT EXISTS idx_discovered_jobs_inbox
  ON public.discovered_jobs (user_id, status, is_expired, priority_score DESC, discovered_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_discovered_jobs_user_dedupe
  ON public.discovered_jobs (user_id, dedupe_hash);
CREATE INDEX IF NOT EXISTS idx_discovered_jobs_company_domain
  ON public.discovered_jobs (user_id, company_domain);
CREATE INDEX IF NOT EXISTS idx_discovered_jobs_search_trgm
  ON public.discovered_jobs USING gin ((title || ' ' || company || ' ' || location) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_discovered_jobs_embedding_hnsw
  ON public.discovered_jobs USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- -----------------------------------------------------------------------------
-- 3. job_feedback (Explicit + Implicit Job Scoring Feedback Signals)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.job_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES public.discovered_jobs(id) ON DELETE CASCADE,
  job_label text NOT NULL,
  signal_kind text NOT NULL CHECK (
    signal_kind IN ('explicit', 'implicit_promote', 'implicit_apply', 'implicit_interview', 'implicit_dismiss')
  ),
  sentiment text NOT NULL CHECK (sentiment IN ('positive', 'negative')),
  user_score smallint NULL CHECK (user_score IS NULL OR user_score BETWEEN 0 AND 100),
  agent_score smallint NULL CHECK (agent_score IS NULL OR agent_score BETWEEN 0 AND 100),
  tags text[] NOT NULL DEFAULT '{}',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_job_feedback_user_job
  ON public.job_feedback (user_id, job_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 4. user_counters & Atomic allocate_opportunity_code RPC
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_counters (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  next_opportunity_number int NOT NULL DEFAULT 101 CHECK (next_opportunity_number >= 1)
);

CREATE OR REPLACE FUNCTION public.allocate_opportunity_code(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid;
  v_allocated int;
BEGIN
  v_caller := auth.uid();
  IF auth.role() <> 'service_role' AND (v_caller IS NULL OR v_caller <> p_user_id) THEN
    RAISE EXCEPTION 'Forbidden: cannot allocate opportunity code for another user';
  END IF;

  INSERT INTO public.user_counters (user_id, next_opportunity_number)
  VALUES (p_user_id, 102)
  ON CONFLICT (user_id) DO UPDATE
    SET next_opportunity_number = public.user_counters.next_opportunity_number + 1
  RETURNING next_opportunity_number - 1 INTO v_allocated;

  RETURN 'BC-' || v_allocated::text;
END;
$$;

REVOKE ALL ON FUNCTION public.allocate_opportunity_code(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.allocate_opportunity_code(uuid) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. opportunities (Central CRM Hub)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code text NOT NULL,
  discovered_job_id uuid NULL REFERENCES public.discovered_jobs(id) ON DELETE SET NULL,
  track_key text NOT NULL DEFAULT 'c-suite-ea',
  stage public.opportunity_stage NOT NULL DEFAULT 'Saved',
  board_position float8 NOT NULL DEFAULT 1024.0,
  priority text NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
  company text NOT NULL,
  company_domain text NOT NULL DEFAULT '',
  role text NOT NULL,
  location text NOT NULL DEFAULT '',
  remote_status text NOT NULL DEFAULT 'Remote' CHECK (remote_status IN ('Remote', 'Hybrid', 'On-site')),
  remote_verification public.remote_verification_status NOT NULL DEFAULT 'unclear',
  employment_type public.employment_type_kind NOT NULL DEFAULT 'w2_full_time',
  healthcare_status public.healthcare_coverage_status NOT NULL DEFAULT 'unlisted',
  employer_kind public.employer_kind NOT NULL DEFAULT 'direct_hire',
  job_url text NOT NULL DEFAULT '',
  salary_min_usd int NULL CHECK (salary_min_usd IS NULL OR salary_min_usd >= 0),
  salary_max_usd int NULL CHECK (salary_max_usd IS NULL OR salary_max_usd >= 0),
  target_comp_usd int NULL CHECK (target_comp_usd IS NULL OR target_comp_usd >= 0),
  fit_score smallint NOT NULL DEFAULT 0 CHECK (fit_score BETWEEN 0 AND 100),
  conversion_score smallint NOT NULL DEFAULT 0 CHECK (conversion_score BETWEEN 0 AND 100),
  priority_score smallint NOT NULL DEFAULT 0 CHECK (priority_score BETWEEN 0 AND 100),
  best_connection_tier public.connection_tier NOT NULL DEFAULT 'cold',
  connection_summary text NULL,
  strengths text[] NOT NULL DEFAULT '{}',
  gaps text[] NOT NULL DEFAULT '{}',
  tags text[] NOT NULL DEFAULT '{}',
  enrichment_status text NOT NULL DEFAULT 'none' CHECK (enrichment_status IN ('none', 'running', 'done', 'failed')),
  resume_variant_id uuid NULL,       -- FK added in 0003
  tailored_resume_id uuid NULL,      -- FK added in 0003
  cover_letter_draft_id uuid NULL,   -- FK added in 0003
  cover_letter_status text NOT NULL DEFAULT 'None' CHECK (cover_letter_status IN ('None', 'Drafted', 'Ready')),
  primary_contact_id uuid NULL,      -- FK added below after contacts
  primary_thread_id uuid NULL,       -- FK added in 0003
  gmail_synced boolean NOT NULL DEFAULT false,
  responded boolean NOT NULL DEFAULT false,
  last_email_subject text NULL,
  last_email_preview text NULL,
  applied_at timestamptz NULL,
  stage_changed_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  follow_up_label text NULL,
  follow_up_due_at timestamptz NULL,
  follow_up_state text NULL CHECK (follow_up_state IS NULL OR follow_up_state IN ('overdue', 'due-soon', 'scheduled', 'done')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code),
  UNIQUE (user_id, discovered_job_id)
);

CREATE INDEX IF NOT EXISTS idx_opportunities_board_stage_pos
  ON public.opportunities (user_id, stage, board_position ASC);
CREATE INDEX IF NOT EXISTS idx_opportunities_track_stage_pos
  ON public.opportunities (user_id, track_key, stage, board_position ASC);
CREATE INDEX IF NOT EXISTS idx_opportunities_follow_up_due
  ON public.opportunities (user_id, follow_up_due_at)
  WHERE follow_up_state IS DISTINCT FROM 'done';
CREATE INDEX IF NOT EXISTS idx_opportunities_company_domain
  ON public.opportunities (user_id, company_domain);

-- -----------------------------------------------------------------------------
-- 6. contacts & contact_relationships (4-Tier Connection & Affinity Graph)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  initials text NOT NULL DEFAULT '',
  title text NOT NULL DEFAULT '',
  company text NOT NULL DEFAULT '',
  company_domain text NULL,
  target_company text NULL,
  bridged_companies text[] NOT NULL DEFAULT '{}',
  location text NOT NULL DEFAULT '',
  connection_tier public.connection_tier NOT NULL DEFAULT 'cold',
  affinity_score smallint NOT NULL DEFAULT 0 CHECK (affinity_score BETWEEN 0 AND 100),
  affinity_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  role_category text NOT NULL DEFAULT 'Peer / Operator',
  persona text NULL CHECK (
    persona IS NULL OR persona IN ('target_exec', 'chief_of_staff', 'hiring_manager', 'recruiter', 'warm_bridge', 'peer')
  ),
  strength smallint NOT NULL DEFAULT 50 CHECK (strength BETWEEN 0 AND 100),
  response_likelihood_label text NULL,
  shared_context text NOT NULL DEFAULT '',
  mutual_count int NOT NULL DEFAULT 0,
  target_role text NOT NULL DEFAULT '',
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  outreach_status text NOT NULL DEFAULT 'Not Contacted' CHECK (
    outreach_status IN ('Not Contacted', 'Draft Ready', 'Sequenced', 'Intro Requested', 'Replied', 'Bounced')
  ),
  last_touchpoint_label text NULL,
  last_touchpoint_at timestamptz NULL,
  linkedin_handle text NULL,
  linkedin_url text NULL,
  email text NULL,
  email_verification_status public.email_verification_status NOT NULL DEFAULT 'unverified',
  hunter_confidence smallint NULL CHECK (hunter_confidence IS NULL OR hunter_confidence BETWEEN 0 AND 100),
  hunter_verified_at timestamptz NULL,
  source text NOT NULL DEFAULT 'manual' CHECK (
    source IN ('gmail', 'exa', 'hunter', 'linkedin_csv', 'manual')
  ),
  sources text[] NOT NULL DEFAULT '{}',
  signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  exa_enrichment jsonb NULL,
  preferred_bridge_id uuid NULL REFERENCES public.contacts(id) ON DELETE SET NULL,
  connected_on date NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_user_linkedin
  ON public.contacts (user_id, lower(linkedin_url))
  WHERE linkedin_url IS NOT NULL AND linkedin_url <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_contacts_user_email
  ON public.contacts (user_id, lower(email))
  WHERE email IS NOT NULL AND email <> '';
CREATE INDEX IF NOT EXISTS idx_contacts_user_company_domain
  ON public.contacts (user_id, company_domain);
CREATE INDEX IF NOT EXISTS idx_contacts_user_tier
  ON public.contacts (user_id, connection_tier, strength DESC);
CREATE INDEX IF NOT EXISTS idx_contacts_user_opportunity
  ON public.contacts (user_id, opportunity_id) WHERE opportunity_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_trgm_name
  ON public.contacts USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_contacts_trgm_company
  ON public.contacts USING gin (company gin_trgm_ops);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_opportunities_primary_contact'
  ) THEN
    ALTER TABLE public.opportunities
      ADD CONSTRAINT fk_opportunities_primary_contact
      FOREIGN KEY (primary_contact_id) REFERENCES public.contacts(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.contact_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bridge_contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  target_contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  weight smallint NOT NULL DEFAULT 70 CHECK (weight BETWEEN 0 AND 100),
  relation_label text NOT NULL,
  source text NOT NULL CHECK (source IN ('gmail_cc', 'exa_overlap', 'linkedin_csv', 'manual')),
  confidence smallint NOT NULL DEFAULT 75 CHECK (confidence BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, bridge_contact_id, target_contact_id),
  CHECK (bridge_contact_id <> target_contact_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_rel_target
  ON public.contact_relationships (user_id, target_contact_id);
CREATE INDEX IF NOT EXISTS idx_contact_rel_bridge
  ON public.contact_relationships (user_id, bridge_contact_id);

-- -----------------------------------------------------------------------------
-- 7. Opportunity Child Tables & AI Browser Application Prompts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.opportunity_subtasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  title text NOT NULL,
  done boolean NOT NULL DEFAULT false,
  sort_order float8 NOT NULL DEFAULT 1024.0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_opp_subtasks_opp
  ON public.opportunity_subtasks (opportunity_id, sort_order ASC);

CREATE TABLE IF NOT EXISTS public.opportunity_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  persona text NOT NULL DEFAULT 'hiring_manager' CHECK (
    persona IN ('target_exec', 'chief_of_staff', 'hiring_manager', 'recruiter', 'warm_bridge', 'peer')
  ),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, contact_id)
);

CREATE INDEX IF NOT EXISTS idx_opp_contacts_opp
  ON public.opportunity_contacts (opportunity_id);

CREATE TABLE IF NOT EXISTS public.opportunity_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (
    kind IN ('gmail', 'linkedin', 'agent', 'stage', 'note', 'enrichment', 'interview', 'sequence')
  ),
  actor text NOT NULL,
  message text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  editable boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_opp_activities_opp_created
  ON public.opportunity_activities (opportunity_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.stage_transitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  from_stage text NULL,
  to_stage text NOT NULL,
  actor text NOT NULL DEFAULT 'user',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stage_transitions_user_created
  ON public.stage_transitions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.interview_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  title text NOT NULL,
  round_type text NOT NULL DEFAULT 'screen' CHECK (
    round_type IN ('screen', 'hiring_manager', 'executive', 'panel', 'work_trial', 'final', 'debrief')
  ),
  scheduled_at timestamptz NULL,
  duration_minutes int NOT NULL DEFAULT 45,
  interviewers jsonb NOT NULL DEFAULT '[]'::jsonb,
  meeting_url text NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (
    status IN ('scheduled', 'completed', 'passed', 'declined', 'canceled')
  ),
  prep_notes text NOT NULL DEFAULT '',
  orion_brief_markdown text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_interview_events_opp_sched
  ON public.interview_events (opportunity_id, scheduled_at ASC);

CREATE TABLE IF NOT EXISTS public.application_prompts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  discovered_job_id uuid NULL REFERENCES public.discovered_jobs(id) ON DELETE SET NULL,
  source_url text NOT NULL DEFAULT '',
  company text NOT NULL,
  role text NOT NULL,
  resume_variant_id uuid NULL, -- FK to resume_variants added in 0003
  prompt_markdown text NOT NULL,
  preanswered_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  copied_at timestamptz NULL,
  marked_applied_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_application_prompts_user_created
  ON public.application_prompts (user_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 8. Outbound Sequences, Enrollments & Edit-to-Learn Messages
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.outreach_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NULL,
  steps jsonb NOT NULL DEFAULT '[]'::jsonb,
  stop_on_reply boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_outreach_sequences_user
  ON public.outreach_sequences (user_id, is_default DESC);

CREATE TABLE IF NOT EXISTS public.sequence_enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sequence_id uuid NULL REFERENCES public.outreach_sequences(id) ON DELETE SET NULL,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  thread_id uuid NULL, -- FK to email_threads added in 0003
  current_step int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft_ready' CHECK (
    status IN ('draft_ready', 'active', 'paused', 'replied', 'completed', 'bounced', 'canceled')
  ),
  enrolled_at timestamptz NULL,
  stopped_reason text NULL,
  stopped_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_seq_enrollments_active
  ON public.sequence_enrollments (user_id, status) WHERE status IN ('draft_ready', 'active');
CREATE INDEX IF NOT EXISTS idx_seq_enrollments_contact
  ON public.sequence_enrollments (user_id, contact_id);
CREATE INDEX IF NOT EXISTS idx_seq_enrollments_thread
  ON public.sequence_enrollments (user_id, thread_id) WHERE thread_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.outreach_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  recipient_contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  opportunity_id uuid NULL REFERENCES public.opportunities(id) ON DELETE SET NULL,
  enrollment_id uuid NULL REFERENCES public.sequence_enrollments(id) ON DELETE SET NULL,
  email_thread_id uuid NULL, -- FK to email_threads added in 0003
  step_index int NOT NULL DEFAULT 0,
  mode text NOT NULL DEFAULT 'direct' CHECK (
    mode IN ('direct', 'warm-intro', 'referral', 'shared-affinity', 'follow-up')
  ),
  voice_profile text NULL DEFAULT 'default',
  channel text NOT NULL DEFAULT 'gmail' CHECK (channel IN ('gmail', 'linkedin_dm', 'manual')),
  -- Edit-to-Learn fields
  original_ai_subject text NOT NULL DEFAULT '',
  original_ai_body text NOT NULL DEFAULT '',
  final_subject text NULL,
  final_body text NULL,
  edit_distance_ratio real NULL,
  style_diff_analyzed boolean NOT NULL DEFAULT false,
  embedding vector(1536) NULL,
  -- Companion LinkedIn DM & multi-touch previews
  companion_linkedin_dm text NULL,
  linkedin_dm_copied_at timestamptz NULL,
  linkedin_dm_sent_at timestamptz NULL,
  followup_drafts jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft_ready' CHECK (
    status IN ('draft_ready', 'queued', 'sent', 'replied', 'bounced', 'skipped')
  ),
  sent_at timestamptz NULL,
  replied_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_outreach_messages_queue
  ON public.outreach_messages (user_id, status, created_at DESC)
  WHERE status = 'draft_ready';
CREATE INDEX IF NOT EXISTS idx_outreach_messages_embedding_hnsw
  ON public.outreach_messages USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE embedding IS NOT NULL AND status IN ('sent', 'replied');
