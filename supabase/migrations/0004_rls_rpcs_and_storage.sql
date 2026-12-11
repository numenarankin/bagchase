-- =============================================================================
-- BagChase Migration 0004: RLS Policies, updated_at Triggers, RPCs & Storage
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. updated_at Trigger Function & Triggers
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl text;
  tables_with_updated_at text[] := ARRAY[
    'profiles',
    'connected_integrations',
    'integration_secrets',
    'search_configs',
    'candidate_context_notes',
    'agent_memory_rules',
    'discovered_jobs',
    'opportunities',
    'contacts',
    'opportunity_subtasks',
    'opportunity_activities',
    'interview_events',
    'application_prompts',
    'outreach_sequences',
    'sequence_enrollments',
    'outreach_messages',
    'email_threads',
    'scheduled_emails',
    'ai_conversations',
    'resume_variants',
    'cover_letter_templates',
    'cover_letters',
    'writing_samples',
    'search_tracks',
    'goals',
    'tasks',
    'daily_activity_rollups'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables_with_updated_at
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
      tbl, tbl
    );
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Row Level Security (RLS) on All Tables
-- -----------------------------------------------------------------------------

-- 2a. profiles (keyed by id = auth.uid())
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "profiles_owner_all" ON public.profiles;
CREATE POLICY "profiles_owner_all"
  ON public.profiles
  FOR ALL
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 2b. integration_secrets (SERVER-ONLY: RLS enabled, ZERO client policies, REVOKE ALL)
ALTER TABLE public.integration_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.integration_secrets FROM anon, authenticated;

-- 2c. Standard user_id-owned tables
DO $$
DECLARE
  tbl text;
  user_owned_tables text[] := ARRAY[
    'connected_integrations',
    'search_configs',
    'candidate_context_notes',
    'agent_memory_rules',
    'discovery_runs',
    'discovered_jobs',
    'job_feedback',
    'user_counters',
    'opportunities',
    'contacts',
    'contact_relationships',
    'opportunity_subtasks',
    'opportunity_contacts',
    'opportunity_activities',
    'stage_transitions',
    'interview_events',
    'application_prompts',
    'outreach_sequences',
    'sequence_enrollments',
    'outreach_messages',
    'email_labels',
    'email_threads',
    'email_messages',
    'email_attachments',
    'scheduled_emails',
    'ignored_gmail_threads',
    'ai_conversations',
    'ai_messages',
    'ai_attachments',
    'ai_action_proposals',
    'resume_variants',
    'resume_variant_revisions',
    'resume_tailoring_suggestions',
    'resume_scores',
    'cover_letters',
    'cover_letter_versions',
    'writing_samples',
    'search_tracks',
    'goals',
    'goal_period_snapshots',
    'tasks',
    'morning_briefs',
    'activity_events',
    'daily_activity_rollups'
  ];
BEGIN
  FOREACH tbl IN ARRAY user_owned_tables
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', tbl || '_owner_all', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);',
      tbl || '_owner_all', tbl
    );
  END LOOP;
END $$;

-- 2d. external_api_usage & ai_usage_logs (users can read their own rows; service_role writes/reads global ledger)
ALTER TABLE public.external_api_usage ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "external_api_usage_owner_select" ON public.external_api_usage;
CREATE POLICY "external_api_usage_owner_select"
  ON public.external_api_usage
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ai_usage_logs_owner_all" ON public.ai_usage_logs;
DROP POLICY IF EXISTS "ai_usage_logs_owner_select" ON public.ai_usage_logs;
CREATE POLICY "ai_usage_logs_owner_select"
  ON public.ai_usage_logs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 2e. Shared cache tables (readable by authenticated, written by service_role only)
ALTER TABLE public.company_ats_sources ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "company_ats_sources_auth_select" ON public.company_ats_sources;
CREATE POLICY "company_ats_sources_auth_select"
  ON public.company_ats_sources
  FOR SELECT
  TO authenticated
  USING (true);

ALTER TABLE public.company_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "company_profiles_auth_select" ON public.company_profiles;
CREATE POLICY "company_profiles_auth_select"
  ON public.company_profiles
  FOR SELECT
  TO authenticated
  USING (true);

-- 2f. cover_letter_templates (system seeds where user_id IS NULL readable by all authenticated; user templates owner-managed)
ALTER TABLE public.cover_letter_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "cover_letter_templates_select" ON public.cover_letter_templates;
CREATE POLICY "cover_letter_templates_select"
  ON public.cover_letter_templates
  FOR SELECT
  TO authenticated
  USING (user_id IS NULL OR auth.uid() = user_id);

