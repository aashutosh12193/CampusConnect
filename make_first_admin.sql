-- Run this separately in Supabase SQL Editor AFTER replacing the email below
-- with the exact email address you used to register your CampusConnect account.
-- This must be run by the Supabase project owner from the SQL Editor.

update public.profiles
set role = 'admin'
where id = (
  select id
  from auth.users
  where lower(email) = lower('gouraish@gmail.com')
);

-- Verify the account was promoted. Expected role: admin.
select u.email, p.role
from auth.users u
join public.profiles p on p.id = u.id
where lower(u.email) = lower('gouraish@gmail.com');
