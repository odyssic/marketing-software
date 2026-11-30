/* Rilly dashboard: a small hash-routed single-page app, no build step.
   Files load in order (see index.html); this one holds shared helpers. */
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
const state = { me: null };

// Double-click protection for every form: while a submitted form's requests are
// running, more submits are ignored and its buttons are greyed out.
let inflight = 0;
const settle = () => {
  if (inflight > 0) return;
  $$('form[data-busy]').forEach((f) => {
    delete f.dataset.busy;
    $$('button[data-busydis]', f).forEach((b) => { b.disabled = false; delete b.dataset.busydis; });
    // Saved without an error: what's there now is the new "nothing to save" point.
    if (f._resnap && !$('.err', f)?.textContent) f._resnap();
  });
};
// Save buttons stay greyed out until something in their form actually changes.
function trackDirty(form, { dirty = false } = {}) {
  if (!form) return;
  const snap = () => JSON.stringify($$('input, select, textarea', form).filter((i) => i.name && i.type !== 'file').map((i) => (i.type === 'checkbox' || i.type === 'radio' ? i.checked : i.value)));
  let base = dirty ? null : snap();
  const btns = () => $$('button:not([type=button]):not([data-busydis])', form);
  const check = () => { const changed = snap() !== base; btns().forEach((b) => { b.disabled = !changed; b.title = changed ? '' : 'Nothing to save yet'; }); };
  form._resnap = () => { base = snap(); check(); };
  form.addEventListener('input', check);
  form.addEventListener('change', check);
  check();
}
document.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.dataset.busy) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  f.dataset.busy = '1';
  setTimeout(() => {
    $$('button:not([type=button]):not(:disabled)', f).forEach((b) => { b.disabled = true; b.dataset.busydis = '1'; });
    // Nothing was sent (e.g. a validation message): unlock straight away.
    setTimeout(settle, 60);
  });
}, true);

async function api(method, url, body) {
  inflight++;
  try { return await apiCall(method, url, body); } finally { inflight--; setTimeout(settle, 0); }
}
async function apiCall(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(viewingAsClient() ? { 'X-View-As': 'client' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (res.status === 401 && !url.startsWith('/api/auth')) { state.me = null; renderAuth(); throw new Error('Please sign in'); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { problems: data.problems, status: res.status });
  return data;
}

let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `show${bad ? ' bad' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 2600);
}

// "Done · Undo" instead of "Are you sure?": acts at once, one tap reverses it.
function undoToast(msg, onUndo) {
  toast(msg);
  const t = $('#toast');
  const b = document.createElement('button');
  b.className = 'toast-undo'; b.textContent = 'Undo';
  b.onclick = async () => { t.className = ''; clearTimeout(toastTimer); await onUndo(); };
  t.append(' ', b);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 6000);
}

// Delete with Undo: the item disappears now, the real delete runs after the
// Undo window (or straight away if the tab is closed). `hide` removes it from
// view and returns a function that puts it back.
const pendingDeletes = new Set();
function deleteWithUndo(msg, { url, hide, done }) {
  const restore = hide?.() || (() => {});
  const job = { url, timer: null };
  const run = async () => {
    pendingDeletes.delete(job);
    try { await api('DELETE', url); done?.(); } catch (e) { restore(); toast(e.message, true); }
  };
  job.timer = setTimeout(run, 6000);
  pendingDeletes.add(job);
  undoToast(msg, () => { clearTimeout(job.timer); pendingDeletes.delete(job); restore(); });
}
// Hides an element and returns how to bring it back.
const hideEl = (el) => () => { if (!el) return () => {}; const d = el.style.display; el.style.display = 'none'; return () => { el.style.display = d; }; };
addEventListener('pagehide', () => {
  for (const j of pendingDeletes) { clearTimeout(j.timer); fetch(j.url, { method: 'DELETE', keepalive: true }); }
  pendingDeletes.clear();
});

// The Inbox badge: how many conversations are waiting for a reply.
async function refreshUnread() {
  try {
    const { unread } = await api('GET', '/api/inbox/unread');
    $$('[data-unread]').forEach((b) => { b.hidden = !unread; b.textContent = unread > 9 ? '9+' : String(unread); b.setAttribute('aria-label', `${unread} unread`); });
  } catch { /* badge is optional */ }
}

const US_STATES = Object.fromEntries('Alabama AL,Alaska AK,Arizona AZ,Arkansas AR,California CA,Colorado CO,Connecticut CT,Delaware DE,District of Columbia DC,Florida FL,Georgia GA,Hawaii HI,Idaho ID,Illinois IL,Indiana IN,Iowa IA,Kansas KS,Kentucky KY,Louisiana LA,Maine ME,Maryland MD,Massachusetts MA,Michigan MI,Minnesota MN,Mississippi MS,Missouri MO,Montana MT,Nebraska NE,Nevada NV,New Hampshire NH,New Jersey NJ,New Mexico NM,New York NY,North Carolina NC,North Dakota ND,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Vermont VT,Virginia VA,Washington WA,West Virginia WV,Wisconsin WI,Wyoming WY,Puerto Rico PR'
  .split(',').map((x) => [x.slice(0, -3), x.slice(-2)]));
// Address suggestions as you type: pick one to fill the whole address.
// Uses Photon (OpenStreetMap data, free, no account); only the typed text is sent.
function addressSuggest(input) {
  if (!input || input.dataset.suggest) return;
  input.dataset.suggest = '1';
  input.setAttribute('autocomplete', 'street-address');
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'false');
  const list = document.createElement('div');
  list.className = 'addr-list'; list.setAttribute('role', 'listbox'); list.hidden = true;
  input.parentElement.style.position = 'relative';
  input.after(list);
  let timer, items = [], at = -1, seq = 0;
  const fmt = (p) => [[p.housenumber, p.street || (p.type !== 'city' ? p.name : '')].filter(Boolean).join(' '), p.city || p.town || p.village || p.county, [(p.countrycode === 'US' && US_STATES[p.state]) || p.state, p.postcode].filter(Boolean).join(' '), p.countrycode && p.countrycode !== 'US' ? p.country : '']
    .filter(Boolean).join(', ');
  const close = () => { list.hidden = true; at = -1; input.setAttribute('aria-expanded', 'false'); };
  const pick = (i) => { if (!items[i]) return; input.value = items[i]; close(); input.dispatchEvent(new Event('input', { bubbles: true })); };
  const show = () => {
    list.innerHTML = items.map((t, i) => `<div role="option" class="addr-opt ${i === at ? 'on' : ''}" data-i="${i}" aria-selected="${i === at}">${icon('globe')}<span>${esc(t)}</span></div>`).join('') + '<div class="addr-src">Addresses from OpenStreetMap</div>';
    list.hidden = !items.length; input.setAttribute('aria-expanded', String(!list.hidden));
  };
  input.addEventListener('input', (e) => {
    if (!e.isTrusted) return;
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 4) { items = []; close(); return; }
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&lang=en&lat=39.5&lon=-98.35`);
        const j = await r.json();
        if (mine !== seq) return;
        items = [...new Set((j.features || []).map((f) => fmt(f.properties)).filter((t) => /\d/.test(t) || t.includes(',')))].slice(0, 5);
        at = -1; show();
      } catch { /* suggestions are optional */ }
    }, 280);
  });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { at = Math.min(items.length - 1, at + 1); show(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { at = Math.max(0, at - 1); show(); e.preventDefault(); }
    else if (e.key === 'Enter' && at >= 0) { pick(at); e.preventDefault(); }
    else if (e.key === 'Escape') close();
  });
  list.addEventListener('mousedown', (e) => { const o = e.target.closest('[data-i]'); if (o) { e.preventDefault(); pick(Number(o.dataset.i)); } });
  input.addEventListener('blur', () => setTimeout(close, 150));
}

