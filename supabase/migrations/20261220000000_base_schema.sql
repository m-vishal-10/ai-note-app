-- Base schema of the original AI Notes app (formerly the Prisma `User` / `Note`
-- models), for a fresh Supabase project. Additive and idempotent: safe to run on
-- a project that already has these tables. Run BEFORE 20261221000000_genai_rag.sql.

-- Profile row per auth user (the app's former `User` model).
create table if not exists public.users (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null unique,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.users enable row level security;
drop policy if exists "users_select_own" on public.users;
drop policy if exists "users_insert_own" on public.users;
drop policy if exists "users_update_own" on public.users;
create policy "users_select_own" on public.users for select using (id = (select auth.uid()));
create policy "users_insert_own" on public.users for insert with check (id = (select auth.uid()));
create policy "users_update_own" on public.users for update using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Create the profile automatically on sign-up (works even when email
-- confirmation means the client has no session yet).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users (id, email) values (new.id, coalesce(new.email, new.id::text))
  on conflict (id) do nothing;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Notes (the app's former `Note` model). RLS policies are added by the next migration.
create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  text        text not null default '',
  author_id   uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists notes_author_updated_idx on public.notes (author_id, updated_at desc);
alter table public.notes enable row level security;
