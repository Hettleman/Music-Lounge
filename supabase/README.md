# Supabase setup for Guitar Lounge

This folder holds the database schema and security policies for the site.

## Apply the migration

**Option A — Dashboard (easiest):**
1. Open your project at https://supabase.com/dashboard
2. Go to **SQL Editor → New query**
3. Paste the contents of `migrations/0001_saved_features.sql`
4. Click **Run**

**Option B — Supabase CLI:**
```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

## What it creates

- `saved_pedalboards` and `saved_tunings` tables for the planned "save" features.
- **Row Level Security enabled and forced** on both, with owner-only read/write
  policies keyed on `auth.uid()`. A user can never see or touch another user's rows.
- Per-user row caps (200) and payload-size limits to protect the free tier from abuse.
- `updated_at` auto-touch triggers.

## Verify RLS is on (do this after running)

In **Dashboard → Authentication → Policies** (or **Table Editor**), confirm both
tables show **RLS enabled** with four policies each. Then, in the SQL Editor:

```sql
-- Should return rowsecurity = true for both tables.
select relname, relrowsecurity, relforcerowsecurity
from pg_class
where relname in ('saved_pedalboards','saved_tunings');
```

The front-end helper that uses these tables is in `../db.js` (not yet wired into the UI).
