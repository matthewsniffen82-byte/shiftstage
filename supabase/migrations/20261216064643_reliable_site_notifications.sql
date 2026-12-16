-- Transactional outbox. No account data in shift or notification jobs.
create table public.site_delivery_jobs (
  job_key text primary key,
  kind text not null check (kind in ('shift','roster','email','push','receipt')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  ready_at timestamptz not null default now(),
  attempts integer not null default 0,
  lease uuid,
  finished_at timestamptz,
  failed boolean not null default false
);
alter table public.site_delivery_jobs enable row level security;
revoke all on public.site_delivery_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.site_delivery_jobs to service_role;
create index site_delivery_due on public.site_delivery_jobs(ready_at,job_key) where finished_at is null;
create index site_delivery_retention on public.site_delivery_jobs(finished_at) where finished_at is not null;

create function public.queue_checked_in_shift() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.visibility in ('external','both') and exists (
    select 1 from public.shifts s where s.id=new.shift_id and s.shift_source <> 'demo_locked'
    and s.checked_in_at is not null and s.checked_out_at is null and s.status='posted'
  ) then
    insert into public.site_delivery_jobs(job_key,kind,payload)
    values('shift/'||new.shift_id,'shift',jsonb_build_object('shiftId',new.shift_id))
    on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger queue_checked_in_shift after insert or update of visibility on public.dancer_shift_channels
for each row execute function public.queue_checked_in_shift();

-- Add both delivery channels atomically with the inbox entry. Existing direct
-- sends, including those from a previous release, do not set this marker.
create function public.queue_follow_notice() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  insert into public.site_delivery_jobs(job_key,kind,payload)
  select channel||'/'||new.id,channel,jsonb_build_object('id',new.id)
  from (values ('push'),('email')) as channels(channel) on conflict do nothing;
  return new;
end;
$$;
create trigger queue_follow_notice after insert on public.notifications
for each row when (new.payload->>'queuedDelivery'='true' and new.payload->>'kind' in
 ('followed_dancer_working_now','followed_club_roster_addition'))
execute function public.queue_follow_notice();

create function public.queue_vip_working_alerts(p_shift uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
  result := public.vip_emit_working_alerts(p_shift);
  insert into public.site_delivery_jobs(job_key,kind,payload)
  select channel||'/'||(notice->>'id'),channel,jsonb_build_object('id',notice->>'id')
  from jsonb_array_elements(result->'notifications') notice
  cross join (values ('push'),('email')) as channels(channel) on conflict do nothing;
  return result;
end;
$$;

create function public.claim_site_delivery_jobs(p_limit integer) returns setof public.site_delivery_jobs
language plpgsql security invoker set search_path='' as $$
begin
  delete from public.site_delivery_jobs where job_key in (
    select job_key from public.site_delivery_jobs where finished_at<now()-interval '7 days'
    order by finished_at limit 500 for update skip locked
  );
  -- A crash during the final lease must not retain a guest address indefinitely.
  update public.site_delivery_jobs set payload='{}',finished_at=now(),failed=true,lease=null
  where finished_at is null and ready_at<=now() and (attempts>=8 or created_at<now()-interval '20 hours');
  return query with due as (
    select job_key from public.site_delivery_jobs where finished_at is null and ready_at<=now()
    order by ready_at,job_key limit greatest(1,least(20,p_limit)) for update skip locked
  )
  update public.site_delivery_jobs j set lease=gen_random_uuid(),ready_at=now()+interval '2 minutes',
    attempts=j.attempts+1 from due where j.job_key=due.job_key returning j.*;
end;
$$;
revoke all on function public.queue_checked_in_shift(), public.queue_follow_notice(),
 public.queue_vip_working_alerts(uuid), public.claim_site_delivery_jobs(integer) from public,anon,authenticated;
grant execute on function public.queue_checked_in_shift(), public.queue_follow_notice(),
 public.queue_vip_working_alerts(uuid), public.claim_site_delivery_jobs(integer) to service_role;
