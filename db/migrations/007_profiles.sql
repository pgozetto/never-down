-- A profile groups the accounts of one person or brand, such as its Instagram, TikTok and YouTube.
alter table public.social_accounts add column profile text check (char_length(profile) between 1 and 40);
