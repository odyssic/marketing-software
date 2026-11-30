'use strict';

// ---------------- Settings ----------------
function viewSettings() {
  const a = state.me.account;
  shell('settings', `
    <div class="head"><h1>Settings</h1></div>
    ${state.me.billing?.enabled && state.me.role === 'owner' ? planCardHtml() : ''}
    <form class="card" style="max-width:560px" data-form>
      <h2>This business</h2>
      <label class="f">Business name<input name="name" required value="${esc(a.name)}"></label>
      <h2 style="margin-top:20px">Email sender</h2>
      <label class="f">Sender name <span class="hint">what people see in their inbox</span><input name="from_name" value="${esc(a.from_name || '')}" placeholder="${esc(a.name)}"></label>
      <label class="f">Replies go to <span class="hint">your own email</span><input name="from_email" type="email" value="${esc(a.from_email || '')}"></label>
      <p class="muted small">${state.me.emailLive ? `Email is <b>connected</b>. Emails are sent from Rilly’s verified address under your sender name, and replies come straight to you.` : 'Email is in <b>test mode</b>: messages are saved to Email → Outbox but not delivered.'}</p>
      <label class="check" style="margin:10px 0"><input type="checkbox" data-gravatar ${a.gravatar === 0 ? '' : 'checked'}><span>Show people’s public profile photos <span class="muted small">(from Gravatar, where they have one; looked up by a scrambled form of their email)</span></span></label>
      <div class="err"></div><button class="btn primary">Save settings</button>
    </form>
    <div class="card" style="max-width:560px;margin-top:16px" data-logocard><h2>Logo</h2>
      <p class="muted small">Shown at the top of your pages and in your website’s menu.</p>
      <div class="logo-row">${a.logo_url ? `<img src="${esc(a.logo_url)}" alt="Your logo">` : ''}
        <label class="btn">${icon('camera')} ${a.logo_url ? 'Change logo' : 'Add your logo'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-logofile></label>
        ${a.logo_url ? '<button type="button" class="btn ghost sm" data-logooff>Remove</button>' : ''}</div>
      ${a.brand_color ? `<div class="logo-row" style="margin-top:12px">${(() => { const p = paletteFrom(a.brand_color, 'My brand', a.brand_color2); return [p.band, p.accent, p.bg].map((c) => `<span class="swatch-lg" style="background:${c}"></span>`).join(''); })()}
        <button type="button" class="btn sm" data-palapply>${icon('sparkle')} Use these colours on all my pages</button></div>` : ''}</div>
    <form class="card" style="max-width:560px;margin-top:16px" data-business>
      <h2>Kind of business</h2>
      <p class="muted small">Sets the starting follow-ups and which sections you see. Nothing is deleted when you change it.</p>
      <label class="f">This business is a<select name="business_type"><option value="">— Choose —</option>${BUSINESS_TYPES_UI.map(([k, l]) => `<option value="${k}" ${a.business_type === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="f">What you use <span class="hint">switched-off features leave the menus; anything you’ve already started stays</span>
        ${state.me.sections.map((x) => [x.key, x.label, x.hint]).map(([k, l, h]) => `<label class="check"><input type="checkbox" name="show" value="${k}" ${(a.hidden_sections || []).includes(k) ? '' : 'checked'}> <b>${l}</b> <span class="muted small">${h}</span></label>`).join('')}</div>
      <button class="btn primary">Save</button>
    </form>
    <form class="card" style="max-width:560px;margin-top:16px" data-reviews>
      <h2>Reviews</h2>
      <p class="muted small">Paste your Google review link (Google Business Profile → <b>Ask for reviews</b> → copy link), or any review page. Rilly asks each customer once, at the right moment, for a star rating and a few words. Their words land in <a href="#/people/testimonials">Testimonials</a> for you to approve, and everyone is offered your Google review button.</p>
      <label class="f">Review link<input name="review_url" type="url" value="${esc(a.review_url || '')}" placeholder="https://g.page/r/…/review"></label>
      <label class="check"><input type="checkbox" name="after_booking" ${a.review_after_booking === 0 ? '' : 'checked'}> A few hours after an appointment</label>
      <label class="check"><input type="checkbox" name="after_purchase" ${a.review_after_purchase === 0 ? '' : 'checked'}> Five days after a purchase</label>
      <p class="hint">At most once every 90 days per person, and never to anyone who unsubscribed.</p>
      <div class="err"></div><button class="btn primary">Save</button>
    </form>
    <div class="card" style="max-width:560px;margin-top:16px" data-salesstyle>
      <h2>Sales style</h2>
      <p class="muted small">How hard your pages, follow-ups and drafts push. Gentle informs and invites; Direct is bold and action-first. At every level: no fake deadlines, no made-up scarcity.</p>
      <input type="range" min="1" max="5" step="1" value="${a.sales_style || 3}" data-stylerange aria-label="Sales style, gentle to direct" style="width:100%">
      <div class="style-ends"><span>Gentle</span><b data-stylelabel>${['', 'Gentle', 'Soft', 'Balanced', 'Confident', 'Direct'][a.sales_style || 3]}</b><span>Direct</span></div>
      <p class="hint">Applies to drafts and checkout reminders now, and to the words and pacing of new pages and follow-ups.</p></div>
    <form class="card" style="max-width:560px;margin-top:16px" data-voice>
      <h2>Your voice</h2>
      <p class="muted small">Paste 3 to 5 things you’ve written (an email, a product description, a post). Drafts copy your tone, not your words. ${state.me.aiLive ? '' : '<b>AI drafting isn’t connected</b> (set ANTHROPIC_API_KEY on the server), so drafts are templates for now.'}</p>
      ${[0, 1, 2, 3, 4].map((i) => `<label class="f">Sample ${i + 1}${i >= 3 ? ' <span class="hint">optional</span>' : ''}<textarea name="s${i}" rows="3">${esc(JSON.parse(a.voice_samples || '[]')[i] || '')}</textarea></label>`).join('')}
      <label class="f">Tone notes <span class="hint">e.g. “warm, a bit dry, never salesy, short sentences”</span><input name="notes" value="${esc(a.voice_notes || '')}"></label>
      <button class="btn primary">Save voice</button>
    </form>
    <div class="card" style="max-width:560px;margin-top:16px" data-digestcard>
      <h2>Weekly digest</h2>
      <p class="muted small">The only alert ${BRAND} sends: one email a week with what happened this week, how each area is doing, this week’s move and any inquiries older than 14 days. No push notifications.</p>
      <div class="row"><label class="f" style="margin:0">Send it on<select data-digestday>${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => `<option value="${i}" ${a.digest_day === i ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
        <button class="btn" data-digestpreview type="button">Preview</button><button class="btn" data-digestsend type="button">Send me one now</button></div>
    </div>
    <div class="card" style="max-width:560px;margin-top:16px" data-senddomain hidden></div>
    <div class="card" style="max-width:560px;margin-top:16px" data-sigcard><h2>Email signatures</h2>
      <p class="muted small">Design a signature once and it goes on your emails: newsletters, follow-ups and Inbox replies.</p>
      <div data-sigsummary class="muted small">Loading…</div>
      <button type="button" class="btn" data-sigmanage style="margin-top:8px">${icon('pencil')} Make or edit signatures</button></div>
    <div class="card" style="max-width:560px;margin-top:16px" data-assistant><h2>AI assistant</h2><p class="muted small">Loading…</p></div>
    <form class="card" style="max-width:560px;margin-top:16px" data-texting><h2>Texting and calls</h2><p class="muted small">Loading…</p></form>
    <form class="card" style="max-width:560px;margin-top:16px" data-chat><h2>Website chat</h2><p class="muted small">Loading…</p></form>
    <form class="card" style="max-width:560px;margin-top:16px" data-handle><h2>Customer login address</h2>
      <p class="muted small">Where customers sign in to see their courses, orders, community and partner page.</p>
      <label class="f">Short name<span class="row" style="gap:6px;align-items:center;flex-wrap:nowrap"><span class="muted small" style="white-space:nowrap">${esc(location.host)}/my/</span><input name="handle" value="${esc(state.me.account.handle || '')}" maxlength="40" pattern="[a-zA-Z0-9-]{3,40}" required></span></label>
      <div class="err"></div><button class="btn primary">Save</button></form>
    <form class="card" style="max-width:560px;margin-top:16px" data-pagecode><h2>Tracking and custom CSS</h2><p class="muted small">Loading…</p></form>
    <div class="card" style="max-width:560px;margin-top:16px" data-watch><h2>Daily checkout check</h2><p class="muted small">Loading…</p></div>
    <form class="card" style="max-width:560px;margin-top:16px" data-domain>
      <h2>Your domain</h2>
      <p class="muted small">Connect it once for the whole business. The home website opens at the domain; every other website or page lives at /its-name. A flow can also have a domain of its own (a book or product at fieldguide.com): open the flow, then ⋯ → Give it its own domain.</p>
      <label class="f">Domain<input name="domain" value="${esc(a.domain || '')}" placeholder="www.yourbusiness.com"></label>
      <label class="f">Home website<select name="home_funnel_id" data-homes><option value="">— Pick one —</option></select></label>
      <details class="hint"><summary>How to connect it</summary><ol style="padding-left:18px;margin:6px 0">
        <li>At your domain registrar, point a <b>CNAME</b> for <b>www</b> at <b>${esc(new URL(state.me.baseUrl).hostname)}</b>.</li>
        <li>In Netlify → Domain management, add the domain as an alias (HTTPS is automatic).</li><li>Save here and publish your pages.</li></ol></details>
      <div class="err"></div><button class="btn primary">Save domain</button>
    </form>
    ${state.me.role === 'owner' ? '<form class="card" style="max-width:560px;margin-top:16px" data-agency><h2>Your agency brand</h2><p class="muted small">Loading…</p></form>' : ''}
    <form class="card" style="max-width:560px;margin-top:16px" data-report><h2>Monthly report</h2><p class="muted small">Loading…</p></form>
    <div class="card" style="max-width:560px;margin-top:16px" data-integrations><h2>Connect other apps</h2><p class="muted small">Loading…</p></div>
    <div class="card" style="max-width:560px;margin-top:16px" data-team><h2>People with access</h2><p class="muted small">Loading…</p></div>
    <div class="card" style="max-width:560px;margin-top:16px" data-subs>
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">Sub-accounts</h2><button class="btn sm primary" data-newsub>${icon('plus')} New sub-account</button></div>
      <p class="muted small">One workspace per business. Each has its own people, pages, emails and dashboard.</p>
      <div data-sublist class="muted small">Loading…</div>
    </div>
    <div class="card" style="max-width:560px;margin-top:16px" data-snapshots><h2>Snapshots</h2><p class="muted small">Loading…</p></div>
    <div class="card" style="max-width:560px;margin-top:16px" data-usage hidden></div>
    <div class="card" style="max-width:560px;margin-top:16px" data-datacard>
      <h2>Your data</h2>
      <p class="muted small">Download everything (people, events, orders, subscriptions, campaigns, pages, deals) at any time.</p>
      <div class="row"><a class="btn" href="/api/export.zip">${icon('download')} Every table as CSV (.zip)</a><a class="btn" href="/api/export.json">${icon('download')} Everything as JSON</a></div>
    </div>
    <form class="card" style="max-width:560px;margin-top:16px" data-stripe>
      <h2>Payments (Stripe)</h2>
      <p class="small">Status: ${state.me.payments.connected ? `<span class="pill ok">connected${state.me.payments.testKey ? ' · test key' : ''}</span> key ${esc(state.me.payments.keyHint)}`
        : '<span class="pill warn">not connected</span> checkouts run in test mode'}</p>
      ${!state.me.payments.connected && state.me.payments.canLogin ? `<button type="button" class="btn primary big stripe-login" data-stripelogin>Log in with Stripe</button>
        <p class="muted small" style="text-align:center">or sign up there, it’s free. Nothing to copy.</p>
        <details class="stripe-manual"><summary class="small">Paste a key instead</summary>` : ''}
      ${state.me.payments.connected ? '' : `<ol class="stripe-steps">
        <li><a class="btn" href="https://dashboard.stripe.com/apikeys" target="_blank" rel="noopener">${icon('external')} Open my Stripe keys</a>
          <span class="muted small">Log in to Stripe (or sign up, it’s free). Next to <b>Secret key</b>, click <b>Reveal</b> and copy it.</span></li>
        <li>Paste it here and press <b>Connect</b>. Rilly sets up the rest in your Stripe account.</li></ol>`}
      <label class="f">${state.me.payments.connected ? 'Replace the key' : 'Secret key'}
        <input name="secretKey" type="password" autocomplete="off" placeholder="${state.me.payments.connected ? 'Paste a new key to replace it' : 'sk_live_… (or sk_test_… to try it out)'}"></label>
      ${!state.me.payments.connected && state.me.payments.canLogin ? '</details>' : ''}
      ${state.me.payments.connected && !state.me.payments.webhookSecretSet ? `<p class="hint">${icon('alert')} Paid orders are confirmed when buyers return to your page. To confirm them even if they close the tab, paste your key again (Rilly adds the webhook), or set it up yourself below.</p>` : ''}
      <details class="stripe-manual" ${state.me.payments.connected && !state.me.payments.webhookSecretSet ? 'open' : ''}><summary class="small">Set up the webhook yourself</summary>
        <p class="hint">Only needed if Rilly couldn’t add it for you. In Stripe → Developers → Webhooks, add an endpoint for <b>checkout.session.completed</b> pointing to:</p>
        <div class="copy" style="margin-bottom:10px"><input readonly aria-label="Webhook address" value="${esc(state.me.payments.webhookUrl)}"><button type="button" class="btn" data-copy="${esc(state.me.payments.webhookUrl)}">Copy</button></div>
        <label class="f">Its signing secret<input name="webhookSecret" type="password" autocomplete="off" placeholder="${state.me.payments.webhookSecretSet ? 'Saved. Paste a new one to replace it' : 'whsec_…'}"></label></details>
      <label class="check" style="margin:4px 0 12px"><input type="checkbox" data-recover ${state.me.account.recover_checkouts === 0 ? '' : 'checked'}> Remind people who start checking out but don’t finish <span class="muted small">(an hour later, and once more a day later)</span></label>
      <div data-recover-coupon></div>
      <div class="err"></div>
      <div class="row"><button class="btn ${state.me.payments.canLogin && !state.me.payments.connected ? '' : 'primary'}">${state.me.payments.connected ? 'Save payment settings' : state.me.payments.canLogin ? 'Save' : 'Connect'}</button>
        ${state.me.payments.connected ? '<button type="button" class="btn danger" data-disconnect>Disconnect</button>' : ''}</div>
    </form>`);
  bindCopy();
  $('[data-newsub]').onclick = newSubAccount;
  $('[data-handle]').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    try { const r = await api('PUT', '/api/account/handle', { handle: f.handle.value }); state.me = await api('GET', '/api/me'); f.handle.value = r.handle; $('.err', f).textContent = ''; toast(`Customers sign in at /my/${r.handle}`); }
    catch (err) { $('.err', f).textContent = err.message; }
  };
  $('[data-reviews]').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    try { await api('PUT', '/api/account/reviews', { review_url: f.review_url.value, after_booking: f.after_booking.checked, after_purchase: f.after_purchase.checked }); state.me = await api('GET', '/api/me'); toast(f.review_url.value ? 'Review requests on' : 'Saved'); }
    catch (err) { $('.err', f).textContent = err.message; }
  };
  $('[data-gravatar]').onchange = async (e) => { await api('PUT', '/api/account/gravatar', { on: e.target.checked }); state.me = await api('GET', '/api/me'); toast(e.target.checked ? 'Profile photos on' : 'Profile photos off'); };
  couponsRecoveryPicker($('[data-recover-coupon]'));
  $('[data-recover]').onchange = async (e) => { await api('PUT', '/api/account/recovery', { on: e.target.checked }); state.me = await api('GET', '/api/me'); toast(e.target.checked ? 'Checkout reminders on' : 'Checkout reminders off'); };
  $('[data-logofile]').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      toast('Uploading logo…');
      const logo = await uploadImage(file);
      const cols = await setupColorsFrom(logo).catch(() => ({}));
      await api('PUT', '/api/account/logo', { logo, ...cols });
      state.me = await api('GET', '/api/me'); toast('Logo saved, with colours to match'); viewSettings();
    } catch (err) { toast(err.message, true); }
  };
  const pa = $('[data-palapply]');
  if (pa) pa.onclick = async () => {
    try {
      const r = await api('POST', '/api/account/palette/apply');
      undoToast(`Your colours are on ${r.pages} page${r.pages === 1 ? '' : 's'}`, async () => { await api('POST', '/api/account/palette/restore', { before: r.before }); toast('Pages put back'); });
    } catch (err) { toast(err.message, true); }
  };
  const lo = $('[data-logooff]');
  if (lo) lo.onclick = async () => {
    const before = state.me.account.logo_url;
    await api('PUT', '/api/account/logo', { logo: '' }); state.me = await api('GET', '/api/me'); viewSettings();
    undoToast('Logo removed', async () => { await api('PUT', '/api/account/logo', { logo: before }); state.me = await api('GET', '/api/me'); viewSettings(); });
  };
  const bizForm = $('[data-business]');
  // Picking a type suggests its usual sections; the boxes can still be changed.
  bizForm.business_type.onchange = () => {
    const t = state.me.businessTypes.find((x) => x.key === bizForm.business_type.value);
    if (t) $$('[name="show"]', bizForm).forEach((c) => { c.checked = !t.hide.includes(c.value); });
  };
  bizForm.onsubmit = async (e) => {
    e.preventDefault();
    const shown = $$('[name="show"]:checked', bizForm).map((c) => c.value);
    await api('PUT', '/api/account/business', { business_type: bizForm.business_type.value, hidden_sections: state.me.sections.map((x) => x.key).filter((k) => !shown.includes(k)) });
    state.me = await api('GET', '/api/me'); toast('Saved'); viewSettings();
  };
  Promise.all([api('GET', '/api/websites'), api('GET', '/api/funnels')]).finally(() => setTimeout(() => trackDirty($('[data-domain]')))).then(([sites, funnels]) => {
    $('[data-homes]').innerHTML += [...sites, ...funnels].map((x) => `<option value="${x.id}" ${a.home_funnel_id === x.id ? 'selected' : ''}>${esc(x.name)} (${x.kind === 'website' ? 'website' : 'funnel'})</option>`).join('');
  });
  $('[data-domain]').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('PUT', '/api/account/domain', Object.fromEntries(new FormData(e.target))); state.me = await api('GET', '/api/me'); toast('Domain saved'); } catch (err) { $('.err', e.target).textContent = err.message; }
  };
  $('[data-digestday]').onchange = async (e) => { const r = await api('PUT', '/api/account/digest', { day: Number(e.target.value) }); state.me = await api('GET', '/api/me'); toast(`Digest moves to ${r.day}s`); };
  $('[data-digestpreview]').onclick = async () => { const d = await api('GET', '/api/digest/preview'); modal(d.subject, `<pre class="mail" style="max-height:60vh">${esc(d.text)}</pre>`, { submit: 'Close' }); };
  $('[data-digestsend]').onclick = async () => { const r = await api('POST', '/api/digest/send'); toast(`Sent to ${r.to}${r.status === 'logged' ? ' (dev mode: see Email → Outbox)' : ''}`); };
  const sr = $('[data-stylerange]');
  sr.oninput = () => { $('[data-stylelabel]').textContent = ['', 'Gentle', 'Soft', 'Balanced', 'Confident', 'Direct'][sr.value]; };
  sr.onchange = async () => { await api('PUT', '/api/account/sales-style', { style: Number(sr.value) }); state.me.account.sales_style = Number(sr.value); toast(`Sales style: ${$('[data-stylelabel]').textContent}`); };
  $('[data-voice]').onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    const r = await api('PUT', '/api/account/voice', { samples: [0, 1, 2, 3, 4].map((i) => v[`s${i}`]), notes: v.notes });
    state.me = await api('GET', '/api/me');
    toast(r.samples >= 3 ? 'Voice saved' : `Voice saved. Add ${3 - r.samples} more sample${3 - r.samples === 1 ? '' : 's'} for the best match`);
  };
  api('GET', '/api/accounts').then(({ accounts, current }) => {
    $('[data-sublist]').innerHTML = accounts.map((a) => `<div class="li"><span><b style="color:var(--text)">${esc(a.name)}</b>
      ${a.id === current ? ' <span class="pill ok">current</span>' : ''}<br>${a.people} people · ${a.funnels} funnels</span>
      <span class="row">${a.id === current ? '' : `<button class="btn sm" data-sw="${a.id}">Switch</button>`}${accounts.length > 1 && a.role === 'owner' ? `<button class="btn sm ghost" data-viewas="${a.id}" title="See it exactly as your client does, read-only">${icon('eye')} View as client</button>` : ''}
      ${accounts.length > 1 ? `<button class="btn sm danger" data-delacct="${a.id}">Delete</button>` : ''}</span></div>`).join('');
    $$('[data-sw]').forEach((b) => { b.onclick = () => switchAccount(Number(b.dataset.sw)); });
    $$('[data-viewas]').forEach((b) => { b.onclick = () => viewAsClient(Number(b.dataset.viewas)); });
    $$('[data-delacct]').forEach((b) => { b.onclick = async () => {
      const a = accounts.find((x) => x.id === Number(b.dataset.delacct));
      const r = await modal(`Delete ${a.name}?`, `<p>This permanently deletes <b>${esc(a.name)}</b> and everything in it: ${a.people} people, ${a.funnels} funnels, emails, orders and deals. It can’t be undone.</p>
        <p class="small">Export its data first from “Your data” while it’s the current sub-account.</p>
        <label class="f">Type <b>${esc(a.name)}</b> to confirm<input name="confirm" autocomplete="off" required></label>`,
      { submit: 'Delete forever', danger: true, onSubmit: (v) => api('DELETE', `/api/accounts/${a.id}`, v) });
      if (r) { state.me = await api('GET', '/api/me'); toast(`Deleted ${a.name}`); viewSettings(); }
    }; });
  });
  const saveStripe = async (body, form) => {
    try {
      const r = await api('PUT', '/api/account/stripe', body);
      state.me = await api('GET', '/api/me');
      toast(body.disconnect ? 'Stripe disconnected' : body.secretKey ? `Stripe connected${r.name ? `: ${r.name}` : ''}${r.webhook ? '' : '. One more step below'}` : 'Payment settings saved');
      viewSettings();
    } catch (err) { $('.err', form).textContent = err.message; }
  };
  const sl = $('[data-stripelogin]');
  if (sl) sl.onclick = async () => { sl.disabled = true; try { location.href = (await api('POST', '/api/account/stripe/connect')).url; } catch (e) { toast(e.message, true); sl.disabled = false; } };
  if (/[?&]stripe=connected/.test(location.hash)) { history.replaceState(history.state, '', '#/settings'); toast('Stripe connected. Real payments are on'); setTimeout(() => $('#set-payments')?.scrollIntoView({ block: 'start' })); }
  $('[data-stripe]').onsubmit = (e) => { e.preventDefault(); saveStripe(Object.fromEntries(new FormData(e.target)), e.target); };
  const dc = $('[data-disconnect]');
  if (dc) dc.onclick = async () => { if (await confirmBox('Disconnect Stripe?', 'Checkouts will switch to test mode until you connect again.', 'Disconnect')) saveStripe({ disconnect: true }, $('[data-stripe]')); };
  $('[data-form]').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('PUT', '/api/account', Object.fromEntries(new FormData(e.target)));
      state.me = await api('GET', '/api/me');
      toast('Settings saved'); viewSettings();
    } catch (err) { $('.err').textContent = err.message; }
  };
  const sigSummary = async () => {
    const s = await loadSignatures(true);
    const box = $('[data-sigsummary]'); if (!box) return;
    const def = s.list.find((x) => x.id === s.default);
    box.innerHTML = def ? `<div class="sig-mini">${signatureHtml(def)}</div><div style="margin-top:6px">${s.list.length} saved · this one goes on new emails</div>` : 'None yet.';
  };
  sigSummary();
  $('[data-sigmanage]').onclick = async () => { const s = await loadSignatures(true); if (s.list.length) manageSignatures(sigSummary); else { await editSignature(); sigSummary(); } };
  ['[data-form]', '[data-business]', '[data-reviews]', '[data-voice]', '[data-stripe]'].forEach((sel) => trackDirty($(sel)));
  groupSettings();
  loadSendDomain();
  loadPageCode();
  loadTeam();
  loadIntegrations();
  loadClientReport();
  loadAgencyBrand();
  bindPlanCard();
  confirmPlanReturn();
  if (/[?&]plan=1/.test(location.hash)) setTimeout(() => $('#set-plan')?.scrollIntoView({ block: 'start' }));
  { const m = location.hash.match(/[?&]s=([a-z]+)/); if (m) setTimeout(() => $(`#set-${m[1]}`)?.scrollIntoView({ block: 'start' }), 50); }
  loadTextingSettings();
  loadAssistant();
  loadSnapshots();
  loadUsage();
  loadWatchdog();
  loadChatSettings();
}

