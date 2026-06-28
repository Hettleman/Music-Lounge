# Guitar Lounge, Security Measures (source of truth)

This file records every security measure in place for this site and the rules any
future work must follow. **Keep it updated whenever a security-relevant change is made.**
A condensed copy of this should also live in the project's chat instructions so every
new chat is aware of it.

Domain: guitar-lounge.com · Supabase project ref: `fuohbetoxjdlzgfznmyw` · Repo: Hettleman/Music-Lounge (private)

> **Verification pass 2026-06-28.** The headers, GitHub, and Supabase items below were
> physically re-checked in the browser on this date (see the "Verification log" section
> at the end for exactly what was confirmed). The Cloudflare dashboard toggles could not
> be reloaded in that pass, so those remain as last verified on 2026-06-15.

---

## 1. Hosting and network (Cloudflare Pages)

- **Security headers** are defined in `public/_headers` and are live. securityheaders.com scores the live site **A+** (re-confirmed 2026-06-28), and the live response headers match `public/_headers` exactly, so the deploy is in sync with the repo.
  - HSTS `max-age=63072000; includeSubDomains; preload`
  - `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`
  - `X-Permitted-Cross-Domain-Policies: none`, `X-DNS-Prefetch-Control: off`, `Origin-Agent-Cluster: ?1`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`
  - Strict `Permissions-Policy`: every unused browser feature is disabled; only `microphone=(self)`, `autoplay=(self)`, `fullscreen=(self)` are allowed.
  - **CSP**: `default-src 'self'`; scoped script/style/font/img/media/connect; `frame-ancestors 'none'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `upgrade-insecure-requests`.
- **CSP specifics** (the exact live policy, verified 2026-06-28):
  - `script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com https://static.cloudflareinsights.com`. The `'wasm-unsafe-eval'` keyword is required so the pedalboard's **WebAssembly reverb** can instantiate its module; it permits WASM compilation only and does **not** allow JavaScript `eval()`. No `esm.sh` (libraries are bundled, see section 5).
  - `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`. `'unsafe-inline'` here is for **styles only** (not scripts): the tools set many inline `element.style` values at runtime (fretboard fitting, meters, knobs, the home guitar), which CSP treats as inline styles. Scripts remain locked down with no `'unsafe-inline'` and no `'unsafe-eval'`.
  - `connect-src` pins Supabase to the exact host `https://fuohbetoxjdlzgfznmyw.supabase.co` and `wss://fuohbetoxjdlzgfznmyw.supabase.co` (not a wildcard), plus `https://nbrosowsky.github.io` (instrument samples), `https://challenges.cloudflare.com` (Turnstile), and `https://cloudflareinsights.com` (Web Analytics reporting).
  - `img-src 'self' data:`; `font-src 'self' https://fonts.gstatic.com`; `media-src 'self' blob: https://nbrosowsky.github.io`; `worker-src 'self' blob:`; `frame-src` and `child-src` are `https://challenges.cloudflare.com` (Turnstile only); `manifest-src 'self'`.
  - **Cloudflare Web Analytics** is allowed via `script-src https://static.cloudflareinsights.com` (the beacon) and `connect-src https://cloudflareinsights.com` (where it reports). Added 2026-06-16.
