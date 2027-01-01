-- Reminder mode: Never Down alerts the user's phone at the planned time, and they post the video themselves.

alter type public.target_status add value 'ready'; -- the alert went out; waiting for the user to post

-- A 'reminder' row stands for "my account on this platform" when no login is connected. It never has tokens.
alter table public.social_accounts add column mode text not null default 'auto' check (mode in ('auto', 'reminder'));

-- Devices that receive alerts. The reader role gets no access: an endpoint is a private address.
create table public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user" on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index on public.push_devices (user_id);
alter table public.push_devices enable row level security;

-- As before, and a reminder can also be moved, cancelled or marked as posted once its alert went out.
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
  elsif p_action = 'cancel' and v.status in ('scheduled', 'ready') then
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
