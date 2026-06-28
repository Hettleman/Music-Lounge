// main.js - nav switching + app initialization

import { supabase } from './supabase.js';
import { deleteOwnAccount } from './db.js';
import { saveSnapshot, takeSnapshot, restoreTools } from './state-store.js';

import './nav.css';
import './music-lounge/styles.css';
import './pedalboard/styles.css';

// Initialize MusicLounge
import './music-lounge/script.js';
import './music-lounge/capo.js';

// Initialize Scale Practice
import './music-lounge/scale.js';

// Initialize Tuner
import './music-lounge/tuner.js';

// Initialize PedalBoard
import './pedalboard/main.js';

// Initialize Metronome
import './music-lounge/metronome.css';
import './music-lounge/metronome.js';

// ===== Instruction modals =====
function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

document.getElementById('ml-help-btn').addEventListener('click', () => openModal('ml-modal'));
document.getElementById('pb-help-btn').addEventListener('click', () => openModal('pb-modal'));
document.getElementById('sp-help-btn').addEventListener('click', () => openModal('sp-modal'));
document.getElementById('tuner-help-btn').addEventListener('click', () => openModal('tuner-modal'));
document.getElementById('metro-help-btn').addEventListener('click', () => openModal('metro-modal'));

document.querySelectorAll('.site-modal-close').forEach(btn => {
  btn.addEventListener('click', () => closeModal(btn.dataset.modal));
});

// Click the dark backdrop to dismiss
document.querySelectorAll('.site-modal').forEach(modal => {
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(modal.id); });
});

// ===== Privacy policy =====
// Persistent bottom-left button (visible on every tab) opens the policy.
document.getElementById('privacy-btn').addEventListener('click', () => openModal('privacy-modal'));
// "Privacy Policy" link inside the sign-up form.
document.getElementById('to-privacy').addEventListener('click', () => openModal('privacy-modal'));

// Close any open modal with the Escape key.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('.site-modal:not(.hidden)').forEach(m => closeModal(m.id));
});

// ===== Auth (login / signup) via Supabase =====
const navLoginBtn = document.getElementById('nav-login-btn');
const navSignupBtn = document.getElementById('nav-signup-btn');
const navAccountBtn = document.getElementById('nav-account-btn');
const navLogoutBtn = document.getElementById('nav-logout-btn');

navLoginBtn.addEventListener('click', () => openModal('login-modal'));
navSignupBtn.addEventListener('click', () => openModal('signup-modal'));

// Switch between the two forms
document.getElementById('to-signup').addEventListener('click', () => {
  closeModal('login-modal');
  openModal('signup-modal');
});
document.getElementById('to-login').addEventListener('click', () => {
  closeModal('signup-modal');
  openModal('login-modal');
});

// ===== Cloudflare Turnstile (bot / CAPTCHA protection) =====
// Active only when VITE_TURNSTILE_SITE_KEY is set, so the forms keep working in
// local dev and before the key is configured. When it IS set, Supabase must also
// have CAPTCHA protection enabled (Auth → Attack Protection) using the matching
// secret key, or every auth request will be rejected.
const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY;
const captchaEnabled = !!TURNSTILE_SITE_KEY;
const captcha = {
  login: { widgetId: null, token: null },
  signup: { widgetId: null, token: null },
  forgot: { widgetId: null, token: null },
};

// The Turnstile script (loaded in index.html) calls this once it's ready.
window.onloadTurnstileCallback = () => {
  if (!captchaEnabled || !window.turnstile) return;
  for (const form of ['login', 'signup', 'forgot']) {
    captcha[form].widgetId = window.turnstile.render(`#${form}-captcha`, {
      sitekey: TURNSTILE_SITE_KEY,
      callback: (token) => { captcha[form].token = token; },
      'expired-callback': () => { captcha[form].token = null; },
      'error-callback': () => { captcha[form].token = null; },
    });
  }
};

// Turnstile tokens are single-use - reset the widget after every submit attempt.
function resetCaptcha(form) {
  captcha[form].token = null;
  if (captchaEnabled && window.turnstile && captcha[form].widgetId !== null) {
    window.turnstile.reset(captcha[form].widgetId);
  }
}

