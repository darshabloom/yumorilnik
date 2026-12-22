-- Count paid family bookings and in-flight Stripe holds against the same
-- invitation as free bookings. Cancelled and expired holds release their seats.
CREATE OR REPLACE FUNCTION public.friend_complimentary_remaining(p_event_id uuid)
RETURNS integer LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT CASE WHEN EXISTS (
 SELECT 1 FROM public.booking_promotions p WHERE p.code='FRIENDNY27' AND p.event_id=p_event_id
 AND p.enabled AND p.percent_off=100 AND p.discount_type='percentage' AND p.applies_to='adult'
 AND p.max_uses IS NOT NULL AND p.times_used<p.max_uses
 AND (p.starts_at IS NULL OR p.starts_at<=now()) AND (p.ends_at IS NULL OR p.ends_at>now())
 ) THEN greatest(0,13-coalesce((SELECT sum(i.quantity)::integer FROM public.bookings b
 JOIN public.booking_items i ON i.booking_id=b.id
 WHERE b.event_id=p_event_id AND i.category='adult' AND (
   EXISTS (SELECT FROM public.complimentary_bookings c
           WHERE c.booking_id=b.id AND c.promo_code='FRIENDNY27')
   OR EXISTS (SELECT FROM public.booking_live_checkouts h
              WHERE h.booking_id=b.id AND h.promotion_code='FRIENDNY27'
                AND h.state NOT IN ('cancelled','expired'))
 )),0)) ELSE 0 END;
$$;

-- Preserve the installed Stripe checkout, including its price confirmation,
-- payment lifecycle and per-event lock. Patch only the New Year campaign gate.
DO $migration$
DECLARE
  source text;
  gate constant text := 'AND v_code IS NOT NULL AND v_code<>''YMRLIVE50C2026'' THEN';
  replacement constant text := $patch$AND v_code='FRIENDNY27' THEN
    SELECT count(*) INTO v_campaign_adult_count
    FROM public.booking_selections WHERE booking_id=v_booking.id;
    IF v_campaign_adult_count NOT BETWEEN 1 AND 10
       OR public.friend_complimentary_remaining(p_event_id) < v_campaign_adult_count
       OR v_discount IS DISTINCT FROM (
         SELECT sum(price_cents) FROM public.booking_selections WHERE booking_id=v_booking.id
       )
       OR v_booking.total_cents-v_discount IS DISTINCT FROM (
         SELECT sum(childcare_price_cents) FROM public.booking_guests
         WHERE booking_id=v_booking.id AND category='child'
       )
       OR EXISTS (
         SELECT FROM public.booking_selections s
         JOIN public.restricted_seating_tables t ON t.table_id=s.table_id AND t.event_id=p_event_id
         WHERE s.booking_id=v_booking.id AND NOT EXISTS (
           SELECT FROM public.restricted_table_promo_codes r
           WHERE r.table_id=s.table_id AND r.promo_code=v_code
         )
       )
    THEN RAISE EXCEPTION 'Invalid family invitation or childcare amount' USING errcode='22023';
    END IF;
 ELSIF p_event_id='3f6fa4d1-aaca-4326-9c01-5774cffca2f5'::uuid
    AND v_code IS NOT NULL AND v_code<>'YMRLIVE50C2026' THEN$patch$;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO STRICT source FROM pg_proc p
  WHERE p.pronamespace='public'::regnamespace AND p.proname='prepare_live_checkout' AND p.pronargs=6;
  IF array_length(string_to_array(source,gate),1) <> 2
     OR position('v_campaign_category' in source)=0
     OR position('friend_complimentary_remaining' in source)>0 THEN
    RAISE EXCEPTION 'Review current checkout before applying family promotion changes';
  END IF;
  source:=replace(source,gate,replacement);
  IF position(' v_due:=v_booking.total_cents-v_discount;' in source)=0 THEN
    RAISE EXCEPTION 'Unexpected price calculation';
  END IF;
  source:=replace(source,' v_due:=v_booking.total_cents-v_discount;',$due$
 v_due:=v_booking.total_cents-v_discount;
 IF p_event_id='3f6fa4d1-aaca-4326-9c01-5774cffca2f5'::uuid AND v_code IS NOT NULL
    AND (v_due < (SELECT coalesce(sum(childcare_price_cents),0) FROM public.booking_guests
                  WHERE booking_id=v_booking.id AND category='child')
         OR v_discount > (SELECT coalesce(sum(price_cents),0) FROM public.booking_selections
                          WHERE booking_id=v_booking.id)) THEN
   RAISE EXCEPTION 'Promotion exceeds adult seat total' USING errcode='22023';
 END IF;
$due$);
  EXECUTE source;
END;
$migration$;
