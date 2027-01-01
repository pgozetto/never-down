-- Auto DM: when someone comments one of the chosen words on Instagram, they get a private message.
create table public.dm_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user" on delete cascade,
  account_id uuid not null,
  words text[] not null check (cardinality(words) between 1 and 20),
  message text not null check (octet_length(message) between 1 and 1000), -- Instagram's limit, in bytes
  reply text check (char_length(reply) between 1 and 300),                -- optional public answer under the comment
  media_id text,                                                          -- null means every post
  media_label text,
  active boolean not null default true,
  since timestamptz not null default now(),                               -- older comments are left alone
  problem text,
  created_at timestamptz not null default now(),
  foreign key (account_id, user_id) references public.social_accounts (id, user_id) on delete cascade
);
create index on public.dm_rules (user_id);
create index on public.dm_rules (account_id);

create table public.dm_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public."user" on delete cascade,
  rule_id uuid not null references public.dm_rules on delete cascade,
  comment_id text not null,
  person text not null,
  username text,
  commented_at timestamptz not null,
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'sent', 'failed')),
  error text,
  attempts int not null default 0,
  next_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, comment_id)
);
create index on public.dm_messages (rule_id, person, created_at);
create index on public.dm_messages (next_at) where status in ('waiting', 'sending');

alter table public.dm_rules    enable row level security;
alter table public.dm_messages enable row level security;
grant select on public.dm_rules, public.dm_messages to never_down_reader;
create policy own_rows on public.dm_rules for select to never_down_reader
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
create policy own_rows on public.dm_messages for select to never_down_reader
  using (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