// --- Log in ---
const loginForm = document.getElementById('login-form');
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('login-msg');
  msg.classList.remove('error');
  if (!loginForm.checkValidity()) {
    msg.textContent = 'Please enter your email and password.';
    msg.classList.add('error');
    return;
  }
  if (captchaEnabled && !captcha.login.token) {
    msg.textContent = 'Please complete the “I’m human” check below.';
    msg.classList.add('error');
    return;
  }
  const { email, password } = loginForm.elements;
  const loginSubmit = loginForm.querySelector('[type="submit"]');
  msg.textContent = 'Signing in…';
  loginSubmit.disabled = true;
  const { error } = await supabase.auth.signInWithPassword({
    email: email.value,
    password: password.value,
    options: captchaEnabled ? { captchaToken: captcha.login.token } : undefined,
  });
  resetCaptcha('login');
  loginSubmit.disabled = false;
  if (error) {
    msg.textContent = error.message;
    msg.classList.add('error');
    return;
  }
  // onAuthStateChange handles the UI; just tidy up the form.
  msg.textContent = '';
  loginForm.reset();
  closeModal('login-modal');
});

// --- Sign up ---
const signupForm = document.getElementById('signup-form');
signupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('signup-msg');
  msg.classList.remove('error');
  const { name, email, password, confirm } = signupForm.elements;
  if (!signupForm.checkValidity()) {
    msg.textContent = 'Please fill in every field.';
    msg.classList.add('error');
    return;
  }
  if (password.value !== confirm.value) {
    msg.textContent = 'Passwords don’t match.';
    msg.classList.add('error');
    return;
  }
  if (captchaEnabled && !captcha.signup.token) {
    msg.textContent = 'Please complete the “I’m human” check below.';
    msg.classList.add('error');
    return;
  }
  const signupSubmit = signupForm.querySelector('[type="submit"]');
  msg.textContent = 'Creating your account…';
  signupSubmit.disabled = true;
  const { data, error } = await supabase.auth.signUp({
    email: email.value,
    password: password.value,
    options: {
      data: { name: name.value },
      // Where Supabase sends the user after they confirm via the email link.
      emailRedirectTo: window.location.origin,
      // Only included when Turnstile is configured (see captchaEnabled above).
      ...(captchaEnabled ? { captchaToken: captcha.signup.token } : {}),
    },
  });
  resetCaptcha('signup');
  signupSubmit.disabled = false;
  if (error) {
    msg.textContent = error.message;
    msg.classList.add('error');
    return;
  }
  signupForm.reset();
  if (data.session) {
    // Email confirmation disabled - they're signed in already.
    msg.textContent = '';
    closeModal('signup-modal');
  } else {
    // Confirmation required: route them to the Log In screen with a heads-up, so
    // after they confirm via the email link they're already where they need to be.
    msg.textContent = '';
    closeModal('signup-modal');
    const loginMsg = document.getElementById('login-msg');
    loginMsg.classList.remove('error');
    loginMsg.textContent = 'Almost there! Check your email to confirm your account, then log in.';
    openModal('login-modal');
  }
});

// --- Continue with Google (OAuth) ---
// OAuth is a full-page redirect, so it bypasses the email/password CAPTCHA.
// Supabase sends the user to Google, then back to our origin with a session.
async function signInWithGoogle(btn) {
  // Google OAuth is a full-page redirect that reloads the site on return, which
  // would reset every tool. Snapshot the current tab + unsaved work first so we
  // can put the user right back where they were (see state-store.js).
  saveSnapshot(currentApp);
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });
  if (error) {
    const msg = btn.closest('form')?.querySelector('.auth-msg');
    if (msg) { msg.textContent = error.message; msg.classList.add('error'); }
  }
}
document.getElementById('login-google')
  ?.addEventListener('click', (e) => signInWithGoogle(e.currentTarget));
document.getElementById('signup-google')
  ?.addEventListener('click', (e) => signInWithGoogle(e.currentTarget));

