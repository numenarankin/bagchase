-- =============================================================================
-- BagChase Migration 0001: Extensions, Enums, Core Identity & Config Tables
-- =============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Domain Enums
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'integration_provider') THEN
    CREATE TYPE public.integration_provider AS ENUM (
      'gmail',
      'exa_network',
      'hunter',
      'jsearch',
      'linkedin_jobs',
      'linkedin_csv',
      'unipile'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'integration_status') THEN
    CREATE TYPE public.integration_status AS ENUM (
      'connected',
      'disconnected',
      'reauth_required',
      'error'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'remote_verification_status') THEN
    CREATE TYPE public.remote_verification_status AS ENUM (
      'true_remote',
      'state_restricted',
      'hybrid_disguised',
      'onsite',
      'unclear'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'employment_type_kind') THEN
    CREATE TYPE public.employment_type_kind AS ENUM (
      'w2_full_time',
      'w2_part_time',
      'contract_1099',
      'fractional',
      'unclear'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'healthcare_coverage_status') THEN
    CREATE TYPE public.healthcare_coverage_status AS ENUM (
      'confirmed',
      'unlisted',
      'none'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'employer_kind') THEN
    CREATE TYPE public.employer_kind AS ENUM (
      'direct_hire',
      'staffing_agency',
      'va_agency'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'connection_tier') THEN
    CREATE TYPE public.connection_tier AS ENUM (
      'direct_1st',
      'inferred_2nd_bridge',
      'shared_affinity',
      'cold'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'opportunity_stage') THEN
    CREATE TYPE public.opportunity_stage AS ENUM (
      'Saved',
      'Applied',
      'Outreach',
      'Interviewing',
      'Offer',
      'Closed',
      'Lost'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'email_verification_status') THEN
    CREATE TYPE public.email_verification_status AS ENUM (
      'unverified',
      'valid',
      'accept_all',
      'invalid',
      'bounced'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'memory_rule_category') THEN
    CREATE TYPE public.memory_rule_category AS ENUM (
      'job_matching',
      'outbound_voice'
    );
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1. profiles (1:1 with auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  reply_to_email text NOT NULL DEFAULT '',
  headline text NOT NULL DEFAULT '',
  avatar_url text,
  location text NOT NULL DEFAULT '',
  timezone text NOT NULL DEFAULT 'America/Chicago',
  default_resume_variant_id uuid NULL, -- FK to resume_variants added in 0003
  affiliations jsonb NOT NULL DEFAULT '{
    "schools": [],
    "pastEmployers": [],
    "cities": [],
    "communities": []
  }'::jsonb,
  application_profile jsonb NOT NULL DEFAULT '{
    "phone": "",
    "city": "",
    "state": "",
    "zip": "",
    "linkedinUrl": "",
    "portfolioUrl": "",
    "workAuthorizedUs": true,
    "requiresSponsorship": false,
    "noticePeriod": "2 weeks",
    "earliestStartDate": "",
    "pronouns": "",
    "eeoPreference": "Decline to self-identify"
  }'::jsonb,
  onboarding_completed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. connected_integrations (safe metadata only; never stores raw tokens/keys)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.connected_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider public.integration_provider NOT NULL,
  status public.integration_status NOT NULL DEFAULT 'disconnected',
  external_account_id text NULL, -- Composio connectedAccountId for Gmail
  external_email text NULL,
  permission_scope text NOT NULL DEFAULT 'read-only'
    CHECK (permission_scope IN ('read-only', 'draft-creation', 'full-send')),
  sync_cadence text NOT NULL DEFAULT '5m',
  sync_cursor text NULL, -- Gmail historyId or Composio cursor
  watch_expiration timestamptz NULL,
  sync_lock_until timestamptz NULL,
  daily_send_limit int NOT NULL DEFAULT 20 CHECK (daily_send_limit BETWEEN 1 AND 200),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at timestamptz NULL,
  last_error text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_connected_integrations_user
  ON public.connected_integrations (user_id, provider);