// The phone's Back button (or swipe) closes an open popup instead of leaving
// the page. Opening a popup (.modal-bg) adds a history step with the same
// address. Closing it with a button takes that step back off, unless the app
// has already moved on to another page; a leftover step is skipped later.
(() => {
  let open = 0, skip = 0;
  new MutationObserver(() => {
    const n = $$('.modal-bg').length;
    for (; open < n; open++) history.pushState({ rillyModal: true }, '', location.href);
    if (open > n) {
      open = n;
      setTimeout(() => { if (history.state?.rillyModal && $$('.modal-bg').length < 1) { skip++; history.back(); } }, 0);
    }
  }).observe(document.body, { childList: true });
  addEventListener('popstate', (e) => {
    if (skip) { skip--; e.stopImmediatePropagation(); return; }
    const top = $$('.modal-bg').pop();
    if (top) { e.stopImmediatePropagation(); const x = $('[data-x]', top); if (x) x.click(); else top.remove(); return; }
    if (e.state?.rillyModal) history.back(); // a leftover popup step: keep going back
  }, true);
})();

// ⋯ More: rarely used actions in one small menu. Each item clicks a hidden
// button that keeps its usual handler, so nothing behaves differently.
function bindMoreMenus(root = document) {
  $$('[data-more]', root).forEach((btn) => {
    btn.setAttribute('aria-haspopup', 'menu'); btn.setAttribute('aria-expanded', 'false');
    btn.onclick = (e) => {
      e.stopPropagation();
      const menu = btn.nextElementSibling;
      const open = menu.hidden;
      $$('.more-menu').forEach((m) => { m.hidden = true; });
      menu.hidden = !open; btn.setAttribute('aria-expanded', String(open));
      if (open) { $('button, a', menu)?.focus(); setTimeout(() => addEventListener('pointerdown', function off(ev) { if (!menu.contains(ev.target) && ev.target !== btn) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); removeEventListener('pointerdown', off, true); } }, true)); }
    };
    btn.nextElementSibling.addEventListener('click', (e) => { if (e.target.closest('button, a')) { btn.nextElementSibling.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
    btn.nextElementSibling.addEventListener('keydown', (e) => { if (e.key === 'Escape') { btn.nextElementSibling.hidden = true; btn.focus(); } });
  });
}
const moreMenu = (items, label = '') => `<span class="more-wrap"><button type="button" class="btn ${label ? '' : 'icon'}" data-more aria-label="More actions" title="More">${label ? `${esc(label)} ${icon('chevronDown')}` : icon('more')}</button>
  <span class="more-menu nodemenu" role="menu" hidden>${items}</span></span>`;

// Email text as people will read it: the business name filled in, other fill-ins
// shown the same way everywhere, ‹first name›.
const previewMerge = (t) => String(t || '').replace(/\{\{\s*([a-z_]+)\s*(?:\|[^}]*)?\}\}/g, (_, k) => (k === 'business' && state.me?.account?.name ? state.me.account.name : `‹${k.replace(/_/g, ' ')}›`));
// "Send only if…" on an email step, in words.
const SEND_IF_WORDS = { guide_unopened: 'only if they haven’t opened the guide' };
const fmtDate = (s) => (s ? new Date(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const fullName = (c) => [c.first_name, c.last_name].filter(Boolean).join(' ');
const tagsHtml = (tags) => tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('');
const publicUrl = (path) => `${state.me.baseUrl}${path}`;

// Opens a modal containing a <form>. Resolves with the form's values on
// submit (after onSubmit succeeds), or null if cancelled.
function modal(title, inner, { submit = 'Save', onSubmit, danger } = {}) {
  return new Promise((resolve) => {
    const bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.innerHTML = `<form class="modal"><h2>${esc(title)}</h2>${inner}<div class="err"></div>
      <div class="actions"><button type="button" class="btn" data-x>Cancel</button>
      <button class="btn ${danger ? 'danger' : 'primary'}">${esc(submit)}</button></div></form>`;
    document.body.append(bg);
    const form = $('form', bg);
    const close = (v) => { bg.remove(); resolve(v); };
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(null); });
    $('[data-x]', bg).onclick = () => close(null);
    form.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(null); });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      $$('input[type=checkbox]', form).forEach((c) => { values[c.name] = c.checked; });
      try {
        const result = onSubmit ? await onSubmit(values) : values;
        close(result ?? values);
      } catch (err) { $('.err', bg).textContent = err.message; }
    };
    $('input, textarea, select', form)?.focus();
  });
}
const confirmBox = (title, text, submit = 'Delete') => modal(title, `<p class="muted">${esc(text)}</p>`, { submit, danger: true });