// --- Forgot password (request a reset link) ---
document.getElementById('to-forgot').addEventListener('click', () => {
  closeModal('login-modal');
  openModal('forgot-modal');
});
document.getElementById('forgot-to-login').addEventListener('click', () => {
  closeModal('forgot-modal');
  openModal('login-modal');
});

const forgotForm = document.getElementById('forgot-form');
forgotForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('forgot-msg');
  msg.classList.remove('error');
  if (!forgotForm.checkValidity()) {
    msg.textContent = 'Please enter your email.';
    msg.classList.add('error');
    return;
  }
  if (captchaEnabled && !captcha.forgot.token) {
    msg.textContent = 'Please complete the “I’m human” check below.';
    msg.classList.add('error');
    return;
  }
  const email = forgotForm.elements.email.value;
  const submit = forgotForm.querySelector('[type="submit"]');
  submit.disabled = true;
  msg.textContent = 'Sending…';
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin,
    ...(captchaEnabled ? { captchaToken: captcha.forgot.token } : {}),
  });
  resetCaptcha('forgot');
  submit.disabled = false;
  // Only surface actionable errors (captcha / rate limit). Otherwise show a
  // neutral message so we never reveal whether an email has an account.
  if (error && /captcha|rate|too many/i.test(error.message)) {
    msg.textContent = error.message;
    msg.classList.add('error');
    return;
  }
  forgotForm.reset();
  msg.textContent = 'If that email has an account, a reset link is on its way. Check your inbox.';
});

// --- Set a new password (after clicking the email link; PASSWORD_RECOVERY) ---
const newpasswordForm = document.getElementById('newpassword-form');
newpasswordForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('newpassword-msg');
  msg.classList.remove('error');
  const { password, confirm } = newpasswordForm.elements;
  if (!newpasswordForm.checkValidity()) {
    msg.textContent = 'Please enter a new password (at least 8 characters).';
    msg.classList.add('error');
    return;
  }
  if (password.value !== confirm.value) {
    msg.textContent = 'Passwords don’t match.';
    msg.classList.add('error');
    return;
  }
  const submit = newpasswordForm.querySelector('[type="submit"]');
  submit.disabled = true;
  msg.textContent = 'Updating…';
  const { error } = await supabase.auth.updateUser({ password: password.value });
  submit.disabled = false;
  if (error) {
    msg.textContent = error.message;
    msg.classList.add('error');
    return;
  }
  newpasswordForm.reset();
  msg.textContent = '';
  closeModal('newpassword-modal');
});

// --- Account page (change name / password, delete account) ---
navAccountBtn.addEventListener('click', async () => {
  const { data } = await supabase.auth.getUser();
  const user = data?.user;
  if (!user) return;
  document.getElementById('account-email').textContent = user.email || '';
  document.getElementById('account-name').value = user.user_metadata?.name || '';
  ['account-name-msg', 'account-password-msg', 'account-delete-msg'].forEach((id) => {
    const el = document.getElementById(id);
    el.textContent = '';
    el.classList.remove('error');
  });
  document.getElementById('account-password-form').reset();
  openModal('account-modal');
});

const accountNameForm = document.getElementById('account-name-form');
accountNameForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('account-name-msg');
  msg.classList.remove('error');
  const name = accountNameForm.elements.name.value.trim();
  if (!name) { msg.textContent = 'Enter a name.'; msg.classList.add('error'); return; }
  const submit = accountNameForm.querySelector('[type="submit"]');
  submit.disabled = true;
  msg.textContent = 'Saving…';
  const { error } = await supabase.auth.updateUser({ data: { name } });
  submit.disabled = false;
  if (error) { msg.textContent = error.message; msg.classList.add('error'); return; }
  msg.textContent = 'Saved.';
  const { data } = await supabase.auth.getSession();
  renderAuth(data.session);
});