-- -----------------------------------------------------------------------------
-- 3. integration_secrets (SERVER-ONLY — RLS enabled, ZERO client policies)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.integration_secrets (
  integration_id uuid PRIMARY KEY REFERENCES public.connected_integrations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  encrypted_access_token text NULL,
  encrypted_refresh_token text NULL,
  encrypted_api_key text NULL,
  key_last4 text NULL,
  token_expires_at timestamptz NULL,
  granted_scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.integration_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.integration_secrets FROM anon, authenticated;
-- Intentionally ZERO policies for anon or authenticated: only service_role may access.

-- -----------------------------------------------------------------------------
-- 4. external_api_usage (Spend-cap & quota ledger for JSearch, Exa, Hunter, OpenRouter)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.external_api_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider IN ('jsearch', 'exa', 'hunter', 'openrouter', 'composio')),
  endpoint text NOT NULL DEFAULT '',
  request_units int NOT NULL DEFAULT 1 CHECK (request_units >= 0),
  estimated_cost_usd numeric(10, 5) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_external_api_usage_provider_created
  ON public.external_api_usage (provider, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_external_api_usage_user_created
  ON public.external_api_usage (user_id, created_at DESC) WHERE user_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 5. search_configs (1:1 per user — Dream Job ICP anchor + EA gates + Autopilot)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.search_configs (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  dream_job_prompt text NOT NULL DEFAULT '',
  dream_job_rubric jsonb NOT NULL DEFAULT '{
    "mustHaves": [],
    "idealTraits": [],
    "redFlags": [],
    "searchQueries": []
  }'::jsonb,
  dream_job_embedding vector(1536) NULL,
  target_titles text[] NOT NULL DEFAULT '{Executive Assistant,Senior Executive Assistant,Executive Partner}',
  work_modes text[] NOT NULL DEFAULT '{Remote}',
  preferred_locations text[] NOT NULL DEFAULT '{US Remote}',
  timezone_window text NULL,
  work_authorization text NULL DEFAULT 'US Authorized (No Sponsorship)',
  requires_healthcare boolean NOT NULL DEFAULT true,
  employment_types text[] NOT NULL DEFAULT '{w2_full_time}',
  exclude_agencies boolean NOT NULL DEFAULT true,
  comp_floor_usd int NOT NULL DEFAULT 85000 CHECK (comp_floor_usd >= 0),
  comp_target_usd int NOT NULL DEFAULT 115000 CHECK (comp_target_usd >= 0),
  target_industries text[] NOT NULL DEFAULT '{}',
  dream_companies text[] NOT NULL DEFAULT '{}',
  excluded_companies text[] NOT NULL DEFAULT '{}',
  primary_skills text[] NOT NULL DEFAULT '{}',
  secondary_skills text[] NOT NULL DEFAULT '{}',
  career_goals text NOT NULL DEFAULT '',
  availability_note text NOT NULL DEFAULT '',
  recruiter_notes text NOT NULL DEFAULT '',
  resume_export_format text NOT NULL DEFAULT 'pdf' CHECK (resume_export_format IN ('pdf', 'docx', 'md')),
  tailoring_aggressiveness text NOT NULL DEFAULT 'targeted' CHECK (tailoring_aggressiveness IN ('light', 'targeted', 'deep')),
  prose_tone text NOT NULL DEFAULT 'Warm & Direct',
  mirroring_intensity text NOT NULL DEFAULT 'balanced' CHECK (mirroring_intensity IN ('subtle', 'balanced', 'strict')),
  avoid_phrases text[] NOT NULL DEFAULT '{}',
  elevator_pitch text NOT NULL DEFAULT '',
  discovery_cadence text NOT NULL DEFAULT 'every_6h' CHECK (discovery_cadence IN ('every_6h', 'daily', 'manual')),
  match_score_threshold smallint NOT NULL DEFAULT 75 CHECK (match_score_threshold BETWEEN 0 AND 100),
  job_sources jsonb NOT NULL DEFAULT '{
    "ats_feeds": true,
    "exa_ats": true,
    "linkedin_jobs": true,
    "exa_general": true,
    "providers": ["greenhouse", "ashby", "lever", "workable", "bamboohr", "rippling", "smartrecruiters", "workday"]
  }'::jsonb,
  custom_career_urls text[] NOT NULL DEFAULT '{}',
  enable_trigger_sourcing boolean NOT NULL DEFAULT false,
  scoring_weights jsonb NOT NULL DEFAULT '{
    "fitWeight": 0.65,
    "conversionWeight": 0.35,
    "rubricAndRoleFit": 35,
    "compensationFit": 25,
    "remoteAndLocation": 20,
    "companyAndExecFit": 10,
    "connectionAndAffinity": 10
  }'::jsonb,
  autonomy_settings jsonb NOT NULL DEFAULT '{
    "moveCards": "ask",
    "draftReplies": "auto",
    "prepareOutboundQueue": "auto",
    "tailorResumes": "ask",
    "logMemory": "auto",
    "learnStyleFromEdits": "auto"
  }'::jsonb,
  follow_up_application_days smallint NOT NULL DEFAULT 5 CHECK (follow_up_application_days BETWEEN 1 AND 30),
  follow_up_recruiter_days smallint NOT NULL DEFAULT 3 CHECK (follow_up_recruiter_days BETWEEN 1 AND 30),
  follow_up_interview_days smallint NOT NULL DEFAULT 2 CHECK (follow_up_interview_days BETWEEN 1 AND 30),
  config_version int NOT NULL DEFAULT 1,
  discovery_lock_until timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 6. candidate_context_notes (Unified context bank for Config, Resumes, Jobs, Cover Letters)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.candidate_context_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (
    category IN ('highlights', 'skills', 'preferences', 'dealbreakers', 'goals', 'notes')
  ),
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}',
  match_keywords text[] NOT NULL DEFAULT '{}',
  impact_weight smallint NOT NULL DEFAULT 2 CHECK (impact_weight BETWEEN 1 AND 4),
  severity text NOT NULL DEFAULT 'soft' CHECK (severity IN ('hard', 'soft')),
  impact_metric text NULL,
  active boolean NOT NULL DEFAULT true,
  embedding vector(1536) NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_candidate_context_user_cat
  ON public.candidate_context_notes (user_id, category, active);