// Kinds of business (mirrors src/business.js): sets starting follow-ups,
// whether there's a deals board, and which sections show. Changeable in Settings.
const BUSINESS_TYPES_UI = [
  ['shop', 'Shop or maker'], ['services', 'Services (trades, consulting, agency)'], ['coach', 'Coach, course or creator'],
  ['local', 'Local business (restaurant, salon, studio)'], ['nonprofit', 'Nonprofit or community'], ['other', 'Something else'],
];
const BUSINESS_OPTIONS = BUSINESS_TYPES_UI.map(([k, l]) => `<option value="${k}">${l}</option>`).join('');

// ---------------- Auth ----------------
// Single owner. A new install asks the owner to set up; after that, sign in
// with an emailed link (or a password, if one was set).
async function renderAuth(mode) {
  let status = { hasOwner: true };
  try { status = await api('GET', '/api/auth/status'); } catch { /* offline: show sign in */ }
  const resetToken = (location.hash.match(/^#\/reset\/([\w-]+)/) || [])[1];
  // First visit on this browser (never signed in here) and sign-ups open: start with "Create your account".
  const seenBefore = (() => { try { return localStorage.getItem('rillySignedIn') === '1'; } catch { return false; } })();
  // First-time visitors see what Rilly is before any form.
  if (!mode && !resetToken && status.hasOwner && status.signupOpen && !seenBefore) return renderLanding(status);
  mode = mode || (resetToken ? 'newpass' : !status.hasOwner ? 'setup' : 'link');
  if (mode === 'forgot' || mode === 'newpass') return renderReset(mode, resetToken);
  const setup = mode === 'setup';
  app.innerHTML = `<div class="auth"><form class="card">
    <div class="logo">${LOGO_INK}</div>
    <p class="tagline">${TAGLINE}</p>
    <h1>${setup ? (status.hasOwner ? 'Create your account' : 'Set up your marketing home') : 'Welcome back'}</h1>
    <p class="muted">${setup ? 'Your website, emails, follow-ups and customers in one simple place. Free to start.'
      : mode === 'link' ? 'We’ll email you a link to sign in. No password needed.' : 'Sign in with your password.'}</p>
    ${setup ? `<label class="f">Your name<input name="name" required autocomplete="name"></label>
      <label class="f">Business name <span class="hint">(optional)</span><input name="workspace"></label>` : ''}
    <label class="f">Email<input name="email" type="email" required autocomplete="email"></label>
    ${mode === 'password' ? '<label class="f">Password<input name="password" type="password" required autocomplete="current-password"></label><p class="small forgot"><a href="#" data-forgot>Forgot password?</a></p>' : ''}
    ${setup ? '<label class="f">Password <span class="hint">(optional, a backup to email links)</span><input name="password" type="password" minlength="8" autocomplete="new-password"></label>' : ''}
    <div class="err"></div><div data-sent></div>
    <button class="btn primary" style="width:100%;justify-content:center;padding:11px">${setup ? (status.hasOwner ? 'Create my account' : 'Create my workspace') : mode === 'link' ? 'Email me a sign-in link' : 'Sign in'}</button>
    ${setup ? '<p class="muted small" style="text-align:center;margin:8px 0 0">By creating an account you agree to the <a href="/terms.html" target="_blank" rel="noopener">Terms</a> and <a href="/privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</p>' : ''}
    ${setup ? (status.hasOwner ? '<p class="muted small" style="text-align:center;margin-bottom:0">Already have an account? <a href="#" data-signin>Sign in</a></p>' : '') : `<p class="muted small" style="text-align:center;margin-bottom:0"><a href="#" data-switch>${mode === 'link' ? 'Use a password instead' : 'Email me a link instead'}</a></p>`}
    ${status.signupOpen && !setup ? '<p class="muted small" style="text-align:center;margin:6px 0 0">New to Rilly? <a href="#" data-setup>Create your account</a></p>' : ''}
  </form></div>`;
  const sw = $('[data-switch]'); if (sw) sw.onclick = (e) => { e.preventDefault(); renderAuth(mode === 'link' ? 'password' : 'link'); };
  const su = $('[data-setup]'); if (su) su.onclick = (e) => { e.preventDefault(); renderAuth('setup'); };
  const si = $('[data-signin]'); if (si) si.onclick = (e) => { e.preventDefault(); renderAuth('link'); };
  const fg = $('[data-forgot]'); if (fg) fg.onclick = (e) => { e.preventDefault(); renderReset('forgot', null, $('[name=email]').value); };
  $('form').onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    $('.err').textContent = '';
    try {
      if (mode === 'link') {
        const r = await api('POST', '/api/auth/magic', { email: v.email });
        $('[data-sent]').innerHTML = `<div class="banner" style="background:#ecfdf5;border-color:#a7f3d0;color:#065f46">
          If <b>${esc(v.email)}</b> belongs to this app, a sign-in link is on its way. It works once, for 15 minutes.
          ${r.devLink ? `<br><br><b>Dev mode</b> (no email provider): <a href="${esc(r.devLink)}">open the sign-in link</a>` : ''}</div>`;
        return;
      }
      if (!v.password) delete v.password;
      await api('POST', `/api/auth/${setup ? 'signup' : 'login'}`, v);
      state.me = await api('GET', '/api/me');
      let back = ''; try { back = sessionStorage.getItem('rillyInvite') || ''; sessionStorage.removeItem('rillyInvite'); } catch { /* fine */ }
      location.hash = back ? `#/invite/${back}` : setup ? '#/setup' : '#/';
      route();
    } catch (err) { $('.err').textContent = err.message; }
  };
}

// Forgot password: ask for the email, then (from the emailed link) choose a new password.
function renderReset(mode, token, email = '') {
  const ask = mode === 'forgot';
  app.innerHTML = `<div class="auth"><form class="card">
    <div class="logo">${LOGO_INK}</div>
    <p class="tagline">${TAGLINE}</p>
    <h1>${ask ? 'Reset your password' : 'Choose a new password'}</h1>
    <p class="muted">${ask ? 'Enter your email and we’ll send you a link to choose a new password.' : 'At least 8 characters. You’ll be signed in right after.'}</p>
    ${ask ? `<label class="f">Email<input name="email" type="email" required autocomplete="email" value="${esc(email)}"></label>`
      : `<label class="f">New password<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
        <label class="check small"><input type="checkbox" data-show> Show password</label>`}
    <div class="err"></div><div data-sent></div>
    <button class="btn primary" style="width:100%;justify-content:center;padding:11px">${ask ? 'Email me a reset link' : 'Save and sign in'}</button>
    <p class="muted small" style="text-align:center;margin-bottom:0"><a href="#" data-back>Back to sign in</a></p>
  </form></div>`;
  $('[data-back]').onclick = (e) => { e.preventDefault(); history.replaceState(null, '', '#/'); renderAuth('password'); };
  const show = $('[data-show]'); if (show) show.onchange = () => { $('[name=password]').type = show.checked ? 'text' : 'password'; };
  $('form').onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    $('.err').textContent = '';
    try {
      if (ask) {
        const r = await api('POST', '/api/auth/reset', { email: v.email });
        $('[data-sent]').innerHTML = `<div class="banner" style="background:#ecfdf5;border-color:#a7f3d0;color:#065f46">
          If <b>${esc(v.email)}</b> has an account, a reset link is on its way. It works once, for 30 minutes. Check your spam folder if it doesn’t arrive.
          ${r.devLink ? `<br><br><b>Dev mode</b> (no email provider): <a href="${esc(r.devLink)}">open the reset link</a>` : ''}</div>`;
        return;
      }
      await api('POST', '/api/auth/reset/confirm', { token, password: v.password });
      state.me = await api('GET', '/api/me');
      toast('Password changed. You’re signed in');
      location.hash = '#/';
      route();
    } catch (err) { $('.err').textContent = err.message; }
  };
}

