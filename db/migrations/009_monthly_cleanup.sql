-- Videos do not stay for more than 30 days after their last planned time, even if a post failed or was never finished.
-- A video that is still waiting for its time, or is being posted, is never touched.
create or replace function public.expire_videos() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727001);
  update public.videos v set status = 'deleted'
    where v.status <> 'deleted' and case
      when exists (select 1 from public.posts p where p.video_id = v.id) then not exists (
        select 1 from public.posts p join public.post_targets t on t.post_id = p.id
        where p.video_id = v.id and t.status not in ('published', 'cancelled'))
      else v.created_at < now() - interval '1 day' end;
  with old as (
    update public.videos v set status = 'deleted'
      where v.status <> 'deleted' and v.created_at < now() - interval '30 days'
        and exists (select 1 from public.posts p where p.video_id = v.id)
        and not exists (
          select 1 from public.posts p join public.post_targets t on t.post_id = p.id
          where p.video_id = v.id and (t.status in ('scheduled', 'publishing') or t.scheduled_at > now() - interval '30 days'))
      returning v.id)
  update public.post_targets t
    set error = left(concat_ws(' ', t.error, 'The video file was deleted after 30 days to save space.'), 500)
    from public.posts p, old where p.id = t.post_id and p.video_id = old.id and t.status in ('ready', 'failed', 'needs_review');
end $$;

-- As before, and a post whose video is gone cannot be tried again or moved.
create or replace function public.change_target(p_user uuid, p_target uuid, p_action text, p_at timestamptz default null)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v public.post_targets; v_reminder boolean;
begin
  perform pg_advisory_xact_lock(727001);
  select * into v from public.post_targets where id = p_target and user_id = p_user for update;
  if not found then return false; end if;
  if p_action in ('reschedule', 'retry') and exists (select 1 from public.posts p join public.videos d on d.id = p.video_id
    where p.id = v.post_id and d.status = 'deleted') then raise exception 'video_deleted'; end if;
  select mode = 'reminder' into v_reminder from public.social_accounts where id = v.account_id;
  if p_action = 'reschedule' and v.status in ('scheduled', 'ready') and p_at is not null then
    update public.post_targets set status = 'scheduled', error = null, scheduled_at = p_at where id = v.id;
    insert into public.publish_jobs (target_id, run_at) values (v.id, p_at)
      on conflict (target_id) do update set run_at = excluded.run_at;
  elsif p_action = 'cancel' and v.status in ('scheduled', 'ready', 'failed', 'needs_review') then
    update public.post_targets set status = 'cancelled' where id = v.id;
    delete from public.publish_jobs where target_id = v.id;
  elsif p_action = 'retry' and v.status in ('failed', 'needs_review') then
    if not exists (select 1 from public.social_accounts where id = v.account_id and status = 'active') then
      raise exception 'account_unavailable';
    end if;
    update public.post_targets set status = 'scheduled', error = null, scheduled_at = now() where id = v.id;
    insert into public.publish_jobs (target_id, run_at) values (v.id, now())
      on conflict (target_id) do update set run_at = now(), step = '{}', attempts = 0,
        started_at = null, lease_token = null, lease_until = null;
  elsif p_action = 'mark_published'
    and (v.status in ('needs_review', 'ready') or (v.status = 'scheduled' and v_reminder)) then
    update public.post_targets set status = 'published', error = null, published_at = now() where id = v.id;
    delete from public.publish_jobs where target_id = v.id;
  else
    return false;
  end if;
  insert into public.audit_log (user_id, action, detail)
    values (p_user, 'post.' || p_action, jsonb_build_object('target', v.id, 'platform', v.platform, 'at', p_at));
  return true;
end $$;
