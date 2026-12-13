-- Existing applications have no explicit public number. Leave it blank for admin verification.
alter table public.venue_signup_requests
  add column public_phone text check (char_length(public_phone) between 7 and 40),
  add column applicant_feedback text check (char_length(applicant_feedback) between 1 and 2000);

-- Keep the existing RPC signature, access checks, locking and manager activation intact.
do $migration$
declare
  definition text := pg_get_functiondef('public.review_venue_signup_request(uuid,uuid,text,uuid,text,text,timestamptz)'::regprocedure);
begin
  if position('v_request.contact_phone,' in definition) = 0 or position('''America/Los_Angeles'',' in definition) = 0 then
    raise exception 'Unexpected club application approval definition';
  end if;
  definition := replace(definition, 'v_request.contact_phone,', 'v_request.public_phone,');
  definition := replace(definition, '''America/Los_Angeles'',', $zone$case lower(trim(v_request.city))
      when 'miami' then 'America/New_York'
      when 'atlanta' then 'America/New_York'
      when 'new york' then 'America/New_York'
      else 'America/Los_Angeles' end,$zone$);
  execute definition;
end
$migration$;

-- Only a new, explicitly addressed message can be shown to a manager.
-- Keep all historical review_notes and audit records internal.
create function public.reject_club_application(p_request_id uuid, p_admin_id uuid, p_feedback text, p_notes text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  result jsonb;
  feedback text := nullif(btrim(p_feedback), '');
begin
  if feedback is null or length(feedback) > 2000 then
    raise exception 'Add a message for the club before rejecting this request.';
  end if;
  result := public.review_venue_signup_request(p_request_id, p_admin_id, 'rejected', null,
    coalesce(nullif(btrim(p_notes), ''), 'See message to applicant.'));
  update public.venue_signup_requests set applicant_feedback = feedback
    where id = p_request_id and status = 'rejected' and reviewed_by = p_admin_id;
  if not found then raise exception 'Could not save message for applicant'; end if;
  return result;
end
$$;
revoke all on function public.reject_club_application(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.reject_club_application(uuid,uuid,text,text) to service_role;
notify pgrst, 'reload schema';