DROP POLICY IF EXISTS "cover_letter_templates_owner_insert" ON public.cover_letter_templates;
CREATE POLICY "cover_letter_templates_owner_insert"
  ON public.cover_letter_templates
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "cover_letter_templates_owner_update" ON public.cover_letter_templates;
CREATE POLICY "cover_letter_templates_owner_update"
  ON public.cover_letter_templates
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "cover_letter_templates_owner_delete" ON public.cover_letter_templates;
CREATE POLICY "cover_letter_templates_owner_delete"
  ON public.cover_letter_templates
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 3. Operational & pgvector RPC Functions
-- -----------------------------------------------------------------------------

-- 3a. Atomic scheduled email claim using FOR UPDATE SKIP LOCKED (cron/service_role only)
CREATE OR REPLACE FUNCTION public.claim_due_scheduled_emails(p_limit int DEFAULT 25)
RETURNS SETOF public.scheduled_emails
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT id
    FROM public.scheduled_emails
    WHERE status = 'pending'
      AND send_at <= now()
    ORDER BY send_at ASC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 25), 200))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.scheduled_emails se
  SET
    status = 'processing',
    attempts = se.attempts + 1,
    updated_at = now()
  FROM due
  WHERE se.id = due.id
  RETURNING se.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_due_scheduled_emails(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_due_scheduled_emails(int) TO service_role;

-- 3b. pgvector cosine similarity RPC for discovered_jobs (calibration & precedent lookup)
CREATE OR REPLACE FUNCTION public.match_discovered_jobs(
  p_user_id uuid,
  p_query_embedding vector(1536),
  p_match_count int DEFAULT 6,
  p_sentiment text DEFAULT NULL
)
RETURNS TABLE (
  job_id uuid,
  title text,
  company text,
  fit_score smallint,
  conversion_score smallint,
  priority_score smallint,
  status text,
  feedback_sentiment text,
  feedback_user_score smallint,
  feedback_tags text[],
  feedback_note text,
  similarity float8
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, extensions
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id THEN
    RAISE EXCEPTION 'Forbidden: user mismatch';
  END IF;

  RETURN QUERY
  SELECT
    dj.id AS job_id,
    dj.title,
    dj.company,
    dj.fit_score,
    dj.conversion_score,
    dj.priority_score,
    dj.status,
    jf.sentiment AS feedback_sentiment,
    jf.user_score AS feedback_user_score,
    COALESCE(jf.tags, '{}'::text[]) AS feedback_tags,
    COALESCE(jf.note, '') AS feedback_note,
    (1 - (dj.embedding <=> p_query_embedding))::float8 AS similarity
  FROM public.discovered_jobs dj
  LEFT JOIN LATERAL (
    SELECT sentiment, user_score, tags, note
    FROM public.job_feedback
    WHERE job_feedback.job_id = dj.id
      AND job_feedback.user_id = p_user_id
    ORDER BY created_at DESC
    LIMIT 1
  ) jf ON true
  WHERE dj.user_id = p_user_id
    AND dj.embedding IS NOT NULL
    AND (
      p_sentiment IS NULL
      OR jf.sentiment = p_sentiment
      OR (p_sentiment = 'positive' AND dj.status = 'pipeline')
      OR (p_sentiment = 'negative' AND dj.status = 'dismissed')
    )
  ORDER BY dj.embedding <=> p_query_embedding ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_match_count, 6), 50));
END;
$$;

REVOKE ALL ON FUNCTION public.match_discovered_jobs(uuid, vector(1536), int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_discovered_jobs(uuid, vector(1536), int, text) TO authenticated, service_role;

-- 3c. pgvector cosine similarity RPC for actually-sent outreach messages (Edit-to-Learn few-shot)
CREATE OR REPLACE FUNCTION public.match_sent_outreach(
  p_user_id uuid,
  p_query_embedding vector(1536),
  p_match_count int DEFAULT 3
)
RETURNS TABLE (
  outreach_id uuid,
  mode text,
  final_subject text,
  final_body text,
  edit_distance_ratio real,
  sent_at timestamptz,
  replied_at timestamptz,
  similarity float8
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, extensions
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id THEN
    RAISE EXCEPTION 'Forbidden: user mismatch';
  END IF;

  RETURN QUERY
  SELECT
    om.id AS outreach_id,
    om.mode,
    COALESCE(om.final_subject, om.original_ai_subject) AS final_subject,
    COALESCE(om.final_body, om.original_ai_body) AS final_body,
    om.edit_distance_ratio,
    om.sent_at,
    om.replied_at,
    (1 - (om.embedding <=> p_query_embedding))::float8 AS similarity
  FROM public.outreach_messages om
  WHERE om.user_id = p_user_id
    AND om.status IN ('sent', 'replied')
    AND om.embedding IS NOT NULL
    AND COALESCE(om.final_body, om.original_ai_body) <> ''
  ORDER BY om.embedding <=> p_query_embedding ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_match_count, 3), 20));
END;
$$;

