# Guitar Lounge - Security Action Checklist

Living record of the dashboard / account hardening actions. The code-level
measures and the full source-of-truth live in **`SECURITY.md`** (which the
project instructions mirror).

**Last updated: 2026-06-15.**
Priorities: 🔴 do first · 🟠 important · 🟢 nice-to-have / scale.
Status: `[x]` done · `[ ]` open. Items marked **[plan-gated]** need a paid tier
and are intentionally left for later.

---

## Supabase (Auth + Database)

- [x] 🔴 **Redirect allow-list locked.** Site URL = `https://guitar-lounge.com`; Redirect URLs = `https://guitar-lounge.com` + `http://localhost:5173/` (dev only).
- [x] 🔴 **Migration `0001_saved_features.sql` run** - `saved_pedalboards` + `saved_tunings` with RLS **enabled + forced**, owner-only policies, row caps, size caps, anon revoked. RLS verified `true`/`true`. (2026-06-15)
- [x] 🔴 **Migration `0002_account_deletion.sql` run** - `delete_own_account()` SECURITY DEFINER, `search_path=''`, deletes only `auth.uid()`'s own row (cascades), EXECUTE granted only to `authenticated`. (2026-06-15)
- [x] 🟠 **Email confirmation required** before first sign-in.
- [x] 🟠 **Password policy** - min length 8 + complexity (lower/upper/digit/symbol).
- [x] 🟠 **Turnstile CAPTCHA** on auth endpoints (secret in Supabase, site key in Cloudflare env).
- [x] 🟠 **Require current password when updating** enabled (Auth → Email provider); app sends `current_password`. (2026-06-15)
- [x] 🟠 **Rate limits reviewed** - Supabase defaults; Turnstile is the real gate.
- [x] 🟢 **Custom SMTP via Resend** (`no-reply@guitar-lounge.com`; domain DNS-verified).
- [x] 🟢 **RLS confirmed** forced on both tables.
- [x] 🟢 **Anonymous sign-ins OFF**, manual account linking OFF.
- [ ] 🟢 **Leaked Password Protection (HaveIBeenPwned)** - OFF. **[plan-gated: Supabase Pro]**
- [ ] 🟢 **Database backups / PITR** - **[plan-gated: paid tier]**

## Google OAuth (Google Cloud Console)

- [x] 🟠 **OAuth client locked** - Authorized JS origins = `https://guitar-lounge.com` only; redirect URI = the Supabase callback only.
- [x] 🟢 **Minimal consent scopes** (`email`/`profile`).

## Cloudflare (Pages + zone)

- [x] 🔴 **Production env vars set** - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`.
- [x] 🔴 **SSL/TLS = Full (Strict)** and **Always Use HTTPS = On**. (2026-06-15)
- [x] 🟠 **Security headers live** - A+ on securityheaders.com; CSP/HSTS confirmed after deploys. (`public/_headers` is the source.)
- [x] 🟠 **Bot Fight Mode = On** (with JS Detections). (2026-06-15)
- [x] 🟠 **Browser Integrity Check = On.** (2026-06-15)
- [x] 🟠 **DNSSEC enabled** - DS record (key tag 2371, alg 13, digest type 2) published; chain validating.
- [x] 🟢 **Free WAF Managed Ruleset active** automatically; a **Leaked Credential Check** rule is Active at the edge. (2026-06-15)
- [ ] 🟢 **Full Cloudflare WAF Managed Ruleset** (Cloudflare Managed + OWASP Core) - **[plan-gated: Cloudflare Pro]**
- [ ] 🟢 **Submit to hstspreload.org** once every subdomain is confirmed HTTPS (header already declares `preload`; hard to undo).

## GitHub (the repo)

- [x] 🔴 **2FA enabled** on the GitHub account.
- [x] 🟠 **Dependabot** alerts + security updates (grouped + malware) enabled.
- [x] 🟢 **No secrets committed** - verified by full-history scan (multiple passes); `.env` git-ignored and never committed.
- [x] 🟢 **Removed stale committed duplicate files** - `…  2` copies incl. publicly-served `security 2.txt` / `robots 2.txt` and stale `db 2.js`. (2026-06-15)
- [ ] 🟠 **Enforced branch protection on `main`** - not available on a private free repo. Mitigation: work on branches + merge via PR by habit. **[plan-gated]**
- [ ] 🟠 **Secret scanning / Push protection** - limited on private free repos (GitHub Advanced Security). **[plan-gated]**

## Tighten-ups

- [x] 🟢 **CSP `connect-src` pinned to the exact Supabase host** (no `*.supabase.co` wildcard).
- [x] 🟢 **Tone.js + pitchy bundled from npm** (no runtime `esm.sh`) - main supply-chain risk removed; `esm.sh` dropped from the CSP.
- [ ] 🟢 **Remove `http://localhost:5173/`** from the Supabase redirect URLs once local development ends.

---

## Features shipped this session (2026-06-15)

- **Saved pedalboards** - save / load (restores the full chain incl. each pedal's knob settings + bypass) / rename / confirm-overwrite / delete. Per-user via RLS (`db.js`).
- **Saved custom tunings** - editor (6 per-string note pickers + label) / load / rename / confirm-overwrite / delete. Per-user via RLS.
- **Account page** (click your name in the nav) - change display name; change password (**requires current password**); delete account (typed `DELETE` → `delete_own_account` RPC → cascade).
- **Password reset** - forgot-password email (Resend) with Turnstile on the request; recovery → set-new-password; neutral "if that email has an account…" response (no user enumeration). Recovery is exempt from the current-password requirement, so resets still work.
- **Cross-account isolation tested** in production - a second account sees none of the first's saved data.
- **Hardening baked into the features** - all saved names/notes rendered via `textContent` only (no stored-XSS); board restore accepts only known `PEDAL_TYPES` and clamps every knob to range; tunings limited to a fixed note allow-list; no service-role key client-side.
- **UI fix** - account/modal made scrollable so the header is no longer cut off on short screens.

## Deep re-audit (2026-06-15) - clean

- No secrets in the repo or full git history; `.env` never tracked.
- No XSS sinks - every `innerHTML` use is a static string or an empty-clear, never user/DB data.
- No inline scripts or inline event handlers (the strict CSP would block them).
- RLS forced on both tables; `delete_own_account` scoped to `auth.uid()`'s own row; no service-role key client-side.
- Removed committed macOS duplicate files (see GitHub section).

## Known & accepted (no action)

- The **"Members Only" gate is cosmetic** CSS - real protection is Supabase RLS. Never put sensitive data behind the gate alone.
- **Vite/esbuild Dependabot advisories are dev-server only** - not in the production bundle; production audit = 0.
- **Account deletion is session-scoped** (typed `DELETE` confirmation, no password re-prompt) - proportionate given the data is non-sensitive (pedalboards/tunings).
