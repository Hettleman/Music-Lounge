// main.js — nav switching + app initialization

import { supabase } from './supabase.js';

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
const navUser = document.getElementById('nav-user');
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
};

// The Turnstile script (loaded in index.html) calls this once it's ready.
window.onloadTurnstileCallback = () => {
  if (!captchaEnabled || !window.turnstile) return;
  for (const form of ['login', 'signup']) {
    captcha[form].widgetId = window.turnstile.render(`#${form}-captcha`, {
      sitekey: TURNSTILE_SITE_KEY,
      callback: (token) => { captcha[form].token = token; },
      'expired-callback': () => { captcha[form].token = null; },
      'error-callback': () => { captcha[form].token = null; },
    });
  }
};

// Turnstile tokens are single-use — reset the widget after every submit attempt.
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
    // Email confirmation disabled — they're signed in already.
    msg.textContent = '';
    closeModal('signup-modal');
  } else {
    // Confirmation required — they'll be redirected back after clicking the link.
    msg.textContent = 'Almost there! Check your email to confirm your account.';
  }
});

// --- Continue with Google (OAuth) ---
// OAuth is a full-page redirect, so it bypasses the email/password CAPTCHA.
// Supabase sends the user to Google, then back to our origin with a session.
async function signInWithGoogle(btn) {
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

// --- Sign out ---
navLogoutBtn.addEventListener('click', async () => {
  await supabase.auth.signOut();
  // onAuthStateChange fires SIGNED_OUT → UI updates.
});

// --- Members-only gating ---
// Every app except the Fretboard Playground is marked `.gated` in the markup and
// starts `.locked` (fail-closed). We only ever unlock when there is a real
// Supabase session, and we re-lock the instant one disappears (sign-out, expiry,
// a fresh visit with no stored session). Because the lock is recomputed purely
// from the session — never from a separate flag — there is no way to reach the
// content without being signed in: copying the link, signing out, or reloading
// all land on the locked gate until a valid login restores the session.
const gatedApps = document.querySelectorAll('.app-container.gated');
function applyGate(session) {
  const authed = !!session?.user;
  gatedApps.forEach(app => app.classList.toggle('locked', !authed));
}

// The "Create Account" / "Log In" buttons inside each gate box open the existing
// auth modals.
document.querySelectorAll('[data-gate-action]').forEach(btn => {
  btn.addEventListener('click', () => {
    openModal(btn.dataset.gateAction === 'signup' ? 'signup-modal' : 'login-modal');
  });
});

// --- Keep the nav in sync with auth state ---
function renderAuth(session) {
  const user = session?.user ?? null;
  if (user) {
    navLoginBtn.classList.add('hidden');
    navSignupBtn.classList.add('hidden');
    navUser.textContent = user.user_metadata?.name || user.email;
    navUser.classList.remove('hidden');
    navLogoutBtn.classList.remove('hidden');
  } else {
    navLoginBtn.classList.remove('hidden');
    navSignupBtn.classList.remove('hidden');
    navUser.classList.add('hidden');
    navLogoutBtn.classList.add('hidden');
  }
}

// Fires once on load with the current session, then on every sign-in/sign-out
// (including the session created from an email-confirmation redirect) and on
// token refresh / expiry. Both the nav and the gate are re-derived every time.
supabase.auth.onAuthStateChange((_event, session) => {
  renderAuth(session);
  applyGate(session);

  // Strip the auth tokens Supabase leaves in the URL hash after a redirect.
  if (window.location.hash.includes('access_token')) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
});

// Belt-and-suspenders: resolve the persisted session right away so a returning
// signed-in user never sees a flash of the gate before the listener above fires.
// (The gate stays locked until this confirms a real session — it never unlocks
// on assumption.)
supabase.auth.getSession().then(({ data }) => {
  renderAuth(data.session);
  applyGate(data.session);
});

// ===== Nav tab switching =====
const tabs = document.querySelectorAll('.nav-tab');
const apps = document.querySelectorAll('.app-container');

tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.app;

    tabs.forEach(t => t.classList.remove('active'));
    tab.classList.add('active');

    apps.forEach(app => {
      if (app.id === `${target}-app`) {
        app.classList.remove('hidden');
      } else {
        app.classList.add('hidden');
      }
    });
  });
});
