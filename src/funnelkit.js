// Funnel builder extras: pre-flight checks before publishing, draft/live
// state, version history with one-click restore, the growth lever of each
// page, and plain-language step metrics with the leakiest step flagged.
const { formatMoney } = require('./render');

const LEVER_OF_PAGE = (s) => {
  const blocks = JSON.parse(typeof s.blocks === 'string' ? s.blocks : JSON.stringify(s.blocks || []));
  const settings = typeof s.settings === 'string' ? JSON.parse(s.settings) : s.settings || {};
  if (['lead', 'conversion', 'upsell', 'continuity'].includes(settings.lever)) return settings.lever;
  const hasPricing = blocks.some((b) => b.type === 'pricing');
  const hasNo = blocks.some((b) => b.type === 'button' && b.url === '#no');
  if (hasPricing && hasNo) return 'upsell';
  if (hasPricing) return 'conversion';
  const form = blocks.find((b) => b.type === 'form');
  if (form && String(form.purpose || '').toLowerCase() === 'newsletter') return 'continuity';
  if (form) return 'lead';
  return 'continuity';
};

const YT = /^(https?:\/\/)?(www\.)?(youtube\.com\/(watch\?v=|embed\/|shorts\/)|youtu\.be\/)[\w-]{6,}/i;

// Plain-language problems. "block" stops publishing; "warn" doesn't.
function preflight({ funnel, steps, products, account, testimonials = {} }) {
  const out = [];
  const add = (severity, step, text, fix) => out.push({ severity, step_id: step?.id ?? null, step_name: step?.name ?? '', text, fix });
  const edit = (s) => ({ label: 'Edit page', href: `#/editor/${s.id}` });
  const map = { label: 'Open the map', href: `#/funnels/${funnel.id}` };
  if (!steps.length) add('block', null, 'This funnel has no pages yet.', map);
  // Every way through to a thank-you page has to collect something first: an order,
  // a booking or the person's details. A "next" button straight to the end doesn't.
  const blocksOf = (s) => (typeof s.blocks === 'string' ? JSON.parse(s.blocks) : s.blocks) || [];
  const gathers = (s) => blocksOf(s).some((b) => ['form', 'pricing', 'booking'].includes(b.type));
  const goesNext = (b) => (['button', 'cta', 'offer', 'feature', 'hero'].includes(b.type) && (b.type === 'button' || b.button || b.buttonLabel) && (b.url === '#next' || (!b.url && b.type !== 'hero' && b.type !== 'feature')));
  for (const s of steps) {
    if (gathers(s) || !s.next_step_id) continue;
    const n = steps.find((x) => x.id === s.next_step_id);
    if (!n || gathers(n) || n.next_step_id) continue;
    const b = blocksOf(s).find(goesNext);
    if (b) add('block', s, `The “${b.label || b.button || b.buttonLabel || 'Next'}” button on “${s.name}” goes straight to “${n.name}” without taking an order, a booking or anyone’s details. Add a checkout, a form or a booking first, or link the button to a page that has one.`, map);
  }
  // A page that promises a free guide, checklist or download has to have the file to send.
  const PROMISE = /\b(free guide|guide|checklist|e-?book|workbook|download|pdf|cheat ?sheet|free copy|template pack)\b/i;
  const formsAt = steps.filter((s) => blocksOf(s).some((b) => b.type === 'form' && !['newsletter', 'inquiry', 'review'].includes(String(b.purpose || '').toLowerCase())));
  const hasFile = steps.some((s) => blocksOf(s).some((b) => b.type === 'form' && /^https?:\/\//i.test(b.deliverUrl || '')));
  // (The older tests switch this off with PREFLIGHT_PROMISES=off; its own test turns it on.)
  if (formsAt.length && !hasFile && process.env.PREFLIGHT_PROMISES !== 'off') {
    const words = (s) => blocksOf(s).map((b) => ['eyebrow', 'text', 'subtext', 'title', 'buttonLabel', 'button', 'mockupTitle'].map((k) => (typeof b[k] === 'string' ? b[k] : '')).join(' ')).join(' ');
    const promised = formsAt.map((s) => words(s).match(PROMISE)).find(Boolean);
    if (promised) add('block', formsAt[0], `“${formsAt[0].name}” promises ${/guide|checklist|book|copy|sheet|pack/i.test(promised[0]) ? `a ${promised[0].toLowerCase().replace(/^free /, 'free ')}` : 'a download'}, but there’s no file to send yet. Open the sign-up form on that page and add it under “The free guide or download”. It’s emailed the moment someone signs up.`, { label: 'Add the file', href: `#/editor/${formsAt[0].id}` });
  }
  for (const s of steps) {
    const blocks = typeof s.blocks === 'string' ? JSON.parse(s.blocks) : s.blocks;
    if (!blocks.length) add('block', s, `“${s.name}” is empty.`, edit(s));
    for (const b of blocks) {
      if (b.type === 'pricing') {
        if (!b.productId || !products[b.productId]) add('block', s, `A buy button on “${s.name}” has no product.`, edit(s));
        if (b.bumpProductId && !products[b.bumpProductId]) add('block', s, `The order bump on “${s.name}” points to a product that no longer exists.`, edit(s));
      }
      if (b.type === 'button') {
        const url = String(b.url || '');
        if (url.startsWith('page:')) { if (!steps.some((x) => x.slug === url.slice(5))) add('block', s, `The “${b.label || 'button'}” button on “${s.name}” links to a page that doesn’t exist.`, edit(s)); } else if (url === '#next' && !s.next_step_id) add('block', s, `The “${b.label || 'button'}” button on “${s.name}” leads nowhere. Connect its ✓ exit to a page.`, map);
        else if (url === '#no' && !s.no_step_id) add('block', s, `The “${b.label || 'button'}” button on “${s.name}” leads nowhere. Connect its ✕ exit to a page.`, map);
        else if (!url.startsWith('#') && !/^https?:\/\/\S+\.\S+/i.test(url)) add('block', s, `The “${b.label || 'button'}” button on “${s.name}” has a broken link.`, edit(s));
        if (String(b.label || '').length > 40) add('warn', s, `The “${String(b.label).slice(0, 30)}…” button text is long and may wrap awkwardly on phones.`, edit(s));
      }
      if (b.type === 'image') {
        if (!/^https?:\/\//i.test(b.url || '')) add('block', s, `An image on “${s.name}” has no picture yet.`, edit(s));
        else if (!String(b.alt || '').trim()) add('warn', s, `An image on “${s.name}” has no description (needed for screen readers).`, edit(s));
      }
      if (b.type === 'video' && b.url && !YT.test(b.url) && !/vimeo\.com\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?\d{5,12}/i.test(b.url)) add('block', s, `The video link on “${s.name}” isn’t a YouTube or Vimeo link.`, edit(s));
      if (b.type === 'webinar') {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(b.when || ''))) add('block', s, `The webinar on “${s.name}” has no date and time yet.`, edit(s));
        if (!b.video) add('warn', s, `The webinar on “${s.name}” has no video link yet, so the watch room will have nothing to play.`, edit(s));
        else if (!YT.test(b.video) && !/vimeo\.com\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?\d{5,12}/i.test(b.video)) add('block', s, `The webinar video link on “${s.name}” isn’t a YouTube or Vimeo link.`, edit(s));
        if (!steps.some((x) => blocksOf(x).some((y) => y.type === 'room'))) add('warn', s, 'This webinar has no watch room page, so the links in its emails open the first page. Add a page with a Watch room block.', map);
      }
      if (b.type === 'testimonial' && !testimonials[b.testimonialId]) add('block', s, `A testimonial on “${s.name}” isn’t linked to a real, approved testimonial.`, { label: 'Pick one', href: `#/editor/${s.id}` });
      if (b.type === 'reviews' && !Object.keys(testimonials).length) add('warn', s, `The reviews section on “${s.name}” stays hidden until you approve a real testimonial.`, { label: 'Testimonials', href: '#/people/testimonials' });
      // Template sample words in [brackets] that were never replaced.
      const sample = ['text', 'subtext', 'title', 'items', 'left', 'right', 'name', 'eyebrow', 'button', 'buttonLabel', 'label', 'price', 'mockupTitle', 'features'].map((k) => b[k]).join(' ').match(/\[[^\]\n]{2,60}\]/);
      if (sample) add('warn', s, `“${s.name}” still has sample words to replace, like “${sample[0]}”.`, edit(s));
      if ((b.type === 'heading' || b.type === 'hero') && String(b.text || '').length > 140) add('warn', s, `A headline on “${s.name}” is very long for a phone screen.`, edit(s));
    }
  }
  if (!account.stripe_secret_key && steps.some((s) => (typeof s.blocks === 'string' ? JSON.parse(s.blocks) : s.blocks).some((b) => b.type === 'pricing'))) {
    add('warn', null, 'Payments aren’t connected, so checkout runs in test mode and no one is charged.', { label: 'Connect Stripe', href: '#/settings' });
  }
  return out;
}

