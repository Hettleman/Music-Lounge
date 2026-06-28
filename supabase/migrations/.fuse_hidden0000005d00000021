-- =============================================================================
-- Guitar Lounge — secure schema for the two planned features (see TODO.txt):
--   1. Save pedal boards
--   2. Save custom tunings
--
-- Security model: Supabase exposes Postgres directly to the browser via the anon
-- key, so the ONLY thing standing between a user and everyone else's data is
-- Row Level Security (RLS). Every table below:
--   * has RLS ENABLED and FORCED (owner included),
--   * starts with NO policies (default-deny),
--   * then grants each user access to ONLY their own rows via auth.uid().
--
-- Run this in the Supabase Dashboard → SQL Editor, or via the Supabase CLI
-- (`supabase db push`). Idempotent-ish: safe to re-run; uses IF NOT EXISTS where
-- possible and drops/recreates policies.
-- =============================================================================

-- gen_random_uuid() lives in pgcrypto (preinstalled on Supabase, but be explicit).
create extension if not exists pgcrypto;

-- Shared trigger: keep updated_at honest on every UPDATE.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Per-user row cap. Stops a single authenticated (or scripted) account from
-- filling the free-tier database. Tune the limit as you grow.
create or replace function public.enforce_row_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cnt integer;
  cap integer := 200;  -- max rows per user per table
begin
  execute format('select count(*) from %I.%I where user_id = $1', tg_table_schema, tg_table_name)
    into cnt using new.user_id;
  if cnt >= cap then
    raise exception 'row limit reached (% per user) for %', cap, tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- =========================== saved_pedalboards ===============================
create table if not exists public.saved_pedalboards (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  -- The board layout (ordered pedals + knob values). Keep it small: a board is
  -- a handful of pedals, so cap the serialized size to block payload abuse.
  board       jsonb not null check (pg_column_size(board) <= 64 * 1024),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists saved_pedalboards_user_id_idx
  on public.saved_pedalboards (user_id, updated_at desc);

alter table public.saved_pedalboards enable row level security;
alter table public.saved_pedalboards force row level security;

drop policy if exists "pedalboards: owner can read"   on public.saved_pedalboards;
drop policy if exists "pedalboards: owner can insert" on public.saved_pedalboards;
drop policy if exists "pedalboards: owner can update" on public.saved_pedalboards;
drop policy if exists "pedalboards: owner can delete" on public.saved_pedalboards;

create policy "pedalboards: owner can read"
  on public.saved_pedalboards for select
  using (auth.uid() = user_id);

create policy "pedalboards: owner can insert"
  on public.saved_pedalboards for insert
  with check (auth.uid() = user_id);

create policy "pedalboards: owner can update"
  on public.saved_pedalboards for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "pedalboards: owner can delete"
  on public.saved_pedalboards for delete
  using (auth.uid() = user_id);

drop trigger if exists trg_pedalboards_updated_at on public.saved_pedalboards;
create trigger trg_pedalboards_updated_at
  before update on public.saved_pedalboards
  for each row execute function public.set_updated_at();

drop trigger if exists trg_pedalboards_row_cap on public.saved_pedalboards;
create trigger trg_pedalboards_row_cap
  before insert on public.saved_pedalboards
  for each row execute function public.enforce_row_cap();

-- ============================= saved_tunings =================================
create table if not exists public.saved_tunings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  -- Six strings (or fewer/more for exotic instruments). Store as a JSON array of
  -- note strings; cap length and size defensively.
  notes       jsonb not null check (
                jsonb_typeof(notes) = 'array'
                and jsonb_array_length(notes) between 1 and 12
                and pg_column_size(notes) <= 4 * 1024
              ),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists saved_tunings_user_id_idx
  on public.saved_tunings (user_id, updated_at desc);

alter table public.saved_tunings enable row level security;
alter table public.saved_tunings force row level security;

drop policy if exists "tunings: owner can read"   on public.saved_tunings;
drop policy if exists "tunings: owner can insert" on public.saved_tunings;
drop policy if exists "tunings: owner can update" on public.saved_tunings;
drop policy if exists "tunings: owner can delete" on public.saved_tunings;

create policy "tunings: owner can read"
  on public.saved_tunings for select
  using (auth.uid() = user_id);

create policy "tunings: owner can insert"
  on public.saved_tunings for insert
  with check (auth.uid() = user_id);

create policy "tunings: owner can update"
  on public.saved_tunings for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "tunings: owner can delete"
  on public.saved_tunings for delete
  using (auth.uid() = user_id);

drop trigger if exists trg_tunings_updated_at on public.saved_tunings;
create trigger trg_tunings_updated_at
  before update on public.saved_tunings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_tunings_row_cap on public.saved_tunings;
create trigger trg_tunings_row_cap
  before insert on public.saved_tunings
  for each row execute function public.enforce_row_cap();

-- ============================ privilege hygiene ==============================
-- Belt-and-suspenders: even with RLS, never let the anonymous role touch these.
-- (RLS already blocks it, but revoking table privileges is defense in depth.)
revoke all on public.saved_pedalboards from anon;
revoke all on public.saved_tunings     from anon;

-- authenticated users interact only through the RLS policies above.
grant select, insert, update, delete on public.saved_pedalboards to authenticated;
grant select, insert, update, delete on public.saved_tunings     to authenticated;
