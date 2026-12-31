-- Never Down schema.
-- Browsers never reach this database. The app reads user data through never_down_reader, a role that
-- sees one user's rows at a time and can never see tokens or job state. Writes are validated by the server first.

create type public.platform as enum ('instagram', 'tiktok', 'youtube');
create type public.target_status as enum
  ('scheduled', 'publishing', 'published', 'failed', 'needs_review', 'cancelled');

create table public.social_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user" on delete cascade,
  platform public.platform not null,
  external_id text not null,
  username text,
  display_name text,
  avatar_url text,
  status text not null default 'active' check (status in ('active', 'needs_reconnect', 'disconnected')),
  created_at timestamptz not null default now(),
  unique (user_id, platform, external_id),
  unique (id, user_id)
);

create table public.account_tokens (
  account_id uuid primary key references public.social_accounts on delete cascade,
  access_enc text not null,
  refresh_enc text,
  access_expires_at timestamptz not null,
  refreshing_until timestamptz,
  updated_at timestamptz not null default now()
);

create table public.videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user" on delete cascade,
  path text not null unique,
  filename text not null,
  mime text not null check (mime in ('video/mp4', 'video/quicktime')),
  size_bytes bigint not null check (size_bytes > 0),
  duration_sec numeric,
  status text not null default 'pending' check (status in ('pending', 'ready')),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user" on delete cascade,
  video_id uuid not null,
  title text not null check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (video_id, user_id) references public.videos (id, user_id)
);

create table public.post_targets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user" on delete cascade,
  post_id uuid not null,
  account_id uuid not null,
  platform public.platform not null,
  caption text not null default '',
  settings jsonb not null default '{}',
  scheduled_at timestamptz not null,
  status public.target_status not null default 'scheduled',
  error text,
  external_id text,
  external_url text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (post_id, account_id),
  foreign key (post_id, user_id) references public.posts (id, user_id) on delete cascade,
  foreign key (account_id, user_id) references public.social_accounts (id, user_id) on delete cascade
);
create index on public.post_targets (user_id, scheduled_at);
create index on public.post_targets (account_id);

create table public.publish_jobs (
  target_id uuid primary key references public.post_targets on delete cascade,
  run_at timestamptz not null,
  step jsonb not null default '{}',
  attempts int not null default 0,
  started_at timestamptz,
  lease_token uuid,
  lease_until timestamptz
);
create index on public.publish_jobs (run_at);

create table public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public."user" on delete cascade,
  action text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.audit_log (user_id, id desc);

create table public.rate_limits (
  key text primary key,
  hits int not null,
  resets_at timestamptz not null
);

-- ---------------------------------------------------------------- access
alter table public.rate_limits     enable row level security;
alter table public.social_accounts enable row level security;
alter table public.account_tokens  enable row level security;
alter table public.videos          enable row level security;
alter table public.posts           enable row level security;
alter table public.post_targets    enable row level security;
alter table public.publish_jobs    enable row level security;
alter table public.audit_log       enable row level security;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'never_down_reader') then
    create role never_down_reader nologin;
  end if;
  execute format('grant never_down_reader to %I', current_user);
end $$;
grant usage on schema public to never_down_reader;
grant select on public.social_accounts, public.videos, public.posts, public.post_targets, public.audit_log
  to never_down_reader;