const accountPasswordForm = document.getElementById('account-password-form');
accountPasswordForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('account-password-msg');
  msg.classList.remove('error');
  const { current, password, confirm } = accountPasswordForm.elements;
  if (!accountPasswordForm.checkValidity()) {
    msg.textContent = 'Enter your current password and a new one (at least 8 characters).';
    msg.classList.add('error');
    return;
  }
  if (password.value !== confirm.value) {
    msg.textContent = 'Passwords don’t match.';
    msg.classList.add('error');
    return;
  }
  const submit = accountPasswordForm.querySelector('[type="submit"]');
  submit.disabled = true;
  msg.textContent = 'Updating…';
  // current_password is verified server-side (Supabase "Require current password
  // when changing password"), so a hijacked/borrowed session can't change the
  // password without knowing the existing one.
  const { error } = await supabase.auth.updateUser({
    password: password.value,
    current_password: current.value,
  });
  submit.disabled = false;
  if (error) { msg.textContent = error.message; msg.classList.add('error'); return; }
  accountPasswordForm.reset();
  msg.textContent = 'Password changed.';
});

const accountDeleteBtn = document.getElementById('account-delete-btn');
accountDeleteBtn.addEventListener('click', async () => {
  const msg = document.getElementById('account-delete-msg');
  msg.classList.remove('error');
  if (!window.confirm('Permanently delete your account and ALL saved pedalboards and tunings? This cannot be undone.')) return;
  if (window.prompt('To confirm, type DELETE in capitals.') !== 'DELETE') {
    msg.textContent = 'Deletion cancelled.';
    return;
  }
  accountDeleteBtn.disabled = true;
  msg.textContent = 'Deleting your account…';
  try {
    await deleteOwnAccount();
    await supabase.auth.signOut();   // onAuthStateChange re-locks the UI
    closeModal('account-modal');
    window.alert('Your account has been deleted.');
  } catch (err) {
    accountDeleteBtn.disabled = false;
    msg.textContent = err.message || 'Could not delete your account. Please email contact@guitar-lounge.com.';
    msg.classList.add('error');
  }
});

// --- Sign out ---
navLogoutBtn.addEventListener('click', async () => {
  await supabase.auth.signOut();
  // onAuthStateChange fires SIGNED_OUT → UI updates.
});

// --- Tool access ---
// All five tools are open to everyone, no account needed. Auth is required only
// to *save* (pedalboards and tunings); that's enforced server-side by Postgres
// RLS and surfaced as a friendly "must be signed in" message by the save
// handlers (see db.js, pedalboard/main.js, and tuner.js).

// --- Keep the nav in sync with auth state ---
function renderAuth(session) {
  const user = session?.user ?? null;
  if (user) {
    navLoginBtn.classList.add('hidden');
    navSignupBtn.classList.add('hidden');
    navAccountBtn.textContent = user.user_metadata?.name || user.email;
    navAccountBtn.classList.remove('hidden');
    navLogoutBtn.classList.remove('hidden');
  } else {
    navLoginBtn.classList.remove('hidden');
    navSignupBtn.classList.remove('hidden');
    navAccountBtn.classList.add('hidden');
    navLogoutBtn.classList.add('hidden');
  }
}

// Fires once on load with the current session, then on every sign-in/sign-out
// (including the session created from an email-confirmation redirect) and on
// token refresh / expiry. The nav is re-derived every time.
supabase.auth.onAuthStateChange((event, session) => {
  renderAuth(session);

  // Arriving from a password-reset email: Supabase establishes a short recovery
  // session and fires PASSWORD_RECOVERY. Prompt for the new password.
  if (event === 'PASSWORD_RECOVERY') {
    openModal('newpassword-modal');
  }

  // Strip the auth tokens Supabase leaves in the URL hash after a redirect.
  if (window.location.hash.includes('access_token')) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
});

// Resolve the persisted session right away so the nav reflects a returning
// signed-in user immediately, before the listener above fires.
supabase.auth.getSession().then(({ data }) => {
  renderAuth(data.session);
});

// ===== Nav / page switching =====
// One switcher drives the nav tabs, the "Guitar Lounge" wordmark (→ home), and
// the tool cards on the home landing page. 'home' is just another app-container
// with no matching tab, so no tab shows active while it's open.
const tabs = document.querySelectorAll('.nav-tab');
const apps = document.querySelectorAll('.app-container');
let currentApp = 'home';

