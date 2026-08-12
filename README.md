<p align="center">
  <img src="public/Music-Lounge-Favicon.png" alt="Guitar Lounge" width="96" height="96">
</p>

<h1 align="center">Guitar Lounge</h1>

<p align="center">
  A free suite of guitar tools that runs entirely in your browser.
  <br>
  <a href="https://guitar-lounge.com">guitar-lounge.com</a>
</p>

<p align="center">
  <a href="https://github.com/Hettleman/Music-Lounge/actions/workflows/build.yml">
    <img src="https://github.com/Hettleman/Music-Lounge/actions/workflows/build.yml/badge.svg" alt="Build status">
  </a>
</p>

---

I play guitar and got tired of juggling four different apps and tabs to tune, find a scale, keep time, and mess around with effects. So I built one place that does all of it. No installs, no account required to use the tools, and the audio never leaves your machine.

It started as a fretboard toy and grew into something I actually use. The pedalboard in particular turned into a real project on its own: live effects running on the Web Audio API, including a reverb I compiled to WebAssembly.

## What's inside

There are five tools, each on its own tab.

**Fretboard Playground.** Click frets to build chords, see the note and interval names light up, and strum the result. The neck is drawn in CSS, not images, so it stays crisp at any size.

**Scale Practice.** Pick a root and a scale and the whole fretboard maps it out. You can switch between note names and scale degrees, which is the part I use most when I'm learning something new.

**Tuner.** A chromatic tuner with a needle and sharp/flat guides, driven by live pitch detection from the mic. It reads your input in real time and tells you how close you are.

**Metronome.** BPM from 40 to 240 with a swinging pendulum, beat dots, a few time signatures, and tap tempo for when you don't know the number off the top of your head.

**Pedal Board.** Drag pedals (distortion, overdrive, delay, reverb, chorus) into a signal chain and run your mic or an audio file through it. The chain processes left to right like a real board, there's an input meter, and you can save and load setups if you sign in. Signed-in users can also type a song and artist into **AI Tone Lookup** and get back a pedal chain to load onto the board plus a short note on the real rig used on the record.

## How it's built

No framework. It's plain JavaScript with ES modules, bundled by Vite. I wanted to actually understand the audio and DOM work rather than hide it behind React, and for a project this size the vanilla approach kept things fast and small.

The interesting part is the audio:

- The pedalboard runs on the Web Audio API with custom `AudioWorklet` processors, so each effect does its DSP off the main thread.
- The reverb is written in C and compiled to WebAssembly, then loaded into its worklet. That keeps it fast enough to run in real time alongside everything else.
- The tuner uses [pitchy](https://github.com/ianprime0509/pitchy) for pitch detection, and the fretboard and scale playback use [Tone.js](https://tonejs.github.io/) for note synthesis.
- There's an iOS quirk where the hardware mute switch silences web audio. The output tools declare a "playback" audio session to get around it, while the mic tools stay on "auto" so recording still works.

Accounts and saved data run on Supabase (Postgres plus Auth). Sign-in supports email and password or Google, with email confirmation and Cloudflare Turnstile in front of the forms to keep bots out.

### Stack

| Area | Tools |
|------|-------|
| Frontend | Vanilla JS (ES modules), HTML, CSS |
| Build | Vite |
| Audio | Web Audio API, AudioWorklets, WebAssembly, Tone.js, pitchy |
| Backend | Supabase (Postgres, Auth, Row Level Security) |
| Hosting | Cloudflare Pages |
| Bot protection | Cloudflare Turnstile |

## Security and data

This is a side project, but I treated the data layer like it matters, partly because it was a good excuse to learn how to do it properly.

- Every database table has Row Level Security enabled and forced, default deny, with owner-only policies keyed to the logged-in user. A user can only ever read or write their own rows.
- The client never sends a `user_id`. The column defaults to `auth.uid()` in the database, and the insert policy re-checks it, so there's no way to write a row as someone else.
- Account deletion runs through a `SECURITY DEFINER` Postgres function so the app never needs a service-role key in the browser.
- The whole site ships with a strict Content Security Policy and the usual security headers (HSTS, `X-Frame-Options`, `X-Content-Type-Options`, a locked-down `Permissions-Policy`, and same-origin COOP/CORP). You can see them in [`public/_headers`](public/_headers).
- Dynamic content is written with `textContent`, never `innerHTML`, so there's no XSS surface from user input, including the AI-generated tone-lookup notes.
- The AI Tone Lookup runs server-side in a Cloudflare Pages Function ([`functions/api/tone.js`](functions/api/tone.js)) so the Anthropic API key never touches the browser. It verifies the caller's Supabase token, checks a shared cache before spending anything, and enforces a per-user daily cap plus a site-wide daily circuit breaker in Postgres, so the API bill is bounded no matter how many accounts hit it.

The database schema lives in [`supabase/migrations`](supabase/migrations) and is meant to be rebuildable from those files alone. More detail is in [`SECURITY.md`](SECURITY.md).

## Running it locally

You'll need Node 20 or newer.

```bash
git clone <this-repo>
cd "Music Lounge Website"
npm install
npm run dev
```

That serves the site at `http://localhost:5173`. The five tools work out of the box.

The accounts and save features need a Supabase project. Create one, run the SQL files in [`supabase/migrations`](supabase/migrations) in order, and add a `.env` file in the project root:

```
VITE_SUPABASE_URL=your-project-url
VITE_SUPABASE_ANON_KEY=your-anon-key
```

To build for production:

```bash
npm run build
```

The output lands in `dist/`.

### AI Tone Lookup (optional, needs the Pages Function)

The tone lookup lives in a Cloudflare Pages Function, which `npm run dev` (Vite) does not serve. To run it locally you need `wrangler` and two server-only secrets that must never be committed:

```bash
npm install -g wrangler
```

Create a `.dev.vars` file in the project root (already git-ignored) with:

```
ANTHROPIC_API_KEY=your-anthropic-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
```

Then build and serve the site plus the function together:

```bash
npm run build
wrangler pages dev dist
```

In production these two values are set as encrypted secrets in the Cloudflare Pages dashboard (Production and Preview), not in any file. Apply `supabase/migrations/0005_tone_lookup.sql` to the Supabase project before using the feature.

### Tests

```bash
npm test
```

Runs the Vitest suite (input validation, model-output clamping, and the quota / circuit-breaker logic for the tone endpoint).

## Project layout

```
index.html            App shell and all five tool sections
main.js               Navigation, auth flows, and Turnstile wiring
db.js                 Supabase data helpers for the save features
supabase.js           Supabase client setup
music-lounge/         Fretboard, scales, tuner, metronome
pedalboard/           Audio engine, effect worklets, and pedal UI
  audio/worklets/     One AudioWorklet per effect
  audio/wasm/         The compiled reverb
  tone-lookup.js      AI Tone Lookup client (search box + preview)
functions/api/        Cloudflare Pages Functions (server-side tone lookup)
public/               Static files, security headers, robots/security.txt
supabase/migrations/  Database schema and RLS policies
tests/                Vitest suite for the tone-lookup validation and quotas
```

## Deployment

The live site is on Cloudflare Pages and deploys automatically on every push to `main`. Static assets are content-hashed and cached for a year, while the HTML shell is kept fresh so updates show up right away.

## License

MIT. Use it, learn from it, build your own.