REVOKE ALL ON FUNCTION public.match_sent_outreach(uuid, vector(1536), int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_sent_outreach(uuid, vector(1536), int) TO authenticated, service_role;

-- 3d. Rolling external API spend ledger RPC (for JSearch weekly $50 hard cap)
CREATE OR REPLACE FUNCTION public.get_rolling_api_spend(
  p_provider text,
  p_days int DEFAULT 7
)
RETURNS TABLE (
  total_cost_usd numeric(12, 5),
  total_requests bigint,
  window_start timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_window_start timestamptz;
BEGIN
  v_window_start := now() - make_interval(days => GREATEST(1, COALESCE(p_days, 7)));

  RETURN QUERY
  SELECT
    COALESCE(SUM(u.estimated_cost_usd), 0)::numeric(12, 5) AS total_cost_usd,
    COALESCE(SUM(u.request_units), 0)::bigint AS total_requests,
    v_window_start AS window_start
  FROM public.external_api_usage u
  WHERE u.provider = p_provider
    AND u.created_at >= v_window_start;
END;
$$;

REVOKE ALL ON FUNCTION public.get_rolling_api_spend(text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_rolling_api_spend(text, int) TO service_role;

-- 3e. Single-round-trip goal period metrics aggregation RPC
CREATE OR REPLACE FUNCTION public.get_goal_period_metrics(
  p_user_id uuid,
  p_start timestamptz,
  p_end timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_outbound_sent int;
  v_replies int;
  v_apps int;
  v_interviews int;
  v_followups int;
  v_dms int;
  v_tailored int;
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id THEN
    RAISE EXCEPTION 'Forbidden: user mismatch';
  END IF;

  SELECT COUNT(*)::int INTO v_outbound_sent
  FROM public.outreach_messages
  WHERE user_id = p_user_id
    AND channel = 'gmail'
    AND status IN ('sent', 'replied')
    AND sent_at >= p_start AND sent_at < p_end;

  SELECT COUNT(*)::int INTO v_replies
  FROM public.outreach_messages
  WHERE user_id = p_user_id
    AND replied_at >= p_start AND replied_at < p_end;

  SELECT COUNT(*)::int INTO v_apps
  FROM public.opportunities
  WHERE user_id = p_user_id
    AND applied_at >= p_start AND applied_at < p_end;

  SELECT COUNT(*)::int INTO v_interviews
  FROM public.interview_events
  WHERE user_id = p_user_id
    AND status IN ('completed', 'passed')
    AND COALESCE(scheduled_at, updated_at) >= p_start
    AND COALESCE(scheduled_at, updated_at) < p_end;

  SELECT COUNT(*)::int INTO v_followups
  FROM public.scheduled_emails
  WHERE user_id = p_user_id
    AND status = 'sent'
    AND COALESCE(step_index, 0) > 0
    AND sent_at >= p_start AND sent_at < p_end;

  SELECT COUNT(*)::int INTO v_dms
  FROM public.outreach_messages
  WHERE user_id = p_user_id
    AND linkedin_dm_sent_at >= p_start AND linkedin_dm_sent_at < p_end;

  SELECT COUNT(*)::int INTO v_tailored
  FROM public.resume_variants
  WHERE user_id = p_user_id
    AND parent_variant_id IS NOT NULL
    AND created_at >= p_start AND created_at < p_end;

  RETURN jsonb_build_object(
    'outbound_emails_sent', v_outbound_sent,
    'replies_received', v_replies,
    'applications_submitted', v_apps,
    'interviews_completed', v_interviews,
    'follow_ups_sent', v_followups,
    'companion_dms_sent', v_dms,
    'tailored_resumes', v_tailored
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_goal_period_metrics(uuid, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_goal_period_metrics(uuid, timestamptz, timestamptz) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Private Storage Buckets & Owner-Folder RLS Policies
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES
  ('resume-uploads', 'resume-uploads', false, 10485760),
  ('document-uploads', 'document-uploads', false, 15728640),
  ('exports', 'exports', false, 15728640)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit;

DROP POLICY IF EXISTS "bagchase_storage_owner_select" ON storage.objects;
CREATE POLICY "bagchase_storage_owner_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id IN ('resume-uploads', 'document-uploads', 'exports')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "bagchase_storage_owner_insert" ON storage.objects;
CREATE POLICY "bagchase_storage_owner_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('resume-uploads', 'document-uploads', 'exports')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "bagchase_storage_owner_update" ON storage.objects;
CREATE POLICY "bagchase_storage_owner_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id IN ('resume-uploads', 'document-uploads', 'exports')
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id IN ('resume-uploads', 'document-uploads', 'exports')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "bagchase_storage_owner_delete" ON storage.objects;
CREATE POLICY "bagchase_storage_owner_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('resume-uploads', 'document-uploads', 'exports')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
