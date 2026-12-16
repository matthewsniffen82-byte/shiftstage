-- The event already queues one approvals@mydancr.com delivery. This trigger
-- only filters individual email jobs, after owners get their in-app notices.
create or replace function private.route_individual_admin_review_email() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (
    select 1 from public.admin_review_email_events
    where event_key = new.event_key and kind in ('media_approval', 'club_application')
  ) then
    return null;
  end if;
  return new;
end $$;
