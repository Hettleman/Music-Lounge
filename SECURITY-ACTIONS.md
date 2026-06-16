# Guitar Lounge — Security Action Checklist

Generated during a deep security pass on 2026-06-15. The code changes are already
done (see the bottom of this file). The items below are things **you** need to do
in the Supabase, Cloudflare, Google, and GitHub dashboards — they can't be done
from the repo.

Priorities: 🔴 do first · 🟠 important · 🟢 nice-to-have / scale.

---

## Supabase (Auth + Database)

- [ ] 🔴 **Lock the redirect allow-list.** Auth → URL Configuration. Set **Site URL**
  to your real production URL and add **only** your production domain (and Cloudflare
  preview domain if you use previews) to the **Redirect URLs** list. The app calls
  `redirectTo: window.location.origin`, so if an attacker can get Supabase to honor
  an arbitrary origin they can steal login tokens. Allow-listing closes that.
- [ ] 🔴 **Run the database migration** `supabase/migrations/0001_saved_features.sql`
  (SQL Editor → paste → Run). This creates the future tables **with Row Level
  Security forced on**. Do this before writing any save/load feature.
- [ ] 🔴 **Enable Leaked Password Protection.** Auth → Policies/Passwords → turn on
  the HaveIBeenPwned check, and set **minimum password length = 8+** (the UI already
  asks for 8; this enforces it server-side) with some complexity required.
- [ ] 🟠 **Require email confirmation.** Auth → Providers → Email → enable
  "Confirm email." Stops signups with addresses the user doesn't control and reduces
  account-enumeration signal.
- [ ] 🟠 **Turn on CAPTCHA protection.** Auth → Attack Protection → enable Turnstile
  and paste your Turnstile **secret** key (the matching **site** key goes in
  Cloudflare env vars, never in the repo). The frontend already sends the token when
  `VITE_TURNSTILE_SITE_KEY` is set — these must be enabled together or auth breaks.
- [ ] 🟠 **Review rate limits.** Auth → Rate Limits. Tighten sign-in / sign-up /
  OTP / email-send limits to sane values for your traffic.
- [ ] 🟢 **Custom SMTP** (Auth → Emails) before any real traffic — the built-in
  email sender has tight limits and is meant for testing only. Matters for a surge.
- [ ] 🟢 **Confirm RLS** after running the migration (query is in `supabase/README.md`).
- [ ] 🟢 Enable database **backups / Point-in-Time Recovery** if/when you upgrade tiers.

## Google OAuth (Google Cloud Console)

- [ ] 🟠 In your OAuth client, set **Authorized redirect URIs** to only your Supabase
  callback (`https://<project-ref>.supabase.co/auth/v1/callback`) and Authorized
  JavaScript origins to your real domain(s). Remove anything else.
- [ ] 🟢 Keep the OAuth consent screen minimal (only the `email`/`profile` scopes).

## Cloudflare (Pages + zone)

- [ ] 🔴 **Set environment variables** for the Production environment (Pages → your
  project → Settings → Variables and Secrets): `VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`. Add them to the Preview
  environment too if you use preview deploys. (The anon key is safe to expose;
  security comes from RLS.)
- [ ] 🔴 **SSL/TLS mode = Full (Strict)** and **Always Use HTTPS = On** (SSL/TLS →
  Edge Certificates). Required for the HSTS header the site now sends.
- [ ] 🟠 **Verify the security headers are live** after deploy: run your URL through
  https://securityheaders.com — you should score A/A+. (`public/_headers` is the source.)
- [ ] 🟠 **Bot Fight Mode = On** and **Browser Integrity Check = On** (free tier).
- [x] 🟠 Enable **DNSSEC** for the domain (DNS → Settings). ✅ Done — DS record (key tag 2371, alg 13, digest type 2) published to the .com registry and the full chain is validating (`AD:true`). Verified 2026-06-15.
- [ ] 🟢 Turn on the free **WAF Managed Ruleset** / Security Level = Medium+.
- [ ] 🟢 After you've confirmed HTTPS works everywhere for a while, submit the domain
  at https://hstspreload.org (the header already declares `preload`). Note: hard to
  undo, so only do this once you're sure all subdomains are HTTPS.

## GitHub (the repo)

- [ ] 🔴 Enable **2FA** on your GitHub account (and on Supabase + Cloudflare logins).
- [ ] 🟠 Repo → Settings → enable **Secret scanning**, **Push protection**, and
  **Dependabot alerts + security updates** (free for public repos).
- [ ] 🟠 Add **branch protection** on `main` (require PR / status checks) so a bad
  push can't go straight to production.
- [ ] 🟢 Confirm the repo has no secrets committed — verified clean during this pass;
  `.env` is correctly git-ignored and was never committed.

## Optional extra-tight tweaks (🟢)

- [ ] In `public/_headers`, replace `https://*.supabase.co` / `wss://*.supabase.co`
  in the CSP `connect-src` with your **exact** project subdomain
  (`https://<your-ref>.supabase.co` and `wss://<your-ref>.supabase.co`). The
  wildcard works but the exact host is tighter and prevents a misconfig from
  talking to a different Supabase project.
- [ ] Note on Supabase grants: projects created **before May 30, 2026** auto-grant
  new `public` tables to `anon`/`authenticated`; newer ones don't. The migration in
  this repo **explicitly revokes from `anon` and grants only `authenticated`**, so
  it's correct either way — but keep using explicit grants for any future tables.

---

## What was already changed in the code (this pass)

- Hardened `public/_headers`: added `X-Permitted-Cross-Domain-Policies`,
  `X-DNS-Prefetch-Control`, `Origin-Agent-Cluster`, a much stricter
  `Permissions-Policy` (every unused browser feature disabled), CSP additions
  (`child-src`, `manifest-src`, `connect-src` for Turnstile), and long-lived
  immutable caching for hashed build assets (helps under load).
- Added `public/robots.txt`.
- Added `public/.well-known/security.txt` (RFC 9116 disclosure contact) — update the
  email/host to your real domain.
- Added `supabase/migrations/0001_saved_features.sql` — secure, RLS-forced schema
  for the planned save features, with per-user row caps and payload-size limits.
- Added `supabase/README.md` and `db.js` (secure client helper for the future
  features; not yet wired into the UI, so it doesn't affect the current build).

## Notable findings (no code change needed, but know this)

- **The "Members Only" gate is cosmetic.** It's a CSS `.locked` overlay; the tools
  themselves run entirely client-side with no protected data, so a determined user
  can view them via dev tools. That's fine **as long as nothing sensitive sits
  behind it.** Real protection only ever comes from Supabase RLS — which is why the
  migration above forces it for the upcoming save features.
- **Third-party runtime scripts (esm.sh) are the biggest residual risk.** Tone.js
  and pitchy load from `https://esm.sh` at runtime. If esm.sh were compromised, that
  code would run in a logged-in user's page. Bundling them from npm (see TODO notes)
  removes this entirely and lets you drop `esm.sh` from the CSP. Not done now because
  it needs `npm install` + a rebuild on your machine.
- The Vite version (5.4.21) is current and its known CVEs only affect the **dev
  server**, never your deployed static build. Keep it updated anyway.

## Note

I was unable to edit `TODO.txt` — the environment blocked writes to that one file
(permission denied). Your two feature plans there are addressed by the migration and
`db.js`; the security follow-ups are the "TODO notes" listed above.
