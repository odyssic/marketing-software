'use strict';
// Whole-business snapshots: save everything a done-for-you setup is made of (pages and websites,
// follow-ups, products, calendar hours, AI assistant settings, email templates, saved sections and
// the look) and lay it into another business in one go. People, orders, messages and testimonials
// are never copied: they belong to the business they came from.
const ACCOUNT_KEYS = ['booking', 'ai_settings', 'missed_call_text', 'chat_on', 'chat_greeting', 'brand_color', 'brand_color2', 'sales_style', 'email_look', 'voice_notes',
  'review_after_booking', 'review_after_purchase', 'recover_checkouts', 'business_type', 'hidden_sections', 'digest_day', 'signatures'];
// Columns never copied as they are: ids, owners, times, addresses that must be unique, and money links that are rebuilt.
const SKIP = new Set(['id', 'account_id', 'funnel_id', 'entry_step_id', 'next_step_id', 'no_step_id', 'page_funnel_id', 'members_funnel_id', 'next_product_id', 'domain', 'slug', 'stripe_price_id', 'stripe_product_id']);
const copyable = (row) => Object.fromEntries(Object.entries(row).filter(([k, v]) => !SKIP.has(k) && !/_at$/.test(k) && !(v instanceof Date)));

function registerSnapshots(api, { getDb, HttpError, id, uniqueFunnelSlug, mine }) {
  const db = () => getDb();
  const insert = async (t, table, row) => {
    const keys = Object.keys(row);
    const r = await t.get(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')}) RETURNING id`, ...keys.map((k) => row[k]));
    return r.id;
  };

  async function capture(accountId) {
    const a = await db().get('SELECT * FROM accounts WHERE id = ?', accountId);
    const funnels = [];
    for (const f of await db().all("SELECT * FROM funnels WHERE account_id = ? ORDER BY id", accountId)) {
      funnels.push({ src: f.id, entry: f.entry_step_id, row: copyable(f), steps: (await db().all('SELECT * FROM funnel_steps WHERE funnel_id = ? ORDER BY position, id', f.id)).map((s) => ({ src: s.id, next: s.next_step_id, no: s.no_step_id, row: { ...copyable(s), slug: s.slug } })) });
    }
    return {
      version: 1,
      account: Object.fromEntries(ACCOUNT_KEYS.filter((k) => k in a).map((k) => [k, a[k]])),
      products: (await db().all('SELECT * FROM products WHERE account_id = ? ORDER BY id', accountId)).map((p) => ({ src: p.id, page: p.page_funnel_id, members: p.members_funnel_id, next: p.next_product_id, row: copyable(p) })),
      saved: (await db().all('SELECT * FROM saved_blocks WHERE account_id = ? ORDER BY id', accountId)).map((s) => ({ src: s.id, row: copyable(s) })),
      templates: (await db().all('SELECT * FROM email_templates WHERE account_id = ? ORDER BY id', accountId)).map(copyable),
      funnels,
      workflows: (await db().all('SELECT * FROM workflows WHERE account_id = ? ORDER BY id', accountId)).map((w) => ({ funnel: w.funnel_id, row: copyable(w) })),
    };
  }

  async function apply(data, target) {
    return db().tx(async (t) => {
      const P = {}, S = {}, F = {}, ST = {};
      const acc = Object.entries(data.account || {}).filter(([k]) => ACCOUNT_KEYS.includes(k));
      for (const [k, v] of acc) await t.run(`UPDATE accounts SET ${k} = ? WHERE id = ?`, v, target);
      for (const p of data.products || []) P[p.src] = await insert(t, 'products', { ...p.row, account_id: target });
      for (const s of data.saved || []) S[s.src] = await insert(t, 'saved_blocks', { ...s.row, account_id: target });
      for (const e of data.templates || []) await insert(t, 'email_templates', { ...e, account_id: target });
      // Blocks point at this business's own products and saved sections.
      const remap = (json) => {
        let blocks = []; try { blocks = JSON.parse(json || '[]'); } catch { return json; }
        return JSON.stringify(blocks.map((b) => {
          const x = { ...b };
          if (x.productId) x.productId = P[x.productId] ?? null;
          if (x.bumpProductId) x.bumpProductId = P[x.bumpProductId] ?? null;
          if (Array.isArray(x.pick) && x.type === 'products') x.pick = x.pick.map((v) => P[v]).filter(Boolean);
          if (x.savedId) x.savedId = S[x.savedId] ?? undefined;
          if ('testimonialId' in x) x.testimonialId = null;
          if (Array.isArray(x.pick) && x.type === 'reviews') x.pick = [];
          return x;
        }));
      };
      for (const f of data.funnels || []) {
        const fid = await insert(t, 'funnels', { ...f.row, account_id: target, slug: await uniqueFunnelSlug(t, f.row.name || 'page'), status: 'draft' });
        F[f.src] = fid;
        for (const s of f.steps) ST[s.src] = await insert(t, 'funnel_steps', { ...s.row, funnel_id: fid, blocks: remap(s.row.blocks), ...(s.row.variant_blocks ? { variant_blocks: remap(s.row.variant_blocks) } : {}) });
        for (const s of f.steps) await t.run('UPDATE funnel_steps SET next_step_id = ?, no_step_id = ? WHERE id = ?', ST[s.next] ?? null, ST[s.no] ?? null, ST[s.src]);
        await t.run('UPDATE funnels SET entry_step_id = ? WHERE id = ?', ST[f.entry] ?? null, fid);
      }
      for (const p of data.products || []) {
        await t.run('UPDATE products SET page_funnel_id = ?, members_funnel_id = ?, next_product_id = ? WHERE id = ?', F[p.page] ?? null, F[p.members] ?? null, P[p.next] ?? null, P[p.src]);
      }
      // Follow-ups arrive switched off, pointed at the new pages, ready to review.
      let wfs = 0;
      for (const w of data.workflows || []) {
        let g = {}; try { g = JSON.parse(w.row.graph || '{}'); } catch { /* keep */ }
        for (const n of Object.values(g.nodes || {})) {
          if (!n.config) continue;
          if (n.config.funnel_id) n.config.funnel_id = F[n.config.funnel_id] ?? null;
          if (n.config.step_id) n.config.step_id = ST[n.config.step_id] ?? null;
          if (n.config.pipeline_id) n.config.pipeline_id = null;
        }
        await insert(t, 'workflows', { ...w.row, account_id: target, funnel_id: F[w.funnel] ?? null, status: 'draft', graph: JSON.stringify(g) });
        wfs++;
      }
      return { pages: Object.keys(F).length, products: Object.keys(P).length, followups: wfs, templates: (data.templates || []).length, saved: Object.keys(S).length };
    });
  }
  const summary = (d) => ({ pages: (d.funnels || []).length, products: (d.products || []).length, followups: (d.workflows || []).length, templates: (d.templates || []).length, calendar: Boolean(d.account?.booking), assistant: Boolean(d.account?.ai_settings) });

  api.get('/snapshots', async (req, res) => {
    const rows = await db().all('SELECT id, name, source_name, data, created_at FROM snapshots WHERE user_id = ? ORDER BY id DESC', req.user.id);
    res.json(rows.map((r) => { let d = {}; try { d = JSON.parse(r.data); } catch { /* empty */ } return { id: r.id, name: r.name, source_name: r.source_name, created_at: r.created_at, ...summary(d) }; }));
  });
  api.post('/snapshots', async (req, res) => {
    if (!await mine(req.user.id, req.accountId)) throw new HttpError(403, 'Only the owner can save a snapshot of this business');
    const a = await db().get('SELECT name FROM accounts WHERE id = ?', req.accountId);
    const name = String(req.body?.name || '').trim().slice(0, 100) || `${a.name} setup`;
    const data = await capture(req.accountId);
    const r = await db().get('INSERT INTO snapshots (user_id, name, source_name, data) VALUES (?, ?, ?, ?) RETURNING id', req.user.id, name, a.name, JSON.stringify(data));
    res.status(201).json({ id: r.id, name, ...summary(data) });
  });
  api.post('/snapshots/:id/apply', async (req, res) => {
    const snap = await db().get('SELECT * FROM snapshots WHERE id = ? AND user_id = ?', id(req.params.id), req.user.id);
    if (!snap) throw new HttpError(404, 'Snapshot not found');
    const target = req.body?.to_account ? id(req.body.to_account) : req.accountId;
    if (!await mine(req.user.id, target)) throw new HttpError(403, 'You can only use a snapshot in a business you own');
    res.json({ ok: true, account: target, ...(await apply(JSON.parse(snap.data), target)) });
  });
  api.delete('/snapshots/:id', async (req, res) => {
    await db().run('DELETE FROM snapshots WHERE id = ? AND user_id = ?', id(req.params.id), req.user.id);
    res.json({ ok: true });
  });

  return { capture, apply };
}

module.exports = { registerSnapshots };
