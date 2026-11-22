-- =============================================================================
-- Playwright Pulse — Supabase Schema (Email + Password Auth & Monitor Storage)
-- Paste and run this entire script in the Supabase SQL Editor.
-- =============================================================================

-- 1. Profiles table (mirrors auth.users; access is invite/approval only)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  role text not null default 'member' check (role in ('admin', 'member', 'viewer')),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.profiles alter column approved set default false;

drop policy if exists "Authenticated users can read profiles" on public.profiles;
drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

-- Trigger to auto-create a profile row whenever a user signs up via Email + Password
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, role, approved)
  values (
    new.id,
    coalesce(new.email, ''),
    'member',
    false
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for accounts that existed before this trigger was installed.
insert into public.profiles (id, email, role, approved)
select id, coalesce(email, ''), 'member', false from auth.users
on conflict (id) do nothing;

-- After your owner account exists, approve it once in the SQL Editor:
-- update public.profiles set approved = true, role = 'admin' where email = 'you@example.com';

-- =============================================================================
-- 2. Latest Dashboard Snapshot (read by Playwright Pulse UI on load)
-- =============================================================================
create table if not exists public.monitor_snapshots (
  id text primary key default 'latest',
  batch_id text not null,
  schema_version integer not null default 1,
  generated_at timestamptz not null default now(),
  index_payload jsonb not null,
  pages_payload jsonb not null,
  history_payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.monitor_snapshots enable row level security;

drop policy if exists "Authenticated users can read monitor snapshots" on public.monitor_snapshots;
create policy "Authenticated users can read monitor snapshots"
  on public.monitor_snapshots
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.approved = true
    )
  );

-- =============================================================================
-- 3. Historical Monitor Batches (append-only archive of every CI upload)
-- =============================================================================
create table if not exists public.monitor_batches (
  batch_id text primary key,
  schema_version integer not null default 1,
  generated_at timestamptz not null default now(),
  index_payload jsonb not null,
  pages_payload jsonb not null,
  history_payload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.monitor_batches enable row level security;

drop policy if exists "Authenticated users can read monitor batches" on public.monitor_batches;
create policy "Authenticated users can read monitor batches"
  on public.monitor_batches
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.approved = true
    )
  );

-- =============================================================================
-- 4. Shared Audit Jobs Queue (tracks runs triggered across all users)
-- =============================================================================
create table if not exists public.audit_jobs (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'failed')),
  page_id text not null default 'all',
  browser text not null default 'chromium',
  runs integer not null default 5,
  triggered_by_email text,
  github_run_id text,
  error_message text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

alter table public.audit_jobs enable row level security;

drop policy if exists "Authenticated users can read audit jobs" on public.audit_jobs;
create policy "Authenticated users can read audit jobs"
  on public.audit_jobs
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.approved = true
    )
  );

drop policy if exists "Authenticated users can insert audit jobs" on public.audit_jobs;
create policy "Authenticated users can insert audit jobs"
  on public.audit_jobs
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.approved = true
    )
  );

-- =============================================================================
-- 5. Storage Bucket for LCP Viewport Screenshots (monitor-assets)
-- =============================================================================
insert into storage.buckets (id, name, public)
values ('monitor-assets', 'monitor-assets', false)
on conflict (id) do update set public = false;

drop policy if exists "Public or authenticated read access for monitor-assets" on storage.objects;
drop policy if exists "Approved users can read monitor-assets" on storage.objects;
create policy "Approved users can read monitor-assets"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'monitor-assets'
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.approved = true
    )
  );