// Texting and calls: the workspace's number, where calls ring, the missed-call text,
// and the business details US carriers ask for before a business can text (10DLC).
async function loadTextingSettings() {
  const form = $('[data-texting]');
  if (!form) return;
  let t;
  try { t = await api('GET', '/api/account/texting'); } catch { form.innerHTML = '<h2>Texting and calls</h2><p class="muted small">Couldn’t load.</p>'; return; }
  const b = t.brand || {};
  // Sensible starting values from what Rilly already knows; the browser can autofill the rest.
  const site = state.me.account.domain ? `https://${state.me.account.domain}` : '';
  const start = { contact_name: state.me.user.name || '', contact_email: state.me.user.email || '', contact_phone: t.forward_to || '', website: site, legal_name: state.me.account.name };
  const AC = { legal_name: 'organization', address: 'street-address', website: 'url', contact_name: 'name', contact_email: 'email', contact_phone: 'tel' };
  const TYPE = { website: 'url', contact_email: 'email', contact_phone: 'tel' };
  const bf = (k, label, ph = '', hint = '') => `<label class="f">${label}${hint ? ` <span class="hint">${hint}</span>` : ''}<input name="b_${k}" value="${esc(b[k] ?? start[k] ?? '')}" placeholder="${esc(ph)}"${AC[k] ? ` autocomplete="${AC[k]}"` : ''}${TYPE[k] ? ` type="${TYPE[k]}"` : ''}></label>`;
  form.innerHTML = `<h2>Texting and calls</h2>
    <p class="small">Status: ${t.live && t.sms_number ? '<span class="pill ok">on</span> texts and calls go through your number' : t.sms_number ? '<span class="pill warn">test mode</span> texts are saved in the Inbox but not sent yet' : '<span class="pill">not set up</span>'}</p>
    <p class="muted small">Give customers one number to text or call. Texts and calls land in your Inbox; when you miss a call, ${BRAND} texts them straight back so you don’t lose the job.</p>
    ${t.live ? `<div class="getnum">${t.sms_number ? `<span>Your number: <b>${esc(t.sms_number)}</b></span><button type="button" class="btn sm" data-getnum>Get a different number</button>`
      : `<button type="button" class="btn primary" data-getnum>${icon('phone')} Get a number</button><span class="muted small">A local number for this business, ready in a minute.</span>`}</div>` : ''}
    <details class="hint" ${t.live ? '' : 'open'}><summary>${t.live ? 'I already have a number' : 'Your number'}</summary>
    <label class="f">Your ${BRAND} number <span class="hint">the number customers text and call</span><input name="sms_number" type="tel" value="${esc(t.sms_number)}" placeholder="+1 555 010 0000"></label></details>
    <div class="sms-spend" data-smsspend></div>
    <label class="f">Ring my phone <span class="hint">calls forward here for 20 seconds first</span><input name="forward_to" type="tel" value="${esc(t.forward_to)}" placeholder="Your mobile (leave empty to text every caller back)"></label>
    <label class="f">Missed-call text <span class="hint">sent once per caller every 12 hours</span><textarea name="missed_call_text" rows="2" placeholder="${esc(t.default_text)}">${esc(t.missed_call_text)}</textarea></label>
    <div class="a2p ${esc(t.registration?.status || '')}" ${t.live ? '' : 'hidden'}><b>Texting approval:</b> <span class="pill ${t.registration?.status === 'approved' ? 'ok' : t.registration?.status === 'failed' ? 'bad' : 'warn'}">${esc(t.registration?.label || '')}</span> <span class="muted small">${esc(t.registration?.note || '')}</span></div>
    <details ${t.sms_number && !b.legal_name ? 'open' : ''}><summary><b>Business details for texting approval</b> <span class="muted small">US carriers require these before a business can text (called 10DLC). Approval usually takes 1 to 3 weeks.</span></summary>
      <div class="colors" style="grid-template-columns:1fr 1fr">${bf('legal_name', 'Legal business name', 'As on your tax records')}${bf('ein', 'EIN (tax ID)', '12-3456789', 'sole traders can skip')}</div>
      ${bf('address', 'Business address', 'Street, city, state, ZIP')}${bf('website', 'Website', 'https://')}
      <div class="colors">${bf('contact_name', 'Contact name')}${bf('contact_email', 'Contact email')}${bf('contact_phone', 'Contact phone')}</div>
      ${bf('use_case', 'What you text about', 'e.g. Appointment reminders, replies to customer questions, occasional offers')}
      ${bf('sample', 'A sample text', `e.g. Hi Sam, it’s ${state.me.account.name}. Your appointment is tomorrow at 10am. Reply STOP to opt out.`)}
      ${(t.ready || []).length ? `<div class="a2p-ready"><p class="small"><b>Ready to apply?</b> <span class="muted">Each rejection costs a fee and a week or two, so check these first.</span></p>
        ${t.ready.map((r) => `<div class="ck ${r.ok ? 'ok' : 'meh'}">${icon(r.ok ? 'check' : 'alert')}<span>${esc(r.text)}</span></div>`).join('')}</div>` : ''}
      <div class="a2p-answers"><p class="small"><b>Ready to paste into the registration form</b> <span class="muted">(Twilio → Messaging → Regulatory compliance)</span></p>
        ${(t.answers || []).map(([k, v]) => `<div class="a2p-row"><span class="muted small">${esc(k)}</span><p>${esc(v)}</p><button type="button" class="btn sm" data-copyans="${esc(v)}">Copy</button></div>`).join('')}
        ${t.optin_page ? '' : '<p class="small warn-text">Carriers want to see where people agree to texts. Add a form with “SMS updates” switched on to a published page.</p>'}
        <p class="small"><a href="${esc(t.terms_url)}" target="_blank" rel="noopener">Your texting terms and privacy page</a> is made for you from these details.</p></div>
    </details>
    ${t.live ? `<details class="hint"><summary>Connecting the number</summary><p>In Twilio, set the number’s “A message comes in” webhook to <code>${esc(t.hooks.sms)}</code> and “A call comes in” to <code>${esc(t.hooks.voice)}</code> (both HTTP POST).</p></details>` : ''}
    <div class="err"></div><button class="btn primary">Save texting</button>`;
  addressSuggest($('[name=b_address]', form));
  // This month's texting spend and the limit that stops automatic texts (no surprise bills).
  api('GET', '/api/account/sms-usage').then((u) => {
    const box = $('[data-smsspend]', form); if (!box) return;
    const money = (c) => `$${(c / 100).toFixed(2)}`;
    const pct = u.cap_cents ? Math.min(100, Math.round((u.used_cents * 100) / u.cap_cents)) : 0;
    box.innerHTML = `<div class="row" style="justify-content:space-between;align-items:baseline"><b>Texting this month</b><span class="small">${money(u.used_cents)}${u.cap_cents ? ` of ${money(u.cap_cents)} limit` : ' · no limit'}</span></div>
      ${u.cap_cents ? `<div class="ob-track"><i style="width:${pct}%;background:${pct >= 80 ? '#d97706' : 'var(--brand)'}"></i></div>` : ''}
      <label class="f" style="margin-top:8px">Monthly limit <span class="hint">automatic texts stop here; your own replies still go. We email you at 80%. 0 = no limit</span>
        <span class="row" style="gap:6px;flex-wrap:nowrap"><span>$</span><input type="number" min="0" step="1" data-smscap value="${u.cap_cents / 100}" style="max-width:120px"><button type="button" class="btn sm" data-smscapsave>Save limit</button></span></label>
      <p class="hint">About ${u.per_text_cents}¢ per text (longer texts and emoji count as more than one).</p>`;
    $('[data-smscapsave]', box).onclick = async () => { try { await api('PUT', '/api/account/sms-cap', { cap: $('[data-smscap]', box).value }); toast('Limit saved'); } catch (e) { toast(e.message, true); } };
  }).catch(() => {});
  const gn = $('[data-getnum]', form); if (gn) gn.onclick = () => getNumber(loadTextingSettings);
  $$('[data-copyans]', form).forEach((btn) => { btn.onclick = async () => { try { await navigator.clipboard.writeText(btn.dataset.copyans); toast('Copied'); } catch { toast('Couldn’t copy; select the text instead', true); } }; });
  // Pre-filled suggestions that were never saved count as something to save.
  trackDirty(form, { dirty: !Object.keys(b).length && Object.values(start).some(Boolean) && Boolean(t.sms_number) });
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form));
    const brand = Object.fromEntries(Object.entries(v).filter(([k]) => k.startsWith('b_')).map(([k, x]) => [k.slice(2), x]));
    try {
      await api('PUT', '/api/account/texting', { sms_number: v.sms_number, forward_to: v.forward_to, missed_call_text: v.missed_call_text, brand });
      toast('Texting saved'); loadTextingSettings();
    } catch (err) { $('.err', form).textContent = err.message; }
  };
}

