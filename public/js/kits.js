'use strict';

// ---------------- Business kits (the template pack) ----------------
// Ten finished businesses: website, page flow and follow-ups, products, booking hours, what the AI
// assistant knows, and example people. Paying customers add one in a click; trials see what's inside.
async function viewKits() {
  const d = await api('GET', '/api/kits');
  shell('flows', `
    <div class="head"><div><h1>Business kits</h1><div class="muted">Ten finished businesses, written and ready. Pick the closest to yours, change the details that are yours (name, town, prices), and publish.</div></div>
      <a class="btn" href="#/flows">Back to Flows</a></div>
    ${d.unlocked ? '' : `<p class="test-note">${icon('info')}<span>Business kits come with a paid plan. <a href="#/settings?plan=1">Choose a plan</a> to unlock all ten.</span></p>`}
    ${d.examples ? `<p class="test-note">${icon('info')}<span>You have ${d.examples} example ${d.examples === 1 ? 'person' : 'people'} from a kit. <button type="button" class="btn sm" data-kitclear>Remove example people</button></span></p>` : ''}
    <div class="kit-grid">${d.kits.map((k) => `<div class="card kit" style="--kit:${esc(k.color)}">
      <div class="kit-band"></div>
      <h3>${esc(k.label)}</h3><p class="muted small">${esc(k.blurb)}</p>
      <ul class="kit-has small">
        ${k.has.website ? '<li>A website</li>' : ''}${k.has.flows.map((f) => `<li>${esc(f)} page flow, with follow-ups</li>`).join('')}
        ${k.has.products.length ? `<li>${k.has.products.length} product${k.has.products.length === 1 ? '' : 's'}: ${esc(k.has.products.join(', '))}</li>` : ''}
        ${k.has.booking ? '<li>Booking hours</li>' : ''}<li>What your AI assistant should know</li><li>${k.has.people} example people</li></ul>
      ${k.installed ? `<span class="pill ok">${icon('check')} Added</span> <button type="button" class="btn sm" data-kit="${k.key}">Add again</button>`
        : `<button type="button" class="btn ${d.unlocked ? 'primary' : ''} sm" data-kit="${k.key}" ${d.unlocked ? '' : 'disabled'}>${d.unlocked ? 'Add to my business' : 'Paid plans'}</button>`}
    </div>`).join('')}</div>`);
  $$('[data-kit]').forEach((b) => { b.onclick = async () => {
    const k = d.kits.find((x) => x.key === b.dataset.kit);
    const ok = await modal(`Add the ${k.label} kit`, `<p>Adds its website, pages and follow-ups as drafts, its products, and ${k.has.people} example people to <b>${esc(state.me.account.name)}</b>.</p>
      <p class="muted small">Nothing you already have is changed or removed. Your colours, booking hours and AI notes are only filled in if you haven’t set them. Follow-ups stay off until you switch them on.</p>`, { submit: 'Add kit' });
    if (!ok) return;
    b.disabled = true;
    try { const r = await api('POST', `/api/kits/${k.key}/install`); toast(`Added: ${r.flows.join(', ')}`); location.hash = '#/flows'; } catch (e) { toast(e.message, true); b.disabled = false; }
  }; });
  const clear = $('[data-kitclear]');
  if (clear) clear.onclick = async () => { const r = await api('DELETE', '/api/kits/examples'); toast(`Removed ${r.removed} example ${r.removed === 1 ? 'person' : 'people'}`); viewKits(); };
}