function showApp(target) {
  currentApp = target;

  tabs.forEach(t => t.classList.toggle('active', t.dataset.app === target));
  apps.forEach(app => app.classList.toggle('hidden', app.id !== `${target}-app`));

  fitVisibleGuitars();
  setAudioSessionForTab(target);
}

tabs.forEach(tab => {
  tab.addEventListener('click', () => showApp(tab.dataset.app));
});

// "Guitar Lounge" wordmark (top-left) → home.
const siteTitle = document.getElementById('site-title');
if (siteTitle) siteTitle.addEventListener('click', () => showApp('home'));

// Home landing-page cards → their tool.
document.querySelectorAll('#home-app [data-app]').forEach(card => {
  card.addEventListener('click', () => showApp(card.dataset.app));
});

// ===== Mobile: fit the fretboard / scale-practice guitar =====
// Desktop is never touched: the rules that read these CSS vars live inside a
// max-width media query, this code clears the vars above the breakpoint, and
// the panel/clear-button positions it sets inline are also cleared on desktop.
// On a phone we anchor the neck to the far left and size it so its bottom sits
// just above a clear strip that holds the corner Privacy/Instructions buttons
// (so neither covers the fretboard). The chord/scale panel is then centered in
// the gap to the right of the neck, vertically centered in the stage. Computed
// per-device by measuring, so it's exact on any screen - not a fixed guess.
const phoneMQ = window.matchMedia('(max-width: 768px)');
const BOTTOM_STRIP = 46;   // clear band at the bottom for the corner buttons

function clearGuitarFit(guitar, panel, clearBtn) {
  guitar.style.removeProperty('--ml-guitar-scale');
  guitar.style.removeProperty('--ml-guitar-shift');
  [panel, clearBtn].forEach(el => {
    if (!el) return;
    el.style.left = el.style.top = el.style.right = '';
    el.style.transform = el.style.transformOrigin = '';
  });
}

function fitGuitar(app) {
  const guitar = app.querySelector('.whole-guitar');
  const fret15 = app.querySelectorAll('.fret')[14];
  const fretboard = app.querySelector('.fretboard');
  const panel = app.querySelector('.Display, .sp-panel');
  const clearBtn = app.querySelector('.clear-btn');
  if (!guitar || !fret15 || !fretboard) return;

  if (!phoneMQ.matches) { clearGuitarFit(guitar, panel, clearBtn); return; }  // desktop: leave alone
  // Can only measure when the tool is actually laid out (not display:none).
  if (app.classList.contains('hidden') || app.classList.contains('locked')) return;

  const appRect = app.getBoundingClientRect();

  // Vertical: y = origin + K·scale. Probe two scales, solve, then pick the
  // scale that puts the fretboard's bottom just above the corner-button strip.
  guitar.style.setProperty('--ml-guitar-scale', '0.8');
  const y1 = fretboard.getBoundingClientRect().bottom;
  guitar.style.setProperty('--ml-guitar-scale', '1');
  const y2 = fretboard.getBoundingClientRect().bottom;
  const K = (y2 - y1) / 0.2;
  if (!(K > 0)) { guitar.style.setProperty('--ml-guitar-scale', '0.9'); return; }
  const originY = y2 - K;
  const target = appRect.bottom - BOTTOM_STRIP;
  const scale = Math.max(0.5, Math.min(1.25, (target - originY) / K));
  guitar.style.setProperty('--ml-guitar-scale', String(scale));

  // Horizontal: translateX moves the neck 1:1 in screen px. Anchor the widest
  // top element (the headstock, wider than the fretboard) to ~6px from the left
  // edge - as far left as possible without ever clipping.
  guitar.style.setProperty('--ml-guitar-shift', '0px');
  const leftEl = app.querySelector('.headstock-rectangle') || fretboard;
  guitar.style.setProperty('--ml-guitar-shift', (6 - leftEl.getBoundingClientRect().left) + 'px');

  // Center the chord/scale panel in the gap right of the neck, and vertically
  // in the stage (below the page-title banner, above the button strip).
  if (panel) {
    const pScale = panel.classList.contains('sp-panel') ? 0.7 : 0.62;
    panel.style.transformOrigin = 'top left';
    panel.style.transform = `scale(${pScale})`;
    panel.style.right = 'auto';
    const fbRight = fretboard.getBoundingClientRect().right;
    const logo = app.querySelector('.logo');
    const bannerBottom = logo ? logo.getBoundingClientRect().bottom : appRect.top + 72;
    const pVisW = panel.offsetWidth * pScale;
    const pVisH = panel.offsetHeight * pScale;
    const cx = (fbRight + appRect.right) / 2;                    // gap centre (page coords)
    const cy = (bannerBottom + (appRect.bottom - BOTTOM_STRIP)) / 2;
    const panelLeft = cx - pVisW / 2 - appRect.left;            // back to container coords
    const panelTop  = cy - pVisH / 2 - appRect.top;
    panel.style.left = panelLeft + 'px';
    panel.style.top = panelTop + 'px';

    // Fretboard player: keep CLEAR centered just below the chord box.
    if (clearBtn) {
      clearBtn.style.transformOrigin = 'top left';
      clearBtn.style.transform = `scale(${pScale})`;
      clearBtn.style.right = 'auto';
      const cVisW = clearBtn.offsetWidth * pScale;
      clearBtn.style.left = (cx - cVisW / 2 - appRect.left) + 'px';
      clearBtn.style.top = (panelTop + pVisH + 12) + 'px';
    }
  }
}