// Website chat: a bubble on your pages; conversations land in the Inbox.
async function loadChatSettings() {
  const form = $('[data-chat]');
  if (!form) return;
  const c = await api('GET', '/api/account/chat').catch(() => null);
  if (!c) { form.hidden = true; return; }
  form.innerHTML = `<h2>Website chat</h2>
    <p class="muted small">A chat bubble on your pages. Visitors leave their name and email, chats land in your <a href="#/inbox">Inbox</a>, and if they’ve left when you reply, your reply goes by email.</p>
    <label class="check"><input type="checkbox" name="on" ${c.on ? 'checked' : ''}> Show the chat bubble on my ${BRAND} pages</label>
    <label class="f">Greeting<input name="greeting" maxlength="300" value="${esc(c.greeting)}" placeholder="${esc(c.default_greeting)}"></label>
    <details class="hint" ${c.on ? '' : 'hidden'} data-chatsnip><summary>Add it to another website</summary><p class="small">Paste this just before <code>&lt;/body&gt;</code>:</p>
      <div class="row" style="gap:8px"><code style="flex:1;word-break:break-all">${esc(c.snippet)}</code><button type="button" class="btn sm" data-copychat>Copy</button></div></details>
    <div class="err"></div><button class="btn primary">Save chat</button>`;
  trackDirty(form);
  $('[data-copychat]', form).onclick = async () => { try { await navigator.clipboard.writeText(c.snippet); toast('Copied'); } catch { toast('Couldn’t copy; select the text instead', true); } };
  form.onsubmit = async (e) => {
    e.preventDefault();
    try { await api('PUT', '/api/account/chat', { on: form.on.checked, greeting: form.greeting.value }); toast(form.on.checked ? 'Chat is on' : 'Chat is off'); loadChatSettings(); }
    catch (err) { $('.err', form).textContent = err.message; }
  };
}

