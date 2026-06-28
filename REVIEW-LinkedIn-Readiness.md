# Guitar Lounge - LinkedIn-Readiness Review

_Reviewed 2026-06-17 against the live site (guitar-lounge.com), the repo, and the Cloudflare/Supabase/GitHub setup as documented and verified live._

## Verdict

**Post it.** It clears both bars you set. It looks and behaves like a real product, not a tutorial clone, and the engineering + infrastructure choices are the kind of thing that makes a hiring manager or senior engineer stop scrolling. Do one thing first (a social-preview image), and skim the small polish list below.

The unusual strength here is the combination: most portfolio projects are *either* visually nice *or* technically serious. This is both, plus a security/infra story that's well above what people normally bother with on free tiers.

---

## a) Is it good-looking and good-functioning? - Yes

The design is distinctive and cohesive: a hand-built CSS acoustic guitar (body, headstock, frets, sound hole), an olive/cream palette, and three deliberately chosen display fonts. It reads as *intentional* - nothing looks like a default template.

All five tools work and feel finished:

- **Fretboard Playground** - click frets, see the chord/notes, strum.
- **Scale Practice** - pick a root + scale, the fretboard lights up; note-name vs. interval labels.
- **Tuner** - a real needle-style chromatic tuner with sharp/flat guides and a headstock peg graphic, driven by live pitch detection (`pitchy`).
- **Metronome** - swinging pendulum, BPM slider (40-240), beat dots, time signatures (2/4-6/8), and tap-tempo.
- **Pedal Board** - the standout. Drag DIST/DRIVE/DELAY/VERB/CHORUS into a left→right signal chain over a live mic or audio file, with an input-level meter and save/load.

The pedalboard is genuinely advanced: real-time audio DSP in the browser via Web Audio **AudioWorklets**, including a **WebAssembly reverb**. That's a real systems-level feat, not a UI trick.

## b) Did the professional steps hold up (while staying free)? - Yes, and this is your differentiator

I verified the security headers **live** (not just in the repo): HSTS, a strict Content-Security-Policy (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, scoped script/style/font/img/connect sources), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, a tight `Permissions-Policy`, and `COOP`/`CORP: same-origin`. That is a real A+ posture.

Highlights that stand up to scrutiny:

- **RLS-first data model.** Supabase tables have Row Level Security *enabled and forced*, default-deny, owner-only policies keyed on `auth.uid()`, per-user row caps, and payload-size `CHECK` constraints. `anon` is revoked; only `authenticated` is granted.
- **Real Postgres craft.** Migration `0003` rewrites policies to `(select auth.uid())` - the documented Supabase initPlan optimization that evaluates the JWT once per query instead of once per row. Account deletion is a `SECURITY DEFINER` function with `search_path = ''` and `EXECUTE` revoked from `PUBLIC`/`anon`, so no service-role key ever touches the client. This is professional-grade.
- **Auth done carefully.** Email/password + Google OAuth + Cloudflare Turnstile, email confirmation, self-service reset/change with current-password reauthentication, and a deliberately neutral "if that email has an account…" response so the form can't be used to enumerate users.
- **No XSS surface.** Every dynamic value is written with `textContent`; the only `innerHTML` uses are static strings. No `eval`, no inline handlers (the CSP would block them anyway).
- **Supply chain + repo hygiene.** Private repo, `.env` never tracked (verified), no secret patterns in tracked files (verified), Tone.js/pitchy bundled from npm rather than a runtime CDN, Dependabot on, 2FA on, plus an RFC 9116 `security.txt` and a sensible `robots.txt`.

All of this is on free tiers - which is exactly the story you want to tell.

---

## Your headline: it works on phones

The mobile work is real and unusually careful, not just a media query:

- A full responsive system - breakpoints at 768/640/560/480/430/380px plus `@media (pointer: coarse)` for touch devices, and ~16 touch/orientation handlers.
- The fretboard *fitting* logic actually **measures** the layout at two scales, solves for the scale that drops the neck's bottom just above the corner buttons, and anchors it to the left edge - computed per device rather than hard-coded.
- An **iOS-specific audio fix**: it declares a "playback" audio session so output tools (fretboard, metronome) aren't silenced by the hardware mute switch, while leaving mic tools (tuner, pedalboard) on "auto" so recording still works.
- A horizontal-scroll "more tabs →" cue for the nav on narrow screens.

One caveat on *my* end: the browser tool I used wouldn't shrink below its minimum window width, so I verified the phone behavior through the code and CSS rather than a live mobile screenshot. Do a final spot-check on a real phone (you've almost certainly already done this) before posting.

---

## Honest gaps - worth a look before/after posting

1. **Social-preview tags were missing (now added).** This was the single biggest miss for a LinkedIn share: with no Open Graph tags, a pasted link renders a bland card. I added `description` + Open Graph + Twitter Card tags. **To finish it:** drop a 1200×630 banner image at `public/og-image.png` (a clean screenshot of the pedalboard or the fretboard works great) and point `og:image`/`twitter:image` at `https://guitar-lounge.com/og-image.png`. Right now they point at the favicon as a working placeholder, which shows only a small thumbnail.
2. **Finish the open Supabase to-dos.** Per your own SECURITY.md: apply `0003` (and now `0004`), and turn ON "Require current password when changing password" - the app already *sends* `current_password`, but a security-minded reviewer might test that it's actually enforced server-side.
3. **One DB object wasn't in the repo (now fixed).** The `ensure_rls` auto-enable trigger lived only in the dashboard. I added it as `0004_ensure_rls.sql` so the database is fully rebuildable from the repo.
4. **Optional polish that signals seniority:** a tiny GitHub Action that runs `npm run build` on PRs (a green check is a cheap, visible signal), and branch protection if/when the repo goes public or paid (already noted as plan-gated).

None of these block posting except, ideally, #1's banner image.

---

## What I changed today

- `index.html` - added meta description, Open Graph, Twitter Card, `theme-color`, `apple-touch-icon`, and canonical tags. No CSP change needed (crawlers fetch `og:image` server-side).
- `supabase/migrations/0004_ensure_rls.sql` - reconstructed the dashboard `ensure_rls` event trigger so the DB is reproducible from the repo.
- `SECURITY.md` - recorded both changes per your Rule 9.

(All additive and low-risk. `main` auto-deploys, so the OG tags go live on your next merge to `main`.)

---

## Suggested angle for the post

Lead with the product, then the craft. Something like: *"I built a free suite of in-browser guitar tools - fretboard, tuner, metronome, and a drag-and-drop effects pedalboard that runs real-time audio DSP (Web Audio + WebAssembly) entirely in the browser. Then I treated it like production: Postgres row-level security, an A+ CSP/security-header setup, bot protection, DNSSEC, and dependency scanning - all on free tiers."* Attach the screenshot, link the live site, and link the repo if you're comfortable making it public. The "looks like a product *and* engineered like one" contrast is what will land.
