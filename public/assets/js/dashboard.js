import { api } from './api.js';
import { renderAvatar } from './avatar.js';
import { STATUS_LABELS, esc, formatDateTime, formatNumber, relativeTime, toast } from './ui.js';

const $ = (id) => document.getElementById(id);

const state = { status: '', q: '', page: 1, perPage: 25, pages: 1, total: 0, current: null };

/* ═══ AUTH GUARD ═══ */
let user;
try {
  ({ user } = await api.me());
} catch {
  location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
  throw new Error('redirecting');
}

$('who-name').textContent = user.name || 'Signed in';
$('who-email').textContent = user.email;
renderAvatar($('avatar'), user, 34);

// Account management is owner-only, so only owners see the link.
if (user.role === 'owner') $('owner-nav').hidden = false;

/* ═══ SHELL ═══ */
$('menu-btn').addEventListener('click', () => $('side').classList.toggle('open'));

$('logout').addEventListener('click', async () => {
  try {
    await api.logout();
  } finally {
    location.replace('/login');
  }
});

/* ═══ STATS ═══ */
async function loadStats() {
  try {
    const stats = await api.get('/enquiries/stats');
    $('s-new').textContent = formatNumber(stats.byStatus.new);
    $('s-review').textContent = formatNumber(stats.byStatus.in_review);
    $('s-won').textContent = formatNumber(stats.byStatus.won);
    $('s-volume').textContent = formatNumber(Math.round(stats.volume));

    const badge = $('count-new');
    badge.textContent = stats.byStatus.new;
    badge.hidden = stats.byStatus.new === 0;
  } catch {
    /* tiles simply stay blank — the list below is the important part */
  }
}

/* ═══ LIST ═══ */
const rows = $('rows');
const listState = $('list-state');

function showState(html) {
  rows.innerHTML = '';
  listState.innerHTML = html;
}

function skeleton() {
  rows.innerHTML = Array.from({ length: 5 }, () =>
    `<tr>${'<td><div class="skeleton"></div></td>'.repeat(6)}</tr>`).join('');
  listState.innerHTML = '';
}

function emptyState() {
  const filtered = state.q || state.status;
  showState(`
    <div class="state">
      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <path d="M4 5h16v14H4z"/><path d="M4 9h16M9 19V9"/>
      </svg>
      <b>${filtered ? 'No matching enquiries' : 'No enquiries yet'}</b>
      <p>${filtered
        ? 'Try a different search term or status filter.'
        : 'Quotation requests submitted on the website will appear here.'}</p>
    </div>`);
}

function rowHtml(e) {
  const who = e.company || e.contact_person || 'Unnamed enquiry';
  const second = e.company && e.contact_person ? e.contact_person : e.email;
  const destination = [e.discharge_port, e.country].filter(Boolean).join(', ') || '—';

  return `
    <tr data-id="${e.id}" tabindex="0">
      <td>
        <div class="strong">${esc(who)}</div>
        <div class="ref">${esc(e.reference)}${second ? ` · ${esc(second)}` : ''}</div>
      </td>
      <td>${esc(e.product) || '—'}<div class="ref">${esc(e.packing) || ''}</div></td>
      <td class="num">${formatNumber(e.quantity_mt)}</td>
      <td>${esc(destination)}<div class="ref">${esc(e.incoterm) || ''}</div></td>
      <td><span class="pill ${e.status}">${STATUS_LABELS[e.status] || e.status}</span></td>
      <td class="num" title="${esc(formatDateTime(e.created_at))}">${esc(relativeTime(e.created_at))}</td>
    </tr>`;
}

