-- Cap the Friends invitation at thirteen lifetime adult seats: three already redeemed plus ten authorised.
CREATE OR REPLACE FUNCTION public.friend_complimentary_remaining(p_event_id uuid)
RETURNS integer LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path TO '' AS $$
 SELECT CASE WHEN EXISTS (
 SELECT 1 FROM public.booking_promotions p WHERE p.code='FRIENDNY27' AND p.event_id=p_event_id
 AND p.enabled AND p.percent_off=100 AND p.discount_type='percentage' AND p.applies_to='adult'
 AND p.max_uses IS NOT NULL AND p.times_used<p.max_uses
 AND (p.starts_at IS NULL OR p.starts_at<=now()) AND (p.ends_at IS NULL OR p.ends_at>now())
 ) THEN greatest(0,13-coalesce((SELECT sum(i.quantity)::integer FROM public.complimentary_bookings c
 JOIN public.bookings b ON b.id=c.booking_id JOIN public.booking_items i ON i.booking_id=b.id
 WHERE c.promo_code='FRIENDNY27' AND b.event_id=p_event_id AND i.category='adult'),0)) ELSE 0 END;
$$;
REVOKE ALL ON FUNCTION public.friend_complimentary_remaining(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.friend_complimentary_remaining(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.confirm_complimentary_booking(p_event_id uuid, p_client_request_id uuid, p_tickets jsonb, p_guests jsonb, p_selections jsonb, p_promo_code text, p_token_hash text, p_expected_amount_cents bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_event constant uuid := '3f6fa4d1-aaca-4326-9c01-5774cffca2f5';
 v_promo public.booking_promotions%rowtype;
 v_booking public.bookings%rowtype;
 v_existing public.complimentary_bookings%rowtype;
 v_price bigint;
 v_count integer := jsonb_array_length(p_guests);
begin
 if p_event_id is distinct from v_event
    or upper(trim(coalesce(p_promo_code,''))) <> 'FRIENDNY27'
    or p_expected_amount_cents is distinct from 0
    or p_client_request_id is null
    or coalesce(p_token_hash,'') !~ '^[a-f0-9]{64}$'
    or jsonb_typeof(p_tickets) <> 'array'
    or jsonb_typeof(p_guests) <> 'array'
    or jsonb_typeof(p_selections) <> 'array'
    or jsonb_array_length(p_tickets) is distinct from 1
    or v_count is null or v_count not between 1 and 10
    or jsonb_array_length(p_selections) is distinct from v_count
    or (p_tickets->0->>'quantity')::integer is distinct from v_count
    or exists (
      select 1 from jsonb_array_elements(p_guests) g
      where (g->>'is_child_with_adult_seat')::boolean is distinct from false
         or nullif(trim(g->>'email'),'') is null
    )
 then raise exception 'Invalid complimentary booking request' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event_id::text,0));
 select * into v_booking from public.bookings where client_request_id=p_client_request_id for update;
 if found then
   select * into v_existing from public.complimentary_bookings where booking_id=v_booking.id;
   if found and v_existing.token_hash=p_token_hash and v_existing.revoked_at is null
     and v_booking.status='confirmed' and v_booking.total_cents=0
   then return jsonb_build_object('state','confirmed','booking_id',v_booking.id,'reference',v_booking.booking_reference,'amount_cents',0);end if;
   raise exception 'Request was already used' using errcode='22023';
 end if;
 select * into v_promo from public.booking_promotions
  where code='FRIENDNY27' for update;
 if not found or v_promo.enabled is distinct from true or v_promo.event_id is distinct from v_event
   or v_promo.applies_to <> 'adult' or v_promo.discount_type <> 'percentage'
   or v_promo.percent_off <> 100 or v_promo.max_uses is null
   or v_promo.times_used >= v_promo.max_uses
   or public.friend_complimentary_remaining(p_event_id) < v_count
   or (v_promo.starts_at is not null and v_promo.starts_at>now())
   or (v_promo.ends_at is not null and v_promo.ends_at<=now())
 then raise exception 'Complimentary invitation unavailable' using errcode='22023';end if;
 if exists(
  select 1 from public.restricted_seating_tables t
  where t.event_id=p_event_id and not exists (select 1 from public.restricted_table_promo_codes r where r.table_id=t.table_id and r.promo_code='FRIENDNY27') and t.table_id in (
    select (s->>'table_id')::uuid from jsonb_array_elements(p_selections) s
  )
 ) then raise exception 'Choose an eligible seat' using errcode='22023';end if;
 perform yumorilnik_internal.submit_family_booking_impl(
  p_event_id,p_client_request_id,p_tickets,p_guests,p_selections);
 select * into strict v_booking from public.bookings where client_request_id=p_client_request_id for update;
 if (select count(*) from public.booking_items where booking_id=v_booking.id and category='adult' and quantity=v_count)<>1
   or (select count(*) from public.booking_items where booking_id=v_booking.id)<>1
   or (select count(*) from public.booking_guests where booking_id=v_booking.id and category='adult' and is_child_with_adult_seat=false)<>v_count
   or (select count(*) from public.booking_selections where booking_id=v_booking.id and seat_number is not null and price_cents>=50)<>v_count
 then raise exception 'Invalid complimentary adult seat selection' using errcode='22023';end if;
 select sum(price_cents) into v_price from public.booking_selections
  where booking_id=v_booking.id;
 if v_price is null or v_price<50 or v_booking.total_cents is distinct from v_price
 then raise exception 'Complimentary seat price could not be verified' using errcode='22023';end if;
 if not yumorilnik_internal.checkout_places_available(v_booking.id,p_event_id)
 then raise exception 'Seat is already reserved' using errcode='23505';end if;
 insert into public.complimentary_bookings(booking_id,promo_code,token_hash)
  values(v_booking.id,'FRIENDNY27',p_token_hash);
 update public.bookings set original_total_cents=v_price,total_cents=0,
  promo_code='FRIENDNY27',status='confirmed',confirmed_at=now()
 where id=v_booking.id;
 update public.booking_promotions set times_used=times_used+1 where code='FRIENDNY27' and times_used < max_uses;
 if not found then raise exception 'Invitation already redeemed' using errcode='23505';end if;
 return jsonb_build_object('state','confirmed','booking_id',v_booking.id,'reference',v_booking.booking_reference,'amount_cents',0);
end;
$function$;

DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.booking_promotions WHERE code='FRIENDNY27' AND enabled AND percent_off=100 AND max_uses=1 AND times_used=1) THEN RAISE EXCEPTION 'Unexpected invitation state'; END IF;
 IF (SELECT coalesce(sum(i.quantity),0) FROM public.complimentary_bookings c JOIN public.booking_items i ON i.booking_id=c.booking_id WHERE c.promo_code='FRIENDNY27' AND i.category='adult')<>3 THEN RAISE EXCEPTION 'Unexpected redeemed seat count'; END IF;
 IF (SELECT count(*) FROM public.restricted_seating_tables r JOIN public.performer_table_access a ON a.event_id=r.event_id AND a.table_id=r.table_id JOIN public.seating_tables t ON t.id=r.table_id JOIN public.booking_promotions p ON p.event_id=r.event_id WHERE p.code='FRIENDNY27' AND t.label IN ('Table 22','Table 23'))<>2 THEN RAISE EXCEPTION 'Unexpected performer table configuration'; END IF;
 UPDATE public.booking_promotions SET max_uses=11 WHERE code='FRIENDNY27';
 INSERT INTO public.restricted_table_promo_codes(table_id,promo_code)
 SELECT r.table_id,p.code FROM public.restricted_seating_tables r JOIN public.performer_table_access a ON a.event_id=r.event_id AND a.table_id=r.table_id JOIN public.seating_tables t ON t.id=r.table_id JOIN public.booking_promotions p ON p.event_id=r.event_id WHERE p.code='FRIENDNY27' AND t.label IN ('Table 22','Table 23') ON CONFLICT DO NOTHING;
END $$;