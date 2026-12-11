-- =============================================================================
-- BagChase Migration 0006: Invite-Only Email Whitelist Gate
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.allowed_emails (
  email text PRIMARY KEY,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT allowed_emails_email_lowercase CHECK (email = lower(btrim(email)) AND length(email) > 0)
);

-- Server-only table: RLS enabled with ZERO client policies; only service_role may read/write.
ALTER TABLE public.allowed_emails ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.allowed_emails FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.allowed_emails TO service_role;

-- Seed initial invited users (idempotent)
INSERT INTO public.allowed_emails (email, note)
VALUES
  ('maddie.hanratty14@gmail.com', 'Primary user'),
  ('rankinpoage@gmail.com', 'Admin / setup')
ON CONFLICT (email) DO NOTHING;
