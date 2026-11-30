'use strict';
// Usage rebilling for agencies: what each client business used this month in texts and AI,
// what that cost, the agency's markup, and an invoice for it in one click (sent from the
// agency's own business, the first one the owner made).
const { costCents: smsCents } = require('./trust');

function registerRebill(api, { getDb, HttpError, id, invoices, formatMoney }) {
  const db = () => getDb();
  const monthRange = (m) => {
    const [y, mo] = /^\d{4}-\d{2}$/.test(String(m || '')) ? m.split('-').map(Number) : [new Date().getUTCFullYear(), new Date().getUTCMonth() + 1];
    return { key: `${y}-${String(mo).padStart(2, '0')}`, from: new Date(Date.UTC(y, mo - 1, 1)).toISOString(), to: new Date(Date.UTC(y, mo, 1)).toISOString() };
  };
  async function usageOf(accountId, r) {
    const texts = await db().all("SELECT body FROM messages WHERE account_id = ? AND channel = 'sms' AND direction = 'out' AND status NOT IN ('logged') AND status NOT LIKE 'failed%' AND created_at >= ? AND created_at < ?", accountId, r.from, r.to);
    const ai = await db().get("SELECT COALESCE(SUM(cost_cents), 0) AS c, COUNT(*) FILTER (WHERE action NOT IN ('preview'))::int AS n FROM ai_runs WHERE account_id = ? AND created_at >= ? AND created_at < ?", accountId, r.from, r.to);
    const textCents = texts.reduce((n, t) => n + smsCents(t.body), 0);
    return { texts: texts.length, text_cents: Math.round(textCents * 100) / 100, ai_replies: ai.n, ai_cents: Math.round(Number(ai.c) * 100) / 100 };
  }
  const owned = (userId) => db().all("SELECT a.id, a.name, a.from_email, a.rebill_markup FROM memberships m JOIN accounts a ON a.id = m.account_id WHERE m.user_id = ? AND m.role = 'owner' ORDER BY a.id", userId);

  api.get('/agency/usage', async (req, res) => {
    const r = monthRange(req.query.month);
    const list = await owned(req.user.id);
    const rows = [];
    for (const a of list.slice(1)) { // every business after the agency's own
      const u = await usageOf(a.id, r);
      const cost = u.text_cents + u.ai_cents;
      const bill = Math.round(cost * (1 + (Number(a.rebill_markup) || 0) / 100));
      rows.push({ id: a.id, name: a.name, email: a.from_email || '', markup: Number(a.rebill_markup) || 0, ...u, cost_cents: Math.round(cost * 100) / 100, bill_cents: bill,
        invoiced: Boolean(await db().get('SELECT 1 FROM invoices WHERE account_id = ? AND title = ?', list[0].id, `Usage for ${a.name}, ${r.key}`)) });
    }
    res.json({ month: r.key, agency: list[0] ? { id: list[0].id, name: list[0].name } : null, rows });
  });
  api.put('/agency/usage/:accountId/markup', async (req, res) => {
    const list = await owned(req.user.id);
    const a = list.slice(1).find((x) => x.id === id(req.params.accountId));
    if (!a) throw new HttpError(404, 'That isn’t one of your client businesses');
    const m = Math.round(Number(req.body?.markup));
    if (!Number.isFinite(m) || m < 0 || m > 1000) throw new HttpError(400, 'Markup is a percentage between 0 and 1000');
    await db().run('UPDATE accounts SET rebill_markup = ? WHERE id = ?', m, a.id);
    res.json({ markup: m });
  });
  api.post('/agency/usage/:accountId/invoice', async (req, res) => {
    const list = await owned(req.user.id);
    const a = list.slice(1).find((x) => x.id === id(req.params.accountId));
    if (!a) throw new HttpError(404, 'That isn’t one of your client businesses');
    const r = monthRange(req.body?.month);
    const u = await usageOf(a.id, r);
    const k = 1 + (Number(a.rebill_markup) || 0) / 100;
    const items = [
      ...(u.texts ? [{ description: `Text messages (${u.texts})`, qty: 1, price_cents: Math.max(50, Math.round(u.text_cents * k)) }] : []),
      ...(u.ai_replies ? [{ description: `AI assistant replies (${u.ai_replies})`, qty: 1, price_cents: Math.max(50, Math.round(u.ai_cents * k)) }] : []),
    ];
    if (!items.length) throw new HttpError(400, 'Nothing used this month to bill for');
    const inv = await invoices.createInvoice(list[0].id, { client_email: String(req.body?.email || a.from_email || '').trim(), client_name: a.name, title: `Usage for ${a.name}, ${r.key}`,
      items, note: `Texting and AI assistant usage for ${r.key}.`, send: Boolean(req.body?.send) });
    res.status(201).json({ id: inv.id, total: formatMoney(inv.total_cents ?? 0, 'usd') });
  });
}

module.exports = { registerRebill };
