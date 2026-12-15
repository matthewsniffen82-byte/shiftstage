begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- The original email and its cancellation need independent delivery IDs and leases.
-- Workers must explicitly request cancellation_email to prevent older senders
-- from treating a cancellation as a new request during deployment.
alter table public.dancer_table_request_deliveries
  drop constraint dancer_table_request_deliveries_channel_check,
  add constraint dancer_table_request_deliveries_channel_check
    check (channel in ('email','push','cancellation_email')) not valid;
alter table public.dancer_table_request_deliveries validate constraint dancer_table_request_deliveries_channel_check;

create or replace function public.queue_dancer_table_request_alerts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare dancer_user uuid; label text; club_name text;
begin
  if tg_op='UPDATE' then
    if new.status in ('cancelled','completed') and old.status is distinct from new.status then
      update public.notifications n set
        title=case when new.status='cancelled' then 'Table request cancelled' else 'Table request completed' end,
        body=q.table_label || ' at ' || q.venue_name || case when new.status='cancelled' then ' cancelled the request.' else ': club staff marked your request completed.' end,
        payload=n.payload || jsonb_build_object('status',new.status)
      from public.dancer_table_request_deliveries q
      where q.request_id=new.id and q.channel='push' and n.id=q.id and n.recipient_id=q.recipient_id;
    end if;
    if new.status='cancelled' and old.status is distinct from new.status then
      -- Use the original recipient and snapshot, even if the table has been renamed.
      insert into public.dancer_table_request_deliveries(request_id,recipient_id,channel,table_label,venue_name)
      select q.request_id,q.recipient_id,'cancellation_email',q.table_label,q.venue_name
      from public.dancer_table_request_deliveries q where q.request_id=new.id and q.channel='email'
      on conflict (request_id,recipient_id,channel) do nothing;
    end if;
    return new;
  end if;
  select d.user_id,l.label,v.name into dancer_user,label,club_name
  from public.dancer_profiles d join public.app_users u on u.id=d.user_id
  join public.internal_roster_links l on l.id=new.link_id and l.venue_id=new.venue_id
  join public.venues v on v.id=new.venue_id
  where d.id=new.dancer_id and u.role='dancer' and u.account_state='active'
    and l.active and l.kind='table' and v.is_active;
  if dancer_user is null or new.status<>'pending' then return new; end if;
  with queued as (
    insert into public.dancer_table_request_deliveries(request_id,recipient_id,channel,table_label,venue_name)
    select new.id,dancer_user,c,label,club_name from unnest(array['email','push']) c
    on conflict (request_id,recipient_id,channel) do nothing returning id,channel
  )
  insert into public.notifications(id,recipient_id,notification_type,title,body,payload)
  select q.id,dancer_user,'support_message','New table request',
    label || ' at ' || club_name || ' requested you. Check with club staff for the current status.',
    jsonb_build_object('kind','dancer_table_request','requestId',new.id,'venueId',new.venue_id,'tableLabel',label,'status',new.status)
  from queued q where q.channel='push';
  return new;
end;
$$;

create or replace function public.claim_dancer_table_request_alerts(p_request_id uuid default null,p_limit integer default 4,p_channels text[] default array['email','push'])
returns table(id uuid,lease_id uuid,recipient_id uuid,channel text,table_label text,venue_name text)
language plpgsql security invoker set search_path = '' as $$
declare job public.dancer_table_request_deliveries; req public.internal_roster_requests;
begin
  if p_channels is null or not p_channels <@ array['email','push','cancellation_email']::text[] then
    raise exception 'INVALID_CHANNELS' using errcode='22023';
  end if;
  for job in select q.* from public.dancer_table_request_deliveries q
    where (p_request_id is null or q.request_id=p_request_id) and q.channel=any(p_channels)
      and ((q.state='pending' and q.available_at<=now()) or (q.state='sending' and q.lease_until<=now()))
    order by q.available_at,q.id for update skip locked limit greatest(1,least(coalesce(p_limit,4),4))
  loop
    select * into req from public.internal_roster_requests r where r.id=job.request_id;
    if (job.channel='cancellation_email' and (req.status<>'cancelled' or job.created_at<=now()-interval '10 minutes'))
      or (job.channel<>'cancellation_email' and (req.status not in ('pending','acknowledged') or req.created_at<=now()-interval '10 minutes'))
      or not exists(select 1 from public.dancer_profiles d join public.app_users u on u.id=d.user_id
        where d.id=req.dancer_id and d.user_id=job.recipient_id and u.role='dancer' and u.account_state='active')
      or (job.channel<>'cancellation_email' and (
        not exists(select 1 from public.internal_roster_links l where l.id=req.link_id and l.venue_id=req.venue_id and l.active and l.kind='table')
        or not exists(select 1 from public.internal_roster_members(req.venue_id) m where m.id=req.dancer_id))) then
      update public.dancer_table_request_deliveries q set state='skipped',finished_at=now(),lease_id=null,lease_until=null where q.id=job.id;
    elsif job.attempts>=5 then
      update public.dancer_table_request_deliveries q set state='failed',finished_at=now(),lease_id=null,lease_until=null where q.id=job.id;
    else
      update public.dancer_table_request_deliveries q set state='sending',attempts=q.attempts+1,
        lease_id=gen_random_uuid(),lease_until=now()+interval '90 seconds' where q.id=job.id returning q.* into job;
      id:=job.id; lease_id:=job.lease_id; recipient_id:=job.recipient_id; channel:=job.channel;
      table_label:=job.table_label; venue_name:=job.venue_name;
      return next;
    end if;
  end loop;
end;
$$;

commit;