do $$
declare t text;
begin
  foreach t in array array['social_accounts', 'videos', 'posts', 'post_targets', 'audit_log'] loop
    execute format(
      'create policy own_rows on public.%I for select to never_down_reader
         using (user_id = nullif(current_setting(''app.user_id'', true), '''')::uuid)', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- user actions
create function public.create_post(p_user uuid, p_video uuid, p_title text, p_targets jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_post uuid; v_target uuid; t jsonb; v_platform public.platform;
begin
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

-- reschedule | cancel | retry | mark_published. The status check and row lock stop races with the worker.
create function public.change_target(p_user uuid, p_target uuid, p_action text, p_at timestamptz default null)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v public.post_targets;
begin
  perform pg_advisory_xact_lock(727001);
  select * into v from public.post_targets where id = p_target and user_id = p_user for update;
  if not found then return false; end if;
  if p_action = 'reschedule' and v.status = 'scheduled' and p_at is not null then
    update public.post_targets set scheduled_at = p_at where id = v.id;
    update public.publish_jobs set run_at = p_at where target_id = v.id;
  elsif p_action = 'cancel' and v.status = 'scheduled' then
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
  elsif p_action = 'mark_published' and v.status = 'needs_review' then
    update public.post_targets set status = 'published', error = null, published_at = now() where id = v.id;
  else
    return false;
  end if;
  insert into public.audit_log (user_id, action, detail)
    values (p_user, 'post.' || p_action, jsonb_build_object('target', v.id, 'platform', v.platform, 'at', p_at));
  return true;
end $$;

create function public.disconnect_account(p_user uuid, p_account uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v_platform public.platform;
begin
  perform pg_advisory_xact_lock(727001);
  update public.social_accounts set status = 'disconnected'
    where id = p_account and user_id = p_user returning platform into v_platform;
  if v_platform is null then return false; end if;
  delete from public.account_tokens where account_id = p_account;
  delete from public.publish_jobs j using public.post_targets t
    where t.id = j.target_id and t.account_id = p_account and t.status = 'scheduled';
  update public.post_targets set status = 'cancelled', error = 'Account disconnected'
    where account_id = p_account and status = 'scheduled';
  insert into public.audit_log (user_id, action, detail)
    values (p_user, 'account.disconnected', jsonb_build_object('platform', v_platform));
  return true;
end $$;

-- ---------------------------------------------------------------- worker
-- Hands out due jobs under a time-limited lease, at most one running job per account.
create function public.claim_jobs(p_limit int, p_lease_seconds int)
returns table (target_id uuid, lease_token uuid, step jsonb, attempts int, started_at timestamptz)
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727001);
  return query
  with due as (
    select distinct on (t.account_id) j.target_id as id, j.run_at
    from public.publish_jobs j join public.post_targets t on t.id = j.target_id
    where j.run_at <= now() and (j.lease_until is null or j.lease_until < now())
      and t.status in ('scheduled', 'publishing')
      and not exists (
        select 1 from public.publish_jobs j2 join public.post_targets t2 on t2.id = j2.target_id
        where t2.account_id = t.account_id and j2.lease_until >= now())
    order by t.account_id, j.run_at
  ), picked as (select id from due order by run_at limit p_limit),
  leased as (
    update public.publish_jobs j
      set lease_token = gen_random_uuid(), lease_until = now() + make_interval(secs => p_lease_seconds),
          attempts = j.attempts + 1
      from picked where j.target_id = picked.id
      returning j.target_id, j.lease_token, j.step, j.attempts, j.started_at
  ), marked as (
    update public.post_targets t set status = 'publishing' from picked where t.id = picked.id
  )
  select l.target_id, l.lease_token, l.step, l.attempts, l.started_at from leased l;
end $$;

-- Saves progress mid-run. Returns false if this worker no longer owns the job, and it must then stop.
create function public.save_job(p_target uuid, p_lease uuid, p_step jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update public.publish_jobs set step = p_step, started_at = coalesce(started_at, now())
    where target_id = p_target and lease_token = p_lease and lease_until > now();
  return found;
end $$;

-- Ends a run: 'publishing' means "come back at p_run_at"; anything else is final.
create function public.settle_job(p_target uuid, p_lease uuid, p_status public.target_status, p_step jsonb,
  p_run_at timestamptz, p_progress boolean, p_error text, p_external_id text, p_external_url text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v public.post_targets;
begin
  perform 1 from public.publish_jobs where target_id = p_target and lease_token = p_lease for update;
  if not found then return false; end if;
  if p_status = 'publishing' then
    update public.publish_jobs set step = p_step, run_at = p_run_at, lease_token = null, lease_until = null,
      attempts = case when p_progress then 0 else attempts end, started_at = coalesce(started_at, now())
      where target_id = p_target;
    update public.post_targets set error = p_error where id = p_target;
  else
    delete from public.publish_jobs where target_id = p_target;
    update public.post_targets set status = p_status, error = p_error, external_id = p_external_id,
      external_url = p_external_url, published_at = case when p_status = 'published' then now() end
      where id = p_target returning * into v;
    insert into public.audit_log (user_id, action, detail)
      values (v.user_id, 'publish.' || p_status, jsonb_build_object('target', v.id, 'platform', v.platform, 'error', p_error));
  end if;
  return true;
end $$;

revoke execute on function public.create_post, public.change_target, public.disconnect_account,
  public.claim_jobs, public.save_job, public.settle_job from public;