async function loadList() {
  skeleton();
  const params = new URLSearchParams({ page: state.page, perPage: state.perPage });
  if (state.status) params.set('status', state.status);
  if (state.q) params.set('q', state.q);

  try {
    const result = await api.get(`/enquiries?${params}`);
    state.pages = result.pages;
    state.total = result.total;

    if (result.data.length === 0) {
      emptyState();
    } else {
      listState.innerHTML = '';
      rows.innerHTML = result.data.map(rowHtml).join('');
    }

    const from = result.total === 0 ? 0 : (result.page - 1) * result.perPage + 1;
    const to = Math.min(result.page * result.perPage, result.total);
    $('pager-text').textContent = `Showing ${from}–${to} of ${result.total}`;
    $('pager').hidden = result.total <= result.perPage;
    $('prev').disabled = result.page <= 1;
    $('next').disabled = result.page >= result.pages;
  } catch (err) {
    showState(`<div class="state"><b>Could not load enquiries</b><p>${esc(err.message)}</p></div>`);
  }
}

/* ═══ FILTERS ═══ */
function setStatus(status, { syncNav = true } = {}) {
  state.status = status;
  state.page = 1;
  $('status-filter').value = status;

  const label = status ? STATUS_LABELS[status] : 'All enquiries';
  $('list-title').textContent = status ? `${label} enquiries` : 'All enquiries';

  if (syncNav) {
    for (const link of document.querySelectorAll('.nav a[data-status]')) {
      link.classList.toggle('on', link.dataset.status === status);
    }
  }
  loadList();
}

$('status-filter').addEventListener('change', (event) => setStatus(event.target.value));

// Status links filter in place; the Settings link is a real navigation, so it is excluded.
for (const link of document.querySelectorAll('.nav a[data-status]')) {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    setStatus(link.dataset.status);
    $('side').classList.remove('open');
  });
}

let searchTimer;
$('search').addEventListener('input', (event) => {
  clearTimeout(searchTimer);
  const value = event.target.value.trim();
  searchTimer = setTimeout(() => {
    state.q = value;
    state.page = 1;
    loadList();
  }, 280);
});

$('prev').addEventListener('click', () => {
  if (state.page > 1) {
    state.page -= 1;
    loadList();
  }
});
$('next').addEventListener('click', () => {
  if (state.page < state.pages) {
    state.page += 1;
    loadList();
  }
});

/* ═══ DRAWER ═══ */
const drawer = $('drawer');
const scrim = $('scrim');
let lastFocused = null;

function closeDrawer() {
  drawer.classList.remove('open');
  scrim.classList.remove('open');
  setTimeout(() => {
    drawer.hidden = true;
  }, 300);
  state.current = null;
  lastFocused?.focus();
}

function field(label, value) {
  return value ? `<dt>${label}</dt><dd>${esc(value)}</dd>` : '';
}

