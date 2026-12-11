-- =============================================================================
-- BagChase Migration 0005: Channel-Scoped Sent Outreach pgvector RPC
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_outreach_messages_user_channel_sent
  ON public.outreach_messages (user_id, channel, sent_at DESC)
  WHERE status IN ('sent', 'replied')
    AND embedding IS NOT NULL
    AND final_body IS NOT NULL;

CREATE OR REPLACE FUNCTION public.match_sent_outreach_by_channel(
  p_user_id uuid,
  p_query_embedding vector(1536),
  p_channel text,
  p_match_count int DEFAULT 3
)
RETURNS TABLE (
  id uuid,
  final_subject text,
  final_body text,
  mode text,
  similarity float8
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND (auth.uid() IS NULL OR auth.uid() <> p_user_id) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  SELECT
    om.id,
    om.final_subject,
    om.final_body,
    om.mode,
    (1 - (om.embedding <=> p_query_embedding))::float8 AS similarity
  FROM public.outreach_messages om
  WHERE om.user_id = p_user_id
    AND om.channel = p_channel
    AND om.status IN ('sent', 'replied')
    AND om.embedding IS NOT NULL
    AND om.final_body IS NOT NULL
    AND length(btrim(om.final_body)) > 0
  ORDER BY om.embedding <=> p_query_embedding ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_match_count, 3), 20));
END;
$$;

REVOKE ALL ON FUNCTION public.match_sent_outreach_by_channel(uuid, vector(1536), text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_sent_outreach_by_channel(uuid, vector(1536), text, int) TO authenticated, service_role;