// Settings in a few short sections with an index, instead of one long scroll.
const SETTINGS_SECTIONS = [
  ['plan', 'Your plan', ['[data-plan]']],
  ['business', 'Business', ['[data-form]', '[data-logocard]', '[data-business]', '[data-salesstyle]', '[data-voice]']],
  ['email', 'Email', ['[data-senddomain]', '[data-sigcard]', '[data-digestcard]', '[data-reviews]']],
  ['assistant', 'AI assistant', ['[data-assistant]']],
  ['texting', 'Texting, calls and chat', ['[data-texting]', '[data-chat]']],
  ['payments', 'Payments', ['[data-stripe]']],
  ['address', 'Website', ['[data-domain]', '[data-handle]', '[data-pagecode]']],
  ['team', 'People with access', ['[data-team]']],
  ['integrations', 'Integrations', ['[data-integrations]']],
  ['report', 'Monthly report', ['[data-report]']],
  ['agency', 'Agency brand', ['[data-agency]']],
  ['workspaces', 'Workspaces and data', ['[data-subs]', '[data-snapshots]', '[data-usage]', '[data-datacard]']],
];
function groupSettings() {
  const main = $('.main');
  const cards = SETTINGS_SECTIONS.map(([, , sels]) => sels.map((x) => $(x)).filter(Boolean));
  const first = cards.flat()[0];
  if (!first) return;
  const wrap = document.createElement('div');
  wrap.className = 'set-layout';
  wrap.innerHTML = `<nav class="set-index" aria-label="Settings sections">${SETTINGS_SECTIONS.filter((x, i) => cards[i].length).map(([id, label]) => `<a href="#set-${id}" data-setlink="${id}">${label}</a>`).join('')}</nav><div class="set-body"></div>`;
  first.before(wrap);
  const body = $('.set-body', wrap);
  SETTINGS_SECTIONS.forEach(([id, label], i) => {
    if (!cards[i].length) return;
    const sec = document.createElement('section');
    sec.id = `set-${id}`; sec.className = 'set-sec';
    sec.innerHTML = `<h2 class="set-h">${label}</h2>`;
    cards[i].forEach((c) => { c.style.marginTop = ''; sec.append(c); });
    body.append(sec);
  });
  // Anything not in a section stays at the end.
  $$('.main > .card, .main > form.card').forEach((c) => body.append(c));
  // Index links scroll without changing the page address.
  $$('[data-setlink]', wrap).forEach((a) => { a.onclick = (e) => { e.preventDefault(); $(`#set-${a.dataset.setlink}`).scrollIntoView({ behavior: 'smooth', block: 'start' }); }; });
  const io = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) $$('[data-setlink]', wrap).forEach((a) => a.classList.toggle('on', `set-${a.dataset.setlink}` === en.target.id)); }), { rootMargin: '-20% 0px -70% 0px' });
  $$('.set-sec', body).forEach((x) => io.observe(x));
  void main;
}