// ---------------- Shell ----------------
const BRAND = 'Rilly';
const TAGLINE = 'Simple Marketing.';
// Four squares, one per growth lever: lead gen, conversion, upsell, continuity.
// Rilly lockups (public/brand): white text on the dark sidebar, ink text on light pages.
const LOGO = '<img class="lockup" src="/brand/rilly-lockup-white.svg" alt="Rilly" width="96" height="33"><img class="mark" src="/brand/rilly-icon.svg" alt="Rilly" width="26" height="26">';
const LOGO_INK = '<img class="lockup" src="/brand/rilly-lockup-ink.svg" alt="Rilly" width="102" height="35">';
const NAV = [
  ['', icon('dashboard'), 'Dashboard'],
  ['analytics', icon('trend'), 'Analytics'],
  ['inbox', icon('chat'), 'Inbox'],
  ['flows', icon('branch'), 'Flows'],
  ['people', icon('people'), 'People'],
  ['calendar', icon('calendar'), 'Calendar'],
  ['products', icon('bag'), 'Products'],
  ['email', icon('mail'), 'Email'],
  ['settings', icon('gear'), 'Settings'],
];

// Pages, pages, websites, members areas and workflows all live under Flows.
const FLOW_SECTIONS = ['flows', 'pages', 'workflows', 'funnels', 'websites', 'members'];
// Sections shown under another menu item (Deals is a board inside People).
const NAV_HOME = { pipelines: 'people' };
function shell(section, html) {
  const initials = (n) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  app.innerHTML = `<div class="shell">
    <aside class="sidebar">
      <div class="logo">${agencyLogo() || LOGO}</div>
      <div class="acct-wrap"><button class="acct" data-acct aria-haspopup="menu" aria-expanded="false" title="Switch sub-account">
        <span class="av">${esc(initials(state.me.account.name))}</span><span class="nm">${esc(state.me.account.name)}</span><span class="car">${icon('chevronDown')}</span></button></div>
      <button type="button" class="find-btn" data-find title="Find anything (Ctrl K)" aria-label="Find anything">${icon('search')}<span>Find anything</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>
      <nav class="nav">${NAV.filter(([k]) => !(state.me.account.hidden_sections || []).includes(k)).map(([k, i, l]) => `<a href="#/${k}" class="${(FLOW_SECTIONS.includes(section) ? 'flows' : NAV_HOME[section] || section) === k ? 'active' : ''}"><span class="ico">${i}</span>${l}${k === 'inbox' ? '<span class="nav-badge" data-unread hidden></span>' : ''}</a>`).join('')}</nav>
      <div class="foot"><button type="button" class="help-btn" data-help>${icon('info')} Stuck? Ask here</button><div class="muted">${esc(state.me.user.email)}</div><button data-logout>Sign out</button></div>
    </aside>
    <main class="main">${viewingAsClient() ? `<div class="viewas-bar">${icon('eye')} <span>Viewing <b>${esc(state.me.account.name)}</b> as your client sees it. Read-only: changes are off.</span><button type="button" class="btn sm" data-viewasexit>Exit client view</button></div>` : ''}${planBanner()}${html}</main>${phoneTabs(section)}</div>`;
  $('[data-logout]').onclick = logout;
  bindPhoneTabs();
  $('[data-find]').onclick = () => openFinder();
  $('[data-help]').onclick = () => askForHelp();
  const vx = $('[data-viewasexit]'); if (vx) vx.onclick = exitClientView;
  if (viewingAsClient()) document.body.classList.add('viewas'); else document.body.classList.remove('viewas');
  applyAgencyBrand();
  refreshUnread();
  $('[data-acct]').onclick = (e) => { e.stopPropagation(); accountMenu(e.currentTarget); };
}
// Phones: a tab bar along the bottom (Home, Inbox, Flows, People) and More for the rest.
const PHONE_MAIN = ['', 'inbox', 'flows', 'people'];
function phoneTabs(section) {
  const hidden = state.me.account.hidden_sections || [];
  const on = FLOW_SECTIONS.includes(section) ? 'flows' : NAV_HOME[section] || section;
  const items = NAV.filter(([k]) => !hidden.includes(k));
  const main = items.filter(([k]) => PHONE_MAIN.includes(k)), more = items.filter(([k]) => !PHONE_MAIN.includes(k));
  const label = (k, l) => (k === '' ? 'Home' : l);
  return `<nav class="tabbar" aria-label="Main">${main.map(([k, i, l]) => `<a href="#/${k}" class="${on === k ? 'on' : ''}"${on === k ? ' aria-current="page"' : ''}><span class="ti">${i}${k === 'inbox' ? '<span class="nav-badge" data-unread hidden></span>' : ''}</span><span>${label(k, l)}</span></a>`).join('')}
    <button type="button" class="${more.some(([k]) => k === on) ? 'on' : ''}" data-tabmore aria-haspopup="menu" aria-expanded="false"><span class="ti">${icon('more')}</span><span>More</span></button>
    <div class="tabmore" role="menu" hidden>${more.map(([k, i, l]) => `<a role="menuitem" href="#/${k}" class="${on === k ? 'on' : ''}">${i}<span>${l}</span></a>`).join('')}
      <button role="menuitem" type="button" data-tablogout>${icon('door')}<span>Sign out</span></button></div></nav>`;
}
function bindPhoneTabs() {
  const btn = $('[data-tabmore]'), menu = $('.tabmore');
  if (!btn || !menu) return;
  btn.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); };
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  $('[data-tablogout]').onclick = logout;
}
async function logout() { await api('POST', '/api/auth/logout'); state.me = null; renderAuth(); }

