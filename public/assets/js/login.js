import { api } from './api.js';

const form = document.getElementById('login-form');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const submit = document.getElementById('submit');
const alertBox = document.getElementById('alert');
const alertText = document.getElementById('alert-text');

/* Where to land after signing in — only ever a same-site path. */
function redirectTarget() {
  const next = new URLSearchParams(location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

/* Already signed in? Skip the form. */
api.me().then(() => location.replace(redirectTarget())).catch(() => {
  emailInput.focus();
});

/* ── password reveal ── */
const toggle = document.getElementById('pw-toggle');
toggle.addEventListener('click', () => {
  const shown = passwordInput.type === 'text';
  passwordInput.type = shown ? 'password' : 'text';
  toggle.setAttribute('aria-pressed', String(!shown));
  toggle.setAttribute('aria-label', shown ? 'Show password' : 'Hide password');
  passwordInput.focus();
});

/* ── inline validation ── */
function setFieldError(input, message) {
  document.getElementById(`${input.id}-err`).textContent = message || '';
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  return !message;
}

function showAlert(message) {
  alertText.textContent = message;
  alertBox.classList.add('show');
}

function hideAlert() {
  alertBox.classList.remove('show');
}

for (const input of [emailInput, passwordInput]) {
  input.addEventListener('input', () => {
    setFieldError(input, '');
    hideAlert();
  });
}

function setBusy(busy) {
  submit.disabled = busy;
  submit.innerHTML = busy ? '<span class="spinner"></span> Signing in' : 'Sign In';
}

/* ── submit ── */
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert();

  const email = emailInput.value.trim();
  const password = passwordInput.value;

  const validEmail = setFieldError(
    emailInput,
    !email ? 'Enter your email address.'
      : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? 'Enter a valid email address.'
      : '',
  );
  const validPassword = setFieldError(passwordInput, password ? '' : 'Enter your password.');
  if (!validEmail || !validPassword) {
    (validEmail ? passwordInput : emailInput).focus();
    return;
  }

  setBusy(true);
  try {
    await api.login(email, password);
    location.replace(redirectTarget());
  } catch (err) {
    showAlert(err.message);
    passwordInput.value = '';
    passwordInput.focus();
    setBusy(false);
  }
});