-- -----------------------------------------------------------------------------
-- 7. agent_memory_rules (Job-matching & Outbound Voice learned memory)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agent_memory_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category public.memory_rule_category NOT NULL DEFAULT 'job_matching',
  sentiment text NOT NULL DEFAULT 'positive' CHECK (sentiment IN ('positive', 'negative')),
  summary text NOT NULL,
  source_label text NOT NULL DEFAULT 'Manual',
  origin text NOT NULL DEFAULT 'manual' CHECK (
    origin IN ('manual', 'job_feedback', 'draft_edit', 'calibration', 'orion', 'dream_job')
  ),
  source_feedback_id uuid NULL,
  structured_rule jsonb NULL,
  evidence_count int NOT NULL DEFAULT 1 CHECK (evidence_count >= 1),
  superseded_by uuid NULL REFERENCES public.agent_memory_rules(id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agent_memory_user_cat_active
  ON public.agent_memory_rules (user_id, category, active, evidence_count DESC);

-- -----------------------------------------------------------------------------
-- 8. handle_new_user() Auth Bootstrap Trigger
-- Creates default profiles, search_configs, user_counters, search_tracks,
-- and default 3-touch outreach_sequences row on signup.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name text;
  v_email text;
BEGIN
  v_full_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'name'), ''),
    ''
  );
  v_email := COALESCE(NEW.email, '');

  INSERT INTO public.profiles (id, full_name, reply_to_email)
  VALUES (NEW.id, v_full_name, v_email)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.search_configs (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  IF to_regclass('public.user_counters') IS NOT NULL THEN
    INSERT INTO public.user_counters (user_id, next_opportunity_number)
    VALUES (NEW.id, 101)
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  IF to_regclass('public.search_tracks') IS NOT NULL THEN
    INSERT INTO public.search_tracks (user_id, track_key, name, short_name, tone, sort_order, is_default)
    VALUES
      (NEW.id, 'c-suite-ea', 'C-Suite EA', 'C-Suite EA', 'emerald', 1, true),
      (NEW.id, 'founder-support', 'Founder Support', 'Founder', 'sky', 2, false),
      (NEW.id, 'chief-of-staff-ops', 'Chief of Staff / Ops', 'CoS / Ops', 'violet', 3, false),
      (NEW.id, 'remote-operations', 'Remote Operations', 'Remote Ops', 'amber', 4, false)
    ON CONFLICT (user_id, track_key) DO NOTHING;
  END IF;

  IF to_regclass('public.outreach_sequences') IS NOT NULL THEN
    INSERT INTO public.outreach_sequences (user_id, name, description, steps, stop_on_reply, is_default)
    SELECT
      NEW.id,
      '3-Touch Warm Outbound',
      'Day 0 personalized hook + resume, Day 3 in-thread bump, Day 7 polite close-the-loop.',
      '[
        {"stepIndex": 0, "delayDays": 0, "kind": "initial"},
        {"stepIndex": 1, "delayDays": 3, "kind": "in_thread_bump"},
        {"stepIndex": 2, "delayDays": 7, "kind": "close_loop"}
      ]'::jsonb,
      true,
      true
    WHERE NOT EXISTS (
      SELECT 1 FROM public.outreach_sequences WHERE user_id = NEW.id AND is_default = true
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();