- **Known scanner warning (cosmetic):** securityheaders.com flags `publickey-credentials-create` in the Permissions-Policy as an "invalid directive". It is in fact a valid WebAuthn directive that the scanner does not recognize, and we set it to `()` deliberately to disable that capability. **Leave it in place**; removing it would loosen the lockdown, not fix anything.
- **Web Analytics** (added 2026-06-16): Cloudflare Web Analytics via the beacon `<script>` in `index.html`. It is **cookieless and privacy-first**: no cookies, no `localStorage`, no cross-site tracking, no personal data, so it needs no cookie banner and does not change the data we collect. The `data-cf-beacon` token is a **public site identifier, not a secret** (it ships in client HTML by design), so committing it is fine.
- **HTTPS enforced**: SSL/TLS encryption mode = **Full (Strict)**, **Always Use HTTPS** = On, HSTS with `preload` (last verified in the Cloudflare dashboard 2026-06-15; HSTS confirmed live 2026-06-28).
- **DNSSEC enabled and validating**: DS record added at Namecheap (registrar) pointing at Cloudflare DNS. Key Tag 2371, Algorithm 13 (ECDSA P-256/SHA-256), Digest Type 2 (SHA-256). Verified live at the .com registry with full chain of trust validating (`AD:true`) as of 2026-06-15.
- **Environment variables** (Cloudflare Pages, Production): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY`. The anon key is safe to expose; security comes from RLS.

> Cloudflare dashboard hardening (done 2026-06-15, not re-checked 2026-06-28 because the dashboard did not load in that pass): **Bot Fight Mode ON** (with JS Detections), **Browser Integrity Check ON**. WAF: the **Free Managed Ruleset is active automatically** on the Free plan (shows as "Web app exploits: All running"); the full configurable Cloudflare Managed Ruleset plus OWASP Core Ruleset require **Pro**. A **Leaked Credential Check** rule is Active (blocks requests where a leaked password is detected), a partial edge-level stand-in for Supabase's Pro-gated leaked-password protection.

> **Known/accepted: CSP vs. Bot Fight Mode JS Detections** (noted 2026-06-16). Bot Fight Mode's "JS Detections" injects an inline `<script>` (the `__CF$cv$params` / `/cdn-cgi/challenge-platform/scripts/jsd/main.js` loader). Our strict CSP has no `script-src 'unsafe-inline'` and no Cloudflare nonce, so the browser **blocks that inline script**: it shows in DevTools, Issues as "CSP blocks inline execution of scripts" (plus related "eval" blocks). This is **expected and accepted, not a regression**: the script is cosmetic-only noise here, nothing user-facing breaks, Turnstile (the real bot gate on auth) is unaffected, and Bot Fight Mode's other heuristics still run. On the **Free plan JS Detections is not separately toggleable** (it is bundled into Bot Fight Mode; the dashboard shows "JS Detections: On" as a read-only status), so the only lever is the Bot Fight Mode master toggle. **Decision: leave Bot Fight Mode ON and accept the CSP error** rather than weaken the CSP with `'unsafe-inline'` / `'unsafe-eval'` for scripts or drop bot protection. Do **not** add those script CSP keywords to "fix" the console. Caveat: because the JS check is blocked for all visitors, Cloudflare collects no JS signal (the feature is effectively inert); if real users ever hit unexpected challenge friction, turn Bot Fight Mode off. The remaining `challenges.cloudflare.com` Issues entries (deprecated APIs, Quirks Mode, "form field needs id or name") are inside Turnstile's own third-party iframe and are not ours to fix; our own inputs all carry a `name` and the page has a proper `<!DOCTYPE html>`.

## 2. Authentication (Supabase)

- Methods: email/password, Google OAuth, with **Cloudflare Turnstile CAPTCHA** on auth endpoints (primary defense against automated abuse). Verified 2026-06-28: Email and Google providers enabled, all others disabled.
- **Redirect allow-list locked**: Site URL = `https://guitar-lounge.com`; Redirect URLs = `https://guitar-lounge.com` plus `http://localhost:5173/` (local dev only, remove when development stops).
- **Email confirmation required** before first sign-in.
- **Self-service account management** (added 2026-06-15): password reset via Supabase recovery email (Resend SMTP) with **Turnstile on the reset-request form**; password change and display-name change via `supabase.auth.updateUser` from the in-app Account page. The reset link redirects to the already-allow-listed site origin, so **no new redirect targets**. The reset-request response is deliberately neutral ("if that email has an account...") so it never reveals whether an address is registered.
- **Reauthentication on password change**: the Account page sends `current_password` to `updateUser`, so the existing password is verified server-side before a change, and a hijacked or borrowed session cannot silently take the account over. **"Require current password when updating" is ON** in Supabase, Auth, Sign In/Providers, Email (verified 2026-06-28), so this is enforced server-side, not just client-side. (The forgot-password *reset* flow is exempt: it runs in a recovery session and intentionally does not ask for the old password.) Account deletion is double-confirmed (typed `DELETE`) but remains session-scoped, acceptable since the data is non-sensitive (pedalboards/tunings).
- **Password policy**: min length 8, complexity required (lowercase plus uppercase plus digits plus symbols). Verified 2026-06-28.
- Anonymous sign-ins OFF; manual account linking OFF.
- **Custom SMTP via Resend** (`smtp.resend.com`), sender `no-reply@guitar-lounge.com`; Resend domain `guitar-lounge.com` is DNS-verified.
- Rate limits at Supabase defaults (reasonable; Turnstile is the real gate).
- **Leaked-password protection (HaveIBeenPwned): OFF** (verified still off 2026-06-28), requires Supabase Pro plan. Enable on upgrade.
- **Secure password change / reauthentication (recently-logged-in window): OFF** (verified 2026-06-28). This is the optional higher-friction control; see Open items.

