/**
 * pedalboard/tone-lookup.js - AI Tone Lookup UI
 *
 * Talks to the same-origin Pages Function at /api/tone (so the existing CSP
 * connect-src 'self' covers it with no header change [Req 18]) and renders
 * the result as a PREVIEW the user must explicitly load - the board a user
 * is editing is never silently replaced.
 *
 * Security model, client side:
 *   - The signed-in check here is UX only, so an anonymous user gets a
 *     friendly prompt instead of a doomed request; the Function re-verifies
 *     the JWT signature server-side and that is the real gate. [Req 1]
 *   - Every string that came from the server (model-written note, echoed
 *     song/artist) reaches the DOM ONLY via textContent / createElement.
 *     No innerHTML, no template strings turned into markup - a malicious
 *     note can render as text but can never run. [Req 13]
 *   - The returned board is re-filtered against PEDAL_TYPES before preview,
 *     and loadBoard() clamps every knob again on apply - the same hardening
 *     path saved boards go through. [Req 12]
 */
import { supabase } from '../supabase.js';
import { PEDAL_TYPES } from './ui/Pedal.js';

export function initToneLookup(board) {
  const form = document.getElementById('pb-tone-form');
  const songInput = document.getElementById('pb-tone-song');
  const artistInput = document.getElementById('pb-tone-artist');
  const submitBtn = document.getElementById('pb-tone-btn');
  const msg = document.getElementById('pb-tone-msg');
  const preview = document.getElementById('pb-tone-preview');
  const chainEl = document.getElementById('pb-tone-chain');
  const noteEl = document.getElementById('pb-tone-note');
  const applyBtn = document.getElementById('pb-tone-apply');
  const dismissBtn = document.getElementById('pb-tone-dismiss');

  let pendingBoard = null;   // the previewed (already server-validated) chain
  let pendingLabel = '';     // "Song - Artist" for the confirmation messages

  function setMsg(text, isError = false) {
    msg.textContent = text;
    msg.classList.toggle('error', isError);
  }

  function hidePreview() {
    preview.classList.add('hidden');
    pendingBoard = null;
    pendingLabel = '';
  }

  // Drop anything that is not a known pedal type before showing it. The
  // server already validated, but the client re-checks so a compromised or
  // stale cache row still can't push unknown data at loadBoard. [Req 12]
  function sanitizePedals(boardData) {
    const list = Array.isArray(boardData?.pedals) ? boardData.pedals : [];
    return list.filter(
      (p) => p && typeof p === 'object'
        && Object.prototype.hasOwnProperty.call(PEDAL_TYPES, p.type),
    );
  }

  // Build the preview strictly out of createElement + textContent. [Req 13]
  function renderPreview(pedals, note, song, artist) {
    chainEl.textContent = '';

    const title = document.createElement('div');
    title.className = 'pb-tone-chain-title';
    // Echoed user input goes through textContent, never markup. [Req 13]
    title.textContent = pedals.length
      ? `Suggested chain for "${song}" - ${artist}:`
      : `"${song}" - ${artist}: clean tone, no pedals needed.`;
    chainEl.appendChild(title);

    for (const p of pedals) {
      const def = PEDAL_TYPES[p.type];
      const row = document.createElement('div');
      row.className = 'pb-tone-pedal';
      const settings = def.knobs.map((k) => {
        const v = p.params && typeof p.params[k.param] === 'number' ? p.params[k.param] : k.value;
        // Reuse each knob's own formatter so the preview reads exactly like
        // the pedal faces (%, ms, Hz), clamped for display.
        return `${k.label.toLowerCase()} ${k.format(Math.min(k.max, Math.max(k.min, v)))}`;
      }).join(', ');
      row.textContent = `${def.fullName}: ${settings}`;
      chainEl.appendChild(row);
    }

    // The model-written note is untrusted text; textContent keeps it inert. [Req 13]
    // The note is cached and shown to anyone who looks up the same song, so it
    // is labelled as unverified AI output: it can't run (textContent), but a
    // clear label stops a prompt-injected note from reading as site-authored
    // copy. Built with createElement + textContent, never markup.
    noteEl.textContent = '';
    if (note) {
      const label = document.createElement('span');
      label.className = 'pb-tone-note-label';
      label.textContent = 'AI-generated, may be inaccurate: ';
      const body = document.createElement('span');
      body.textContent = note;
      noteEl.append(label, body);
    }
    noteEl.classList.toggle('hidden', !note);
    preview.classList.remove('hidden');
  }

  function remainingText(remaining) {
    if (typeof remaining !== 'number') return '';
    return remaining === 1 ? ' 1 lookup left today.' : ` ${remaining} lookups left today.`;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hidePreview();

    const song = songInput.value.trim();
    const artist = artistInput.value.trim();
    if (!song || !artist) {
      setMsg('Enter both a song and an artist.', true);
      (song ? artistInput : songInput).focus();
      return;
    }

    // UX-only signed-in check (getSession is local, no network); the server
    // verifies the token cryptographically regardless. [Req 1]
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      setMsg('Sign in (top of the page) to use tone lookup.', true);
      return;
    }

    setMsg('Looking up tone…');
    submitBtn.disabled = true;
    try {
      const res = await fetch('/api/tone', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ artist, song }),
      });

      // Friendly state for every contract status - no raw codes, no dead ends.
      if (res.status === 401) {
        setMsg('Your session has expired - please sign in again.', true);
        return;
      }
      if (res.status === 429) {
        setMsg('You have used all of today’s lookups. They reset at midnight UTC.', true);
        return;
      }
      if (res.status === 503) {
        setMsg('Tone lookup is resting for today - try again tomorrow.', true);
        return;
      }
      if (!res.ok) {
        setMsg('Tone lookup hit a snag - please try again in a minute.', true);
        return;
      }

      const data = await res.json();
      if (!data || data.ok !== true) {
        setMsg('Tone lookup hit a snag - please try again in a minute.', true);
        return;
      }

      if (data.unknown === true) {
        // The model's explicit "I don't know this one" - no invented rigs. [Req 15]
        const note = typeof data.note === 'string' && data.note
          ? data.note
          : `Couldn't find a tone for "${song}" by ${artist}. Double-check the spelling?`;
        setMsg(note + remainingText(data.remaining), true);
        return;
      }

      const pedals = sanitizePedals(data.board);
      pendingBoard = { version: 1, pedals };
      pendingLabel = `"${song}" by ${artist}`;
      renderPreview(pedals, typeof data.note === 'string' ? data.note : '', song, artist);
      setMsg((data.cached ? 'Found it (cached).' : 'Found it.') + remainingText(data.remaining));
    } catch {
      setMsg('Tone lookup hit a snag - please try again in a minute.', true);
    } finally {
      submitBtn.disabled = false;
    }
  });

  applyBtn.addEventListener('click', async () => {
    if (!pendingBoard) return;
    // Never silently destroy work in progress: loading clears the current
    // board, so if pedals are on it, ask first (same confirm style as the
    // save/overwrite flow above).
    if (board.pedals.length > 0
        && !window.confirm(`Replace the pedals currently on your board with the chain for ${pendingLabel}?`)) {
      return;
    }
    const label = pendingLabel;
    try {
      // loadBoard is the same hardened path saved boards use: it allow-lists
      // types and clamps every knob value on restore. [Req 12]
      await board.loadBoard(pendingBoard);
      setMsg(`Loaded the chain for ${label}.`);
    } catch {
      setMsg('Could not load that chain onto the board.', true);
    }
    hidePreview();
  });

  dismissBtn.addEventListener('click', () => {
    hidePreview();
    setMsg('');
  });
}