function fitVisibleGuitars() {
  document.querySelectorAll('.app-container.ml-app').forEach(app => {
    if (!app.classList.contains('hidden')) fitGuitar(app);
  });
}

phoneMQ.addEventListener('change', fitVisibleGuitars);
window.addEventListener('resize', fitVisibleGuitars);
window.addEventListener('orientationchange', fitVisibleGuitars);
window.addEventListener('load', fitVisibleGuitars);
fitVisibleGuitars();

// ===== Mobile nav: "more tabs →" scroll cue =====
// The tab row scrolls horizontally on phones; this toggles a class so the cue
// (styled in nav.css, mobile-only) hides once the user reaches the last tab.
const navTabs = document.querySelector('#app-nav .nav-tabs');
if (navTabs) {
  const updateNavCue = () => {
    const more = navTabs.scrollLeft + navTabs.clientWidth < navTabs.scrollWidth - 1;
    navTabs.classList.toggle('has-more', more);
  };
  navTabs.addEventListener('scroll', updateNavCue, { passive: true });
  window.addEventListener('resize', updateNavCue);
  window.addEventListener('load', updateNavCue);
  updateNavCue();
}

// ===== Audio session (mobile/iOS) =====
// On iOS, output-only Web Audio is routed to a session the hardware mute switch
// silences - that's why the fretboard notes and the metronome were silent while
// the tuner's mic still worked (mic/record sessions ignore the mute switch).
// Declaring a "playback" session makes iOS ignore the mute switch for those
// output-only tools. The tuner and pedalboard use the microphone, so we leave
// them on "auto" (the default that currently works) - "playback" forbids
// recording and would break their mic input. The API is absent on desktop
// browsers, so this is a complete no-op there; desktop audio is unchanged.
const MIC_TABS = new Set(['tuner', 'pedalboard']);
let audioSessionType = 'playback';

function applyAudioSession() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = audioSessionType;
  } catch (_) { /* unsupported - ignore */ }
}
function setAudioSessionForTab(target) {
  audioSessionType = MIC_TABS.has(target) ? 'auto' : 'playback';
  applyAudioSession();
}
setAudioSessionForTab('home');   // default page on load
// Re-assert on the first gestures too, in case iOS resets the session.
['pointerdown', 'touchend', 'keydown'].forEach(evt =>
  window.addEventListener(evt, applyAudioSession, { capture: true, passive: true })
);

// ===== Initial page =====
// Runs last, after every tool module and helper above is defined. If we just
// returned from an OAuth sign-in, restore the tab + unsaved work; otherwise
// open the home landing page.
const __snapshot = takeSnapshot();
if (__snapshot) {
  showApp(__snapshot.activeApp || 'home');
  restoreTools(__snapshot.tools);   // async; tools refill in place
} else {
  showApp('home');
}
