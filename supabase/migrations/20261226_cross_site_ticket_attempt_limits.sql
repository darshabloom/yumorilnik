-- Additive, service-only throttling for compact Yumorilnik booking references.
-- Apply only after isolated database tests and explicit production approval.
BEGIN;
CREATE SCHEMA ticket_verification_private;
REVOKE ALL ON SCHEMA ticket_verification_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA ticket_verification_private TO service_role;
CREATE TABLE ticket_verification_private.attempt_buckets (
 kind text NOT NULL CHECK (kind IN ('email','reference')),
 key_digest text NOT NULL CHECK (key_digest ~ '^[0-9a-f]{64}$'),
 window_started_at timestamptz NOT NULL,
 attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 26),
 PRIMARY KEY (kind,key_digest)
);
CREATE INDEX attempt_bucket_expiry_idx ON ticket_verification_private.attempt_buckets(window_started_at);
ALTER TABLE ticket_verification_private.attempt_buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE ticket_verification_private.attempt_buckets FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE ticket_verification_private.attempt_buckets TO service_role;

CREATE FUNCTION public.consume_cross_site_ticket_attempt(p_email_key text,p_reference_key text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE
 v_now timestamptz := clock_timestamp();
 v_email_count integer;
 v_reference_count integer;
BEGIN
 IF p_email_key IS NULL OR p_reference_key IS NULL OR
    p_email_key !~ '^[0-9a-f]{64}$' OR p_reference_key !~ '^[0-9a-f]{64}$' THEN
  RETURN false;
 END IF;
 -- Independent buckets; lock email first consistently, then reference.
 -- Fixed 15-minute windows begin with the first attempt, not at a wall-clock boundary.
 INSERT INTO ticket_verification_private.attempt_buckets AS b(kind,key_digest,window_started_at,attempts)
 VALUES ('email',p_email_key,v_now,1)
 ON CONFLICT (kind,key_digest) DO UPDATE SET
  attempts=CASE WHEN b.window_started_at <= v_now - interval '15 minutes' THEN 1 ELSE least(b.attempts+1,13) END,
  window_started_at=CASE WHEN b.window_started_at <= v_now - interval '15 minutes' THEN v_now ELSE b.window_started_at END
 RETURNING attempts INTO v_email_count;
 INSERT INTO ticket_verification_private.attempt_buckets AS b(kind,key_digest,window_started_at,attempts)
 VALUES ('reference',p_reference_key,v_now,1)
 ON CONFLICT (kind,key_digest) DO UPDATE SET
  attempts=CASE WHEN b.window_started_at <= v_now - interval '15 minutes' THEN 1 ELSE least(b.attempts+1,26) END,
  window_started_at=CASE WHEN b.window_started_at <= v_now - interval '15 minutes' THEN v_now ELSE b.window_started_at END
 RETURNING attempts INTO v_reference_count;
 -- Opportunistic bounded cleanup; skip rows held by other requests.
 DELETE FROM ticket_verification_private.attempt_buckets AS b
 WHERE b.ctid IN (
  SELECT old.ctid FROM ticket_verification_private.attempt_buckets AS old
  WHERE old.window_started_at < v_now - interval '24 hours'
  ORDER BY old.window_started_at LIMIT 100 FOR UPDATE SKIP LOCKED
 );
 RETURN v_email_count <= 12 AND v_reference_count <= 25;
END;
$fn$;
REVOKE ALL ON FUNCTION public.consume_cross_site_ticket_attempt(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_cross_site_ticket_attempt(text,text) TO service_role;
COMMIT;