// Suggested fix for the leakiest step, by what kind of page it is.
function suggestion(step) {
  const lever = LEVER_OF_PAGE(step);
  return {
    lead: 'Ask only for an email (drop the name field) and make the headline promise one specific result.',
    conversion: 'Move the buy button above the fold and show one of your real, approved testimonials right next to it.',
    upsell: 'Make the offer smaller and clearer: one item, one price, and a plainly worded “No thanks”.',
    continuity: 'Add one clear next step here, such as a newsletter signup or a link back to the shop.',
  }[lever];
}

function registerFunnelKit(api, { getDb, HttpError, id, getFunnel, getStep, beforePublish = async () => {} }) {
  const db = () => getDb();
  const loadAll = async (accountId, funnelId) => {
    const funnel = await getFunnel(accountId, funnelId);
    const [steps, prods, account] = await Promise.all([
      db().all('SELECT * FROM funnel_steps WHERE funnel_id = ? ORDER BY position', funnel.id),
      db().all('SELECT * FROM products WHERE account_id = ?', accountId),
      db().get('SELECT * FROM accounts WHERE id = ?', accountId),
    ]);
    const testimonials = await require('./library').approvedTestimonials(db(), accountId);
    return { funnel, steps, products: Object.fromEntries(prods.map((p) => [p.id, p])), account, testimonials };
  };
  const snapshot = (q, step, reason) => q.run('INSERT INTO step_versions (step_id, name, blocks, settings, reason) VALUES (?, ?, ?, ?, ?)',
    step.id, step.name, step.blocks, step.settings, reason);

  api.get('/funnels/:id/preflight', async (req, res) => {
    const problems = preflight(await loadAll(req.accountId, req.params.id));
    res.json({ problems, ready: !problems.some((p) => p.severity === 'block') });
  });

  // Publishing is blocked while any "block" problem remains.
  api.post('/funnels/:id/publish', async (req, res) => {
    // Pages missing a search title or description get one as they go live.
    await beforePublish(req.accountId, id(req.params.id));
    const all = await loadAll(req.accountId, req.params.id);
    const problems = preflight(all);
    if (problems.some((p) => p.severity === 'block')) return res.status(400).json({ error: 'Fix these before publishing', problems });
    await db().tx(async (t) => {
      for (const s of all.steps) await snapshot(t, s, 'published');
      await t.run("UPDATE funnels SET status = 'live', published_at = now() WHERE id = ?", all.funnel.id);
    });
    // Websites: follow-up workflows with complete emails go live with the site.
    let followups = 0;
    if (all.funnel.kind === 'website') {
      const { problems: wfProblems } = require('./workflows');
      for (const w of await db().all("SELECT id, graph, template FROM workflows WHERE funnel_id = ? AND status = 'draft'", all.funnel.id)) {
        const g = JSON.parse(w.graph);
        const placeholders = Object.values(g.nodes || {}).some((n) => n.type === 'email' && /\[[^\]]+\]/.test(`${n.config.subject} ${n.config.body}`));
        if (!wfProblems(g).length && !placeholders) { await db().run("UPDATE workflows SET status = 'active' WHERE id = ?", w.id); followups++; }
      }
    }
    res.json({ ok: true, status: 'live', warnings: problems, followups });
  });

  api.post('/funnels/:id/unpublish', async (req, res) => {
    const f = await getFunnel(req.accountId, req.params.id);
    await db().run("UPDATE funnels SET status = 'draft' WHERE id = ?", f.id);
    res.json({ ok: true, status: 'draft' });
  });

  // Plain-language metrics for the map: how many people went on from each page.
  api.get('/funnels/:id/flow', async (req, res) => {
    const f = await getFunnel(req.accountId, req.params.id);
    const steps = await db().all(`SELECT s.*,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.step_id = s.id AND e.type = 'view') AS views,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.step_id = s.id AND e.type = 'optin') AS optins,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.step_id = s.id AND e.type = 'sale') AS sales
      FROM funnel_steps s WHERE s.funnel_id = ?`, f.id);
    const byId = Object.fromEntries(steps.map((s) => [s.id, s]));
    const edges = [];
    for (const s of steps) {
      const blocks = JSON.parse(s.blocks);
      for (const [port, key] of [['yes', 'next_step_id'], ['no', 'no_step_id']]) {
        const t = byId[s[key]];
        if (!t) continue;
        // "Yes" means they did the thing: opted in on a form page, bought on a sales page, else reached the next page.
        const wentOn = port === 'yes'
          ? (blocks.some((b) => b.type === 'pricing') ? s.sales : blocks.some((b) => b.type === 'form') ? s.optins : t.views)
          : t.views;
        const rate = s.views ? Math.min(1, wentOn / s.views) : null;
        edges.push({ from: s.id, to: t.id, port, visitors: s.views, went_on: Math.min(wentOn, s.views), rate,
          plain: s.views ? `${Math.round((rate ?? 0) * 10)} of every 10 ${port === 'yes' ? 'go on' : 'say no thanks'}` : 'No visitors yet' });
      }
    }
    // The leakiest step: lowest "yes" rate among pages with enough visitors to judge.
    const MIN = Number(process.env.LEAK_MIN_VISITS || 20);
    const judged = edges.filter((e) => e.port === 'yes' && e.visitors >= MIN);
    const leak = judged.length ? judged.reduce((lo, e) => (e.rate < lo.rate ? e : lo), judged[0]) : null;
    res.json({
      levers: Object.fromEntries(steps.map((s) => [s.id, LEVER_OF_PAGE(s)])), edges,
      leak: leak && { step_id: leak.from, plain: leak.plain, suggestion: suggestion(byId[leak.from]) },
    });
  });

  api.get('/steps/:id/versions', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    res.json(await db().all('SELECT id, name, reason, created_at FROM step_versions WHERE step_id = ? ORDER BY id DESC LIMIT 50', s.id));
  });

  // Restore: the current page is saved as a version first, so restoring is undoable too.
  api.post('/steps/:id/versions/:vid/restore', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    const v = await db().get('SELECT * FROM step_versions WHERE id = ? AND step_id = ?', id(req.params.vid), s.id);
    if (!v) throw new HttpError(404, 'Version not found');
    await db().tx(async (t) => {
      await snapshot(t, s, 'before restore');
      await t.run('UPDATE funnel_steps SET blocks = ?, settings = ?, updated_at = now() WHERE id = ?', v.blocks, v.settings, s.id);
    });
    res.json({ ok: true });
  });

  // ---------- Split tests ----------
  // Results since the test started: visitors and conversions (signups + sales) per version.
  async function testResults(step) {
    const rows = await db().all(`SELECT variant, COUNT(*) FILTER (WHERE type = 'view')::int AS views,
        COUNT(*) FILTER (WHERE type IN ('optin', 'sale'))::int AS conversions
      FROM page_events WHERE step_id = ? AND created_at >= ? GROUP BY variant`, step.id, step.test_started_at);
    const get = (v) => { const r = rows.find((x) => x.variant === v) || { views: 0, conversions: 0 }; return { ...r, rate: r.views ? r.conversions / r.views : 0 }; };
    return { a: get('a'), b: get('b') };
  }
  const MIN_VISITS = () => Number(process.env.TEST_MIN_VISITS || 100);
  const plainRate = (r) => (r.views ? `${Math.round(r.rate * 100)} of every 100 visitors converted (${r.conversions} of ${r.views})` : 'No visitors yet');

  // Picks a winner once both versions have enough visitors and one converts better.
  async function decideWinner(stepId) {
    const step = await db().get('SELECT * FROM funnel_steps WHERE id = ?', stepId);
    if (!step?.variant_blocks || step.test_winner) return step?.test_winner || null;
    const r = await testResults(step);
    if (r.a.views < MIN_VISITS() || r.b.views < MIN_VISITS() || r.a.rate === r.b.rate) return null;
    const winner = r.b.rate > r.a.rate ? 'b' : 'a';
    await db().run('UPDATE funnel_steps SET test_winner = ? WHERE id = ? AND test_winner IS NULL', winner, step.id);
    return winner;
  }

  // Version B: a copy of the page, or the suggested fix already applied.
  function withSuggestion(step) {
    const blocks = JSON.parse(step.blocks).map((b) => ({ ...b, id: b.id }));
    const lever = LEVER_OF_PAGE(step);
    if (lever === 'lead') blocks.forEach((b) => { if (b.type === 'form') { b.collectName = false; b.collectPhone = false; } });
    if (lever === 'conversion') {
      const i = blocks.findIndex((b) => b.type === 'pricing');
      if (i > 0) blocks.unshift(...blocks.splice(i, 1));
      // Social proof only from real records: a reviews section shows approved testimonials (hidden if none).
      if (!blocks.some((b) => b.type === 'testimonial' || b.type === 'reviews')) blocks.splice(1, 0, { id: `t${Date.now().toString(36)}`, type: 'reviews', limit: 1 });
    }
    if (lever === 'upsell') blocks.forEach((b) => { if (b.type === 'pricing') { b.features = String(b.features || '').split('\n').slice(0, 3).join('\n'); } if (b.type === 'button' && b.url === '#no') b.label = 'No thanks'; });
    if (lever === 'continuity' && !blocks.some((b) => b.type === 'button')) blocks.push({ id: `b${Date.now().toString(36)}`, type: 'button', label: 'Visit the shop', url: 'https://example.com', align: 'center' });
    return blocks;
  }

  api.post('/steps/:id/variant', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    if (s.variant_blocks) throw new HttpError(409, 'A test is already running on this page');
    const blocks = req.body?.mode === 'suggestion' ? withSuggestion(s) : JSON.parse(s.blocks);
    await db().run('UPDATE funnel_steps SET variant_blocks = ?, variant_settings = ?, test_started_at = now(), test_winner = NULL WHERE id = ?',
      JSON.stringify(blocks), s.settings, s.id);
    res.status(201).json({ ok: true });
  });

  api.get('/steps/:id/test', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    if (!s.variant_blocks) return res.json({ running: false });
    const winner = await decideWinner(s.id);
    const r = await testResults(s);
    res.json({ running: !winner, winner, started_at: s.test_started_at, min_visits: MIN_VISITS(),
      a: { ...r.a, plain: plainRate(r.a) }, b: { ...r.b, plain: plainRate(r.b) } });
  });

  // B becomes the page (the old A is kept in version history).
  api.post('/steps/:id/variant/promote', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    if (!s.variant_blocks) throw new HttpError(400, 'No B version to keep');
    await db().tx(async (t) => {
      await snapshot(t, s, 'before keeping version B');
      await t.run('UPDATE funnel_steps SET blocks = variant_blocks, settings = COALESCE(variant_settings, settings), variant_blocks = NULL, variant_settings = NULL, test_winner = NULL, test_started_at = NULL WHERE id = ?', s.id);
    });
    res.json({ ok: true });
  });

  api.delete('/steps/:id/variant', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    await db().run('UPDATE funnel_steps SET variant_blocks = NULL, variant_settings = NULL, test_winner = NULL, test_started_at = NULL WHERE id = ?', s.id);
    res.json({ ok: true });
  });

  return {
    decideWinner,
    // Called after each page save: keeps a checkpoint at most every 5 minutes.
    async autosaveCheckpoint(step) {
      const last = await db().get('SELECT created_at FROM step_versions WHERE step_id = ? ORDER BY id DESC LIMIT 1', step.id);
      if (!last || Date.now() - new Date(last.created_at).getTime() > 5 * 60e3) await snapshot(db(), step, 'autosave');
    },
  };
}

module.exports = { registerFunnelKit, preflight, LEVER_OF_PAGE, suggestion, formatMoney };
