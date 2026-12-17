-- Aggregate diagnostics only. Run on a reviewed, read-only connection with
-- queue access. No notification bodies, recipients, table numbers or club IDs.
-- Due work can include rows still awaiting the claim RPC's eligibility checks.
begin read only;
set local statement_timeout = '5s';
with queued as (
  select q.channel, q.state, q.finished_at,
         case when q.channel = 'cancellation_email' then q.created_at else r.created_at end as event_at,
         ((q.state = 'pending' and q.available_at <= now()) or
          (q.state = 'sending' and q.lease_until <= now())) as due
  from public.dancer_table_request_deliveries q
  join public.internal_roster_requests r on r.id = q.request_id
  where q.state in ('pending', 'sending') or q.finished_at >= now() - interval '15 minutes'
)
select channel,
       count(*) filter (where due) as due_jobs,
       count(*) filter (where due and state = 'sending') as expired_leases,
       floor(extract(epoch from now() - min(event_at) filter (where due))) as oldest_due_seconds,
       count(*) filter (where due and event_at <= now() - interval '10 minutes') as past_freshness,
       count(*) filter (where state = 'sent') as sent_15m,
       count(*) filter (where state = 'skipped') as skipped_15m,
       count(*) filter (where state = 'failed') as failed_15m
from queued
group by channel
order by channel;
commit;
