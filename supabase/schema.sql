-- Run once in the Supabase SQL editor.
-- Also enable Authentication -> Providers -> Anonymous Sign-Ins.

create table if not exists public.guest_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  device_id uuid not null,
  usage_date date not null default current_date,
  scans integer not null default 0 check (scans >= 0),
  ad_unlocks integer not null default 0 check (ad_unlocks >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.guest_sessions enable row level security;

drop policy if exists "guests read own session" on public.guest_sessions;
create policy "guests read own session"
  on public.guest_sessions for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "guests insert own session" on public.guest_sessions;
create policy "guests insert own session"
  on public.guest_sessions for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "guests update own session" on public.guest_sessions;
create policy "guests update own session"
  on public.guest_sessions for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
