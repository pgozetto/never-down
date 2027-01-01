-- Covers (thumbnails), and deleting video files once they are no longer needed.

alter table public.videos
  add column cover_path text,
  add column cover_ms int check (cover_ms >= 0), -- set when the cover is a moment of the video, not a separate image
  add column purged_at timestamptz,              -- when its files were removed from storage
  drop constraint videos_status_check,
  add constraint videos_status_check check (status in ('pending', 'ready', 'deleted'));
create index on public.posts (video_id);

-- Retires videos that are posted or cancelled everywhere, and uploads that were not scheduled within a day.
-- Failed posts and posts waiting for the user keep their video.
create function public.expire_videos() returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727001);
  update public.videos v set status = 'deleted'
    where v.status <> 'deleted' and case
      when exists (select 1 from public.posts p where p.video_id = v.id) then not exists (
        select 1 from public.posts p join public.post_targets t on t.post_id = p.id
        where p.video_id = v.id and t.status not in ('published', 'cancelled'))
      else v.created_at < now() - interval '1 day' end;
end $$;
revoke execute on function public.expire_videos from public;

-- As before, now taking the same lock as expire_videos.
create or replace function public.create_post(p_user uuid, p_video uuid, p_title text, p_targets jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_post uuid; v_target uuid; t jsonb; v_platform public.platform;
begin
  perform pg_advisory_xact_lock(727001); -- a video cannot be cleaned up while it is being scheduled
  if not exists (select 1 from public.videos where id = p_video and user_id = p_user and status = 'ready') then
    raise exception 'video_not_ready';
  end if;
  if jsonb_array_length(p_targets) = 0 then raise exception 'no_targets'; end if;
  insert into public.posts (user_id, video_id, title) values (p_user, p_video, p_title) returning id into v_post;
  for t in select * from jsonb_array_elements(p_targets) loop
    select platform into v_platform from public.social_accounts
      where id = (t ->> 'accountId')::uuid and user_id = p_user and status = 'active' for share;
    if v_platform is null or v_platform::text <> t ->> 'platform' then raise exception 'account_unavailable'; end if;
    insert into public.post_targets (user_id, post_id, account_id, platform, caption, settings, scheduled_at)
      values (p_user, v_post, (t ->> 'accountId')::uuid, v_platform, t ->> 'caption', t -> 'settings',
              (t ->> 'scheduledAt')::timestamptz)
      returning id into v_target;
    insert into public.publish_jobs (target_id, run_at) values (v_target, (t ->> 'scheduledAt')::timestamptz);
  end loop;
  insert into public.audit_log (user_id, action, detail)
    values (p_user, 'post.scheduled', jsonb_build_object('title', p_title, 'targets', jsonb_array_length(p_targets)));
  return v_post;
end $$;

-- As before, and a failed or unclear post can also be removed.
create or replace function public.change_target(p_user uuid, p_target uuid, p_action text, p_at timestamptz default null)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v public.post_targets; v_reminder boolean;
begin
  perform pg_advisory_xact_lock(727001);
  select * into v from public.post_targets where id = p_target and user_id = p_user for update;
  if not found then return false; end if;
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