// Sub-account switcher: every business you run, plus quick create.
function accountMenu(btn) {
  const open = $('.acct-menu');
  if (open) { open.remove(); btn.setAttribute('aria-expanded', 'false'); return; }
  const menu = document.createElement('div');
  menu.className = 'acct-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `<div class="muted small" style="padding:6px 10px">Sub-accounts</div>
    ${state.me.accounts.map((a) => `<button role="menuitem" data-switch-to="${a.id}" class="${a.id === state.me.account.id ? 'on' : ''}">
      <span>${esc(a.name)}</span>${a.id === state.me.account.id ? '<span>' + icon('check') + '</span>' : ''}</button>`).join('')}
    <hr><button role="menuitem" data-new-acct>${icon('plus')} New sub-account</button><button role="menuitem" data-manage>Manage sub-accounts</button>
    <button role="menuitem" class="mobile-only" data-logout2>Sign out</button>`;
  btn.parentNode.append(menu);
  btn.setAttribute('aria-expanded', 'true');
  const close = () => { menu.remove(); btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', close); };
  setTimeout(() => document.addEventListener('click', close));
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); btn.focus(); } });
  $$('[data-switch-to]', menu).forEach((b) => { b.onclick = () => switchAccount(Number(b.dataset.switchTo)); });
  $('[data-new-acct]', menu).onclick = () => newSubAccount();
  $('[data-manage]', menu).onclick = () => { location.hash = '#/settings'; };
  $('[data-logout2]', menu).onclick = logout;
  $('button', menu)?.focus();
}
// After switching workspace, stay in the same section. A single item (a page, a person)
// belongs to the old workspace, so go to its section's list instead.
const SECTION_OF = { funnels: 'flows', websites: 'flows', members: 'flows', editor: 'flows', workflows: 'flows' };
function sameSection(hash) {
  const path = hash.replace(/^#\/?/, '').split('?')[0];
  if (!/(^|\/)\d+(\/|$)/.test(path)) return hash || '#/';
  const top = path.split('/')[0];
  return `#/${SECTION_OF[top] || top}`;
}
async function switchAccount(accountId) {
  if (accountId === state.me.account.id) return;
  await api('POST', `/api/accounts/${accountId}/switch`);
  state.me = await api('GET', '/api/me');
  if (typeof dash !== 'undefined') dash.data = {};
  toast(`Switched to ${state.me.account.name}`);
  location.hash = sameSection(location.hash);
  route();
}
async function newSubAccount() {
  // Fill the snapshot list once the dialog is open (it may be empty).
  api('GET', '/api/snapshots').then((snaps) => { const f = $('[data-snappick]'); if (!f || !snaps.length) return; f.hidden = false; $('select', f).innerHTML += snaps.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join(''); }).catch(() => {});
  const b = state.me.billing || {};
  const cost = b.enabled && b.extraCents && b.status !== 'comped' ? `<p class="small plan-note">${icon('info')} Each extra business adds ${planMoney(b.extraCents, b.currency)}/month to your plan${b.status === 'trialing' ? ' once your free trial ends' : ''}.</p>` : '';
  const r = await modal('New sub-account', `<p class="muted small">A separate workspace for another business: its own people, pages, emails and dashboard.</p>${cost}
    <label class="f">Business name<input name="name" required placeholder="e.g. Corner Bakery"></label>
    <label class="f">What kind of business?<select name="business_type">${BUSINESS_OPTIONS}</select></label>
    <label class="f" data-snappick hidden>Start from a snapshot <span class="hint">optional: pages, follow-ups, products, calendar and AI set up for you</span><select name="snapshot"><option value="">— Start empty —</option></select></label>`,
  { submit: 'Create and switch', onSubmit: async (v) => {
    const made = await api('POST', '/api/accounts', { name: v.name, business_type: v.business_type, switch: true });
    if (v.snapshot) await api('POST', `/api/snapshots/${v.snapshot}/apply`, { to_account: made.id });
    return made;
  } });
  if (r) { state.me = await api('GET', '/api/me'); toast(`Created ${state.me.account.name}`); location.hash = '#/'; route(); }
}