## 3. Database (Supabase Postgres)

- **Row Level Security is the only real access control.** The "Members Only" UI gate is cosmetic CSS only.
- Migration `supabase/migrations/0001_saved_features.sql` defines the `saved_pedalboards` and `saved_tunings` tables with **RLS enabled and forced**, owner-only policies keyed on `auth.uid()`, per-user row caps (200), and payload-size limits. `anon` is revoked; only `authenticated` is granted.
- **Save pedalboards and save custom tunings are wired into the UI** (2026-06-15) via `db.js`. Every read/write goes through the anon key plus RLS, scoped to `auth.uid()`. Client-side validation is defense-in-depth on top of the DB constraints: pedalboards restore only known `PEDAL_TYPES` and clamp each knob to its `[min,max]`; tunings accept only notes from a fixed note allow-list. **All saved names/notes are rendered with `textContent` only, never `innerHTML`** (no stored-XSS surface). The save/load controls sit inside the cosmetic members-only gate, but RLS, not the gate, is what protects the data.
- **Self-service account deletion** (migration `0002_account_deletion.sql`, added 2026-06-15): a `SECURITY DEFINER` function `public.delete_own_account()` with `search_path = ''` that deletes **only `auth.uid()`'s own row** (cascading to the user's auth sessions/identities and their `saved_pedalboards` / `saved_tunings`). EXECUTE is revoked from `PUBLIC` / `anon` and **granted to `authenticated` by design**: this is the members-only "delete my account" endpoint, and it is safe precisely because it can only ever touch the caller's own row. **No service-role key is used anywhere client-side** (this is why a DB function was chosen over an Edge Function). Client calls it via `supabase.rpc('delete_own_account')` in `db.js`, then signs out.
- Helper functions `set_updated_at()` and `enforce_row_cap()` have `search_path` pinned to `''`. (`enforce_row_cap()` was changed in `0003` to probe for the cap-th row via `EXISTS(... OFFSET cap-1)` instead of `count(*)`, same gate, cheaper.)
- An event trigger **`ensure_rls`** (function `public.rls_auto_enable()`) auto-enables RLS on any new table created in `public`. It is SECURITY DEFINER with a pinned search_path and **EXECUTE revoked from PUBLIC / anon / authenticated**. Documented in repo as `0004_ensure_rls.sql`.
- **Query-efficiency hardening** (migration `0003_query_efficiency.sql`, *purely performance, no change to the security model*): all 8 RLS policies rewritten from `auth.uid() = user_id` to **`(select auth.uid()) = user_id`** so Postgres evaluates the JWT lookup once per query (initPlan) instead of once per row; `user_id` given a **`DEFAULT auth.uid()`** on both tables so the client no longer sends it (the INSERT policy's `WITH CHECK` still forces it to match); and the row-cap probe made cheaper (above). **Applied (verified 2026-06-28):** the Supabase Performance Advisor reports 0 warnings, i.e. no `auth_rls_initplan` finding, which is what it would flag if the un-optimized policies were still live.
- `db.js` (data-access helper) uses the anon key plus RLS and validates/clamps inputs. It no longer stamps `user_id` (the DB default does, RLS re-verifies) and uses `getSession()` (local, no Auth-server round-trip) only for a friendly pre-flight "signed in?" check. List queries select only light columns and are bounded with `.limit(200)`; the heavy pedalboard `board` JSON is fetched on demand (`getPedalboard`), and inserts/updates return the affected row so the UI updates its cache without a re-list round-trip.
- **Supabase Security Advisor (verified 2026-06-28): 0 errors, 2 warnings.**
  1. **Leaked Password Protection Disabled** (Auth): Pro-gated, see section 2 and Open items.
  2. **"Signed-In Users Can Execute SECURITY DEFINER Function"** flagging `public.delete_own_account()`. This is an **accepted false positive for our design**: the advisor flags *any* SECURITY DEFINER function callable by `authenticated`, but this one is the deliberate members-only "delete my account" endpoint. It ignores all client input and keys the delete on `auth.uid()`, so a signed-in user can only ever delete their own account, never anyone else's. Do **not** "fix" this by revoking EXECUTE from `authenticated` (that would break self-service deletion) or by switching it to SECURITY INVOKER (it must run with definer rights to delete the `auth.users` row). See section 2 / the `0002` migration for the full rationale.

## 4. Google OAuth (Google Cloud Console)

- OAuth client `guitar-lounge-web` is locked down:
  - Authorized JavaScript origins: `https://guitar-lounge.com` only.
  - Authorized redirect URIs: the Supabase callback only (`https://fuohbetoxjdlzgfznmyw.supabase.co/auth/v1/callback`).

## 5. Repo and supply chain (GitHub)

- Repo is **private** (verified 2026-06-28). `.env` is git-ignored and was never committed. Only the Supabase **anon** key is ever exposed client-side; the **service-role key must never appear in frontend code or the repo**.
- **Tone.js and pitchy are bundled from npm** (no runtime `esm.sh` imports), which removes the main supply-chain risk and lets the CSP stay tight.
- **Dependabot** enabled (verified 2026-06-28): dependency graph, alerts, malware alerts, security updates, and grouped security updates are all ON. Version updates are off (security updates only), which is the intended setup. Dependabot security-update PRs are visible in the Actions history.
- **GitHub account 2FA enabled.**
- **CI build check** (added 2026-06-28): `.github/workflows/build.yml` runs `npm run build` on every pull request into `main` and every push to `main`. A green check (or red X) shows on each PR, and a "Build passing" badge is wired into `README.md`. Verified: the workflow ran on PR #26 and passed in about 20 seconds. Note: a GitHub status badge on a **private** repo only renders for viewers who are logged in with access; it becomes a public signal once the repo is made public. When branch protection becomes available (see Open items), add this **Build** check as a required status check.
- Enforced branch protection is **NOT active** (verified 2026-06-28: "Classic branch protections have not been configured"; not available on a private free repo). Mitigation: work on branches and merge to `main` via PR by habit. `main` auto-deploys to Cloudflare.
- Known Vite/esbuild advisories are **dev-server only** (production audit = 0); not chasing breaking upgrades for them.
- **Deep re-audit 2026-06-15: clean.** Full git-history secret scan = 0 hits; `.env` never tracked; no XSS sinks (every `innerHTML` use is a static string or empty-clear, never user/DB data); no inline scripts or inline event handlers (the strict CSP would block them anyway). Also removed stale committed macOS duplicate files (`SECURITY-ACTIONS 2.md`, `db 2.js`, `public/.well-known/security 2.txt`, `public/robots 2.txt`, `supabase/README 2.md`), two of which were being served publicly.

## 6. App architecture notes

- All tools (fretboard, scale practice, tuner, metronome, pedalboard) run 100% client-side; microphone/audio never leaves the browser.
- The "Members Only" gate is cosmetic. **Never place sensitive data behind it**; real protection only ever comes from Supabase RLS.
- **Pedalboard record/playback (added 2026-06-17; playback reworked 2026-06-27):** records the *wet* (post-effects) master output via a `MediaStreamAudioDestinationNode` tapped off `masterGain`, captured with `MediaRecorder` into a single in-RAM `Blob`. Playback plays that Blob through an **`HTMLAudioElement` backed by a short-lived object URL** (`URL.createObjectURL`), **bypassing the pedal chain** (never re-processed); the URL is **revoked the instant playback ends/stops/clears**. Privacy posture is unchanged: the take is **never persisted**, no DB write, no file/download, no `localStorage`, no network. The object URL is **same-origin, tab-scoped, and not network-fetchable by anyone else**: it is only an in-memory handle to the Blob already in this tab's RAM, not a copy on disk or the network, so the take still never leaves this tab and only the recording session can hear it. It is wiped on sign-out (`onAuthStateChange`), on `pagehide`, and when a new take starts; recording is duration-capped (`MAX_RECORD_SECONDS`) to bound memory.
  - **Why the change / CSP note:** the earlier approach decoded via `decodeAudioData` and played through the `AudioContext` `destination`. That is **silent on iOS**: once a page has used `getUserMedia`, iOS routes Web Audio output to the quiet earpiece, so a buffer played through `ctx.destination` produces no audible sound (works on desktop, not on iPhone Safari/Chrome). A media element uses the normal (loud) media route and is immune to this. The only CSP change required was **`media-src 'self' blob:`** in `public/_headers` (added 2026-06-27), a minimal relaxation: `blob:` is same-origin/tab-scoped (the project already allows `worker-src blob:`), and it only lets the page play blobs **it created itself**, not load any external media. No new data is collected and nothing is stored, so **no legal/privacy-page change is needed**.
  - Do **not** "upgrade" this to save recordings to Supabase without revisiting this section: audio is heavier and more sensitive than the current pedalboard/tuning JSON, and would need its own RLS-backed storage design.
- **Recording requires the mic (updated 2026-06-17):** clicking REC auto-enables the mic (`enableMic()` / `getUserMedia`, allowed because the click is a user gesture); if permission is denied the take aborts. There is no longer any way to capture without a live mic.
- **File upload removed (2026-06-17):** the pedalboard's FILE input and the page-wide drag-and-drop audio handler were deleted (along with `AudioEngine.loadFile()` and the `fileSource`/`fileBuffer` state). The only input is now the mic. This is a small **attack-surface reduction**: the app no longer runs `decodeAudioData` on arbitrary user-dropped files. The mic is the single audio entry point, and audio still never leaves the browser.
- **Input monitoring toggle (added 2026-06-17):** a "Monitor" switch controls a `monitorGain` placed between `masterGain` and `destination` (default OFF). It only changes whether the user hears the live input through their own speakers; it is **not security- or privacy-relevant**: the record tap is taken off `masterGain` *before* `monitorGain`, so monitoring state never changes what is (or is not) captured, and nothing about it touches the network, storage, or CSP.
- **Home landing page plus "keep my place" on sign-in (added 2026-06-27):** the SPA opens on a `home` landing page (`#home-app`) that lists the five tools as clickable cards; the "Guitar Lounge" wordmark and the 404 page's button both return here. Tab switching is unchanged except that `home` is just another `app-container` with no matching nav tab. To stop a **Google OAuth** sign-in (a full-page redirect back to the origin) from resetting every tool, `state-store.js` snapshots the active tab plus each tool's unsaved UI choices into **`sessionStorage`** right before the redirect and restores them on return. Security posture is unchanged: the snapshot lives **only in `sessionStorage`** (this tab/session, auto-cleared on tab close), holds **no personal data** (just UI choices: selected scale, knob values, clicked notes, etc.), is **never sent to the server/DB/third parties**, and is read back exactly once. Restores are validated per tool (fretboard accepts only notes from its fixed chromatic allow-list; `PedalBoard.loadBoard` skips unknown pedal types and clamps every knob; the scale/tuner dropdowns only accept values they already offer). **No CSP, auth, RLS, or network change.** The email/password login is modal (no reload) so it already keeps state without a snapshot. The privacy policy's "Cookies and local storage" section was updated to mention this transient, session-only storage.
- **Home page right-side guitar plus dev 404 fix (2026-06-28; not security-relevant, logged for completeness):** the home page's right-side art now reuses the Scale Practice `.whole-guitar` markup (wrapped in `.ml-app` so its existing styles apply) and hides on narrow screens; the home page also gained an olive page-title banner. A dev-only Vite plugin in `vite.config.js` serves `public/404.html` for genuinely unmatched routes while letting real files (including `/`) resolve normally. These touch only markup, CSS, and the local dev server; no header, CSP, auth, or data change.

---

## Rules for future development (follow these when making changes)

1. **New database tables** must have RLS (the `ensure_rls` trigger enables it automatically, but verify) and explicit owner-only policies keyed on `auth.uid()`. Revoke from `anon`; grant only `authenticated`. Add them as a new numbered migration in `supabase/migrations/`.
2. **Never commit secrets.** Only the Supabase anon key may appear client-side. The service-role key, SMTP/Resend keys, and Turnstile secret must stay in dashboards/server env, never in the repo.
3. **New SECURITY DEFINER functions** must `set search_path = ''` (or a fixed schema) and `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated`.
4. **New external scripts, fonts, images, or API hosts** must be added explicitly to the CSP in `public/_headers`. Prefer bundling from npm over loading from a CDN at runtime.
5. **New auth redirect targets** must be added to the Supabase redirect allow-list (Auth, URL Configuration) and the Google OAuth client if relevant. Keep both lists tight.
6. **Keep Turnstile keys in sync**: site key in Cloudflare env (`VITE_TURNSTILE_SITE_KEY`), secret in Supabase Attack Protection. They must be enabled together or auth breaks.
7. **Do not put sensitive data behind the cosmetic "Members Only" gate.** Gate real data with RLS.
8. **`main` auto-deploys.** Test the build (`npm run build`) before merging to `main`. The CI Build check now runs this on every PR.
9. **Update this file** whenever any security measure changes.
10. **No em dashes (or en dashes) in any file.** Use plain hyphens, commas, colons, or parentheses instead. This matters most in anything visible on the website or on GitHub (page text, README, code comments, commit messages). When editing or generating files, do not introduce them.

> **SEO / social meta (added 2026-06-17, image completed since):** `index.html` carries a `<meta name="description">` plus Open Graph (`og:*`) and Twitter Card tags so shared links render a proper preview card. **No CSP change was required**: `og:image` / `twitter:image` are same-origin and are fetched server-side by link crawlers (LinkedIn, iMessage, etc.), not by the browser, so `img-src 'self'` is unaffected. `og:image` points at `https://guitar-lounge.com/og-image.png`, and that banner file is present at `public/og-image.png` (the favicon placeholder is no longer used for the card).

> **`ensure_rls` event trigger in repo (added 2026-06-17):** the auto-enable-RLS event trigger (previously dashboard-only) is reproduced as migration `0004_ensure_rls.sql`, so the database security posture is fully rebuildable from the repo. It is a backstop, not a substitute for explicit owner-only policies (Rule 1).

## Verification log (2026-06-28)

Physically checked in the browser on this date:

- **securityheaders.com**: live grade **A+**; the live CSP and all headers match `public/_headers` byte for byte. One cosmetic scanner warning about `publickey-credentials-create` (see section 1).
- **GitHub, Actions**: the **Build** workflow exists and passed on PR #26 (~20s); Dependabot security-update runs present in history.
- **GitHub, Settings, Advanced Security**: dependency graph, Dependabot alerts, malware alerts, security updates, and grouped security updates are ON; version updates off.
- **GitHub, Settings, Branches**: no classic branch protection configured.
- **Supabase, Security Advisor**: 0 errors, 2 warnings (leaked-password Pro-gated; `delete_own_account` SECURITY DEFINER advisory, accepted by design).
- **Supabase, Performance Advisor**: 0 warnings, which confirms migration `0003` (the `(select auth.uid())` rewrite) is applied.
- **Supabase, Auth, Sign In/Providers, Email**: email provider enabled; "Require current password when updating" ON; "Secure password change" (reauth window) OFF; "Prevent use of leaked passwords" OFF (Pro); min length 8 with lowercase/uppercase/digits/symbols required; secure email change ON. Google provider enabled, all others disabled.
- **Not re-checked this pass**: the Cloudflare dashboard (Bot Fight Mode, Browser Integrity Check, WAF, SSL mode, DNSSEC toggle) did not load; those remain as last verified 2026-06-15. The header layer they sit behind was confirmed live.

## Open / plan-gated items to revisit

- (Optional, higher friction) Enable **"Secure password change" / reauthentication** (email-OTP nonce, the "recently logged in" window) to protect sessions older than 24h; would need the `reauthenticate()` plus `nonce` flow wired into the Account page. Currently OFF.
- Enable **leaked-password protection** when upgrading Supabase to Pro (Auth, Sign In/Providers, Email, "Prevent use of leaked passwords"). More valuable now that signup, reset, and change can all set passwords. Currently OFF (Pro-gated).
- Enable **enforced branch protection** if the repo ever goes public or onto a paid plan, and mark the **Build** CI check as a required status check at that time.
- Enable the **full Cloudflare WAF Managed Ruleset** (Cloudflare Managed plus OWASP Core) on upgrade to **Pro**. Free only includes the auto-deployed Free Managed Ruleset. (Bot Fight Mode, Browser Integrity Check, the Free Managed Ruleset, SSL/TLS Full (Strict), and Always Use HTTPS are all done/active as of 2026-06-15.)
- **Remove `http://localhost:5173/`** from the Supabase redirect URLs once local development ends.
- Consider making the repo **public** so the README, CI badge, and code are visible to anyone reviewing the project; confirm the git-history secret scan is still clean first (it was on 2026-06-15).

### Done since last revision (kept for history)

- **Apply migration `0003_query_efficiency.sql`**: done (confirmed via Performance Advisor 0 warnings, 2026-06-28).
- **Turn ON "Require current password when changing password"**: done (confirmed ON in the Email provider settings, 2026-06-28).
- **Replace the `og:image` favicon placeholder with a real banner**: done (`public/og-image.png` present and referenced).
