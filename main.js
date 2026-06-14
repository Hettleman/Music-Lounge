// main.js — nav switching + app initialization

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

// ===== Auth (login / signup) — UI only, not connected to a backend yet =====
document.getElementById('nav-login-btn').addEventListener('click', () => openModal('login-modal'));
document.getElementById('nav-signup-btn').addEventListener('click', () => openModal('signup-modal'));

// Switch between the two forms
document.getElementById('to-signup').addEventListener('click', () => {
  closeModal('login-modal');
  openModal('signup-modal');
});
document.getElementById('to-login').addEventListener('click', () => {
  closeModal('signup-modal');
  openModal('login-modal');
});

// Submit handlers — no DB yet, so just validate locally and confirm in the UI
const loginForm = document.getElementById('login-form');
loginForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const msg = document.getElementById('login-msg');
  if (!loginForm.checkValidity()) {
    msg.textContent = 'Please enter your email and password.';
    msg.classList.add('error');
    return;
  }
  msg.classList.remove('error');
  msg.textContent = 'Looks good! Accounts aren’t connected yet.';
});

const signupForm = document.getElementById('signup-form');
signupForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const msg = document.getElementById('signup-msg');
  const { password, confirm } = signupForm.elements;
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
  msg.classList.remove('error');
  msg.textContent = 'Account ready! (Sign-up isn’t saved yet.)';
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
