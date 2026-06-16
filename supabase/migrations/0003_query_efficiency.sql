-- =============================================================================
-- Guitar Lounge — query-efficiency hardening (no behavior change for users)
--
-- This migration is purely about staying fast as rows / concurrent users grow.
-- It does NOT change the security model: ownership is still enforced by RLS,
-- and the same rows remain visible/writable to the same people as before.
--
-- What it does:
--   1. Rewrites every RLS policy from `auth.uid() = user_id` to
--      `(select auth.uid()) = user_id`. Without the subselect, Postgres
--      re-evaluates auth.uid() (a JWT parse) once PER ROW scanned; wrapping it
--      in a scalar subquery lets the planner evaluate it ONCE per statement and
--      cache it (an initPlan). This is Supabase's #1 documented RLS perf fix.
--   2. Sets user_id DEFAULT auth.uid() on both tables so the client no longer
--      needs to send (or look up) user_id on insert — the DB fills it from the
--      JWT, and the INSERT policy's WITH CHECK still guarantees it matches.
--   3. Replaces count(*) in enforce_row_cap() with an EXISTS/OFFSET probe that
--      stops at the cap-th row instead of counting the whole set.
--
-- Run in Supabase Dashboard → SQL Editor (same as 0001 / 0002). Safe to re-run.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. user_id defaults — let Postgres stamp the owner from the JWT on insert.
--    RLS (WITH CHECK below) still enforces that it matches the caller.
-- ---------------------------------------------------------------------------
alter table public.saved_pedalboards alter column user_id set default auth.uid();
alter table public.saved_tunings     alter column user_id set default auth.uid();

-- ---------------------------------------------------------------------------
-- 2. RLS policies — recreate with (select auth.uid()) so it's evaluated once
--    per query (initPlan) instead of once per row.
-- ---------------------------------------------------------------------------

-- saved_pedalboards
drop policy if exists "pedalboards: owner can read"   on public.saved_pedalboards;
drop policy if exists "pedalboards: owner can insert" on public.saved_pedalboards;
drop policy if exists "pedalboards: owner can update" on public.saved_pedalboards;
drop policy if exists "pedalboards: owner can delete" on public.saved_pedalboards;

create policy "pedalboards: owner can read"
  on public.saved_pedalboards for select
  using ((select auth.uid()) = user_id);

create policy "pedalboards: owner can insert"
  on public.saved_pedalboards for insert
  with check ((select auth.uid()) = user_id);

create policy "pedalboards: owner can update"
  on public.saved_pedalboards for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "pedalboards: owner can delete"
  on public.saved_pedalboards for delete
  using ((select auth.uid()) = user_id);

-- saved_tunings
drop policy if exists "tunings: owner can read"   on public.saved_tunings;
drop policy if exists "tunings: owner can insert" on public.saved_tunings;
drop policy if exists "tunings: owner can update" on public.saved_tunings;
drop policy if exists "tunings: owner can delete" on public.saved_tunings;

create policy "tunings: owner can read"
  on public.saved_tunings for select
  using ((select auth.uid()) = user_id);

create policy "tunings: owner can insert"
  on public.saved_tunings for insert
  with check ((select auth.uid()) = user_id);

create policy "tunings: owner can update"
  on public.saved_tunings for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "tunings: owner can delete"
  on public.saved_tunings for delete
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 3. Cheaper row cap — probe for the cap-th row instead of count(*).
--    EXISTS(... offset cap-1 limit 1) is true iff the user already has >= cap
--    rows (same gate as the old `count(*) >= cap`), but it can stop scanning
--    once it finds that row rather than counting every row each insert.
-- ---------------------------------------------------------------------------
create or replace function public.enforce_row_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cap integer := 200;   -- max rows per user per table
  over boolean;
begin
  execute format(
    'select exists (select 1 from %I.%I where user_id = $1 offset $2 limit 1)',
    tg_table_schema, tg_table_name
  ) into over using new.user_id, cap - 1;

  if over then
    raise exception 'row limit reached (% per user) for %', cap, tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