// Photo upload: pictures are shrunk in the browser (longest side 2000px)
// before sending, so even big phone photos upload quickly. GIFs are sent as
// they are to keep any animation.
async function uploadImage(file) {
  if (!file || !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error('Use a JPG, PNG, WebP or GIF picture');
  let blob = file;
  if (file.type !== 'image/gif') {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
    const out = await new Promise((r) => canvas.toBlob(r, type, 0.86));
    if (out && out.size < file.size) blob = out; // keep the original if it was already smaller
  }
  return (await uploadFile(blob)).url;
}

// Any file (PDF, picture, ZIP, MP3, MP4). Up to 4 MB goes through the app; bigger
// files, up to 500 MB, go straight to file storage through a one-time upload slot.
// Big PDFs (often from Canva) are mostly photos. Before uploading, Rilly can make them
// smaller in the browser, in two steps:
//  1. shrink the photos inside to screen size: text, links and layout stay exactly as they are;
//  2. only if it's still too big: turn each page into a picture (much smaller, but text
//     can no longer be selected and links stop working).
// The PDF tools load from /vendor only when needed.
const PDF_SHRINK_FROM = 15 * 1024 * 1024; // files above this get step 1
const UPLOAD_MAX = 500 * 1024 * 1024;
async function shrinkPdf(file, { limit = UPLOAD_MAX, onStep = () => {} } = {}) {
  const lib = await import('/vendor/pdf-lib.esm.min.js');
  const { PDFDocument, PDFName, PDFNumber, PDFRawStream } = lib;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const MAX_SIDE = 1600;
  const images = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream
    && o.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')
    && String(o.dict.get(PDFName.of('Filter')) || '') === '/DCTDecode'
    && String(o.dict.get(PDFName.of('ColorSpace')) || '') !== '/DeviceCMYK');
  let done = 0;
  for (const [ref, img] of images) {
    onStep(`Making photos smaller… ${Math.round((done++ / images.length) * 100)}%`);
    try {
      const bmp = await createImageBitmap(new Blob([img.contents], { type: 'image/jpeg' }));
      const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
      const out = new Uint8Array(await (await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.78))).arrayBuffer());
      if (out.length >= img.contents.length) continue; // already small: leave it alone
      const dict = img.dict.clone(doc.context);
      dict.set(PDFName.of('Width'), PDFNumber.of(w)); dict.set(PDFName.of('Height'), PDFNumber.of(h));
      dict.set(PDFName.of('ColorSpace'), PDFName.of(img.dict.get(PDFName.of('ColorSpace')) === PDFName.of('DeviceGray') ? 'DeviceGray' : 'DeviceRGB'));
      dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
      dict.delete(PDFName.of('DecodeParms')); dict.delete(PDFName.of('Decode'));
      doc.context.assign(ref, PDFRawStream.of(dict, out));
    } catch { /* a photo the browser can't read stays as it was */ }
  }
  onStep('Saving…');
  let result = new File([await doc.save({ useObjectStreams: true })], file.name, { type: 'application/pdf' });
  let pagesAsPictures = false;
  if (result.size > limit) {
    // Step 2: pages as pictures.
    const pdfjs = await import('/vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
    const src = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    const outDoc = await PDFDocument.create();
    for (let n = 1; n <= src.numPages; n++) {
      onStep(`Turning pages into pictures… ${n} of ${src.numPages}`);
      const page = await src.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(2, 1400 / base.width) });
      const canvas = document.createElement('canvas'); canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const jpg = await outDoc.embedJpg(new Uint8Array(await (await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.72))).arrayBuffer()));
      outDoc.addPage([base.width, base.height]).drawImage(jpg, { x: 0, y: 0, width: base.width, height: base.height });
    }
    result = new File([await outDoc.save()], file.name, { type: 'application/pdf' });
    pagesAsPictures = true;
  }
  return { file: result.size < file.size ? result : file, before: file.size, after: Math.min(result.size, file.size), pagesAsPictures: pagesAsPictures && result.size < file.size };
}
// The first page of a PDF as a JPEG (a guide's real cover). PDF.js loads only when needed.
async function pdfCoverImage(file, width = 900) {
  const pdfjs = await import('/vendor/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const page = await doc.getPage(1);
  const base = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement('canvas'); canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
  return new File([blob], 'cover.jpg', { type: 'image/jpeg' });
}
const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;

const FILE_ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp,image/gif,.zip,application/zip,audio/mpeg,.mp3,video/mp4,.mp4';
// For a big PDF, the owner chooses: smaller for fast downloads (the default), or
// exactly as it is for printing. Returns 'screen', 'print', or null if they cancel.
async function askPdfQuality(file) {
  const tooBig = file.size > UPLOAD_MAX;
  const r = await modal('How will people use this PDF?', `<p class="muted">“${esc(file.name)}” is ${mb(file.size)}. Big files download slowly, especially on phones.</p>
    <div class="quality-pick" role="radiogroup">
      <label class="tpl on"><input type="radio" name="quality" value="screen" checked class="sr"><b>Reading on a screen <span class="pill ok">Recommended</span></b>
        <span class="muted small">We make it smaller before it uploads, so it opens fast on any phone. Text, links and layout stay exactly the same; photos are sized for screens.</span></label>
      <label class="tpl ${tooBig ? 'off' : ''}"><input type="radio" name="quality" value="print" class="sr" ${tooBig ? 'disabled' : ''}><b>Printing at full quality</b>
        <span class="muted small">${tooBig ? `Over ${mb(UPLOAD_MAX)}, so it can’t be uploaded as it is. Put it on Google Drive or Dropbox and paste the link instead.` : `Uploaded exactly as it is (${mb(file.size)}). Takes longer to download. Tip: a Google Drive or Dropbox link works well for print files too.`}</span></label>
    </div>`, { submit: 'Upload' });
  return r ? r.quality || 'screen' : null;
}

async function uploadFile(file, onProgress = () => {}, { onStep = () => {} } = {}) {
  // Big PDFs: the owner picks screen (made smaller first, see shrinkPdf) or print (as it is).
  if ((file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) && file.size > PDF_SHRINK_FROM) {
    const quality = await askPdfQuality(file);
    if (!quality) throw new Error('Upload cancelled');
    if (quality === 'screen') {
      try {
        const s = await shrinkPdf(file, { onStep });
        if (s.after < s.before * 0.9) {
          toast(s.pagesAsPictures
            ? `Made your PDF fit: ${mb(s.before)} → ${mb(s.after)}. To fit, its pages became pictures, so text can’t be selected and links won’t work. For the original, paste a link to it instead.`
            : `Made your PDF smaller for fast downloads: ${mb(s.before)} → ${mb(s.after)}. Text and links are unchanged; photos are sized for screens.`);
          file = s.file;
        }
      } catch (e) { console.warn('PDF shrink skipped:', e); }
    }
  }
  // Browsers name some types differently (Windows calls a ZIP x-zip-compressed).
  const type = ({ 'application/x-zip-compressed': 'application/zip', 'application/x-zip': 'application/zip', 'audio/mp3': 'audio/mpeg' })[file.type]
    || file.type || ({ zip: 'application/zip', mp3: 'audio/mpeg', mp4: 'video/mp4', pdf: 'application/pdf' })[file.name.split('.').pop().toLowerCase()] || '';
  if (file.size <= 4 * 1024 * 1024) {
    const res = await fetch('/api/uploads', { method: 'POST', headers: { 'Content-Type': type }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data;
  }
  if (file.size > UPLOAD_MAX) throw new Error('That file is over 500 MB. Paste a link to it instead (Google Drive, Dropbox, YouTube…).');
  const slot = await api('POST', '/api/uploads/large', { type, size: file.size });
  const signed = await fetch(slot.slot, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: slot.token }) }).then((r) => r.json().then((d) => (r.ok ? d : Promise.reject(new Error(d.error || 'Upload failed')))));
  // XMLHttpRequest, so a big file can show how far along it is.
  await new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', signed.url);
    x.setRequestHeader('Content-Type', type);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => (x.status < 300 ? resolve() : reject(new Error('Upload failed. Check your connection and try again.')));
    x.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
    x.send(file);
  });
  return api('POST', `/api/uploads/large/${encodeURIComponent(slot.token)}/done`);
}

