-- =============================================================================
-- Guitar Lounge - self-service account deletion
--
-- Lets a signed-in user permanently delete their OWN account from the app, with
-- no service-role key anywhere in the frontend. Deleting the auth.users row
-- cascades (Supabase's auth schema + our own foreign keys both use ON DELETE
-- CASCADE) so the user's saved_pedalboards and saved_tunings rows go with it.
--
-- Why a SECURITY DEFINER function instead of an Edge Function:
--   * No service-role key needs to exist in the repo, the bundle, or any env we
--     manage - the function runs with its owner's (postgres) rights.
--   * It can ONLY ever delete the caller's own row: it keys the delete on
--     auth.uid() and ignores any client input, so a user can never delete anyone
--     else. anon (no session) is rejected outright.
--
-- Security rules followed (see SECURITY.md §3 / rule 3):
--   * SECURITY DEFINER + `set search_path = ''` (everything is schema-qualified).
--   * EXECUTE revoked from PUBLIC and anon. It IS granted to `authenticated`
--     on purpose - this is the members-only "delete my account" endpoint, and it
--     is safe precisely because it only touches auth.uid()'s own row.
--
-- Run this in the Supabase Dashboard → SQL Editor (same as 0001). Safe to re-run.
-- =============================================================================

create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  -- No valid session → refuse. (anon can't reach this anyway; belt & suspenders.)
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;

  -- Delete ONLY the caller's own auth row. Cascades remove their auth sessions,
  -- identities, refresh tokens, and their saved_pedalboards / saved_tunings.
  delete from auth.users where id = uid;
end;
$$;

-- Lock down execution: nobody by default, never anon; only signed-in users, who
-- can only ever delete themselves (the function enforces auth.uid()).
revoke all     on function public.delete_own_account() from public, anon;
grant  execute on function public.delete_own_account() to authenticated;
