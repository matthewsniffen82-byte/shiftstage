-- Account permissions use the same subscription, withdrawal and consent history
-- as visit and ride opt-ins. Following alone never grants marketing consent.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

alter table public.venue_update_consent_events
  add column customer_id uuid references public.app_users(id) on delete set null,
  drop constraint venue_update_consent_events_source_check,
  add constraint venue_update_consent_events_source_check check (source in ('guest_list','ride','account'));
create index venue_update_consent_customer on public.venue_update_consent_events(customer_id)
  where customer_id is not null;

-- Retain the previous read RPC for clients still running the last release.
create function public.get_customer_club_permissions(
  p_customer_id uuid, p_email text, p_phone text, p_offset integer default 0, p_venue_id uuid default null
) returns table(venue_id uuid, venue_name text, following boolean, active boolean, share jsonb, subscriptions jsonb)
language sql stable security invoker set search_path='' as $$
  with customer as (
    select id from public.app_users where id=p_customer_id and role='customer' and account_state='active'
  ), followed as (
    select f.venue_id from public.venue_follows f join customer c on c.id=f.customer_id
  ), shares as (
    select s.* from public.venue_customer_shares s join customer c on c.id=s.customer_id
  ), updates as materialized (
    select * from public.customer_accessible_updates(p_customer_id,p_email,p_phone) u
    where p_venue_id is null or u.venue_id=p_venue_id
  ), clubs as (
    select f.venue_id from followed f join public.venues v on v.id=f.venue_id where v.is_active
    union select s.venue_id from shares s
    union select u.venue_id from updates u
  )
  select v.id, v.name, f.venue_id is not null, v.is_active,
    case when s.venue_id is not null then jsonb_build_object(
      'name',s.name,'email',s.email,'city',s.city,'consentedAt',s.consented_at) end,
    coalesce((select jsonb_agg(jsonb_build_object(
      'id',u.id,'channel',u.channel,'destination',u.destination,
      'consentedAt',u.consented_at,'withdrawnAt',u.withdrawn_at,
      -- A private management link by itself only permits withdrawal.
      'canRestart',case when u.channel='email' then u.destination=coalesce(p_email,'')
        else u.destination=coalesce(p_phone,'') or exists(
          select 1 from public.venue_update_consent_events e
          left join public.qr_redemptions r on e.source='guest_list' and r.id=e.source_id and r.venue_id=v.id
          where e.subscription_id=u.id and (r.customer_id=p_customer_id or e.customer_id=p_customer_id)
        ) end
    ) order by u.channel,u.id) from updates u where u.venue_id=v.id),'[]'::jsonb)
  from clubs c join public.venues v on v.id=c.venue_id
  left join followed f on f.venue_id=v.id left join shares s on s.venue_id=v.id
  where p_venue_id is null or v.id=p_venue_id
  order by v.name,v.id limit 21 offset p_offset;
$$;

create function public.start_customer_club_update(
  p_customer_id uuid, p_email text, p_phone text, p_venue_id uuid, p_channel text,
  p_destination text, p_subscription_id uuid, p_consent_id uuid, p_version text, p_token text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  club record;
  sub public.venue_update_subscriptions;
begin
  if p_consent_id is null or p_version is distinct from 'venue-updates-v1'
    or p_channel is null or p_channel not in ('email','text') or p_destination is null
    or (p_channel='email' and p_destination is distinct from p_email)
    or (p_channel='text' and (p_destination !~ '^\+[1-9][0-9]{7,14}$' or (p_phone is null and p_email is null)))
  then return null; end if;

  -- Serialize with visit/ride opt-ins, and allow only one new self-entered
  -- mobile number per guest and club. A hidden subscription cannot be claimed.
  perform pg_advisory_xact_lock(hashtextextended(p_customer_id::text||':'||p_venue_id::text||':'||p_channel,0));
  perform pg_advisory_xact_lock(hashtextextended(p_venue_id::text||':'||p_channel||':'||p_destination,0));
  select * into club from public.get_customer_club_permissions(p_customer_id,p_email,p_phone,0,p_venue_id);
  if club.active is not true or p_venue_id is null then return null; end if;

  select * into sub from public.venue_update_subscriptions s
    where s.venue_id=p_venue_id and s.channel=p_channel and s.destination=p_destination for update;
  if sub.id is distinct from p_subscription_id then return null; end if;
  if sub.id is null then
    if p_channel='text' and p_phone is distinct from p_destination and
      (p_phone is not null or exists(select 1 from jsonb_array_elements(club.subscriptions) s where s->>'channel'='text'))
    then return null; end if;
    insert into public.venue_update_subscriptions(venue_id,channel,destination,name,manage_token)
      values(p_venue_id,p_channel,p_destination,'Guest',p_token) returning * into sub;
    if p_channel='text' and p_phone is null then
      insert into public.customer_update_links(customer_id,subscription_id) values(p_customer_id,sub.id);
    end if;
  else
    if sub.withdrawn_at is null or not exists(
      select 1 from jsonb_array_elements(club.subscriptions) s
      where s->>'id'=sub.id::text and (s->>'canRestart')::boolean
    ) or exists(select 1 from public.venue_update_consent_events
      where source='account' and source_id=p_consent_id and channel=p_channel)
    then return null; end if;
    update public.venue_update_subscriptions set consented_at=now(),withdrawn_at=null
      where id=sub.id returning * into sub;
  end if;
  insert into public.venue_update_consent_events(subscription_id,source,source_id,channel,consent_version,sender_name,customer_id)
    values(sub.id,'account',p_consent_id,p_channel,p_version,club.venue_name,p_customer_id);
  return jsonb_build_object('id',sub.id,'channel',sub.channel,'destination',sub.destination,
    'consentedAt',sub.consented_at,'withdrawnAt',null,'canRestart',true);
end $$;

revoke all on function public.get_customer_club_permissions(uuid,text,text,integer,uuid),
  public.start_customer_club_update(uuid,text,text,uuid,text,text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.get_customer_club_permissions(uuid,text,text,integer,uuid),
  public.start_customer_club_update(uuid,text,text,uuid,text,text,uuid,uuid,text,text) to service_role;
commit;
