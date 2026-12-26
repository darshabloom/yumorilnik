-- Run only in isolated PostgreSQL fixture after applying the additive migration.
DO $test$
BEGIN
 IF has_function_privilege('anon','public.consume_cross_site_ticket_attempt(text,text)','EXECUTE') OR
    has_function_privilege('authenticated','public.consume_cross_site_ticket_attempt(text,text)','EXECUTE') OR
    NOT has_function_privilege('service_role','public.consume_cross_site_ticket_attempt(text,text)','EXECUTE') THEN
  RAISE EXCEPTION 'RPC grants incorrect';
 END IF;
 IF has_schema_privilege('anon','ticket_verification_private','USAGE') OR
    has_schema_privilege('authenticated','ticket_verification_private','USAGE') THEN
  RAISE EXCEPTION 'private schema accessible';
 END IF;
 IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='ticket_verification_private.attempt_buckets'::regclass) THEN
  RAISE EXCEPTION 'RLS disabled';
 END IF;
END $test$;
SET ROLE service_role;
DO $test$
DECLARE i integer; e text := repeat('a',64); r text := repeat('b',64); k text;
BEGIN
 IF public.consume_cross_site_ticket_attempt('invalid',r) IS DISTINCT FROM false THEN RAISE EXCEPTION 'bad hash accepted'; END IF;
 FOR i IN 1..12 LOOP
  k:=lpad(to_hex(i),64,'0');
  IF public.consume_cross_site_ticket_attempt(e,k) IS DISTINCT FROM true THEN RAISE EXCEPTION 'unexpected email limit at %',i; END IF;
 END LOOP;
 IF public.consume_cross_site_ticket_attempt(e,r) IS DISTINCT FROM false THEN RAISE EXCEPTION 'email limit bypassed by changing reference'; END IF;
 FOR i IN 1..25 LOOP
  k:=lpad(to_hex(i+100),64,'0');
  IF public.consume_cross_site_ticket_attempt(k,repeat('c',64)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'unexpected reference limit at %',i; END IF;
 END LOOP;
 IF public.consume_cross_site_ticket_attempt(repeat('d',64),repeat('c',64)) IS DISTINCT FROM false THEN RAISE EXCEPTION 'reference limit bypassed by changing email'; END IF;
 UPDATE ticket_verification_private.attempt_buckets SET window_started_at=clock_timestamp()-interval '16 minutes' WHERE kind='email' AND key_digest=e;
 IF public.consume_cross_site_ticket_attempt(e,repeat('e',64)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'window did not reset'; END IF;
 UPDATE ticket_verification_private.attempt_buckets SET window_started_at=clock_timestamp()-interval '25 hours' WHERE kind='reference' AND key_digest=repeat('e',64);
 PERFORM public.consume_cross_site_ticket_attempt(repeat('f',64),repeat('1',64));
 IF EXISTS(SELECT 1 FROM ticket_verification_private.attempt_buckets WHERE kind='reference' AND key_digest=repeat('e',64)) THEN RAISE EXCEPTION 'expired row not removed'; END IF;
END $test$;
RESET ROLE;
