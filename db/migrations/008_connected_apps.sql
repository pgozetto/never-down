-- Lets the user's own Claude work with Never Down. Codes and tokens are kept only as hashes, so a copy of the database opens nothing.
create table public.app_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user" on delete cascade,
  name text not null,
  client_id text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
create index on public.app_connections (user_id);

create table public.app_codes (
  hash text primary key,
  user_id uuid not null references public."user" on delete cascade,
  name text not null,
  client_id text not null,
  redirect_uri text not null,
  challenge text not null,
  expires_at timestamptz not null
);

create table public.app_tokens (
  hash text primary key,
  connection_id uuid not null references public.app_connections on delete cascade,
  kind text not null check (kind in ('access', 'refresh')),
  expires_at timestamptz not null,
  used_at timestamptz -- a refresh token works once; using it again later means it was stolen
);
create index on public.app_tokens (connection_id);

alter table public.app_connections enable row level security;
alter table public.app_codes       enable row level security;
alter table public.app_tokens      enable row level security;
grant select on public.app_connections to never_down_reader;
create policy own_rows on public.app_connections for select to never_down_reader
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