function renderDrawer({ enquiry, notes }) {
  state.current = enquiry;

  $('d-ref').textContent = enquiry.reference;
  $('d-company').textContent = enquiry.company || enquiry.contact_person || 'Enquiry';
  $('d-status').value = enquiry.status;

  const subject = `Re: your enquiry ${enquiry.reference} — Jay Jagannath Marine Eximss`;
  const reply = $('d-reply');
  if (enquiry.email) {
    reply.href = `mailto:${encodeURIComponent(enquiry.email)}?subject=${encodeURIComponent(subject)}`;
    reply.hidden = false;
  } else {
    reply.hidden = true;
  }

  const notesHtml = notes.length
    ? notes.map((n) => `
        <div class="note-text">${esc(n.body)}
          <div class="ref" style="margin-top:8px">${esc(n.author)} · ${esc(formatDateTime(n.created_at))}</div>
        </div>`).join('')
    : '<p class="ref">No internal notes yet.</p>';

  $('drawer-body').innerHTML = `
    <div class="block">
      <h3>Contact</h3>
      <dl class="kv">
        ${field('Company', enquiry.company)}
        ${field('Contact', enquiry.contact_person)}
        ${enquiry.email ? `<dt>Email</dt><dd><a href="mailto:${esc(enquiry.email)}">${esc(enquiry.email)}</a></dd>` : ''}
        ${enquiry.phone ? `<dt>Phone</dt><dd><a href="tel:${esc(enquiry.phone)}">${esc(enquiry.phone)}</a></dd>` : ''}
        ${field('Country', enquiry.country)}
      </dl>
    </div>

    <div class="block">
      <h3>Requirement</h3>
      <dl class="kv">
        ${field('Product', enquiry.product)}
        ${field('Packing', enquiry.packing)}
        ${enquiry.quantity_mt ? `<dt>Quantity</dt><dd>${formatNumber(enquiry.quantity_mt)} MT</dd>` : ''}
        ${field('Discharge port', enquiry.discharge_port)}
        ${field('Incoterm', enquiry.incoterm)}
      </dl>
    </div>

    ${enquiry.notes ? `<div class="block"><h3>Specification / notes</h3><div class="note-text">${esc(enquiry.notes)}</div></div>` : ''}

    <div class="block">
      <h3>Internal notes</h3>
      ${notesHtml}
      <form id="note-form" style="display:grid;gap:8px;margin-top:4px">
        <label class="sr-only" for="note-body">Add an internal note</label>
        <textarea id="note-body" rows="3" placeholder="Add an internal note…"
          style="font-family:var(--body);font-size:var(--fs-md);padding:10px;border:1px solid var(--line);border-radius:var(--radius-sm);resize:vertical"></textarea>
        <button class="btn-sm" type="submit" style="justify-self:start">Add note</button>
      </form>
    </div>

    <div class="block">
      <h3>Received</h3>
      <p class="ref">${esc(formatDateTime(enquiry.created_at))} · via ${esc(enquiry.source)}</p>
    </div>`;

  $('note-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = $('note-body').value.trim();
    if (!body) return;
    try {
      await api.post(`/enquiries/${enquiry.id}/notes`, { body });
      toast('Note added.');
      openDrawer(enquiry.id, { refocus: false });
    } catch (err) {
      toast(err.message, 'bad');
    }
  });
}

async function openDrawer(id, { refocus = true } = {}) {
  if (refocus) lastFocused = document.activeElement;
  drawer.hidden = false;
  requestAnimationFrame(() => {
    drawer.classList.add('open');
    scrim.classList.add('open');
  });
  $('drawer-body').innerHTML = '<div class="state"><p>Loading…</p></div>';

  try {
    renderDrawer(await api.get(`/enquiries/${id}`));
  } catch (err) {
    $('drawer-body').innerHTML = `<div class="state"><b>Could not load</b><p>${esc(err.message)}</p></div>`;
  }
}

rows.addEventListener('click', (event) => {
  const row = event.target.closest('tr[data-id]');
  if (row) openDrawer(row.dataset.id);
});

rows.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const row = event.target.closest('tr[data-id]');
  if (row) {
    event.preventDefault();
    openDrawer(row.dataset.id);
  }
});

$('drawer-close').addEventListener('click', closeDrawer);
scrim.addEventListener('click', closeDrawer);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && drawer.classList.contains('open')) closeDrawer();
});

$('d-status').addEventListener('change', async (event) => {
  if (!state.current) return;
  const status = event.target.value;
  try {
    await api.patch(`/enquiries/${state.current.id}`, { status });
    state.current.status = status;
    toast(`Marked as ${STATUS_LABELS[status].toLowerCase()}.`);
    loadList();
    loadStats();
  } catch (err) {
    event.target.value = state.current.status;
    toast(err.message, 'bad');
  }
});

/* ═══ START ═══ */
const initial = location.hash.replace('#', '');
if (initial && initial !== 'all' && initial in STATUS_LABELS) {
  setStatus(initial);
} else {
  loadList();
}
loadStats();

// Keep the list fresh while the tab is open.
setInterval(() => {
  if (document.visibilityState === 'visible' && !drawer.classList.contains('open')) {
    loadList();
    loadStats();
  }
}, 60_000);