// Send from your own domain: enter it, add the DNS records, check.
async function loadSendDomain(data) {
  const card = $('[data-senddomain]');
  if (!card) return;
  let d = data;
  if (!d) { try { d = await api('GET', '/api/account/sending-domain'); } catch { return; } }
  if (!d.available) { card.hidden = true; return; }
  card.hidden = false;
  const verified = d.status === 'verified';
  const STATUS = { verified: ['ok', 'Verified'], pending: ['warn', 'Checking…'], not_started: ['warn', 'Waiting for the records'], failed: ['warn', 'Not found yet'], temporary_failure: ['warn', 'Not found yet'] };
  const [cls, word] = STATUS[d.status] || ['warn', 'Waiting for the records'];
  card.innerHTML = `<h2>Send from your own domain</h2>
    ${!d.domain ? `<p class="muted small">Emails go out from Rilly’s address under your business name. Using your own domain (like hello@yourbusiness.com) looks more professional and lands in more inboxes.</p>
      <form class="sd-form" data-sdform><input name="local" value="hello" aria-label="Name before @" class="sd-local"><span class="sd-at">@</span><input name="domain" placeholder="yourbusiness.com" aria-label="Your domain" required>
        <button class="btn primary">Set up</button></form><div class="err"></div>`
    : verified ? `<p>${icon('check')} Emails now go out from <b>${esc(d.address)}</b>. Replies still come to your own email.</p>
      <div class="row"><button type="button" class="btn sm" data-sdchange>Change</button><button type="button" class="btn sm danger" data-sdremove>Stop using it</button></div>`
      : `<p class="small"><span class="pill ${cls}">${word}</span> Sending as <b>${esc(d.address)}</b> once these are added.</p>
      <ol class="sd-steps"><li>Sign in where you bought <b>${esc(d.domain)}</b> (GoDaddy, Namecheap, Squarespace, Cloudflare…) and open its <b>DNS</b> settings.</li>
        <li>Add each record below. Copy the name and value exactly. Leave TTL as it is.</li>
        <li>Come back and press <b>Check now</b>. It can take from a few minutes to a few hours to show up.</li></ol>
      <div class="sd-records">${d.records.map((r) => `<div class="sd-rec ${r.status === 'verified' ? 'ok' : ''}">
        <div class="sd-type">${esc(r.type)}${r.priority !== null ? ` <span class="muted small">priority ${esc(r.priority)}</span>` : ''}${r.status === 'verified' ? ` ${icon('check')}` : ''}</div>
        <label>Name<span class="copy"><input readonly value="${esc(r.name)}"><button type="button" class="btn sm" data-copy="${esc(r.name)}">Copy</button></span></label>
        <label>Value<span class="copy"><input readonly value="${esc(r.value)}"><button type="button" class="btn sm" data-copy="${esc(r.value)}">Copy</button></span></label></div>`).join('')}</div>
      <div class="err"></div>
      <div class="row"><button type="button" class="btn primary" data-sdcheck>Check now</button><button type="button" class="btn sm" data-sdremove>Cancel</button></div>
      <p class="hint">Until it’s verified, emails keep going out from Rilly’s address, so nothing stops.</p>`}`;
  card.insertAdjacentHTML('beforeend', `<div class="eh" data-eh><button type="button" class="btn sm" data-ehrun>${icon('check')} Check my email health</button></div>`);
  $('[data-ehrun]', card).onclick = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Checking…';
    try {
      const h = await api('GET', '/api/account/email-health');
      $('[data-eh]', card).innerHTML = `<p class="small"><b>${h.good ? 'Looking healthy' : 'A few things to fix'}</b>${h.domain ? ` <span class="muted">for ${esc(h.domain)}</span>` : ''}</p>
        ${h.checks.map((c) => `<div class="ck ${c.ok ? 'ok' : c.level === 'bad' ? 'bad' : c.level === 'info' ? 'meh' : 'meh'}">${icon(c.ok ? 'check' : c.level === 'info' ? 'info' : 'alert')}<span><b>${esc(c.title)}</b>${c.fix ? `<br><span class="small">${esc(c.fix)}</span>` : ''}
          ${c.record ? `<span class="copy" style="margin-top:4px"><input readonly value="${esc(c.record.value)}"><button type="button" class="btn sm" data-copy="${esc(c.record.value)}">Copy</button></span>` : ''}</span></div>`).join('')}`;
      bindCopy();
    } catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
  bindCopy();
  const form = $('[data-sdform]', card);
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    try { loadSendDomain(await api('POST', '/api/account/sending-domain', Object.fromEntries(new FormData(form)))); } catch (err) { $('.err', card).textContent = err.message; }
  };
  const check = $('[data-sdcheck]', card);
  if (check) check.onclick = async () => {
    check.disabled = true; check.textContent = 'Checking…';
    try {
      const r = await api('POST', '/api/account/sending-domain/verify');
      loadSendDomain(r);
      toast(r.status === 'verified' ? `Verified. Emails now go out from ${r.address}` : 'Not found yet. DNS changes can take a while: try again later.', r.status !== 'verified');
    } catch (err) { $('.err', card).textContent = err.message; check.disabled = false; check.textContent = 'Check now'; }
  };
  const remove = $('[data-sdremove]', card);
  if (remove) remove.onclick = async () => { await api('DELETE', '/api/account/sending-domain'); toast('Back to sending from Rilly’s address'); loadSendDomain(); };
  const change = $('[data-sdchange]', card);
  if (change) change.onclick = () => loadSendDomain({ ...d, domain: '' });
}

