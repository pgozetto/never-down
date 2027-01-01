-- Draft mode: the video is sent to the user's TikTok inbox, and they finish the post in the TikTok app.
alter table public.social_accounts
  drop constraint social_accounts_mode_check,
  add constraint social_accounts_mode_check check (mode in ('auto', 'draft', 'reminder'));
