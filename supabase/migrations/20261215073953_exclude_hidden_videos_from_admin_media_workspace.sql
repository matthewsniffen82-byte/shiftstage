-- Both the stalled count and its detail list read this view.
-- Keep the underlying removal records intact for cleanup retries.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create or replace view public.admin_media_workspace with (security_invoker=true) as
with media as (
  select 'photo'::text kind, i.id, i.user_id, d.id dancer_id, d.stage_name,
    i.created_at, i.updated_at, i.club_reviewed_at, i.club_reviewed_by, i.club_review_notes,
    i.club_review_venue_id, case when i.venue_media_context->>'venueId' ~* '^[0-9a-f-]{36}$' then (i.venue_media_context->>'venueId')::uuid end source_venue_id, ''::text caption,
    i.reviewed_by, i.reviewed_at, i.review_notes,
    case when i.decision in ('approved','rejected') then 'history'
      when i.decision='review' and (i.upload_context not like 'profile_%' or i.club_reviewed_at is not null) then 'staff'
      when i.decision='review' and i.category_flags->>'file_checks_passed'='true' then 'club'
      else 'processing' end stage,
    i.decision decision, i.upload_context, i.temporary_storage_path, i.final_storage_path, null::text storage_path, i.status
  from public.image_moderation_records i left join public.dancer_profiles d on d.user_id=i.user_id
  union all
  select 'video',v.id,v.submitted_by,v.dancer_id,d.stage_name,v.created_at,v.updated_at,
    v.club_reviewed_at,v.club_reviewed_by,v.club_review_notes,v.club_review_venue_id,v.venue_id,v.caption,
    v.reviewed_by,v.reviewed_at,v.review_notes,
    case when v.status in ('approved','rejected','expired') then 'history'
      when v.status='submitted' and not v.upload_validation_pending and v.moderation_details->>'fileChecksPassed'='true'
        then case when v.club_reviewed_at is null then 'club' else 'staff' end else 'processing' end,
    v.status,null,null,null,v.storage_path,v.status
  from public.mydancr_tv_videos v left join public.dancer_profiles d on d.id=v.dancer_id
  -- A hidden video is a removal receipt. Its source may already have been deleted.
  where v.status <> 'hidden'
)
select m.*, m.kind||':'||m.id::text queue_key, coalesce(m.stage_name,u.display_name,'Media upload') dancer_name,
  v.id venue_id,v.name venue_name,
  coalesce(cr.display_name,cr.email) club_reviewer_name,
  coalesce(sr.display_name,sr.email) staff_reviewer_name,
  c.reviewer_id claimed_by,c.expires_at claim_expires_at,coalesce(cu.display_name,cu.email) claimed_by_name
from media m
left join public.app_users u on u.id=m.user_id
left join lateral (
  select a.venue_id from public.venue_dancer_affiliations a where a.dancer_id=m.dancer_id and a.status='active'
  order by a.updated_at desc,a.id limit 1
) a on true
left join lateral (
  select e.venue_id from public.dancer_nfc_enrollments e where e.dancer_user_id=m.user_id and e.status='pending'
  order by e.created_at desc,e.id limit 1
) e on true
left join public.venues v on v.id=coalesce(m.club_review_venue_id,m.source_venue_id,a.venue_id,e.venue_id)
left join public.app_users cr on cr.id=m.club_reviewed_by
left join public.app_users sr on sr.id=m.reviewed_by
left join public.admin_review_claims c on c.kind=m.kind and c.item_id=m.id and c.expires_at>now()
left join public.app_users cu on cu.id=c.reviewer_id;
revoke all on public.admin_media_workspace from public,anon,authenticated;
grant select on public.admin_media_workspace to service_role;
