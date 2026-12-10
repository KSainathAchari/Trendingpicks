-- Trending Picks — Owner Account Bootstrap Template
-- DO NOT run until after:
--   1. You have executed migrations 001–005 (or supabase/setup_complete.sql) in your Supabase SQL Editor.
--   2. You have registered your website owner account in Supabase Auth.
--
-- Replace YOUR_OWNER_EMAIL@example.com below with your exact owner email address, then run once.
-- Only one permanent 'owner' can exist (enforced by database index and trigger).

insert into public.admin_users (user_id, role)
select id, 'owner'
from auth.users
where lower(email) = lower('YOUR_OWNER_EMAIL@example.com')
on conflict (user_id) do update
  set role = 'owner';