// What a text costs, shown before it's sent: parts of 160 plain characters (70 with emoji), about 1.1¢ each.
function smsParts(body) {
  const s = String(body || ''); if (!s) return 0;
  // eslint-disable-next-line no-control-regex
  const plain = /^[\x0A\x0D\x20-\x7E£¥èéùìòÇØøÅå_ÆæßÉ¡ÄÖÑÜ§¿äöñüà€^{}\\[~\]|]*$/.test(s);
  const len = [...s].length, [one, many] = plain ? [160, 153] : [70, 67];
  return len <= one ? 1 : Math.ceil(len / many);
}
const smsCostLine = (body) => { const n = smsParts(body); return n ? `${n} text${n === 1 ? '' : 's'} long · about ${(n * 1.1).toFixed(1)}¢ each person` : 'about 1¢ a text'; };

// Help from inside the app: what you were doing travels with the question (the page you're on and
// any recent error), so nobody has to explain it twice. An answer comes back straight away when it can.
const RECENT_ERRORS = [];
addEventListener('error', (e) => { RECENT_ERRORS.push(String(e.message || '').slice(0, 200)); RECENT_ERRORS.splice(0, RECENT_ERRORS.length - 5); });
addEventListener('unhandledrejection', (e) => { RECENT_ERRORS.push(String(e.reason?.message || e.reason || '').slice(0, 200)); RECENT_ERRORS.splice(0, RECENT_ERRORS.length - 5); });
async function askForHelp() {
  const r = await modal('Stuck? Ask here', `<label class="f">What are you trying to do? <textarea name="question" rows="4" required placeholder="e.g. How do I send people to a thank-you page after they buy?"></textarea></label>
    <p class="hint">We include the screen you’re on so you don’t have to explain where you are.</p>`, { submit: 'Ask',
    onSubmit: (v) => api('POST', '/api/help', { question: v.question, page: location.hash, errors: RECENT_ERRORS.join('\n') }) });
  if (!r) return;
  modal('Here’s what we found', `<div class="help-ans">${esc(r.answer)}</div>${r.passed && !/real person/.test(r.answer) ? '<p class="hint">A person will also follow up by email.</p>' : ''}`, { submit: 'Thanks' });
}

// View as client: switch into the client's business and see it the way they do (no agency tools), read-only.
const viewingAsClient = () => { try { return sessionStorage.getItem('rillyViewAs') === 'client'; } catch { return false; } };
async function viewAsClient(accountId) {
  try { sessionStorage.setItem('rillyViewAs', 'client'); sessionStorage.setItem('rillyViewFrom', String(state.me.account.id)); } catch { /* private mode */ }
  await api('POST', `/api/accounts/${accountId}/switch`).catch(() => {});
  state.me = await api('GET', '/api/me'); location.hash = '#/'; route();
}
async function exitClientView() {
  let from = null; try { from = sessionStorage.getItem('rillyViewFrom'); sessionStorage.removeItem('rillyViewAs'); sessionStorage.removeItem('rillyViewFrom'); } catch { /* ignore */ }
  if (from) await api('POST', `/api/accounts/${from}/switch`).catch(() => {});
  state.me = await api('GET', '/api/me'); toast('Back to your view'); route();
}