// Get a number: pick an area code, choose one, done.
async function getNumber(done) {
  const pending = modal('Get a number', `<p class="muted small">Pick an area code your customers know. The number is set up to land texts and calls in your Inbox.</p>
    <div class="row" style="gap:8px;align-items:flex-end"><label class="f" style="flex:1;margin:0">Area code<input name="area" inputmode="numeric" maxlength="3" placeholder="e.g. 503" data-area></label>
      <button type="button" class="btn" data-search>Search</button></div>
    <div data-results class="num-results"><p class="muted small">Search to see available numbers.</p></div>
    <p class="hint">About $1.15/month per number is included in your plan. Texting to US phones also needs the business details below approved by carriers.</p>`, { submit: 'Get this number', onSubmit: async (v) => {
      if (!v.phone) throw new Error('Pick one of the numbers');
      return api('POST', '/api/account/texting/numbers', { phone: v.phone });
    } });
  const m = $('.modal');
  const search = async () => {
    const box = $('[data-results]', m);
    box.innerHTML = '<p class="muted small">Searching…</p>';
    try {
      const list = await api('GET', `/api/account/texting/numbers?area=${encodeURIComponent($('[data-area]', m).value)}`);
      box.innerHTML = list.length ? list.map((n, i) => `<label class="choice num"><input type="radio" name="phone" value="${esc(n.phone)}" ${i ? '' : 'checked'}><span><b>${esc(n.pretty || n.phone)}</b><small>${esc(n.place)}</small></span></label>`).join('')
        : '<p class="muted small">No numbers left in that area code. Try a nearby one.</p>';
    } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  };
  $('[data-search]', m).onclick = search;
  $('[data-area]', m).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } };
  const r = await pending;
  if (r) { toast(`${r.sms_number} is yours`); done?.(); }
}

// Ad pixels, analytics and CSS for every page of this business.
async function loadPageCode() {
  const form = $('[data-pagecode]');
  if (!form) return;
  let c = {};
  try { c = await api('GET', '/api/account/page-code'); } catch { /* empty form */ }
  const f = (k, label, ph, hint = '') => `<label class="f">${label}${hint ? ` <span class="hint">${hint}</span>` : ''}<input name="${k}" value="${esc(c[k] || '')}" placeholder="${ph}" spellcheck="false" autocomplete="off"></label>`;
  form.innerHTML = `<h2>Tracking and custom CSS</h2>
    <p class="muted small">Paste the IDs from your ad and analytics accounts. Rilly adds the right code to every page of this business.</p>
    <div class="colors" style="grid-template-columns:1fr 1fr">${f('meta', 'Meta (Facebook) Pixel ID', '1234567890123456')}${f('ga4', 'Google Analytics ID', 'G-XXXXXXX')}
      ${f('tiktok', 'TikTok Pixel ID', 'C1A2B3C4D5E6F7')}${f('gtm', 'Google Tag Manager ID', 'GTM-XXXXXX', 'on your own domain only')}</div>
    <label class="f">Custom CSS <span class="hint">applies to every page; a page can add its own in the editor</span><textarea name="css" rows="7" class="code" spellcheck="false" placeholder="h1 { font-family: Georgia, serif; }">${esc(c.css || '')}</textarea></label>
    <p class="hint">For embeds and widgets, add a <b>Custom HTML</b> block to any page.</p>
    <div class="err"></div><button class="btn primary">Save tracking and CSS</button>`;
  trackDirty(form);
  form.onsubmit = async (e) => {
    e.preventDefault();
    try { await api('PUT', '/api/account/page-code', Object.fromEntries(new FormData(form))); toast('Saved. It’s on every page now'); loadPageCode(); }
    catch (err) { $('.err', form).textContent = err.message; }
  };
}

