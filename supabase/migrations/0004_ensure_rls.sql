-- =============================================================================
-- Guitar Lounge - auto-enable RLS on every new public table (safety net)
--
-- This documents, in version control, the event trigger that was originally
-- created directly in the Supabase Dashboard (see SECURITY.md §3). Keeping it
-- here means the database's security posture is fully reproducible from the repo
-- - re-running 0001..0004 on a fresh project rebuilds the same guarantees.
--
-- What it does: after ANY `CREATE TABLE ... ` in the `public` schema, it flips
-- Row Level Security on automatically. Because every table also starts with NO
-- policies (default-deny), a table created without an explicit policy is locked
-- to everyone rather than silently world-readable through the anon key. It's a
-- backstop for human error, NOT a replacement for writing owner-only policies
-- (see Rule 1) - RLS with no policy denies all access until policies are added.
--
-- Security hygiene (Rule 3): SECURITY DEFINER so it can alter tables it doesn't
-- own, `set search_path = ''` so every reference is schema-qualified, and EXECUTE
-- revoked from PUBLIC / anon / authenticated (event-trigger functions are fired
-- by the engine, never called directly by a client).
--
-- Run in Supabase Dashboard → SQL Editor (same as 0001..0003). Safe to re-run.
-- NOTE: event triggers are global; creating one requires the elevated role the
-- SQL Editor / postgres superuser already has.
-- =============================================================================

create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  obj record;
begin
  -- pg_event_trigger_ddl_commands() returns the objects touched by the DDL that
  -- just ran. object_identity is the fully-qualified, correctly-quoted name.
  for obj in
    select * from pg_event_trigger_ddl_commands()
    where command_tag = 'CREATE TABLE'
      and schema_name = 'public'
  loop
    execute format('alter table %s enable row level security', obj.object_identity);
  end loop;
end;
$$;

-- Fired by the engine only; no role should be able to call it directly.
revoke all on function public.rls_auto_enable() from public, anon, authenticated;

drop event trigger if exists ensure_rls;
create event trigger ensure_rls
  on ddl_command_end
  when tag in ('CREATE TABLE')
  execute function public.rls_auto_enable();
