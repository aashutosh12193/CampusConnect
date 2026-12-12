-- CampusConnect role-based access control (RBAC)
-- Safe to run in Supabase SQL Editor after your campus_items table exists.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Student',
  role text not null default 'student' check (role in ('student', 'admin')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
grant select on public.profiles to authenticated;

-- Create a student profile automatically for every new Supabase Auth user.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), 'Student'),
    'student'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute procedure public.handle_new_user_profile();

-- Backfill accounts that were created before this role system was installed.
insert into public.profiles (id, full_name, role)
select id, coalesce(nullif(raw_user_meta_data ->> 'full_name', ''), 'Student'), 'student'
from auth.users
on conflict (id) do nothing;

-- SECURITY DEFINER avoids recursive profile RLS checks when policies ask whether
-- the current user is an administrator. Users cannot promote themselves.
create or replace function public.is_campus_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

grant execute on function public.is_campus_admin() to authenticated;

drop policy if exists "Users can read their own profile" on public.profiles;
drop policy if exists "Admins can read all profiles" on public.profiles;
create policy "Users can read their own profile"
on public.profiles for select to authenticated
using (id = (select auth.uid()));
create policy "Admins can read all profiles"
on public.profiles for select to authenticated
using (public.is_campus_admin());
-- Deliberately no client INSERT/UPDATE/DELETE policies on profiles.

-- Ensure the existing posts table uses row-level security.
alter table public.campus_items enable row level security;

drop policy if exists "Authenticated users can read campus posts" on public.campus_items;
drop policy if exists "Users can create their own campus posts" on public.campus_items;
drop policy if exists "Users can update their own campus posts" on public.campus_items;
drop policy if exists "Users can delete their own campus posts" on public.campus_items;
drop policy if exists "Campus users can read permitted posts" on public.campus_items;
drop policy if exists "Students and admins can create permitted posts" on public.campus_items;
drop policy if exists "Owners and admins can update permitted posts" on public.campus_items;
drop policy if exists "Owners and admins can delete permitted posts" on public.campus_items;

-- Students see all campus posts except other students' private complaints.
create policy "Campus users can read permitted posts"
on public.campus_items for select to authenticated
using (
  kind <> 'complaints'
  or owner_id = (select auth.uid())
  or public.is_campus_admin()
);

-- Students may submit community content; only admins may publish notices/events.
create policy "Students and admins can create permitted posts"
on public.campus_items for insert to authenticated
with check (
  owner_id = (select auth.uid())
  and (
    public.is_campus_admin()
    or kind in ('lost', 'materials', 'complaints')
  )
);

-- Students can edit their own lost/found and study-material posts.
-- Admins can update any post, including complaint status.
create policy "Owners and admins can update permitted posts"
on public.campus_items for update to authenticated
using (
  public.is_campus_admin()
  or (owner_id = (select auth.uid()) and kind in ('lost', 'materials'))
)
with check (
  public.is_campus_admin()
  or (owner_id = (select auth.uid()) and kind in ('lost', 'materials'))
);

-- Students can remove their own community posts/complaints; admins can remove any post.
create policy "Owners and admins can delete permitted posts"
on public.campus_items for delete to authenticated
using (
  public.is_campus_admin()
  or (owner_id = (select auth.uid()) and kind in ('lost', 'materials', 'complaints'))
);

create index if not exists campus_items_kind_idx on public.campus_items(kind);
create index if not exists campus_items_owner_idx on public.campus_items(owner_id);
create index if not exists profiles_role_idx on public.profiles(role);