// Rilly opens every live page that sells or signs people up, once a day, and emails you if one breaks.
async function loadWatchdog(r) {
  const card = $('[data-watch]'); if (!card) return;
  try { r = r || await api('GET', '/api/account/watchdog'); } catch { card.hidden = true; return; }
  const when = r.checked_at ? new Date(r.checked_at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  card.innerHTML = `<h2>Daily checkout check</h2>
    <p class="muted small">Every day Rilly checks each live page that takes payments or sign-ups: the page loads, its product still exists, and your payments are still connected. If something breaks, you get an email.</p>
    ${r.problems.length ? r.problems.map((p) => `<div class="ck bad">${icon('alert')}<span>${esc(p)}</span></div>`).join('')
      : `<div class="ck ok">${icon('check')}<span>${r.checked_at ? `All ${r.pages} page${r.pages === 1 ? '' : 's'} working · checked ${esc(when)}` : 'First check runs today'}</span></div>`}
    <div class="row" style="margin-top:10px"><button type="button" class="btn sm" data-watchrun>Check now</button><a class="btn sm ghost" href="/status" target="_blank" rel="noopener">Rilly status</a></div>`;
  $('[data-watchrun]', card).onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Checking…'; try { loadWatchdog(await api('POST', '/api/account/watchdog/run')); } catch (err) { toast(err.message, true); } };
}

// The AI assistant: answers new leads by text, email and form within seconds, from what the business
// has told it and everything already in Rilly; offers real times and books them; hands over to a person.
async function loadAssistant() {
  const card = $('[data-assistant]'); if (!card) return;
  let a;
  try { a = await api('GET', '/api/assistant'); } catch { card.hidden = true; return; }
  const s = a.settings, money = (c) => `$${(c / 100).toFixed(2)}`;
  const tierPick = `<div class="ai-tier"><span class="small">Plan for this business: <b>${esc(a.tier.label)}</b></span>
    <select data-aitier aria-label="Plan">${[['starter', 'Starter · no AI'], ['with', 'Done with you · AI up to $20/mo'], ['for', 'Done for you · AI up to $60/mo']].map(([k, l]) => `<option value="${k}" ${a.tier.key === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`;
  if (!a.tier.ai) {
    card.innerHTML = `<h2>AI assistant</h2><p class="small">Answers new leads by text, email and form within seconds, books them into your calendar, and hands them to you when they’re ready to buy or need a person.</p>
      <p class="muted small">It’s part of the Done with you and Done for you plans.</p>${tierPick}`;
    bindTier(); return;
  }
  const pct = a.cap_cents ? Math.min(100, Math.round((a.spent_cents * 100) / a.cap_cents)) : 0;
  card.innerHTML = `<h2>AI assistant</h2>
    <label class="switch-row"><input type="checkbox" data-aion ${s.on ? 'checked' : ''}><span><b>${s.on ? 'On: answering new leads' : 'Off'}</b><br><span class="muted small">Replies within seconds, offers real times from your calendar and books them. Every message it sends is marked in the Inbox.</span></span></label>
    ${a.live ? '' : '<p class="warn-text small">AI isn’t connected on this server yet (it needs an Anthropic API key), so it can’t answer.</p>'}
    ${a.week ? `<p class="ai-week">${icon('sparkle')} ${esc(a.week)}</p>` : ''}
    ${a.waiting.length ? `<div class="ai-waiting"><b>Waiting for you (${a.waiting.length})</b>${a.waiting.map((c) => `<a href="#/inbox/${c.id}">${esc([c.first_name, c.last_name].filter(Boolean).join(' ') || c.phone || c.email)}<span class="muted small"> · ${esc(c.ai_pause_reason)}</span></a>`).join('')}</div>` : ''}
    <div class="f"><span>Answers</span><div class="row" style="gap:14px;flex-wrap:wrap">${[['sms', 'Texts'], ['email', 'Email replies'], ['form', 'Form inquiries']].map(([k, l]) => `<label class="check"><input type="checkbox" data-aich="${k}" ${s.channels.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}</div></div>
    <label class="f">Its goal<select data-aigoal>${[['book', 'Book them into a call or appointment'], ['buy', 'Help them choose and buy'], ['answer', 'Answer questions and take their details']].map(([k, l]) => `<option value="${k}" ${s.goal === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="f">What it should know <span class="hint">prices, FAQs, policies, what you don’t do. Your live pages, products and booking hours are included automatically</span>
      <textarea data-ainotes rows="6" placeholder="e.g. Lessons are $45, or 4 for $160. Free parking out front. We don’t do repairs on electric typewriters. Refunds within 30 days.">${esc(s.notes)}</textarea></label>
    <label class="f">When to hand over to you <span class="hint">it always does for refunds, complaints, custom quotes and anyone asking for a person</span>
      <input data-aihand value="${esc(s.handoff)}" placeholder="e.g. Anyone asking about orders over $500, or wholesale"></label>
    <label class="check"><input type="checkbox" data-aisign ${s.sign ? 'checked' : ''}> Sign its first message as “${esc(state.me.account.name)}’s assistant”</label>
    <details class="ai-knows"><summary>Everything it knows right now</summary><pre>${esc(a.knowledge)}</pre></details>
    <div class="ai-try"><b>Try it</b> <span class="muted small">nothing is sent</span>
      <div class="row" style="gap:8px;margin-top:6px"><input data-aitry placeholder="e.g. Hi, how much are lessons and when can I start?" style="flex:1"><select data-aitrych aria-label="As a"><option value="sms">Text</option><option value="email">Email</option></select><button type="button" class="btn sm" data-aitrygo>Ask</button></div>
      <div data-aitryout></div></div>
    <div class="sms-spend"><div class="row" style="justify-content:space-between;align-items:baseline"><b>AI this month</b><span class="small">${money(a.spent_cents)}${a.cap_cents ? ` of ${money(a.cap_cents)} limit` : ' · no limit'}</span></div>
      ${a.cap_cents ? `<div class="ob-track"><i style="width:${pct}%;background:${pct >= 80 ? '#d97706' : 'var(--brand)'}"></i></div>` : ''}
      <label class="f" style="margin-top:8px">Monthly limit <span class="hint">it stops answering at the limit and new leads come to you as before; we email you at 80%</span>
        <span class="row" style="gap:6px;flex-wrap:nowrap"><span>$</span><input type="number" min="0" step="1" data-aicap value="${(a.cap_cents / 100).toFixed(0)}" style="max-width:120px"></span></label>
      <p class="hint">A typical reply costs about 1 to 3 cents.</p></div>
    ${tierPick}
    <div class="err"></div><button type="button" class="btn primary" data-aisave>Save assistant</button>`;
  bindTier();
  $('[data-aisave]', card).onclick = async () => {
    try {
      await api('PUT', '/api/assistant', { on: $('[data-aion]', card).checked, channels: $$('[data-aich]', card).filter((x) => x.checked).map((x) => x.dataset.aich), goal: $('[data-aigoal]', card).value,
        notes: $('[data-ainotes]', card).value, handoff: $('[data-aihand]', card).value, sign: $('[data-aisign]', card).checked, cap: $('[data-aicap]', card).value });
      toast('Assistant saved'); loadAssistant();
    } catch (e) { $('.err', card).textContent = e.message; }
  };
  $('[data-aitrygo]', card).onclick = async (e) => {
    const out = $('[data-aitryout]', card), msg = $('[data-aitry]', card).value.trim();
    if (!msg) return;
    e.target.disabled = true; out.innerHTML = '<p class="muted small">Thinking…</p>';
    try {
      const r = await api('POST', '/api/assistant/try', { message: msg, channel: $('[data-aitrych]', card).value });
      out.innerHTML = `<div class="ai-bubble">${esc(r.reply || '(no reply needed)')}</div><p class="muted small">${r.action === 'handoff' ? `Would hand over to you: ${esc(r.handoff_reason)}` : r.action === 'book' ? `Would book ${esc(r.slot)}` : 'Would reply'} · ${r.seconds}s · ${(r.cost_cents).toFixed(1)}¢</p>`;
    } catch (err) { out.innerHTML = `<p class="warn-text small">${esc(err.message)}</p>`; }
    e.target.disabled = false;
  };
  function bindTier() {
    const t = $('[data-aitier]', card); if (!t) return;
    t.onchange = async () => { try { await api('PUT', '/api/account/plan-tier', { tier: t.value }); toast('Plan updated'); loadAssistant(); } catch (e) { toast(e.message, true); loadAssistant(); } };
  }
}

// Snapshots: save a whole business setup once, lay it into a new client's business in one go.
async function loadSnapshots() {
  const card = $('[data-snapshots]'); if (!card) return;
  let snaps, accounts;
  try { [snaps, { accounts }] = await Promise.all([api('GET', '/api/snapshots'), api('GET', '/api/accounts')]); } catch { card.hidden = true; return; }
  const owned = accounts.filter((a) => a.role === 'owner');
  const what = (s) => [`${s.pages} page flow${s.pages === 1 ? '' : 's'}`, `${s.followups} follow-up${s.followups === 1 ? '' : 's'}`, `${s.products} product${s.products === 1 ? '' : 's'}`, s.templates ? `${s.templates} email template${s.templates === 1 ? '' : 's'}` : '', s.calendar ? 'calendar hours' : '', s.assistant ? 'AI assistant' : ''].filter(Boolean).join(' · ');
  card.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0">Snapshots</h2><button type="button" class="btn sm primary" data-snapnew>${icon('copy')} Save this business</button></div>
    <p class="muted small">A whole setup in one: page flows and websites, follow-ups, products, calendar hours, AI assistant, email templates and saved sections. Use it to set up a new client in minutes. People, orders and messages are never copied.</p>
    ${snaps.length ? snaps.map((s) => `<div class="li snap"><span><b style="color:var(--text)">${esc(s.name)}</b><br>${esc(what(s))}<br><span class="muted">from ${esc(s.source_name)} · ${new Date(s.created_at).toLocaleDateString()}</span></span>
      <span class="row"><select data-snapto="${s.id}" aria-label="Use in">${owned.map((a) => `<option value="${a.id}" ${a.id === state.me.account.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
      <button type="button" class="btn sm" data-snapuse="${s.id}">Use</button><button type="button" class="btn sm ghost danger" data-snapdel="${s.id}" aria-label="Delete snapshot">${icon('trash')}</button></span></div>`).join('')
    : '<p class="muted small">No snapshots yet. Set up one business the way you like it, then save it here.</p>'}`;
  $('[data-snapnew]', card).onclick = async () => {
    const r = await modal('Save this business as a snapshot', `<label class="f">Name<input name="name" placeholder="e.g. Dentist starter setup" value="${esc(state.me.account.name)} setup"></label>`, { submit: 'Save snapshot', onSubmit: (v) => api('POST', '/api/snapshots', v) });
    if (r) { toast(`Saved: ${what(r)}`); loadSnapshots(); }
  };
  $$('[data-snapuse]', card).forEach((b) => { b.onclick = async () => {
    const to = Number($(`[data-snapto="${b.dataset.snapuse}"]`, card).value), name = owned.find((a) => a.id === to)?.name || 'this business';
    if (!await modal('Use this snapshot', `<p>Adds its pages, follow-ups, products, email templates and saved sections to <b>${esc(name)}</b>, and sets its calendar hours, AI assistant and look. Nothing already there is removed.</p><p class="muted small">Pages arrive as drafts and follow-ups switched off, so you can check them before anything goes live.</p>`, { submit: 'Use snapshot' })) return;
    try { const r = await api('POST', `/api/snapshots/${b.dataset.snapuse}/apply`, { to_account: to }); toast(`Added to ${name}: ${r.pages} page flows, ${r.followups} follow-ups, ${r.products} products`); } catch (e) { toast(e.message, true); }
  }; });
  $$('[data-snapdel]', card).forEach((b) => { b.onclick = async () => {
    if (!await confirmBox('Delete this snapshot?', 'Businesses already set up from it stay as they are.')) return;
    await api('DELETE', `/api/snapshots/${b.dataset.snapdel}`); loadSnapshots();
  }; });
}

// Usage rebilling: each client's texting and AI this month, the markup, and an invoice for it.
async function loadUsage(month) {
  const card = $('[data-usage]'); if (!card) return;
  let u; try { u = await api('GET', `/api/agency/usage${month ? `?month=${month}` : ''}`); } catch { return; }
  if (!u.rows.length) { card.hidden = true; return; }
  card.hidden = false;
  const money = (c) => `$${(c / 100).toFixed(2)}`;
  card.innerHTML = `<div class="row" style="justify-content:space-between"><h2 style="margin:0">Client usage</h2><input type="month" data-umonth value="${esc(u.month)}" aria-label="Month"></div>
    <p class="muted small">What each client used in texts and AI, what it cost you, and what to bill with your markup. Invoices come from ${esc(u.agency.name)}.</p>
    <div class="table-wrap"><table class="usage"><tr><th>Business</th><th>Texts</th><th>AI replies</th><th>Cost</th><th>Markup</th><th>Bill</th><th></th></tr>
    ${u.rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${r.texts}</td><td>${r.ai_replies}</td><td>${money(r.cost_cents)}</td>
      <td><span class="row" style="gap:4px;flex-wrap:nowrap"><input type="number" min="0" max="1000" step="5" value="${r.markup}" data-umark="${r.id}" style="width:64px" aria-label="Markup for ${esc(r.name)}">%</span></td>
      <td><b>${money(r.bill_cents)}</b></td><td>${r.invoiced ? '<span class="pill ok">Invoiced</span>' : `<button type="button" class="btn sm" data-uinv="${r.id}" ${r.bill_cents ? '' : 'disabled'}>Invoice</button>`}</td></tr>`).join('')}</table></div>`;
  $('[data-umonth]', card).onchange = (e) => loadUsage(e.target.value);
  $$('[data-umark]', card).forEach((x) => { x.onchange = async () => { try { await api('PUT', `/api/agency/usage/${x.dataset.umark}/markup`, { markup: x.value }); loadUsage(u.month); } catch (e) { toast(e.message, true); } }; });
  $$('[data-uinv]', card).forEach((b) => { b.onclick = async () => {
    const r0 = u.rows.find((x) => x.id === Number(b.dataset.uinv));
    const r = await modal(`Invoice ${r0.name}`, `<p>${money(r0.bill_cents)} for ${r0.texts} texts and ${r0.ai_replies} AI replies in ${esc(u.month)}, with your ${r0.markup}% markup.</p>
      <label class="f">Send to<input name="email" type="email" required value="${esc(r0.email)}"></label><label class="check"><input type="checkbox" name="send" checked> Email it now</label>`,
    { submit: 'Create invoice', onSubmit: (v) => api('POST', `/api/agency/usage/${r0.id}/invoice`, { email: v.email, send: v.send, month: u.month }) });
    if (r) { toast(`Invoice created: ${r.total}`); loadUsage(u.month); }
  }; });
}
