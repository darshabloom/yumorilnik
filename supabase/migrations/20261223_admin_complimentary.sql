-- Disabled catalogue entry for the complimentary receipt foreign key.
-- Only the organiser RPC can issue these tickets.
insert into public.booking_promotions
 (code,enabled,event_id,applies_to,discount_type,percent_off,internal_note)
values ('ADMINFREE',false,'3f6fa4d1-aaca-4326-9c01-5774cffca2f5','all','percentage',100,
        'Admin receipts only. Keep disabled in the public promotion catalogue.');

alter table public.complimentary_bookings add column issued_by uuid;

create function public.issue_admin_booking(
 p_admin_id uuid, p_client_request_id uuid, p_tickets jsonb, p_guests jsonb,
 p_selections jsonb, p_token_hash text
) returns jsonb language plpgsql security definer set search_path='' as $body$
declare
 event_key constant uuid := '3f6fa4d1-aaca-4326-9c01-5774cffca2f5';
 sale public.bookings%rowtype;
begin
 if not exists (select 1 from public.admin_users where user_id=p_admin_id and role in ('owner','admin'))
 then raise exception 'Organiser access required' using errcode='42501'; end if;
 if p_client_request_id is null or coalesce(p_token_hash,'') !~ '^[a-f0-9]{64}$'
    or jsonb_typeof(p_guests) is distinct from 'array' or jsonb_array_length(p_guests) not between 1 and 20
    or jsonb_typeof(p_tickets) is distinct from 'array' or jsonb_typeof(p_selections) is distinct from 'array'
 then raise exception 'Invalid booking details' using errcode='22023'; end if;

 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(event_key::text,0));
 select * into sale from public.bookings where client_request_id=p_client_request_id for update;
 if found then
   if sale.event_id=event_key and sale.status='confirmed' and sale.total_cents=0
     and exists (select 1 from public.complimentary_bookings where booking_id=sale.id
       and issued_by=p_admin_id and promo_code='ADMINFREE' and revoked_at is null and token_hash=p_token_hash)
   then return jsonb_build_object('state','confirmed','reference',sale.booking_reference); end if;
   raise exception 'Request already used' using errcode='23505';
 end if;

 perform yumorilnik_internal.submit_family_booking_impl(
   event_key,p_client_request_id,p_tickets,p_guests,p_selections);
 select * into strict sale from public.bookings where client_request_id=p_client_request_id
   and event_id=event_key for update;
 if sale.total_cents is null or yumorilnik_internal.checkout_places_available(sale.id,event_key) is distinct from true
 then raise exception 'Unavailable booking' using errcode='23505'; end if;
 insert into public.complimentary_bookings(booking_id,promo_code,token_hash,issued_by)
 values (sale.id,'ADMINFREE',p_token_hash,p_admin_id);
 update public.bookings set original_total_cents=sale.total_cents,total_cents=0,
   promo_code='ADMINFREE',status='confirmed',confirmed_at=now() where id=sale.id;
 return jsonb_build_object('state','confirmed','booking_id',sale.id,'reference',sale.booking_reference);
end;
$body$;
revoke all on function public.issue_admin_booking(uuid,uuid,jsonb,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.issue_admin_booking(uuid,uuid,jsonb,jsonb,jsonb,text) to service_role;
