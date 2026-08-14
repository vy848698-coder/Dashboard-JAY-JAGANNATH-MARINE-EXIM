import { api } from './api.js';
import { avatarSvg, renderAvatar } from './avatar.js';
import { esc, formatDate, relativeTime, toast } from './ui.js';

const $ = (id) => document.getElementById(id);

/* ═══ AUTH GUARD ═══ */
let me;
try {
  ({ user: me } = await api.me());
} catch {
  location.replace(`/login?next=${encodeURIComponent(location.pathname)}`);
  throw new Error('redirecting');
}

/* Settings is owner-only. The API enforces this too — this is just so a
   non-owner never sees a page full of buttons that would all fail. */
if (me.role !== 'owner') {
  location.replace('/dashboard');
  throw new Error('not an owner');
}

$('who-name').textContent = me.name || 'Signed in';
$('who-email').textContent = me.email;
renderAvatar($('avatar'), me, 34);

$('menu-btn').addEventListener('click', () => $('side').classList.toggle('open'));
$('logout').addEventListener('click', async () => {
  try {
    await api.logout();
  } finally {
    location.replace('/login');
  }
});

/* ═══ MODAL PLUMBING ═══ */
const scrim = $('scrim');
let openModal = null;

function showModal(id) {
  openModal = $(id);
  openModal.hidden = false;
  requestAnimationFrame(() => {
    openModal.classList.add('open');
    scrim.classList.add('open');
  });
  openModal.querySelector('input, button')?.focus();
}

function hideModal() {
  if (!openModal) return;
  const modal = openModal;
  modal.classList.remove('open');
  scrim.classList.remove('open');
  setTimeout(() => {
    modal.hidden = true;
  }, 250);
  openModal = null;
}

scrim.addEventListener('click', hideModal);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') hideModal();
});

/* ═══ OWNER LIST ═══ */
const list = $('owners-list');

function ownerRow(u) {
  const isYou = u.id === me.id;
  const seen = u.last_login_at
    ? `Last signed in ${relativeTime(u.last_login_at)}`
    : `Added ${formatDate(u.created_at)} · never signed in`;

  return `
    <div class="owner ${u.is_active ? '' : 'inactive'}" data-id="${u.id}">
      ${avatarSvg(u, 42)}
      <div class="owner-id">
        <b>
          ${esc(u.name || u.email)}
          ${isYou ? '<span class="tag you">You</span>' : ''}
          ${u.role === 'owner' ? '<span class="tag owner">Owner</span>' : ''}
          ${u.is_active ? '' : '<span class="tag off">Disabled</span>'}
        </b>
        <span>${esc(u.email)}</span>
        <span class="seen">${esc(seen)}</span>
      </div>
      <div class="owner-actions">
        <button class="btn-ghost" data-act="password" data-id="${u.id}"
                title="Reset password" aria-label="Reset password for ${esc(u.email)}">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>
          </svg>
        </button>
        <button class="btn-ghost" data-act="toggle" data-id="${u.id}" ${isYou ? 'disabled' : ''}
                title="${u.is_active ? 'Disable' : 'Enable'} this account"
                aria-label="${u.is_active ? 'Disable' : 'Enable'} ${esc(u.email)}">
          ${u.is_active
            ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M18.4 6A9 9 0 1 1 6 5.6"/><path d="M12 2v9"/></svg>'
            : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m4 12 5 5L20 6"/></svg>'}
        </button>
        <button class="btn-ghost danger" data-act="delete" data-id="${u.id}" ${isYou ? 'disabled' : ''}
                title="Delete this account" aria-label="Delete ${esc(u.email)}">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v5M14 11v5"/>
          </svg>
        </button>
      </div>
    </div>`;
}

async function loadOwners() {
  list.innerHTML = '<div class="state"><p>Loading accounts…</p></div>';
  try {
    const { users } = await api.get('/users');
    list.innerHTML = users.map(ownerRow).join('');
  } catch (err) {
    list.innerHTML = `<div class="state"><b>Could not load accounts</b><p>${esc(err.message)}</p></div>`;
  }
}

/* ═══ ROW ACTIONS ═══ */
list.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-act]');
  if (!button || button.disabled) return;

  const id = button.dataset.id;
  const row = button.closest('.owner');
  const label = row.querySelector('.owner-id span').textContent;

  if (button.dataset.act === 'delete') {
    if (!confirm(`Delete the account for ${label}?\n\nThey lose access immediately. This cannot be undone.`)) return;
    try {
      await api.del(`/users/${id}`);
      toast('Account deleted.');
      loadOwners();
    } catch (err) {
      toast(err.message, 'bad');
    }
    return;
  }

  if (button.dataset.act === 'toggle') {
    const enabling = row.classList.contains('inactive');
    try {
      await api.patch(`/users/${id}`, { isActive: enabling });
      toast(enabling ? 'Account enabled.' : 'Account disabled.');
      loadOwners();
    } catch (err) {
      toast(err.message, 'bad');
    }
    return;
  }

  if (button.dataset.act === 'password') {
    if (!confirm(`Reset the password for ${label}?\n\nA new one is generated and shown once. They are signed out everywhere.`)) return;
    try {
      const { generatedPassword } = await api.post(`/users/${id}/password`, {});
      reveal(label, generatedPassword);
      loadOwners();
    } catch (err) {
      toast(err.message, 'bad');
    }
  }
});

/* ═══ ONE-TIME PASSWORD REVEAL ═══ */
function reveal(who, password) {
  $('reveal-for').textContent = `New password for ${who}`;
  $('reveal-secret').textContent = password;
  showModal('reveal-modal');
}

$('reveal-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('reveal-secret').textContent);
    toast('Copied to clipboard.');
  } catch {
    toast('Could not copy — select the text instead.', 'bad');
  }
});
$('reveal-done').addEventListener('click', hideModal);

/* ═══ ADD OWNER ═══ */
const addForm = $('add-form');

$('add-open').addEventListener('click', () => {
  addForm.reset();
  $('add-alert').classList.remove('show');
  showModal('add-modal');
});
$('add-close').addEventListener('click', hideModal);
$('add-cancel').addEventListener('click', hideModal);

addForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const alertBox = $('add-alert');
  alertBox.classList.remove('show');

  const payload = {
    name: $('new-name').value.trim(),
    email: $('new-email').value.trim(),
    password: $('new-password').value,
  };

  const submit = $('add-submit');
  submit.disabled = true;
  submit.textContent = 'Creating…';

  try {
    const { user, generatedPassword } = await api.post('/users', payload);
    hideModal();
    loadOwners();
    if (generatedPassword) {
      setTimeout(() => reveal(user.email, generatedPassword), 300);
    } else {
      toast(`${user.email} can now sign in.`);
    }
  } catch (err) {
    $('add-alert-text').textContent = err.message;
    alertBox.classList.add('show');
  } finally {
    submit.disabled = false;
    submit.textContent = 'Create owner';
  }
});

/* ═══ YOUR PASSWORD ═══ */
$('pw-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api.post('/auth/change-password', {
      currentPassword: $('cur-pw').value,
      newPassword: $('new-pw').value,
    });
    $('pw-form').reset();
    toast('Password updated. Other devices were signed out.');
  } catch (err) {
    toast(err.message, 'bad');
  }
});

loadOwners();
