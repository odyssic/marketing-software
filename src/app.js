const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const { openDb, appSecret, defaultDir } = require('./db');
const auth = require('./auth');
const { renderPage, esc, formatMoney } = require('./render');
const { createAssistant } = require('./assistant');
const { registerTrust } = require('./trust');
const { offerState, CLAIMED_SQL } = require('./offer');
const { TEMPLATES } = require('./templates');
const mailer = require('./mailer');
const stripe = require('./stripe');
const { createPeople, ADDRESS } = require('./people');
const { createLevers } = require('./levers');
const { registerDashboard } = require('./dashboard');
const { registerAccounts } = require('./accounts');
const { createMessaging } = require('./messaging');
const { createWorkflows } = require('./workflows');
const { createMoves } = require('./moves');
const { registerPrint } = require('./print');
const { createDigest } = require('./digest');
const { registerFunnelKit } = require('./funnelkit');
const { SITE_TEMPLATES } = require('./sites');
const { registerLibrary, approvedTestimonials } = require('./library');
const { registerUploads } = require('./uploads');
const business = require('./business');
const { registerBounces } = require('./bounces');
const { rillyEmail } = require('./emailhtml');
const segments = require('./segments');
const { registerBookings, settingsOf: bookingSettingsOf } = require('./bookings');
const { createCalSync } = require('./calsync');
const attribution = require('./attribution');
const { registerInvoices } = require('./invoices');
const { registerSetup } = require('./setup');
const { registerBilling, planOf } = require('./billing');
const { createOnboarding } = require('./onboarding');
const { registerDomains } = require('./domains');
const { registerSaved } = require('./saved');
const { registerTeam } = require('./team');
const { registerFiles } = require('./files');
const seo = require('./seo');
const { createReports } = require('./reports');
const { registerEmailPlus, splitForTest, pickWinner } = require('./emailplus');
const { registerTexting } = require('./texting');
const { registerTasks } = require('./tasks');
const { registerReviews } = require('./reviews');
const { registerChat } = require('./chat');
const handles = require('./handles');
const palette = require('./palette');
const { registerMembers } = require('./members');
const { registerCourses } = require('./courses');
const { registerCommunity } = require('./community');
const { registerMetrics } = require('./metrics');
const { registerAnalytics, deviceOf } = require('./analytics');
const { registerBlog } = require('./blog');
const { registerCheckout } = require('./checkout');
const { createIntegrations } = require('./integrations');
const { registerAffiliates } = require('./affiliates');

const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
  .trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60) || 'page';
const CURRENCIES = ['usd', 'eur', 'gbp', 'cad', 'aud'];
const BILLING = ['one_time', 'monthly', 'yearly'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const parseTags = (t) => [...new Set((Array.isArray(t) ? t : String(t || '').split(/[,;]/))
  .map((x) => String(x).trim().replace(/^["']+|["']+$/g, '').trim().toLowerCase()).filter(Boolean))];
const isUniqueViolation = (e) => e?.code === '23505';
const iso = (d) => (d instanceof Date ? d.toISOString() : d);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// dbPath: ':memory:' for a throwaway in-process database (tests), a directory
// for a local PGlite database, or omitted to use DATABASE_URL when set.
function createApp({ dbPath, assistantBrain = null } = {}) {
  let db, secret, ready, moves;
  const dbOptions = dbPath === ':memory:' ? {} : dbPath ? { dir: dbPath }
    : process.env.DATABASE_URL ? { url: process.env.DATABASE_URL } : { dir: defaultDir() };
  // Connect lazily on the first request, and retry on the next one if it failed
  // (a serverless instance shouldn't stay broken after one bad connection).
  const init = () => (ready ??= (async () => {
    db = await openDb(dbOptions);
    secret = await appSecret(db);
    for (const a of await db.all("SELECT id FROM accounts WHERE handle = '' LIMIT 5000")) await handles.handleOf(db, a.id).catch(() => {});
  })().catch((e) => { ready = null; throw e; }));

  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(async (req, res, next) => { try { await init(); next(); } catch (e) { next(e); } });

  // Custom domains: a funnel can live at its own domain (e.g. shop.example.com).
  // Requests for that domain are served from the funnel's pages. On Netlify an
  // edge function forwards them as /d/<host>/<path>; locally the Host header is used.
  const ownHost = (h) => !h || h === 'localhost' || /^127\.|^\[?::1/.test(h) || h.endsWith('.netlify.app')
    || (process.env.APP_HOSTS || '').split(',').map((x) => x.trim().toLowerCase()).includes(h)
    || (process.env.PUBLIC_URL && new URL(process.env.PUBLIC_URL).hostname === h);
  const domainCache = new Map();
  const hostForms = (h) => { const bare = h.replace(/^www\./, ''); return [bare, `www.${bare}`]; };
  // A flow with a domain of its own (fieldguide.com): the whole domain is that flow.
  const flowForDomain = async (host) => {
    // Only "no flow here" is remembered (most custom domains are a business's); a flow's
    // status is read fresh, so publishing or unpublishing shows straight away.
    const miss = domainCache.get(`f:${host}`);
    if (miss && miss.at > Date.now() - 30e3) return null;
    const [bare, www] = hostForms(host);
    const f = await db.get('SELECT id, slug, account_id, status FROM funnels WHERE domain IN (?, ?) LIMIT 1', bare, www);
    if (!f) domainCache.set(`f:${host}`, { at: Date.now() });
    return f || null;
  };
  // The account that connected this domain (one domain per account).
  const accountForDomain = async (host) => {
    const hit = domainCache.get(host);
    if (hit && hit.at > Date.now() - 30e3) return hit.account;
    const a = await db.get('SELECT id, home_funnel_id FROM accounts WHERE domain = ?', host);
    if (a) domainCache.set(host, { account: a, at: Date.now() });
    return a || null;
  };
  const PASS = /^\/(t|s|u|b|r|dl|m|my|rv|chat|pay|hooks|legal|checkout|stripe|unsubscribe|f|cal)\//;
  // A custom domain's sitemap, robots rules and llms.txt (a plain summary for AI assistants).
  async function siteFiles(acct, host, path, res) {
    const base = `https://${host}`;
    if (path === '/robots.txt') return res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /dl/\nDisallow: /t/\n\nSitemap: ${base}/sitemap.xml\n`);
    const a = await db.get('SELECT name, home_funnel_id FROM accounts WHERE id = ?', acct.id);
    const funnels = await db.all("SELECT id, name, slug, kind, entry_step_id FROM funnels WHERE account_id = ? AND status = 'live' AND kind <> 'members' ORDER BY (id = ?) DESC, id", acct.id, a.home_funnel_id || 0);
    const pages = [];
    for (const f of funnels) {
      const prefix = f.id === a.home_funnel_id ? '' : `/${f.slug}`;
      for (const s of await db.all('SELECT id, name, slug, settings, updated_at FROM funnel_steps WHERE funnel_id = ? ORDER BY position, id', f.id)) {
        const st = JSON.parse(s.settings || '{}');
        if (f.kind !== 'website' && s.id !== f.entry_step_id) continue; // thank-you and checkout steps stay out of search
        pages.push({ loc: `${base}${prefix}${s.id === f.entry_step_id ? '' : `/${s.slug}`}` || `${base}/`, title: st.seoTitle || s.name, about: st.seoSummary || st.seoDescription || '', updated: s.updated_at });
      }
    }
    pages.push(...await blog.sitePages(acct.id, base)); // published blog posts
    if (path === '/sitemap.xml') {
      const x = (v) => String(v).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
      return res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `  <url><loc>${x(p.loc || `${base}/`)}</loc>${p.updated ? `<lastmod>${new Date(p.updated).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
    }
    return res.type('text/plain; charset=utf-8').send(`# ${a.name}\n\n${pages.map((p) => `- [${p.title}](${p.loc || `${base}/`})${p.about ? `: ${p.about}` : ''}`).join('\n')}\n`);
  }
  app.use(async (req, res, next) => {
    let host = String(req.hostname || '').toLowerCase();
    let path = req.path;
    const viaEdge = req.path.match(/^\/d\/([a-z0-9.-]+)(\/.*)?$/i);
    if (viaEdge) { host = viaEdge[1].toLowerCase(); path = viaEdge[2] || '/'; } else if (ownHost(host)) { lastBase = `${req.protocol}://${req.host}`; return next(); }
    if (PASS.test(path)) { req.url = path + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''); return next(); }
    const nothing = () => res.status(404).type('text').send('Nothing is published at this address yet.');
    const flow = await flowForDomain(host).catch(() => null);
    if (flow) {
      if (flow.status !== 'live') return nothing();
      req.publicHost = host; req.domainBase = ''; req.viaDomain = true;
      if (path === '/robots.txt') return res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /dl/\nDisallow: /t/\n\nSitemap: https://${host}/sitemap.xml\n`);
      if (path === '/sitemap.xml') {
        const f = await db.get('SELECT kind, entry_step_id FROM funnels WHERE id = ?', flow.id);
        const steps = await db.all('SELECT id, slug, updated_at FROM funnel_steps WHERE funnel_id = ? ORDER BY position, id', flow.id);
        const urls = steps.filter((s) => f.kind === 'website' || s.id === f.entry_step_id).map((s) => `  <url><loc>https://${host}/${s.id === f.entry_step_id ? '' : s.slug}</loc></url>`);
        return res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
      }
      const segs = path.split('/').filter(Boolean);
      const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      req.url = `/f/${flow.slug}${segs.length ? `/${segs.join('/')}` : ''}${q}`;
      return next();
    }
    const acct = await accountForDomain(host).catch(() => null);
    if (!acct) return nothing();
    req.publicHost = host;
    if (['/sitemap.xml', '/robots.txt', '/llms.txt'].includes(path)) return siteFiles(acct, host, path, res);
    // "/blog" and "/blog/<post>" are the business's blog, once it has published a post.
    if (/^\/blog(\/|$)/.test(path) && await blog.hasPosts(acct.id)) {
      req.url = `/blog/${acct.id}${path.slice(5)}${req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''}`;
      req.blogOnDomain = true;
      return next();
    }
    // "/" and "/<page>" are the home website; "/<name>/..." is any other live site or funnel.
    const segs = path.split('/').filter(Boolean);
    const home = acct.home_funnel_id && await db.get("SELECT slug FROM funnels WHERE id = ? AND status = 'live'", acct.home_funnel_id);
    const homeHasPage = home && segs[0] && await db.get('SELECT 1 FROM funnel_steps WHERE funnel_id = ? AND slug = ?', acct.home_funnel_id, segs[0]);
    const other = segs[0] && !homeHasPage && await db.get("SELECT slug FROM funnels WHERE account_id = ? AND slug = ? AND status = 'live'", acct.id, segs[0]);
    let target, rest;
    if (other) { target = other.slug; rest = segs.slice(1); req.domainBase = `/${other.slug}`; } else if (home) { target = home.slug; rest = segs; req.domainBase = ''; } else return nothing();
    const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    req.url = `/f/${target}${rest.length ? `/${rest.join('/')}` : ''}${q}`;
    req.viaDomain = true;
    next();
  });

  const baseUrl = (req) => process.env.PUBLIC_URL || `${req.protocol}://${req.host}`; // req.host honours X-Forwarded-Host
  const unsubToken = (contactId) => `${contactId}.${crypto.createHmac('sha256', secret).update(`unsub:${contactId}`).digest('hex').slice(0, 24)}`;
  const orderToken = (orderId) => crypto.createHmac('sha256', secret).update(`order:${orderId}`).digest('hex').slice(0, 24);
  const id = (v) => (/^\d{1,9}$/.test(String(v)) ? Number(v) : -1);

  // ---------- helpers scoped to the signed-in workspace ----------
  // Helpers that may run inside a transaction take the query runner `q` first.
  const getFunnel = async (accountId, funnelId) => {
    const f = await db.get('SELECT * FROM funnels WHERE id = ? AND account_id = ?', id(funnelId), accountId);
    if (!f) throw new HttpError(404, 'Funnel not found');
    return f;
  };
  const getStep = async (accountId, stepId) => {
    const s = await db.get(`SELECT s.*, f.account_id, f.slug AS funnel_slug FROM funnel_steps s
      JOIN funnels f ON f.id = s.funnel_id WHERE s.id = ? AND f.account_id = ?`, id(stepId), accountId);
    if (!s) throw new HttpError(404, 'Page not found');
    return s;
  };
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const stepInFunnel = async (q, funnelId, stepId) => {
    const st = await q.get('SELECT * FROM funnel_steps WHERE id = ? AND funnel_id = ?', id(stepId), funnelId);
    if (!st) throw new HttpError(400, 'That page isn’t part of this funnel');
    return st;
  };
  const stepOut = (s) => ({ ...s, blocks: JSON.parse(s.blocks), settings: JSON.parse(s.settings),
    variant_blocks: s.variant_blocks ? JSON.parse(s.variant_blocks) : null, variant_settings: s.variant_settings ? JSON.parse(s.variant_settings) : null });
  const contactOut = (c) => people.personOut(c);
  const uniqueFunnelSlug = async (q, name) => {
    let slug = slugify(name);
    while (await q.get('SELECT 1 FROM funnels WHERE slug = ?', slug)) {
      slug = `${slugify(name).slice(0, 52)}-${crypto.randomBytes(3).toString('hex')}`;
    }
    return slug;
  };
  const uniqueStepSlug = async (q, funnelId, name, exceptId = 0) => {
    const base = slugify(name);
    let slug = base;
    for (let n = 2; await q.get('SELECT 1 FROM funnel_steps WHERE funnel_id = ? AND slug = ? AND id != ?', funnelId, slug, exceptId); n++) {
      slug = `${base}-${n}`;
    }
    return slug;
  };
  const insertStep = async (q, funnelId, step, position) => (await q.get(`INSERT INTO funnel_steps
      (funnel_id, name, slug, position, blocks, settings) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
  funnelId, step.name, await uniqueStepSlug(q, funnelId, step.slug || step.name), position,
  JSON.stringify(step.blocks || []), JSON.stringify(step.settings || {}))).id;

  const people = createPeople({ getDb: () => db, HttpError, parseTags, id, formatMoney });
  const { upsertContact, logEvent } = people;
  const levers = createLevers({ getDb: () => db, formatMoney });
  // Links in emails sent by background jobs need an absolute base URL.
  let lastBase = null;
  const publicBase = () => process.env.PUBLIC_URL || lastBase || `http://localhost:${process.env.PORT || 3000}`;
  const messaging = createMessaging({ getDb: () => db, getSecret: () => secret, publicBase, logEvent });
  const workflows = createWorkflows({ getDb: () => db, HttpError, id, people, messaging, getAccount: (a) => getAccount(a) });
  // Integrations (webhooks) only queue work here; it's sent by app.runJobs.
  const integrations = createIntegrations({ getDb: () => db, HttpError, id, people, workflows, parseTags, roleIn: (...a) => team.roleIn(...a), publicBase });
  people.hooks.onEvent = async (a, e) => { await integrations.onEvent(a, e); await workflows.onEvent(a, e); };
  people.hooks.onTagsAdded = async (a, p, t) => { await integrations.onTagsAdded(a, p, t); await workflows.onTagsAdded(a, p, t); };
  people.hooks.onCreated = integrations.onPersonCreated;
  let digest, funnelKit;
  moves = createMoves({ getDb: () => db, HttpError, id, leversFor: (a) => leversFor(a), getAccount: (a) => getAccount(a), messaging, formatMoney });
  const getAccount = (accountId) => db.get('SELECT * FROM accounts WHERE id = ?', accountId);
  // Lever metrics plus which lever to focus on (pinned, or the weakest).
  const leversFor = async (accountId) => {
    const all = await levers.compute(accountId);
    const account = await getAccount(accountId);
    return Object.assign(all, { focus: levers.focusOf(all, account.pinned_lever) });
  };

  // Totals per currency, e.g. [{ currency: 'usd', cents: 120000, label: '$1,200' }].
  const moneyTotals = (rows) => Object.entries(rows.reduce((acc, r) => ({ ...acc, [r.currency]: (acc[r.currency] || 0) + r.value_cents }), {}))
    .sort((x, y) => y[1] - x[1]).map(([currency, cents]) => ({ currency, cents, label: formatMoney(cents, currency) }));
  const productsMap = async (accountId) => Object.fromEntries(
    (await db.all(`SELECT p.*, CASE WHEN f.status = 'live' THEN f.slug END AS page_slug, ${CLAIMED_SQL} AS claimed FROM products p
      LEFT JOIN funnels f ON f.id = p.page_funnel_id WHERE p.account_id = ?`, accountId)).map((p) => [p.id, p]),
  );
  // Public URL of the page a step's "yes" (next_step_id) or "no" exit leads to.
  const linkUrl = async (linkedId) => {
    const st = linkedId && await db.get(`SELECT s.slug, f.slug AS funnel_slug FROM funnel_steps s
      JOIN funnels f ON f.id = s.funnel_id WHERE s.id = ?`, linkedId);
    return st ? `/f/${st.funnel_slug}/${st.slug}` : null;
  };
  const stepAfter = async (stepId) => linkUrl((await db.get('SELECT next_step_id FROM funnel_steps WHERE id = ?', stepId))?.next_step_id);

  // Marks an order paid and adds the buyer to contacts, tagged as a customer.
  // Idempotent: the success redirect and the Stripe webhook can both call it.
  async function fulfilOrder(order, { email, name = '', sessionId, customer = null, paymentMethod = null } = {}) {
    let fresh = false;
    await db.tx(async (t) => {
      const cur = await t.get('SELECT status FROM orders WHERE id = ? FOR UPDATE', order.id);
      if (cur.status === 'paid') return;
      fresh = true;
      const product = order.product_id && await t.get('SELECT * FROM products WHERE id = ?', order.product_id);
      const contact = await upsertContact(t, order.account_id, {
        email: email || order.email, first_name: name.split(' ')[0] || '',
        last_name: name.split(' ').slice(1).join(' '),
        tags: ['customer', ...parseTags(product?.tag)], source: 'funnel', entry: order.source === 'invoice' ? `Paid: ${order.product_name}` : `Bought: ${order.product_name}`,
      });
      await t.run(`UPDATE orders SET status = 'paid', paid_at = now(), contact_id = ?, email = ?,
        stripe_session_id = COALESCE(?, stripe_session_id), stripe_customer = COALESCE(?, stripe_customer),
        stripe_payment_method = COALESCE(?, stripe_payment_method) WHERE id = ?`,
      contact.id, String(email || order.email).toLowerCase(), sessionId ?? null, customer, paymentMethod, order.id);
      await logEvent(t, order.account_id, {
        person_id: contact.id, type: 'purchase', source: order.source || 'funnel', value_cents: order.amount_cents,
        meta: { order_id: order.id, product: order.product_name, funnel_id: order.funnel_id },
      });
      if (order.funnel_id && order.step_id) {
        const osrc = (() => { try { return JSON.parse(order.attribution || 'null'); } catch { return null; } })();
        await t.run("INSERT INTO page_events (account_id, funnel_id, step_id, type, contact_id, variant, source) VALUES (?, ?, ?, 'sale', ?, ?, ?)",
          order.account_id, order.funnel_id, order.step_id, contact.id, order.variant || 'a', osrc?.source || '');
        if (osrc) await t.run("UPDATE contacts SET attribution = ? WHERE id = ? AND attribution = ''", order.attribution, contact.id);
      }
    });
    if (fresh) await invoices.onOrderPaid(order).catch((e) => console.error('invoice paid:', e.message));
    if (fresh) await members.onOrderPaid(order).catch((e) => console.error('members access:', e.message));
    if (fresh) await community.onOrderPaid(order).catch((e) => console.error('community access:', e.message));
    if (fresh) await checkout.onOrderPaid(order).catch((e) => console.error('coupon use:', e.message));
    if (fresh) await bookings.onOrderPaid(order).catch((e) => console.error('paid booking:', e.message));
    if (fresh) await affiliates.onOrderPaid(order).catch((e) => console.error('partner commission:', e.message));
    if (fresh) await deliverProduct(order).catch((e) => console.error('product delivery:', e.message));
  }
  // What they bought, straight to their inbox: an uploaded file as a personal download
  // link (each download is counted on their record), or the product's link.
  // A buyer's own link to what they bought: their counted link to an uploaded file, or the product's link.
  async function productLink(product, accountId, contactId) {
    if (!product?.deliver_url) return '';
    const own = files.ownFileId(product.deliver_url);
    const ownOk = own && await db.get('SELECT 1 FROM uploads WHERE id = ? AND account_id = ?', own, accountId);
    return ownOk ? files.linkFor(contactId, own) : product.deliver_url;
  }
  async function deliverProduct(order) {
    const product = order.product_id && await db.get('SELECT * FROM products WHERE id = ?', order.product_id);
    if (!product?.deliver_url) return;
    const o = await db.get('SELECT contact_id FROM orders WHERE id = ?', order.id);
    const contact = o?.contact_id && await db.get('SELECT * FROM contacts WHERE id = ?', o.contact_id);
    if (!contact?.email) return;
    const account = await getAccount(order.account_id);
    const link = await productLink(product, order.account_id, contact.id);
    await messaging.sendTransactional({ account, to: contact.email, contactId: contact.id,
      subject: `Here’s your ${product.name}`,
      text: `Hi ${contact.first_name || 'there'},\n\nThank you for your order! Here’s your ${product.name}:\n${link}\n\nSave this email so you can find it again. Any trouble opening it? Just reply and we’ll help.\n\n${account.from_name || account.name}` });
  }

  // ---------- API ----------
  const api = express.Router();
  api.use(express.json({ limit: '1mb' }));
  // Basic CSRF defence: state-changing API calls must be JSON, which a
  // cross-site HTML form cannot send.
  api.use((req, res, next) => {
    // Check the header, not req.is(): DELETEs have no body, and req.is() is null without one.
    // Photo uploads send the image itself; image/* also can't come from a cross-site form.
    const type = String(req.get('content-type') || '');
    if (req.method === 'POST' && req.path === '/uploads' && (type.startsWith('image/') || ['application/pdf', 'application/zip', 'audio/mpeg', 'video/mp4'].includes(type))) return next();
    if (req.method !== 'GET' && !type.startsWith('application/json')) {
      return res.status(415).json({ error: 'Expected application/json' });
    }
    next();
  });

  api.get('/health', async (req, res) => {
    await db.get('SELECT 1');
    res.json({ ok: true, database: dbOptions.url ? 'postgres' : 'pglite' });
  });

  // Single owner: the first person to sign up owns the app; after that,
  // sign-up is closed (set ALLOW_SIGNUPS=1 to run it multi-tenant).
  const signupOpen = async () => process.env.ALLOW_SIGNUPS === '1' || !(await db.get('SELECT 1 FROM users LIMIT 1'));
  api.get('/auth/status', async (req, res) => {
    const p = planOf({});
    res.json({ hasOwner: Boolean(await db.get('SELECT 1 FROM users LIMIT 1')), signupOpen: await signupOpen(), emailLive: mailer.isLive(),
      plan: { enabled: p.enabled, priceCents: p.priceCents, extraCents: p.extraCents, currency: p.currency, trialDays: p.trialDays } });
  });

  api.post('/auth/signup', async (req, res) => {
    const { name, password, workspace } = req.body || {};
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!await signupOpen()) throw new HttpError(403, 'This app already has an owner. Sign in instead.');
    if (!name?.trim() || !EMAIL_RE.test(email)) throw new HttpError(400, 'Name and a valid email are required');
    if (password && password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
    if (await db.get('SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'An account with this email already exists');
    let ids;
    try {
      ids = await db.tx(async (t) => {
        const u = await t.get('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?) RETURNING id',
          email, name.trim(), password ? auth.hashPassword(password) : '');
        const a = await t.get('INSERT INTO accounts (name, from_name, from_email, business_type) VALUES (?, ?, ?, ?) RETURNING id',
          workspace?.trim() || `${name.trim()}'s business`, name.trim(), email, business.cleanType(req.body?.business_type));
        await t.run('INSERT INTO memberships (user_id, account_id) VALUES (?, ?)', u.id, a.id);
        await handles.handleOf(t, a.id);
        return { userId: u.id, accountId: a.id };
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new HttpError(409, 'An account with this email already exists');
      throw e;
    }
    await auth.createSession(db, req, res, ids.userId, ids.accountId);
    // Starting follow-ups (and deals board) for this kind of business. The sign-up form doesn't
    // ask the kind any more (setup does, straight after), so they're added once it's chosen.
    if (business.cleanType(req.body?.business_type)) await workflows.seedDefaults(ids.accountId);
    res.status(201).json({ ok: true });
  });

  api.post('/auth/login', async (req, res) => {
    const { password } = req.body || {};
    const user = await db.get('SELECT * FROM users WHERE email = ?', String(req.body?.email || '').trim().toLowerCase());
    if (!user || !auth.verifyPassword(String(password || ''), user.password_hash)) {
      throw new HttpError(401, 'Wrong email or password');
    }
    const m = await db.get('SELECT account_id FROM memberships WHERE user_id = ? ORDER BY account_id LIMIT 1', user.id);
    await auth.createSession(db, req, res, user.id, m.account_id);
    res.json({ ok: true });
  });

  // Email sign-in link: always answers the same way, so it can't be used to
  // find out who has an account. Links last 15 minutes and work once.
  api.post('/auth/magic', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email');
    const user = await db.get('SELECT * FROM users WHERE email = ?', email);
    const out = { ok: true };
    if (user) {
      const token = crypto.randomBytes(32).toString('base64url');
      await db.run("DELETE FROM magic_links WHERE expires_at < now() - interval '1 day'");
      await db.run("INSERT INTO magic_links (token_hash, user_id, expires_at) VALUES (?, ?, now() + interval '15 minutes')",
        crypto.createHash('sha256').update(token).digest('hex'), user.id);
      const link = `${baseUrl(req)}/auth/magic/${token}`;
      await mailer.sendEmail({
        ...mailer.senderFor({ name: 'Rilly' }), to: email, subject: 'Your sign-in link',
        text: `Hi ${user.name.split(' ')[0]},\n\nClick to sign in (the link works once, for 15 minutes):\n${link}\n\nIf you didn’t ask for this, ignore this email.`,
        html: rillyEmail({ base: baseUrl(req), title: `Sign in to Rilly`, preheader: 'Your sign-in link works once, for 15 minutes.', blocks: [
          { p: `Hi ${user.name.split(' ')[0]}, here’s your sign-in link. It works once, for 15 minutes.` },
          { button: ['Sign in', link] },
          { small: 'If you didn’t ask for this, you can ignore this email.' },
        ] }),
      });
      // With no email provider (local development) the link is shown on screen instead.
      if (!mailer.isLive() && process.env.NODE_ENV !== 'production') out.devLink = link;
    }
    res.json(out);
  });

  // Forgot password: an emailed link (30 minutes, works once) to choose a new one.
  // Answers the same way whether or not the email has an account.
  api.post('/auth/reset', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email');
    const user = await db.get('SELECT * FROM users WHERE email = ?', email);
    const out = { ok: true };
    if (user) {
      const token = crypto.randomBytes(32).toString('base64url');
      await db.run("DELETE FROM magic_links WHERE expires_at < now() - interval '1 day'");
      await db.run("UPDATE magic_links SET used_at = now() WHERE user_id = ? AND purpose = 'reset' AND used_at IS NULL", user.id);
      await db.run("INSERT INTO magic_links (token_hash, user_id, expires_at, purpose) VALUES (?, ?, now() + interval '30 minutes', 'reset')",
        crypto.createHash('sha256').update(token).digest('hex'), user.id);
      const link = `${baseUrl(req)}/#/reset/${token}`;
      const first = user.name.split(' ')[0];
      await mailer.sendEmail({
        ...mailer.senderFor({ name: 'Rilly' }), to: email, subject: 'Reset your Rilly password',
        text: `Hi ${first},\n\nChoose a new password here (the link works once, for 30 minutes):\n${link}\n\nIf you didn’t ask for this, ignore this email. Your password stays the same.`,
        html: rillyEmail({ base: baseUrl(req), title: 'Reset your password', preheader: 'Choose a new password. The link works once, for 30 minutes.', blocks: [
          { p: `Hi ${first}, click below to choose a new password. The link works once, for 30 minutes.` },
          { button: ['Choose a new password', link] },
          { small: 'If you didn’t ask for this, you can ignore this email. Your password stays the same.' },
        ] }),
      });
      if (!mailer.isLive() && process.env.NODE_ENV !== 'production') out.devLink = link;
    }
    res.json(out);
  });

  // Set the new password, sign out everywhere else, and sign in here.
  api.post('/auth/reset/confirm', async (req, res) => {
    const password = String(req.body?.password || '');
    if (password.length < 8) throw new HttpError(400, 'Use at least 8 characters');
    const hash = crypto.createHash('sha256').update(String(req.body?.token || '')).digest('hex');
    const link = await db.get(`UPDATE magic_links SET used_at = now() WHERE token_hash = ? AND used_at IS NULL
      AND expires_at > now() AND purpose = 'reset' RETURNING user_id`, hash);
    if (!link) throw new HttpError(400, 'This reset link has expired or was already used. Ask for a new one.');
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', auth.hashPassword(password), link.user_id);
    await db.run('DELETE FROM sessions WHERE user_id = ?', link.user_id);
    const m = await db.get('SELECT account_id FROM memberships WHERE user_id = ? ORDER BY account_id LIMIT 1', link.user_id);
    await auth.createSession(db, req, res, link.user_id, m.account_id);
    res.json({ ok: true });
  });

  api.post('/auth/logout', async (req, res) => {
    await auth.destroySession(db, req, res);
    res.json({ ok: true });
  });

  const team = registerTeam(api, { getDb: () => db, HttpError, id, publicBase: () => publicBase() });
  team.publicRoutes(api);
  api.use(auth.requireAuth(() => db));
  // "View as client": the agency sees the business exactly as their client does, and nothing can be changed.
  api.use((req, res, next) => (req.get('x-view-as') === 'client' && !['GET', 'HEAD'].includes(req.method) && !/^\/(auth\b|accounts\/\d+\/switch$)/.test(req.path)
    ? res.status(423).json({ error: 'You’re viewing as your client, so changes are off. Exit client view to edit.' }) : next()));
  team.privateRoutes(api);
  const reports = createReports({ getDb: () => db, HttpError, publicBase: () => publicBase() });
  reports.register(api);
  // Agency brand: your name, logo and colour on the businesses you own, for everyone working in them.
  api.get('/agency-brand', async (req, res) => {
    const u = await db.get('SELECT brand_name, brand_logo, brand_color FROM users WHERE id = ?', req.user.id);
    res.json({ name: u.brand_name, logo: u.brand_logo, color: u.brand_color });
  });
  api.put('/agency-brand', async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    const logo = String(req.body?.logo || '').trim().slice(0, 500);
    const color = String(req.body?.color || '').trim().toLowerCase();
    if (logo && !/^https?:\/\//.test(logo)) throw new HttpError(400, 'Upload a logo, or paste a link that starts with https://');
    if (color && !/^#[0-9a-f]{6}$/.test(color)) throw new HttpError(400, 'Pick a colour');
    await db.run('UPDATE users SET brand_name = ?, brand_logo = ?, brand_color = ? WHERE id = ?', name, logo, color, req.user.id);
    res.json({ name, logo, color });
  });
  const billing = registerBilling(app, api, { getDb: () => db, HttpError, publicBase: () => publicBase(), express });
  registerDomains(api, { getDb: () => db, HttpError });
  registerSaved(api, { getDb: () => db, HttpError, id });

  api.get('/me', async (req, res) => {
    const { stripe_secret_key: key, stripe_webhook_secret: whsec, ...account } = await db.get('SELECT * FROM accounts WHERE id = ?', req.accountId);
    res.json({
      brand: await reports.brandFor(req.accountId), user: { id: req.user.id, email: req.user.email, name: req.user.name }, role: await team.roleIn(req.user.id, req.accountId) || 'member',
      billing: planOf(await db.get(`SELECT u.plan_status, u.trial_ends_at, u.created_at FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.account_id = ? AND m.role = 'owner' ORDER BY (u.id = ?) DESC, u.id LIMIT 1`, req.accountId, req.user.id).catch(() => null) || req.user), account: { ...account, hidden_sections: business.hiddenSections(account, await business.usedSections(db, req.accountId)), people_word: business.typeOf(account.business_type).people },
      sections: Object.entries(business.OPTIONAL_SECTIONS).map(([key, label]) => ({ key, label, hint: business.SECTION_HINTS[key] })),
      businessTypes: business.publicTypes(), emailLive: mailer.isLive(), aiLive: require('./ai').isLive(), baseUrl: baseUrl(req), domainAuto: require('./netlifyalias').ready(),
      accounts: await db.all(`SELECT a.id, a.name, m.role FROM memberships m JOIN accounts a ON a.id = m.account_id
        WHERE m.user_id = ? ORDER BY a.name, a.id`, req.user.id),
      payments: {
        connected: Boolean(key), testKey: key.startsWith('sk_test_') || key.startsWith('rk_test_'),
        keyHint: key ? `…${key.slice(-4)}` : '', webhookSecretSet: Boolean(whsec),
        webhookUrl: `${baseUrl(req)}/stripe/webhook/${req.accountId}`,
        canLogin: Boolean(process.env.STRIPE_CONNECT_CLIENT_ID && (process.env.STRIPE_CONNECT_KEY || process.env.RILLY_STRIPE_KEY)),
      },
    });
  });

  // Secrets are write-only: the browser never gets them back, only whether they're set.
  api.put('/account/stripe', async (req, res) => {
    const { secretKey, webhookSecret, disconnect } = req.body || {};
    if (disconnect) {
      await db.run("UPDATE accounts SET stripe_secret_key = '', stripe_webhook_secret = '' WHERE id = ?", req.accountId);
      return res.json({ ok: true });
    }
    if (secretKey) {
      if (!/^(sk|rk)_(test|live)_\w+$/.test(secretKey.trim())) {
        throw new HttpError(400, 'That doesn’t look like a Stripe secret key (it starts with sk_live_ or sk_test_)');
      }
      const got = await stripe.connect(secretKey.trim(), `${baseUrl(req)}/stripe/webhook/${req.accountId}`).catch((e) => { if (e.bad) throw new HttpError(400, e.message); return {}; });
      await db.run('UPDATE accounts SET stripe_secret_key = ? WHERE id = ?', secretKey.trim(), req.accountId);
      if (got.webhookSecret) await db.run('UPDATE accounts SET stripe_webhook_secret = ? WHERE id = ?', got.webhookSecret, req.accountId);
      if (!webhookSecret) return res.json({ ok: true, name: got.name || '', webhook: Boolean(got.webhookSecret) });
    }
    if (webhookSecret) {
      if (!/^whsec_\w+$/.test(webhookSecret.trim())) throw new HttpError(400, 'Webhook signing secrets start with whsec_');
      await db.run('UPDATE accounts SET stripe_webhook_secret = ? WHERE id = ?', webhookSecret.trim(), req.accountId);
    }
    res.json({ ok: true });
  });

  // Log in with Stripe (Stripe Connect, Standard accounts): no key to copy.
  // Needs STRIPE_CONNECT_CLIENT_ID (ca_...) and Rilly's own key with Connect access.
  const connectKey = () => process.env.STRIPE_CONNECT_KEY || process.env.RILLY_STRIPE_KEY || '';
  const connectState = (accountId) => `${accountId}.${crypto.createHmac('sha256', secret).update(`connect:${accountId}`).digest('hex').slice(0, 24)}`;
  api.post('/account/stripe/connect', async (req, res) => {
    if (!process.env.STRIPE_CONNECT_CLIENT_ID || !connectKey()) throw new HttpError(400, 'Log in with Stripe isn’t set up yet. Paste your key instead.');
    const q = new URLSearchParams({ response_type: 'code', client_id: process.env.STRIPE_CONNECT_CLIENT_ID, scope: 'read_write',
      state: connectState(req.accountId), redirect_uri: `${baseUrl(req)}/stripe/connect` });
    res.json({ url: `${process.env.STRIPE_CONNECT_BASE || 'https://connect.stripe.com'}/oauth/authorize?${q}` });
  });
  app.get('/stripe/connect', async (req, res) => {
    const [acct] = String(req.query.state || '').split('.');
    const accountId = Number(acct);
    const expected = accountId ? connectState(accountId) : '';
    const given = String(req.query.state || '');
    if (!expected || given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return messagePage(res, 400, 'That link didn’t come from Rilly. Start again from Settings → Payments.', '/#/settings');
    if (req.query.error || !req.query.code) return res.redirect(303, '/#/settings?stripe=cancelled');
    try {
      const r = await fetch(`${process.env.STRIPE_CONNECT_BASE || 'https://connect.stripe.com'}/oauth/token`, {
        method: 'POST', headers: { Authorization: `Bearer ${connectKey()}`, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code: String(req.query.code) }),
      });
      const t = await r.json();
      if (!r.ok || !t.access_token) throw new Error(t.error_description || 'Stripe didn’t finish connecting');
      const got = await stripe.connect(t.access_token, `${baseUrl(req)}/stripe/webhook/${accountId}`).catch(() => ({}));
      await db.run('UPDATE accounts SET stripe_secret_key = ?, stripe_account_id = ? WHERE id = ?', t.access_token, t.stripe_user_id || '', accountId);
      if (got.webhookSecret) await db.run('UPDATE accounts SET stripe_webhook_secret = ? WHERE id = ?', got.webhookSecret, accountId);
      res.redirect(303, '/#/settings?stripe=connected');
    } catch (e) {
      messagePage(res, 400, `Stripe didn’t finish connecting: ${e.message}. Try again from Settings → Payments.`, '/#/settings');
    }
  });

  // The business's logo (and, when it has none yet, a brand colour taken from it).
  // A new logo brings its colours with it (pages change only when the owner says so).
  api.put('/account/logo', async (req, res) => {
    const logo = String(req.body?.logo || '').trim().slice(0, 500);
    if (logo && !/^https?:\/\//.test(logo) && !logo.startsWith('/u/')) throw new HttpError(400, 'Upload a logo picture');
    await db.run('UPDATE accounts SET logo_url = ? WHERE id = ?', logo, req.accountId);
    const colors = await saveLogoColors(req.accountId, req.body?.color, req.body?.color2, { replace: true });
    res.json({ ok: true, logo, ...colors });
  });
  async function saveLogoColors(accountId, c1, c2, { replace = false } = {}) {
    const one = String(c1 || '').toLowerCase(), two = String(c2 || '').toLowerCase();
    if (!palette.HEX.test(one)) return {};
    const pal = palette.paletteFrom(one, palette.HEX.test(two) ? two : '');
    // Stored ready to use: the button colour, and the band only when the logo had a second colour.
    const second = palette.HEX.test(two) ? pal.band : '';
    await db.run(`UPDATE accounts SET brand_color = ?, brand_color2 = ? WHERE id = ?${replace ? '' : " AND brand_color = ''"}`, pal.accent, second, accountId);
    return { brand_color: pal.accent, brand_color2: second };
  }
  app.saveLogoColors = saveLogoColors;
  // Brand colours on every page (Undo puts each page back as it was).
  api.post('/account/palette/apply', async (req, res) => {
    const a = await db.get('SELECT brand_color, brand_color2 FROM accounts WHERE id = ?', req.accountId);
    if (!palette.HEX.test(a.brand_color || '')) throw new HttpError(400, 'Add your logo or pick a brand colour first');
    const pal = palette.paletteFrom(a.brand_color, a.brand_color2);
    const steps = await db.all(`SELECT s.id, s.settings, s.blocks FROM funnel_steps s JOIN funnels f ON f.id = s.funnel_id
      WHERE f.account_id = ? AND f.status <> 'archived' ORDER BY s.id LIMIT 500`, req.accountId);
    const before = [];
    for (const s of steps) {
      const settings = JSON.parse(s.settings || '{}'), blocks = JSON.parse(s.blocks || '[]');
      before.push({ id: s.id, settings: s.settings, blocks: s.blocks });
      palette.applyPalette(pal, settings, blocks);
      await db.run('UPDATE funnel_steps SET settings = ?, blocks = ?, updated_at = now() WHERE id = ?', JSON.stringify(settings), JSON.stringify(blocks), s.id);
    }
    res.json({ pages: steps.length, before });
  });
  api.post('/account/palette/restore', async (req, res) => {
    let n = 0;
    for (const b of (Array.isArray(req.body?.before) ? req.body.before : []).slice(0, 500)) {
      try { JSON.parse(b.settings); JSON.parse(b.blocks); } catch { continue; }
      const r = await db.run(`UPDATE funnel_steps SET settings = ?, blocks = ?, updated_at = now() WHERE id = ?
        AND funnel_id IN (SELECT id FROM funnels WHERE account_id = ?)`, String(b.settings), String(b.blocks), id(b.id), req.accountId);
      n += r.changes || 0;
    }
    res.json({ pages: n });
  });
  // The business's brand colour, for the one-click palette.
  api.put('/account/brand', async (req, res) => {
    const color = String(req.body?.color || '').trim().toLowerCase();
    if (color && !/^#[0-9a-f]{6}$/.test(color)) throw new HttpError(400, 'Pick a colour');
    await db.run("UPDATE accounts SET brand_color = ?, brand_color2 = '' WHERE id = ?", color, req.accountId);
    res.json({ ok: true, color });
  });

  // Tracking pixels and custom CSS for every page of this business.
  api.get('/account/page-code', async (req, res) => {
    const a = await db.get('SELECT page_code FROM accounts WHERE id = ?', req.accountId);
    let code = {}; try { code = JSON.parse(a.page_code || '{}'); } catch { /* none */ }
    res.json(code);
  });
  api.put('/account/page-code', async (req, res) => {
    const b = req.body || {};
    const checks = { meta: [/^\d{6,20}$/, 'A Meta Pixel ID is a number, like 1234567890123456'], ga4: [/^G-[A-Z0-9]{4,15}$/i, 'A Google Analytics ID starts with G-'],
      gtm: [/^GTM-[A-Z0-9]{4,12}$/i, 'A Tag Manager ID starts with GTM-'], tiktok: [/^[A-Z0-9]{10,30}$/i, 'Check the TikTok Pixel ID'] };
    const out = {};
    for (const [k, [re, msg]] of Object.entries(checks)) {
      const v = String(b[k] || '').trim();
      if (v && !re.test(v)) throw new HttpError(400, msg);
      if (v) out[k] = v;
    }
    const css = String(b.css || '').slice(0, 40000);
    if (css.trim()) out.css = css;
    await db.run('UPDATE accounts SET page_code = ? WHERE id = ?', JSON.stringify(out), req.accountId);
    res.json(out);
  });

  // Email signatures, saved once per business.
  api.get('/account/signatures', async (req, res) => {
    const a = await db.get('SELECT signatures FROM accounts WHERE id = ?', req.accountId);
    let s = {}; try { s = JSON.parse(a.signatures || '{}'); } catch { /* empty */ }
    res.json({ list: s.list || [], default: s.default || null });
  });
  api.put('/account/signatures', async (req, res) => {
    const FIELDS = ['label', 'style', 'color', 'name', 'title', 'company', 'phone', 'email', 'website', 'instagram', 'facebook', 'linkedin', 'tiktok', 'youtube', 'x', 'photo', 'tagline'];
    const list = (Array.isArray(req.body?.list) ? req.body.list : []).slice(0, 12).map((s) => {
      const out = { id: /^[\w-]{1,24}$/.test(String(s?.id || '')) ? String(s.id) : crypto.randomBytes(4).toString('hex') };
      for (const k of FIELDS) if (s?.[k] !== undefined) out[k] = String(s[k]).trim().slice(0, k === 'photo' ? 500 : 200);
      if (!['classic', 'photo', 'card', 'minimal'].includes(out.style)) out.style = 'classic';
      if (!/^#[0-9a-f]{6}$/i.test(out.color || '')) out.color = '#1b736d';
      return out;
    }).filter((s) => s.name);
    const def = list.some((s) => s.id === req.body?.default) ? req.body.default : list[0]?.id || null;
    await db.run('UPDATE accounts SET signatures = ? WHERE id = ?', JSON.stringify({ list, default: def }), req.accountId);
    res.json({ list, default: def });
  });

  api.put('/account', async (req, res) => {
    const { name, from_name, from_email } = req.body || {};
    if (!name?.trim()) throw new HttpError(400, 'Workspace name is required');
    if (from_email && !EMAIL_RE.test(from_email)) throw new HttpError(400, 'Sender email is not valid');
    await db.run('UPDATE accounts SET name = ?, from_name = ?, from_email = ? WHERE id = ?',
      name.trim(), from_name?.trim() || '', from_email?.trim() || '', req.accountId);
    res.json({ ok: true });
  });

  api.get('/dashboard', async (req, res) => {
    const a = req.accountId;
    const one = async (sql) => (await db.get(sql, a)).n;
    const [views, optins, daily, contacts, newContacts7d, funnels, revenue, emailsSent, recent, openDeals, wonDeals] = await Promise.all([
      one("SELECT COUNT(*)::int AS n FROM page_events WHERE account_id = ? AND type = 'view' AND created_at >= now() - interval '30 days'"),
      one("SELECT COUNT(*)::int AS n FROM page_events WHERE account_id = ? AND type = 'optin' AND created_at >= now() - interval '30 days'"),
      db.all(`SELECT to_char(created_at, 'YYYY-MM-DD') AS day, COUNT(*)::int AS n FROM contacts
        WHERE account_id = ? AND created_at >= now() - interval '13 days' GROUP BY day`, a),
      one('SELECT COUNT(*)::int AS n FROM contacts WHERE account_id = ?'),
      one("SELECT COUNT(*)::int AS n FROM contacts WHERE account_id = ? AND created_at >= now() - interval '7 days'"),
      one('SELECT COUNT(*)::int AS n FROM funnels WHERE account_id = ?'),
      db.all(`SELECT currency, SUM(amount_cents)::int AS cents, COUNT(*)::int AS n FROM orders
        WHERE account_id = ? AND status = 'paid' AND paid_at >= now() - interval '30 days' GROUP BY currency ORDER BY cents DESC`, a),
      one("SELECT COUNT(*)::int AS n FROM email_log WHERE account_id = ? AND status IN ('sent', 'logged')"),
      db.all('SELECT * FROM contacts WHERE account_id = ? ORDER BY id DESC LIMIT 6', a),
      db.all("SELECT value_cents, currency FROM deals WHERE account_id = ? AND status = 'open'", a),
      db.all("SELECT value_cents, currency FROM deals WHERE account_id = ? AND status = 'won' AND closed_at >= now() - interval '30 days'", a),
    ]);
    res.json({
      contacts, newContacts7d, views30d: views, optins30d: optins,
      conversion: views ? Math.round((optins / views) * 1000) / 10 : 0,
      funnels, emailsSent, daily,
      revenue30d: revenue.map((r) => ({ ...r, label: formatMoney(r.cents, r.currency) })),
      recent: recent.map(contactOut),
      pipeline: { open: openDeals.length, openValue: moneyTotals(openDeals), won30d: wonDeals.length, wonValue30d: moneyTotals(wonDeals) },
    });
  });

  // Contacts
  api.get('/contacts', async (req, res) => {
    const q = `%${String(req.query.q || '').trim()}%`;
    const tag = String(req.query.tag || '').trim().toLowerCase();
    const stage = String(req.query.stage || '').trim();
    const seg = String(req.query.segment || '');
    const inSeg = segments.isSegment(seg) ? new Set(await segments.members(db, req.accountId, seg)) : null;
    const rows = (await db.all(`SELECT * FROM contacts WHERE account_id = ?
      AND (email ILIKE ? OR first_name ILIKE ? OR last_name ILIKE ? OR phone ILIKE ? OR city ILIKE ?)
      AND (? = '' OR stage = ?)
      ORDER BY id DESC LIMIT 1000`, req.accountId, q, q, q, q, q, stage, stage)).map(contactOut);
    res.json(rows.filter((c) => (!tag || c.tags.includes(tag)) && (!inSeg || inSeg.has(c.id))));
  });

  // Segments from email behaviour, with live counts; any segment can be saved as a tag.
  api.get('/segments', async (req, res) => res.json(await segments.list(db, req.accountId)));
  api.post('/segments/tag', async (req, res) => {
    const key = String(req.body?.segment || '');
    const tag = String(req.body?.tag || '').trim().toLowerCase().slice(0, 60);
    if (!segments.isSegment(key)) throw new HttpError(400, 'Unknown segment');
    if (!tag) throw new HttpError(400, 'Name the tag');
    const ids = await segments.members(db, req.accountId, key);
    let added = 0;
    await db.tx(async (t) => {
      for (const cid of ids) {
        const c = await t.get('SELECT tags FROM contacts WHERE id = ? AND account_id = ?', cid, req.accountId);
        if (!c) continue;
        const tags = JSON.parse(c.tags);
        if (tags.includes(tag)) continue;
        await t.run('UPDATE contacts SET tags = ? WHERE id = ?', JSON.stringify([...tags, tag]), cid);
        await people.tagsAdded(t, req.accountId, cid, [tag]); // tag-triggered workflows start
        added++;
      }
    });
    res.json({ tagged: added, total: ids.length });
  });

  api.get('/contacts/export.csv', async (req, res) => {
    const rows = (await db.all('SELECT * FROM contacts WHERE account_id = ? ORDER BY id', req.accountId)).map(contactOut);
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['email', 'first_name', 'last_name', 'phone', 'tags', 'source', 'unsubscribed', 'created_at'].join(',')];
    for (const c of rows) {
      lines.push([c.email, c.first_name, c.last_name, c.phone, c.tags.join(';'), c.source, c.unsubscribed, iso(c.created_at)].map(cell).join(','));
    }
    res.type('text/csv').attachment('contacts.csv').send(lines.join('\n'));
  });

  api.post('/contacts', async (req, res) => {
    const how = String(req.body?.entry || '').trim().slice(0, 120);
    const r = await upsertContact(db, req.accountId, { ...req.body, source: req.body?.source || 'manual', entry: how ? `Added by hand: ${how}` : 'Added by hand' });
    if (!r.created) throw new HttpError(409, 'A person with this email already exists');
    res.status(201).json(contactOut(await db.get('SELECT * FROM contacts WHERE id = ?', r.id)));
  });

  api.post('/contacts/import', async (req, res) => {
    const rows = Array.isArray(req.body?.contacts) ? req.body.contacts : [];
    let created = 0, updated = 0, skipped = 0;
    await db.tx(async (t) => {
      for (const row of rows.slice(0, 10000)) {
        if (!EMAIL_RE.test(String(row.email || '').trim())) { skipped++; continue; }
        const r = await upsertContact(t, req.accountId, { ...row, tags: parseTags(row.tags), source: 'import' });
        r.created ? created++ : updated++;
      }
    });
    res.json({ created, updated, skipped });
  });

  // Birthdays are kept as month and day ("07-14"); a full date or "July 14" both work.
  const birthdayOf = (v) => {
    const s = String(v || '').trim();
    let m = s.match(/^(?:\d{4}-)?(\d{1,2})-(\d{1,2})$/) || s.match(/^(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?$/);
    if (!m) { const d = new Date(`${s} 2000`); if (!Number.isNaN(d.getTime()) && s) m = [null, d.getMonth() + 1, d.getDate()]; }
    if (!m) return '';
    const mm = Number(m[1]), dd = Number(m[2]);
    return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31 ? `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}` : '';
  };
  api.put('/contacts/:id', async (req, res) => {
    const c = await db.get('SELECT * FROM contacts WHERE id = ? AND account_id = ?', id(req.params.id), req.accountId);
    if (!c) throw new HttpError(404, 'Person not found');
    const b = req.body || {};
    const email = String(b.email ?? c.email).trim().toLowerCase();
    if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'That email doesn’t look right');
    const val = (k) => String(b[k] ?? c[k] ?? '').trim();
    if (!email && !val('first_name') && !val('last_name')) throw new HttpError(400, 'A person needs an email or a name');
    try {
      await db.run(`UPDATE contacts SET email = ?, first_name = ?, last_name = ?, phone = ?, tags = ?, unsubscribed = ?,
        ${ADDRESS.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, email, val('first_name'), val('last_name'),
      val('phone'), JSON.stringify(b.tags !== undefined ? parseTags(b.tags) : JSON.parse(c.tags)),
      b.unsubscribed !== undefined ? Number(Boolean(b.unsubscribed)) : c.unsubscribed, ...ADDRESS.map(val), c.id);
      if (b.entry !== undefined) await db.run('UPDATE contacts SET entry = ? WHERE id = ?', String(b.entry).trim().slice(0, 160), c.id);
      if (b.birthday !== undefined) await db.run('UPDATE contacts SET birthday = ? WHERE id = ?', birthdayOf(b.birthday), c.id);
      if (b.photo_url !== undefined) {
        const url = String(b.photo_url || '').trim();
        if (url && !/^https?:\/\//i.test(url)) throw new HttpError(400, 'Use an uploaded photo or a web link');
        await db.run('UPDATE contacts SET photo_url = ? WHERE id = ?', url.slice(0, 500), c.id);
      }
    } catch (e) {
      if (isUniqueViolation(e)) throw new HttpError(409, 'Another person already uses this email');
      throw e;
    }
    if (b.tags !== undefined) await people.tagsAdded(db, req.accountId, c.id, parseTags(b.tags).filter((t) => !JSON.parse(c.tags).includes(t)));
    res.json(contactOut(await db.get('SELECT * FROM contacts WHERE id = ?', c.id)));
  });

  api.delete('/contacts/:id', async (req, res) => {
    await db.run('DELETE FROM contacts WHERE id = ? AND account_id = ?', id(req.params.id), req.accountId);
    res.json({ ok: true });
  });

  api.get('/tags', async (req, res) => {
    const counts = {};
    for (const { tags } of await db.all('SELECT tags FROM contacts WHERE account_id = ?', req.accountId)) {
      for (const t of JSON.parse(tags)) counts[t] = (counts[t] || 0) + 1;
    }
    res.json(Object.entries(counts).sort((x, y) => y[1] - x[1]).map(([tag, count]) => ({ tag, count })));
  });

  // Products & orders
  const productInput = (b) => {
    const name = String(b.name || '').trim();
    const price = Math.round(Number(b.price) * 100);
    if (!name) throw new HttpError(400, 'Give your product a name');
    if (!Number.isFinite(price) || price < 50) throw new HttpError(400, 'Price must be at least 0.50');
    const currency = CURRENCIES.includes(b.currency) ? b.currency : 'usd';
    const billing = BILLING.includes(b.billing) ? b.billing : 'one_time';
    const image = String(b.image_url || '').trim();
    if (image && !/^(https?:\/\/|\/u\/)\S+$/i.test(image)) throw new HttpError(400, 'The photo must be a link starting with https://');
    // What the buyer gets: an uploaded file (sent as a personal, counted download link) or any link.
    const deliver = String(b.deliver_url || '').trim().slice(0, 1000);
    if (deliver && !/^(https?:\/\/|\/u\/)\S+$/i.test(deliver)) throw new HttpError(400, 'What buyers get must be an uploaded file or a link starting with https://');
    // Pay in parts (one-time products) or a free trial (monthly/yearly).
    const parts = billing === 'one_time' ? Math.round(Number(b.plan_parts) || 0) : 0;
    if (parts && (parts < 2 || parts > 24)) throw new HttpError(400, 'Payments in parts must be between 2 and 24');
    const part = parts && Number(b.plan_part) ? Math.round(Number(b.plan_part) * 100) : 0;
    if (parts && part && part < 50) throw new HttpError(400, 'Each payment must be at least 0.50');
    const trial = billing === 'one_time' ? 0 : Math.round(Number(b.trial_days) || 0);
    if (trial < 0 || trial > 365) throw new HttpError(400, 'A free trial can be up to 365 days');
    return [name, String(b.description || '').trim(), price, currency, billing, parseTags(b.tag).join(','), image, parts, part, trial, deliver];
  };
  // A limited offer: this price for the first N buyers, then the regular price (or it sells out).
  const offerInput = (b, priceCents) => {
    const limit = Math.round(Number(b.offer_limit) || 0);
    if (limit < 0 || limit > 1000000) throw new HttpError(400, 'The number of buyers must be between 1 and 1,000,000');
    const after = limit && b.offer_after !== '' && b.offer_after != null ? Math.round(Number(b.offer_after) * 100) : 0;
    if (after && (!Number.isFinite(after) || after < 50)) throw new HttpError(400, 'The regular price must be at least 0.50');
    if (after && after <= priceCents) throw new HttpError(400, 'The regular price should be more than the offer price (or leave it empty to sell out)');
    return [limit, after, limit ? String(b.offer_label || '').trim().slice(0, 40) : ''];
  };
  // A physical product: a mailing address is asked for at checkout; shipping is free or a set cost.
  const shippingInput = (b) => {
    const ships = b.ships === true || b.ships === 'on' || b.ships === '1' || b.ships === 1 ? 1 : 0;
    const cost = ships ? Math.round((Number(b.shipping) || 0) * 100) : 0;
    if (cost < 0 || cost > 100000) throw new HttpError(400, 'Shipping must be between 0 and 1,000');
    return [ships, cost];
  };
  const productOut = (p) => ({ ...p, price: p.price_cents / 100, priceLabel: formatMoney(p.price_cents, p.currency) });

  api.get('/products', async (req, res) => {
    res.json((await db.all(`SELECT p.*, ${CLAIMED_SQL} AS claimed,
        (SELECT COUNT(*)::int FROM orders o WHERE o.product_id = p.id AND o.status = 'paid') AS sales
      FROM products p WHERE account_id = ? ORDER BY id DESC`, req.accountId)).map(productOut));
  });

  api.post('/products', async (req, res) => {
    const pi = productInput(req.body || {});
    const r = await db.get(`INSERT INTO products (account_id, name, description, price_cents, currency, billing, tag, image_url, plan_parts, plan_part_cents, trial_days, deliver_url, ships, shipping_cents, offer_limit, offer_after_cents, offer_label)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, req.accountId, ...pi, ...shippingInput(req.body || {}), ...offerInput(req.body || {}, pi[2]));
    res.status(201).json({ id: r.id });
  });

  api.put('/products/:id', async (req, res) => {
    const pi = productInput(req.body || {});
    const r = await db.run(`UPDATE products SET name = ?, description = ?, price_cents = ?, currency = ?, billing = ?, tag = ?, image_url = ?,
      plan_parts = ?, plan_part_cents = ?, trial_days = ?, deliver_url = ?, ships = ?, shipping_cents = ?, offer_limit = ?, offer_after_cents = ?, offer_label = ? WHERE id = ? AND account_id = ?`,
    ...pi, ...shippingInput(req.body || {}), ...offerInput(req.body || {}, pi[2]), id(req.params.id), req.accountId);
    if (!r.changes) throw new HttpError(404, 'Product not found');
    if (req.body?.next_product_id !== undefined) {
      const next = req.body.next_product_id ? await db.get('SELECT id FROM products WHERE id = ? AND account_id = ? AND id <> ?', id(req.body.next_product_id), req.accountId, id(req.params.id)) : null;
      await db.run('UPDATE products SET next_product_id = ? WHERE id = ?', next?.id || null, id(req.params.id));
    }
    res.json({ ok: true });
  });

  // One click: the product's own page, from the Product page template, filled in from the product.
  api.post('/products/:id/page', async (req, res) => {
    const p = await db.get('SELECT * FROM products WHERE id = ? AND account_id = ?', id(req.params.id), req.accountId);
    if (!p) throw new HttpError(404, 'Product not found');
    if (p.page_funnel_id && await db.get('SELECT 1 FROM funnels WHERE id = ? AND account_id = ?', p.page_funnel_id, req.accountId)) return res.json({ id: p.page_funnel_id, existed: true });
    const made = await createFunnel(req.accountId, p.name.slice(0, 80), 'product_page');
    const step = await db.get('SELECT * FROM funnel_steps WHERE funnel_id = ? ORDER BY position LIMIT 1', made.id);
    const fill = (s) => String(s || '').split('[Product name]').join(p.name).split('[product name]').join(p.name);
    const blocks = JSON.parse(step.blocks).map((b) => {
      const out = JSON.parse(JSON.stringify(b), (k, v) => (typeof v === 'string' ? fill(v) : v));
      if (out.type === 'hero') Object.assign(out, p.description ? { subtext: p.description.slice(0, 220) } : {}, p.image_url ? { image: p.image_url, imageAlt: p.name, mockup: 'none' } : {}, { button: `Get ${p.name.length > 22 ? 'yours' : p.name}` });
      if (out.type === 'pricing') Object.assign(out, { productId: p.id }, p.image_url ? { hidePhoto: true } : {});
      return out;
    });
    await db.run('UPDATE funnel_steps SET blocks = ? WHERE id = ?', JSON.stringify(blocks), step.id);
    await db.run('UPDATE products SET page_funnel_id = ? WHERE id = ?', made.id, p.id);
    res.status(201).json({ id: made.id });
  });

  api.delete('/products/:id', async (req, res) => {
    await db.run('DELETE FROM products WHERE id = ? AND account_id = ?', id(req.params.id), req.accountId);
    res.json({ ok: true });
  });

  api.get('/orders', async (req, res) => {
    res.json((await db.all(`SELECT o.*, f.name AS funnel_name FROM orders o LEFT JOIN funnels f ON f.id = o.funnel_id
      WHERE o.account_id = ? ORDER BY o.id DESC LIMIT 500`, req.accountId))
      .map((o) => ({ ...o, amountLabel: formatMoney(o.amount_cents, o.currency), discountLabel: formatMoney(o.discount_cents || 0, o.currency) })));
  });
  // Physical orders: mark it shipped (with a tracking number or link, and an email to the buyer), or undo.
  api.put('/orders/:id/shipping', async (req, res) => {
    const o = await db.get('SELECT * FROM orders WHERE id = ? AND account_id = ?', id(req.params.id), req.accountId);
    if (!o) throw new HttpError(404, 'Order not found');
    if (o.status !== 'paid') throw new HttpError(400, 'Only paid orders can be shipped');
    if (!req.body?.shipped) {
      await db.run("UPDATE orders SET shipped_at = NULL, tracking = '' WHERE id = ?", o.id);
      return res.json({ shipped_at: null, tracking: '' });
    }
    const tracking = String(req.body.tracking || '').trim().slice(0, 300);
    const r = await db.get('UPDATE orders SET shipped_at = COALESCE(shipped_at, now()), tracking = ? WHERE id = ? RETURNING shipped_at', tracking, o.id);
    let emailed = false;
    if (req.body.notify !== false && o.email) {
      const account = await getAccount(req.accountId);
      const first = o.contact_id ? (await db.get('SELECT first_name FROM contacts WHERE id = ?', o.contact_id))?.first_name : '';
      const track = !tracking ? '' : /^https?:\/\//i.test(tracking) ? `\n\nTrack it here:\n${tracking}` : `\n\nTracking number: ${tracking}`;
      await messaging.sendTransactional({ account, to: o.email, contactId: o.contact_id, subject: `Your ${o.product_name} is on its way`,
        text: `Hi ${first || 'there'},\n\nGood news: your ${o.product_name} is in the post.${track}\n\nIt’s going to:\n${o.ship_to}\n\nAny questions, just reply.\n\n${account.from_name || account.name}` });
      emailed = true;
    }
    res.json({ shipped_at: r.shipped_at, tracking, emailed });
  });

  // Funnels
  api.get('/templates', (req, res) => {
    res.json(Object.entries(TEMPLATES).map(([key, t]) => ({
      key, label: t.label, description: t.description || '', pages: t.steps().length,
      workflows: (t.workflows || []).map((w) => workflows.TEMPLATES[w]?.name).filter(Boolean),
    })));
  });

  api.get('/funnels', async (req, res) => {
    res.json(await db.all(`SELECT f.*,
        (SELECT COUNT(*)::int FROM funnel_steps s WHERE s.funnel_id = f.id) AS steps,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.funnel_id = f.id AND e.type = 'view') AS views,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.funnel_id = f.id AND e.type = 'optin') AS optins
      FROM funnels f WHERE f.account_id = ? AND f.kind = 'funnel' ORDER BY f.id DESC`, req.accountId));
  });

  // ---------- Websites: multi-page sites with a menu, from templates ----------
  api.get('/website-templates', (req, res) => {
    res.json(Object.entries(SITE_TEMPLATES).map(([key, t]) => ({ key, label: t.label, description: t.description, accent: t.accent,
      pages: t.steps().map((s) => s.name), workflows: (t.workflows || []).map((w) => workflows.TEMPLATES[w]?.name).filter(Boolean) })));
  });
  api.get('/websites', async (req, res) => {
    res.json(await db.all(`SELECT f.*, (SELECT COUNT(*)::int FROM funnel_steps s WHERE s.funnel_id = f.id) AS pages,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.funnel_id = f.id AND e.type = 'view' AND e.created_at > now() - interval '30 days') AS views,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.funnel_id = f.id AND e.type = 'optin' AND e.created_at > now() - interval '30 days') AS leads
      FROM funnels f WHERE f.account_id = ? AND f.kind = 'website' ORDER BY f.id DESC`, req.accountId));
  });
  api.post('/websites', async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80) || (await db.get('SELECT name FROM accounts WHERE id = ?', req.accountId))?.name?.slice(0, 80) || await untitled(req.accountId, 'Untitled website');
    const key = SITE_TEMPLATES[req.body?.template] ? req.body.template : 'services';
    res.status(201).json(await createFunnel(req.accountId, name, key, null, { kind: 'website', templates: SITE_TEMPLATES }));
  });
  // Menu order = page order.
  api.put('/websites/:id/order', async (req, res) => {
    const f = await getFunnel(req.accountId, req.params.id);
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number);
    await db.tx(async (t) => {
      for (const [i, sid] of ids.entries()) await t.run('UPDATE funnel_steps SET position = ? WHERE id = ? AND funnel_id = ?', i, sid, f.id);
      if (ids[0]) await t.run('UPDATE funnels SET entry_step_id = (SELECT id FROM funnel_steps WHERE funnel_id = ? ORDER BY position LIMIT 1) WHERE id = ?', f.id, f.id);
    });
    res.json({ ok: true });
  });

  // Builds a funnel from a template (pages, links, start page) plus its
  // follow-up workflows. `copy` optionally rewrites the main page's words.
  async function createFunnel(accountId, name, templateKey, copy = null, { kind = 'funnel', templates = TEMPLATES } = {}) {
    const template = templates[templateKey] || TEMPLATES.optin;
    const funnelId = await db.tx(async (t) => {
      // New funnels start as drafts; publishing runs the pre-flight check.
      const f = await t.get("INSERT INTO funnels (account_id, name, slug, status, kind) VALUES (?, ?, ?, 'draft', ?) RETURNING id",
        accountId, name, await uniqueFunnelSlug(t, name), kind);
      const newest = await t.get('SELECT id, image_url FROM products WHERE account_id = ? ORDER BY id DESC LIMIT 1', accountId);
      const steps = template.steps();
      if (copy) applyCopy(steps, copy);
      // In the business's colours: always when it has a brand colour or logo colours;
      // otherwise templates with a designed look of their own keep it.
      const acct = await t.get('SELECT brand_color, brand_color2, business_type FROM accounts WHERE id = ?', accountId);
      const designed = steps.some((st) => st.settings?.font);
      if (palette.HEX.test(acct?.brand_color || '') || !designed) {
        const TYPE_COLOR = { coach: '#9a4a2e', services: '#1f5f4a', shop: '#7a4e24', local: '#1b4f72', nonprofit: '#5b3f8c', other: '#1b736d' };
        const own = palette.HEX.test(acct?.brand_color || '');
        const pal = palette.paletteFrom(own ? acct.brand_color : TYPE_COLOR[acct?.business_type] || TYPE_COLOR.other, own ? acct.brand_color2 : '');
        for (const st of steps) { st.settings = { ...(st.settings || {}) }; palette.applyPalette(pal, st.settings, st.blocks); }
      }
      const ids = [];
      // Selling pages show the product's photo in the top banner (a bold cover beside the words).
      const sells = steps.some((st) => st.blocks.some((b) => b.type === 'pricing' || b.type === 'offer'));
      if (sells && newest?.image_url) {
        const banner = steps[0].blocks.find((b) => b.type === 'hero');
        if (banner && !banner.image) Object.assign(banner, { image: newest.image_url, imageAlt: banner.imageAlt || '', style: 'cover', textColor: banner.textColor || '#ffffff' });
      }
      for (const [i, st] of steps.entries()) {
        for (const blk of st.blocks) if (blk.type === 'pricing' && newest) blk.productId = newest.id;
        ids.push(await insertStep(t, f.id, st, i));
      }
      const idOf = (key) => (key == null ? null : ids[steps.findIndex((st) => st.key === key)] ?? null);
      for (const [i, st] of steps.entries()) {
        // Website pages are reached from the menu, not by "next" exits.
        const next = kind === 'website' || kind === 'members' ? null : 'next' in st ? idOf(st.next) : ids[i + 1] ?? null;
        await t.run('UPDATE funnel_steps SET next_step_id = ?, no_step_id = ? WHERE id = ?', next, idOf(st.no), ids[i]);
      }
      await t.run('UPDATE funnels SET entry_step_id = ? WHERE id = ?', ids[0], f.id);
      return f.id;
    });
    // Templates come with their follow-up workflows, tied to this funnel and
    // switched off until the owner has reviewed the emails.
    const wfIds = [];
    for (const key of template.workflows || []) {
      wfIds.push(await workflows.create(accountId, { template: key, funnel_id: funnelId, name: `${name}: ${workflows.TEMPLATES[key].name}`, options: { copy: template.followup } }));
    }
    return { id: funnelId, workflows: wfIds };
  }
  // Duplicate a funnel or website: every page (with its blocks, style, links
  // and map position), the start page, its purpose, and its follow-ups,
  // pointed at the copy. The copy starts as a draft; follow-ups start off.
  // With to_account, the copy goes into another business you own (agencies reuse
  // their best flows). Things that belong to the first business (its products,
  // testimonials, saved sections) are left for you to pick again there.
  api.post('/funnels/:id/duplicate', async (req, res) => {
    const src = await getFunnel(req.accountId, req.params.id);
    const name = String(req.body?.name || '').trim().slice(0, 120) || `${src.name} (copy)`;
    let target = req.accountId;
    if (req.body?.to_account && Number(req.body.to_account) !== req.accountId) {
      const m = await db.get("SELECT account_id FROM memberships WHERE user_id = ? AND account_id = ? AND role = 'owner'", req.user.id, id(req.body.to_account));
      if (!m) throw new HttpError(404, 'That business isn’t one of yours');
      target = m.account_id;
    }
    const elsewhere = target !== req.accountId;
    const portable = (json) => {
      if (!elsewhere) return json;
      const blocks = JSON.parse(json || '[]').map((b) => {
        const { savedId: _s, ...rest } = b;
        if ('productId' in rest) rest.productId = null;
        if ('bumpProductId' in rest) rest.bumpProductId = null;
        if ('testimonialId' in rest) rest.testimonialId = null;
        return rest;
      });
      return JSON.stringify(blocks);
    };
    const newId = await db.tx(async (t) => {
      const f = await t.get("INSERT INTO funnels (account_id, name, slug, status, kind, purpose) VALUES (?, ?, ?, 'draft', ?, ?) RETURNING id",
        target, name, await uniqueFunnelSlug(t, name), src.kind || 'funnel', src.purpose || '');
      const steps = await t.all('SELECT * FROM funnel_steps WHERE funnel_id = ? ORDER BY position, id', src.id);
      const map = {};
      for (const s of steps) {
        const r = await t.get(`INSERT INTO funnel_steps (funnel_id, name, slug, position, blocks, settings, x, y)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, f.id, s.name, s.slug, s.position, portable(s.blocks), s.settings, s.x, s.y);
        map[s.id] = r.id;
      }
      for (const s of steps) {
        await t.run('UPDATE funnel_steps SET next_step_id = ?, no_step_id = ? WHERE id = ?', map[s.next_step_id] ?? null, map[s.no_step_id] ?? null, map[s.id]);
      }
      await t.run('UPDATE funnels SET entry_step_id = ? WHERE id = ?', map[src.entry_step_id] ?? null, f.id);
      const wfs = await t.all('SELECT * FROM workflows WHERE funnel_id = ? AND account_id = ? ORDER BY id', src.id, req.accountId);
      for (const w of wfs) {
        const g = JSON.parse(w.graph || '{}');
        for (const n of Object.values(g.nodes || {})) {
          if (!n.config) continue;
          if (Number(n.config.funnel_id) === src.id) n.config.funnel_id = f.id;
          if (n.config.step_id && map[n.config.step_id]) n.config.step_id = map[n.config.step_id];
          if (elsewhere && n.config.product) n.config.product = '';
        }
        const wname = w.name.startsWith(`${src.name}: `) ? `${name}: ${w.name.slice(src.name.length + 2)}` : `${w.name} (copy)`;
        await t.run("INSERT INTO workflows (account_id, name, lever, status, template, funnel_id, graph) VALUES (?, ?, ?, 'draft', ?, ?, ?)",
          target, wname.slice(0, 120), w.lever, w.template, f.id, JSON.stringify(g));
      }
      return f.id;
    });
    res.status(201).json({ id: newId, account: target });
  });

  // Puts drafted words into the first page (headline, text, button) and the last (thank-you).
  function applyCopy(steps, copy) {
    const first = steps[0].blocks, last = steps.at(-1).blocks;
    const head = first.find((x) => x.type === 'heading' || x.type === 'hero');
    if (head && copy.headline) head.text = copy.headline;
    if (head?.type === 'hero' && copy.subheadline) head.subtext = copy.subheadline;
    const text = first.find((x) => x.type === 'text');
    if (text && copy.subheadline && head?.type !== 'hero') text.text = copy.subheadline;
    const cta = first.find((x) => ['form', 'pricing'].includes(x.type)) || first.find((x) => x.type === 'button');
    if (cta && copy.button) cta[cta.type === 'button' ? 'label' : 'buttonLabel'] = copy.button;
    if (steps.length > 1 && copy.thank_you) {
      const th = last.find((x) => x.type === 'heading' || x.type === 'hero');
      if (th) th.text = copy.thank_you;
    }
  }

  // No name yet: "Untitled" (then "Untitled 2", …) until they rename it.
  const untitled = async (accountId, base = 'Untitled') => {
    const taken = new Set((await db.all('SELECT name FROM funnels WHERE account_id = ? AND name LIKE ?', accountId, `${base}%`)).map((x) => x.name));
    let n = 1; while (taken.has(n === 1 ? base : `${base} ${n}`)) n++;
    return n === 1 ? base : `${base} ${n}`;
  };
  api.post('/funnels', async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80) || await untitled(req.accountId);
    res.status(201).json(await createFunnel(req.accountId, name, req.body?.template));
  });

  // Describe-to-build: one sentence → the right template, a name, and copy in the owner's voice.
  api.post('/funnels/describe', async (req, res) => {
    const sentence = String(req.body?.sentence || '').trim();
    if (sentence.length < 10) throw new HttpError(400, 'Describe the funnel in a sentence, e.g. “A free glaze guide that leads to my $49 starter kit”');
    const account = await getAccount(req.accountId);
    const options = Object.entries(TEMPLATES).filter(([k]) => k !== 'blank').map(([key, t]) => ({ key, label: t.label, description: t.description }));
    let plan;
    try { plan = await require('./ai').describeFunnel({ account, sentence: sentence.slice(0, 600), options }); } catch (e) {
      const ai = require('./ai');
      if (e instanceof ai.AIError) throw new HttpError(e.status, e.message);
      throw e;
    }
    const out = await createFunnel(req.accountId, plan.name, plan.template, plan.template_only ? null : plan);
    res.status(201).json({ ...out, template: plan.template, name: plan.name, drafted: !plan.template_only });
  });

  api.get('/funnels/:id', async (req, res) => {
    const f = await getFunnel(req.accountId, req.params.id);
    const steps = (await db.all(`SELECT s.*,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.step_id = s.id AND e.type = 'view') AS views,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.step_id = s.id AND e.type = 'optin') AS optins,
        (SELECT COUNT(*)::int FROM page_events e WHERE e.step_id = s.id AND e.type = 'sale') AS sales
      FROM funnel_steps s WHERE s.funnel_id = ? ORDER BY position`, f.id)).map(stepOut);
    const linked = await db.all('SELECT id, name, status FROM workflows WHERE funnel_id = ? AND account_id = ? ORDER BY id', f.id, req.accountId);
    res.json({ ...f, steps, workflows: linked });
  });

  api.put('/funnels/:id', async (req, res) => {
    const f = await getFunnel(req.accountId, req.params.id);
    const name = String(req.body?.name ?? f.name).trim() || f.name;
    const slug = req.body?.slug !== undefined ? slugify(req.body.slug) : f.slug;
    if (slug !== f.slug && await db.get('SELECT 1 FROM funnels WHERE slug = ?', slug)) {
      throw new HttpError(409, 'That URL is already taken, try another');
    }
    const PURPOSES = ['leads', 'sales', 'bookings', 'newsletter', 'upsell', 'info'];
    const purpose = req.body?.purpose !== undefined ? (PURPOSES.includes(req.body.purpose) ? req.body.purpose : '') : f.purpose || '';
    // Domains belong to the account (Settings), not to a single funnel.
    await db.run('UPDATE funnels SET name = ?, slug = ?, purpose = ? WHERE id = ?', name, slug, purpose, f.id);
    domainCache.clear();
    res.json({ ok: true, slug });
  });

  api.delete('/funnels/:id', async (req, res) => {
    const f = await getFunnel(req.accountId, req.params.id);
    await db.run('DELETE FROM funnels WHERE id = ?', f.id);
    res.json({ ok: true });
  });

  api.post('/funnels/:id/steps', async (req, res) => {
    const f = await getFunnel(req.accountId, req.params.id);
    const { from, port, x, y, insert } = req.body || {};
    const name = String(req.body?.name || '').trim() || 'Untitled';
    const newId = await db.tx(async (t) => {
      const parent = from ? await stepInFunnel(t, f.id, from) : null;
      const pos = (await t.get('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM funnel_steps WHERE funnel_id = ?', f.id)).p;
      // A new page takes the flow's look (colours, highlight, type style, width) from its first page.
      const first = await t.get('SELECT settings FROM funnel_steps WHERE id = ?', f.entry_step_id || 0);
      const look = (() => { try { return JSON.parse(first?.settings || '{}'); } catch { return {}; } })();
      const settings = Object.fromEntries(['background', 'textColor', 'accent', 'font', 'palette', 'highlight', 'width'].filter((k) => look[k] !== undefined).map((k) => [k, look[k]]));
      const stepId = await insertStep(t, f.id, { name, blocks: [], settings }, pos);
      await t.run('UPDATE funnel_steps SET x = ?, y = ? WHERE id = ?', num(x), num(y), stepId);
      // Created by dragging out of a page's exit: connect it to that exit.
      if (parent) {
        const col = port === 'no' ? 'no_step_id' : 'next_step_id';
        // "Add a page here" on a link: the new page goes in between, leading on to where the link went.
        if (insert && parent[col]) await t.run('UPDATE funnel_steps SET next_step_id = ? WHERE id = ?', parent[col], stepId);
        await t.run(`UPDATE funnel_steps SET ${col} = ? WHERE id = ?`, stepId, parent.id);
      }
      if (!f.entry_step_id) await t.run('UPDATE funnels SET entry_step_id = ? WHERE id = ?', stepId, f.id);
      return stepId;
    });
    res.status(201).json({ id: newId });
  });

  // Saves the funnel map: card positions, the links between pages, and which
  // page visitors land on first. Everything is optional and applied together.
  api.put('/funnels/:id/map', async (req, res) => {
    const f = await getFunnel(req.accountId, req.params.id);
    const { entry_step_id, steps = [] } = req.body || {};
    await db.tx(async (t) => {
      const link = async (v, selfId) => {
        if (v === null) return null;
        if (Number(v) === selfId) throw new HttpError(400, 'A page can’t lead to itself');
        return (await stepInFunnel(t, f.id, v)).id;
      };
      if (entry_step_id !== undefined) {
        await t.run('UPDATE funnels SET entry_step_id = ? WHERE id = ?', (await stepInFunnel(t, f.id, entry_step_id)).id, f.id);
      }
      for (const st of Array.isArray(steps) ? steps : []) {
        const cur = await stepInFunnel(t, f.id, st.id);
        await t.run('UPDATE funnel_steps SET x = ?, y = ?, next_step_id = ?, no_step_id = ? WHERE id = ?',
          st.x !== undefined ? num(st.x) : cur.x, st.y !== undefined ? num(st.y) : cur.y,
          st.next_step_id !== undefined ? await link(st.next_step_id, cur.id) : cur.next_step_id,
          st.no_step_id !== undefined ? await link(st.no_step_id, cur.id) : cur.no_step_id, cur.id);
      }
    });
    res.json({ ok: true });
  });

  api.get('/steps/:id/clicks', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    const days = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const [v, clicks, reach] = await Promise.all([
      db.get("SELECT COUNT(*)::int AS n FROM page_events WHERE step_id = ? AND type = 'view' AND created_at >= ?", s.id, since),
      db.all(`SELECT block, label, COUNT(*)::int AS clicks, COUNT(DISTINCT visit)::int AS people FROM page_clicks
        WHERE step_id = ? AND created_at >= ? GROUP BY block, label ORDER BY people DESC LIMIT 200`, s.id, since),
      db.all('SELECT deepest, COUNT(*)::int AS n FROM page_reach WHERE step_id = ? AND created_at >= ? GROUP BY deepest', s.id, since),
    ]);
    // How many visits got at least as far as each block.
    const tracked = reach.reduce((t, r) => t + r.n, 0);
    const blocksN = (typeof s.blocks === 'string' ? JSON.parse(s.blocks) : s.blocks).length;
    const reached = Array.from({ length: blocksN }, (_, i) => reach.filter((r) => r.deepest >= i).reduce((t, r) => t + r.n, 0));
    res.json({ days, views: v.n, tracked, clicks, reached });
  });

  api.get('/steps/:id', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    const funnel = await db.get('SELECT id, name, slug, kind, status FROM funnels WHERE id = ?', s.funnel_id);
    res.json({ ...stepOut(s), funnel });
  });

  // Search title, description and address for one page (not saved: the editor shows it first).
  const seoFor = async (accountId, s, funnel) => {
    const account = await getAccount(accountId);
    const blocks = typeof s.blocks === 'string' ? JSON.parse(s.blocks) : s.blocks;
    return seo.suggest({ account, business: account.name, pageName: s.name, blocks, isHome: s.id === funnel.entry_step_id && funnel.kind === 'website', kind: funnel.kind });
  };
  api.post('/steps/:id/seo', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    const funnel = await db.get('SELECT id, kind, status, entry_step_id FROM funnels WHERE id = ?', s.funnel_id);
    res.json({ ...(await seoFor(req.accountId, s, funnel)), live: funnel.status === 'live' });
  });
  // Every page of a flow that's missing a search title or description gets one (or all, with overwrite).
  async function fillSeo(accountId, funnelId, overwrite = false) {
    const funnel = await db.get('SELECT id, kind, entry_step_id FROM funnels WHERE id = ? AND account_id = ?', funnelId, accountId);
    if (!funnel) return 0;
    let n = 0;
    for (const s of await db.all('SELECT * FROM funnel_steps WHERE funnel_id = ?', funnel.id)) {
      const settings = JSON.parse(s.settings || '{}');
      if (!overwrite && settings.seoTitle && settings.seoDescription) continue;
      const g = await seoFor(accountId, s, funnel).catch(() => null);
      if (!g) continue;
      if (overwrite || !settings.seoTitle) settings.seoTitle = g.title;
      if (overwrite || !settings.seoDescription) settings.seoDescription = g.description;
      if (overwrite || !settings.seoSummary) settings.seoSummary = g.summary;
      await db.run('UPDATE funnel_steps SET settings = ? WHERE id = ?', JSON.stringify(settings), s.id);
      n++;
    }
    return n;
  }
  api.post('/funnels/:id/seo', async (req, res) => {
    await getFunnel(req.accountId, req.params.id);
    res.json({ pages: await fillSeo(req.accountId, id(req.params.id), Boolean(req.body?.overwrite)) });
  });

  api.put('/steps/:id', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    const b = req.body || {};
    if (b.variant === 'b') {
      if (!s.variant_blocks) throw new HttpError(400, 'This page has no B version');
      await db.run('UPDATE funnel_steps SET variant_blocks = ?, variant_settings = ?, updated_at = now() WHERE id = ?',
        JSON.stringify(Array.isArray(b.blocks) ? b.blocks : JSON.parse(s.variant_blocks)),
        JSON.stringify(b.settings && typeof b.settings === 'object' ? b.settings : JSON.parse(s.variant_settings || s.settings)), s.id);
      return res.json({ ok: true, slug: s.slug });
    }
    const name = String(b.name ?? s.name).trim() || s.name;
    const slug = b.slug !== undefined ? await uniqueStepSlug(db, s.funnel_id, b.slug, s.id) : s.slug;
    const blocks = Array.isArray(b.blocks) ? b.blocks : JSON.parse(s.blocks);
    const settings = b.settings && typeof b.settings === 'object' ? b.settings : JSON.parse(s.settings);
    await funnelKit.autosaveCheckpoint(s);
    await db.run(`UPDATE funnel_steps SET name = ?, slug = ?, blocks = ?, settings = ?, updated_at = now()
      WHERE id = ?`, name, slug, JSON.stringify(blocks), JSON.stringify(settings), s.id);
    res.json({ ok: true, slug });
  });

  api.delete('/steps/:id', async (req, res) => {
    const s = await getStep(req.accountId, req.params.id);
    await db.tx(async (t) => {
      await t.run('UPDATE funnel_steps SET next_step_id = NULL WHERE next_step_id = ?', s.id);
      await t.run('UPDATE funnel_steps SET no_step_id = NULL WHERE no_step_id = ?', s.id);
      await t.run('DELETE FROM funnel_steps WHERE id = ?', s.id);
      // If the start page was deleted, start at whichever page is left first.
      await t.run(`UPDATE funnels SET entry_step_id = (SELECT id FROM funnel_steps WHERE funnel_id = ? ORDER BY position LIMIT 1)
        WHERE id = ? AND entry_step_id = ?`, s.funnel_id, s.funnel_id, s.id);
    });
    res.json({ ok: true });
  });

  api.post('/preview', async (req, res) => {
    const { blocks, settings, name } = req.body || {};
    // Webinar blocks show the class: from this page's own Webinar block, or from the flow's.
    let webinar = null;
    if (Array.isArray(blocks) && blocks.some((b) => ['webinar', 'room', 'classtime'].includes(b?.type))) {
      const { scheduleOf } = require('./webinars');
      const own = blocks.find((b) => b?.type === 'webinar');
      const step = req.body.step ? await db.get('SELECT s.funnel_id FROM funnel_steps s JOIN funnels f ON f.id = s.funnel_id WHERE s.id = ? AND f.account_id = ?', Number(req.body.step) || 0, req.accountId) : null;
      const wb = step ? await webinars.forFunnel(step.funnel_id) : null;
      const w = (own && scheduleOf(own)) || wb?.schedule;
      webinar = w ? { title: w.title, start: w.start.getTime(), end: w.end.getTime(), replayUntil: w.replayUntil.getTime(), minutes: w.minutes, tz: w.tz, video: w.video, live: w.live, room: '' } : { unset: true };
    }
    res.json({ html: renderPage({ title: name || 'Preview', blocks, settings, webinar, products: await productsMap(req.accountId), preview: true,
      testimonials: await approvedTestimonials(db, req.accountId), business: (await getAccount(req.accountId)).name }) });
  });

  // Where a funnel's visitors came from, and how each source converts.
  api.get('/funnels/:id/sources', async (req, res) => {
    const f = await getFunnel(req.accountId, req.params.id);
    const rows = await db.all(`SELECT COALESCE(NULLIF(source, ''), 'Unknown') AS source,
        COUNT(*) FILTER (WHERE type = 'view' AND step_id = ?)::int AS visitors,
        COUNT(*) FILTER (WHERE type = 'optin')::int AS leads,
        COUNT(*) FILTER (WHERE type = 'sale')::int AS sales
      FROM page_events WHERE funnel_id = ? AND created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC, 3 DESC LIMIT 12`, f.entry_step_id, f.id);
    res.json(rows.filter((r) => r.visitors || r.leads || r.sales).map((r) => ({ ...r, rate: r.visitors ? Math.round(((r.leads + r.sales) / r.visitors) * 1000) / 10 : null })));
  });

  // Pipelines & deals
  const getPipeline = async (q, accountId, pipelineId) => {
    const p = await q.get('SELECT * FROM pipelines WHERE id = ? AND account_id = ?', id(pipelineId), accountId);
    if (!p) throw new HttpError(404, 'Pipeline not found');
    return p;
  };
  const getDeal = async (q, accountId, dealId) => {
    const d = await q.get('SELECT * FROM deals WHERE id = ? AND account_id = ?', id(dealId), accountId);
    if (!d) throw new HttpError(404, 'Deal not found');
    return d;
  };
  const stageInPipeline = async (q, pipelineId, stageId) => {
    const st = await q.get('SELECT * FROM pipeline_stages WHERE id = ? AND pipeline_id = ?', id(stageId), pipelineId);
    if (!st) throw new HttpError(400, 'That stage isn’t part of this pipeline');
    return st;
  };
  const stageNames = (stages) => (Array.isArray(stages) ? stages : [])
    .map((s) => ({ id: s?.id ?? null, name: String((typeof s === 'string' ? s : s?.name) || '').trim().slice(0, 60) }))
    .filter((s) => s.name);
  const dealOut = (d) => ({
    ...d, value: d.value_cents / 100, valueLabel: formatMoney(d.value_cents, d.currency),
    contact_name: [d.first_name, d.last_name].filter(Boolean).join(' '),
  });
  const DEAL_SELECT = `SELECT d.*, c.email AS contact_email, c.first_name, c.last_name FROM deals d
    LEFT JOIN contacts c ON c.id = d.contact_id`;
  const nextPosition = async (q, stageId) => (await q.get(
    "SELECT COALESCE(MAX(position), -1) + 1 AS p FROM deals WHERE stage_id = ? AND status = 'open'", stageId)).p;

  // Shared by create and update. A deal's contact is picked by id, or by email
  // (which adds the person to contacts if they're new, like a form opt-in would).
  async function dealInput(q, accountId, b, cur = {}) {
    const title = String(b.title ?? cur.title ?? '').trim().slice(0, 200);
    if (!title) throw new HttpError(400, 'Give the deal a name');
    let cents = cur.value_cents ?? 0;
    if (b.value !== undefined) {
      cents = b.value === '' || b.value === null ? 0 : Math.round(Number(b.value) * 100);
      if (!Number.isFinite(cents) || cents < 0 || cents > 2e9) throw new HttpError(400, 'Value must be a positive amount');
    }
    const currency = b.currency !== undefined ? (CURRENCIES.includes(b.currency) ? b.currency : 'usd') : cur.currency ?? 'usd';
    let contactId = cur.contact_id ?? null;
    if (b.contact_email !== undefined && String(b.contact_email).trim()) {
      const [first = '', ...rest] = String(b.contact_name || '').trim().split(/\s+/);
      contactId = (await upsertContact(q, accountId, {
        email: b.contact_email, first_name: first, last_name: rest.join(' '), source: 'deal', entry: 'Added with a deal',
      })).id;
    } else if (b.contact_id !== undefined || b.contact_email !== undefined) {
      contactId = null;
      if (b.contact_id) {
        const c = await q.get('SELECT id FROM contacts WHERE id = ? AND account_id = ?', id(b.contact_id), accountId);
        if (!c) throw new HttpError(400, 'Contact not found');
        contactId = c.id;
      }
    }
    const notes = String(b.notes ?? cur.notes ?? '').slice(0, 5000);
    return { title, cents, currency, contactId, notes };
  }

  api.get('/pipelines', async (req, res) => {
    const [pipelines, stages, deals] = await Promise.all([
      db.all('SELECT * FROM pipelines WHERE account_id = ? ORDER BY id', req.accountId),
      db.all(`SELECT s.* FROM pipeline_stages s JOIN pipelines p ON p.id = s.pipeline_id
        WHERE p.account_id = ? ORDER BY s.position`, req.accountId),
      db.all('SELECT pipeline_id, status, value_cents, currency FROM deals WHERE account_id = ?', req.accountId),
    ]);
    res.json(pipelines.map((p) => {
      const mine = deals.filter((d) => d.pipeline_id === p.id);
      const open = mine.filter((d) => d.status === 'open');
      return {
        ...p, stages: stages.filter((s) => s.pipeline_id === p.id),
        open: open.length, won: mine.filter((d) => d.status === 'won').length,
        lost: mine.filter((d) => d.status === 'lost').length, openValue: moneyTotals(open),
      };
    }));
  });

  api.post('/pipelines', async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    if (!name) throw new HttpError(400, 'Give the pipeline a name');
    const stages = stageNames(req.body?.stages);
    if (!stages.length) throw new HttpError(400, 'Add at least one stage');
    const pipelineId = await db.tx(async (t) => {
      const p = await t.get('INSERT INTO pipelines (account_id, name) VALUES (?, ?) RETURNING id', req.accountId, name);
      for (const [i, s] of stages.entries()) {
        await t.run('INSERT INTO pipeline_stages (pipeline_id, name, position) VALUES (?, ?, ?)', p.id, s.name, i);
      }
      return p.id;
    });
    res.status(201).json({ id: pipelineId });
  });

  api.get('/pipelines/:id', async (req, res) => {
    const p = await getPipeline(db, req.accountId, req.params.id);
    const [stages, deals] = await Promise.all([
      db.all('SELECT * FROM pipeline_stages WHERE pipeline_id = ? ORDER BY position', p.id),
      db.all(`${DEAL_SELECT} WHERE d.pipeline_id = ? ORDER BY d.position, d.id`, p.id),
    ]);
    res.json({ ...p, stages, deals: deals.map(dealOut) });
  });

  // Renames the pipeline and replaces its stage list (in order). Stages sent
  // with an id are kept and renamed; ones left out are removed, and any deals
  // still in them move to the first stage.
  api.put('/pipelines/:id', async (req, res) => {
    const p = await getPipeline(db, req.accountId, req.params.id);
    const name = String(req.body?.name ?? p.name).trim().slice(0, 80) || p.name;
    await db.tx(async (t) => {
      await t.run('UPDATE pipelines SET name = ? WHERE id = ?', name, p.id);
      if (req.body?.stages === undefined) return;
      const stages = stageNames(req.body.stages);
      if (!stages.length) throw new HttpError(400, 'A pipeline needs at least one stage');
      const existing = await t.all('SELECT id FROM pipeline_stages WHERE pipeline_id = ?', p.id);
      const ids = [];
      for (const [i, s] of stages.entries()) {
        if (s.id !== null && s.id !== undefined) {
          const st = await stageInPipeline(t, p.id, s.id);
          if (ids.includes(st.id)) throw new HttpError(400, 'A stage is listed twice');
          await t.run('UPDATE pipeline_stages SET name = ?, position = ? WHERE id = ?', s.name, i, st.id);
          ids.push(st.id);
        } else {
          ids.push((await t.get('INSERT INTO pipeline_stages (pipeline_id, name, position) VALUES (?, ?, ?) RETURNING id', p.id, s.name, i)).id);
        }
      }
      for (const { id: gone } of existing.filter((s) => !ids.includes(s.id))) {
        const start = await nextPosition(t, ids[0]);
        await t.run(`UPDATE deals SET stage_id = ?, position = position + ? WHERE stage_id = ?`, ids[0], start, gone);
        await t.run('DELETE FROM pipeline_stages WHERE id = ?', gone);
      }
    });
    res.json({ ok: true });
  });

  api.delete('/pipelines/:id', async (req, res) => {
    const p = await getPipeline(db, req.accountId, req.params.id);
    await db.run('DELETE FROM pipelines WHERE id = ?', p.id);
    res.json({ ok: true });
  });

  api.post('/deals', async (req, res) => {
    const b = req.body || {};
    const dealId = await db.tx(async (t) => {
      const p = await getPipeline(t, req.accountId, b.pipeline_id);
      const stage = b.stage_id
        ? await stageInPipeline(t, p.id, b.stage_id)
        : await t.get('SELECT * FROM pipeline_stages WHERE pipeline_id = ? ORDER BY position LIMIT 1', p.id);
      if (!stage) throw new HttpError(400, 'This pipeline has no stages');
      const d = await dealInput(t, req.accountId, b);
      return (await t.get(`INSERT INTO deals (account_id, pipeline_id, stage_id, contact_id, title, value_cents, currency, notes, position)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, req.accountId, p.id, stage.id, d.contactId, d.title, d.cents,
      d.currency, d.notes, await nextPosition(t, stage.id))).id;
    });
    res.status(201).json(dealOut(await db.get(`${DEAL_SELECT} WHERE d.id = ?`, dealId)));
  });

  // Edits a deal's details, stage or status (open / won / lost).
  api.put('/deals/:id', async (req, res) => {
    const b = req.body || {};
    await db.tx(async (t) => {
      const cur = await getDeal(t, req.accountId, req.params.id);
      const d = await dealInput(t, req.accountId, b, cur);
      const stageId = b.stage_id !== undefined ? (await stageInPipeline(t, cur.pipeline_id, b.stage_id)).id : cur.stage_id;
      const status = b.status !== undefined ? String(b.status) : cur.status;
      if (!['open', 'won', 'lost'].includes(status)) throw new HttpError(400, 'Status must be open, won or lost');
      // A deal that's reopened or changes stage goes to the bottom of its column.
      const moved = stageId !== cur.stage_id || (status === 'open' && cur.status !== 'open');
      await t.run(`UPDATE deals SET title = ?, value_cents = ?, currency = ?, contact_id = ?, notes = ?, stage_id = ?, status = ?,
        position = ?, closed_at = ${status === cur.status ? 'closed_at' : status === 'open' ? 'NULL' : 'now()'}, updated_at = now()
        WHERE id = ?`, d.title, d.cents, d.currency, d.contactId, d.notes, stageId, status,
      moved ? await nextPosition(t, stageId) : cur.position, cur.id);
    });
    res.json(dealOut(await db.get(`${DEAL_SELECT} WHERE d.id = ?`, id(req.params.id))));
  });

  // Drag and drop on the board: puts the deal in a stage, and `order` (the ids
  // of that stage's open deals, top to bottom) sets where it lands.
  api.put('/deals/:id/move', async (req, res) => {
    const { stage_id, order } = req.body || {};
    await db.tx(async (t) => {
      const deal = await getDeal(t, req.accountId, req.params.id);
      const stage = await stageInPipeline(t, deal.pipeline_id, stage_id);
      await t.run(`UPDATE deals SET stage_id = ?, position = ?, updated_at = now() WHERE id = ?`,
        stage.id, stage.id === deal.stage_id ? deal.position : await nextPosition(t, stage.id), deal.id);
      if (Array.isArray(order)) {
        for (const [i, dealId] of order.entries()) {
          await t.run('UPDATE deals SET position = ? WHERE id = ? AND stage_id = ? AND account_id = ?', i, id(dealId), stage.id, req.accountId);
        }
      }
    });
    res.json({ ok: true });
  });

  api.delete('/deals/:id', async (req, res) => {
    await db.run('DELETE FROM deals WHERE id = ? AND account_id = ?', id(req.params.id), req.accountId);
    res.json({ ok: true });
  });

  api.get('/contacts/:id/deals', async (req, res) => {
    const c = await db.get('SELECT id FROM contacts WHERE id = ? AND account_id = ?', id(req.params.id), req.accountId);
    if (!c) throw new HttpError(404, 'Contact not found');
    res.json((await db.all(`SELECT d.*, p.name AS pipeline_name, s.name AS stage_name FROM deals d
      JOIN pipelines p ON p.id = d.pipeline_id JOIN pipeline_stages s ON s.id = d.stage_id
      WHERE d.contact_id = ? ORDER BY d.id DESC`, c.id)).map(dealOut));
  });

  // Email broadcasts
  // Broadcasts with their results (opens and clicks from the tracked sends).
  const BROADCAST_STATS = `(SELECT COUNT(*)::int FROM email_log e WHERE e.broadcast_id = b.id AND e.opened_at IS NOT NULL) AS opened,
      (SELECT COUNT(*)::int FROM email_log e WHERE e.broadcast_id = b.id AND e.clicked_at IS NOT NULL) AS clicked`;
  api.get('/broadcasts', async (req, res) => {
    res.json(await db.all(`SELECT b.*, ${BROADCAST_STATS} FROM broadcasts b WHERE b.account_id = ? ORDER BY b.id DESC`, req.accountId));
  });
  api.get('/broadcasts/audience', async (req, res) => {
    const tag = String(req.query.tag || '').trim().toLowerCase();
    const segment = segments.isSegment(req.query.segment) ? String(req.query.segment) : '';
    res.json({ count: (await audience(req.accountId, { tag, segment })).length });
  });
  api.get('/broadcasts/:id', async (req, res) => {
    const b = await db.get(`SELECT b.*, ${BROADCAST_STATS} FROM broadcasts b WHERE b.id = ? AND b.account_id = ?`, id(req.params.id), req.accountId);
    if (!b) throw new HttpError(404, 'Broadcast not found');
    res.json(b);
  });
  const broadcastFields = (b = {}) => ({ subject: String(b.subject || '').trim().slice(0, 300), body: String(b.body || '').slice(0, 50000),
    tag: String(b.tag || '').trim().toLowerCase(), preheader: String(b.preheader || '').trim().slice(0, 200),
    segment: segments.isSegment(b.segment) ? String(b.segment) : '',
    subject_b: String(b.subject_b || '').trim().slice(0, 300), ab_pct: Math.min(50, Math.max(10, Number(b.ab_pct) || 20)), ab_hours: Math.min(48, Math.max(1, Number(b.ab_hours) || 4)) });
  // Who a broadcast goes to: a behaviour segment, a tag, or everyone emailable.
  const audience = async (accountId, { tag = '', segment = '' }) => {
    const rows = await db.all("SELECT * FROM contacts WHERE account_id = ? AND unsubscribed = 0 AND email <> ''", accountId);
    if (segment) { const ids = new Set(await segments.members(db, accountId, segment)); return rows.filter((c) => ids.has(c.id)); }
    return rows.filter((c) => !tag || JSON.parse(c.tags).includes(tag));
  };

  api.post('/broadcasts', async (req, res) => {
    const v = broadcastFields(req.body);
    if (!v.subject || !v.body.trim()) throw new HttpError(400, 'Subject and message are required');
    const r = await db.get('INSERT INTO broadcasts (account_id, subject, body, tag, preheader, segment, subject_b, ab_pct, ab_hours) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
      req.accountId, v.subject, v.body, v.tag, v.preheader, v.segment, v.subject_b, v.ab_pct, v.ab_hours);
    res.status(201).json({ id: r.id });
  });
  api.put('/broadcasts/:id', async (req, res) => {
    const v = broadcastFields(req.body);
    if (!v.subject || !v.body.trim()) throw new HttpError(400, 'Subject and message are required');
    const r = await db.get("UPDATE broadcasts SET subject = ?, body = ?, tag = ?, preheader = ?, segment = ?, subject_b = ?, ab_pct = ?, ab_hours = ? WHERE id = ? AND account_id = ? AND status IN ('draft', 'scheduled') RETURNING id",
      v.subject, v.body, v.tag, v.preheader, v.segment, v.subject_b, v.ab_pct, v.ab_hours, id(req.params.id), req.accountId);
    if (!r) throw new HttpError(409, 'Only drafts can be edited');
    res.json({ ok: true });
  });
  // A test copy to the signed-in owner, from the editor (saved or not).
  api.post('/broadcasts/test', async (req, res) => {
    const v = broadcastFields(req.body);
    if (!v.subject || !v.body.trim()) throw new HttpError(400, 'Write a subject and message first');
    const account = await db.get('SELECT * FROM accounts WHERE id = ?', req.accountId);
    const r = await messaging.sendTest({ account, to: req.user.email, name: req.user.name, ...v });
    res.json({ status: r.status, to: req.user.email });
  });

  api.delete('/broadcasts/:id', async (req, res) => {
    await db.run("DELETE FROM broadcasts WHERE id = ? AND account_id = ? AND status IN ('draft', 'scheduled')", id(req.params.id), req.accountId);
    res.json({ ok: true });
  });

  // Sends a claimed broadcast (status 'sending') to its audience.
  async function deliverBroadcast(b) {
    const account = await db.get('SELECT * FROM accounts WHERE id = ?', b.account_id);
    const recipients = await audience(b.account_id, { tag: b.tag, segment: b.segment });
    // Subject test: A and B to a slice now; the job runner sends the winner to the rest later.
    if (b.subject_b && recipients.length >= 2) {
      const { a, b: bb, rest } = splitForTest(recipients, b.ab_pct);
      let sent = 0;
      for (const [list, subject, v] of [[a, b.subject, 'a'], [bb, b.subject_b, 'b']]) {
        for (const c of list) {
          const r = await messaging.sendToPerson({ account, person: c, subject, body: b.body, preheader: b.preheader, broadcastId: b.id, abVariant: v });
          if (r.status === 'sent' || r.status === 'logged') sent++;
        }
      }
      if (rest.length) {
        await db.run("UPDATE broadcasts SET status = 'testing', sent_count = ?, sent_at = now(), ab_ends_at = ? WHERE id = ?", sent, new Date(Date.now() + b.ab_hours * 3600e3).toISOString(), b.id);
      } else {
        await db.run("UPDATE broadcasts SET status = 'sent', sent_count = ?, sent_at = now() WHERE id = ?", sent, b.id);
      }
      return { sent, total: recipients.length, testing: Boolean(rest.length), rest: rest.length };
    }
    let sent = 0;
    // A new sending domain warms up: a daily allowance, the rest carries on tomorrow (never twice to anyone).
    const allowance = trust.warmupAllowance(account);
    let todo = recipients;
    let later = 0;
    if (allowance !== Infinity) {
      const done = new Set((await db.all('SELECT contact_id FROM email_log WHERE broadcast_id = ?', b.id)).map((r) => r.contact_id));
      const today = (await db.get("SELECT COUNT(*)::int AS n FROM email_log WHERE account_id = ? AND created_at > now() - interval '24 hours'", b.account_id)).n;
      todo = recipients.filter((c) => !done.has(c.id));
      const room = Math.max(0, allowance - today);
      later = Math.max(0, todo.length - room);
      todo = todo.slice(0, room);
    }
    // Same sender as workflows and campaigns: merge fields, unsubscribe link, open/click tracking.
    for (const c of todo) {
      const r = await messaging.sendToPerson({ account, person: c, subject: b.subject, body: b.body, preheader: b.preheader, broadcastId: b.id });
      if (r.status === 'sent' || r.status === 'logged') sent++;
    }
    if (later) {
      await db.run("UPDATE broadcasts SET status = 'scheduled', scheduled_at = ?, sent_count = sent_count + ?, sent_at = COALESCE(sent_at, now()) WHERE id = ?", new Date(Date.now() + 864e5).toISOString(), sent, b.id);
      return { sent, total: recipients.length, later, warming: true };
    }
    await db.run("UPDATE broadcasts SET status = 'sent', sent_count = sent_count + ?, sent_at = COALESCE(sent_at, now()) WHERE id = ?", sent, b.id);
    return { sent, total: recipients.length };
  }
  api.post('/broadcasts/:id/send', async (req, res) => {
    // Claim the draft atomically so a double-click can't send it twice.
    const b = await db.get(`UPDATE broadcasts SET status = 'sending' WHERE id = ? AND account_id = ? AND status IN ('draft', 'scheduled')
      RETURNING *`, id(req.params.id), req.accountId);
    if (!b) {
      const exists = await db.get('SELECT 1 FROM broadcasts WHERE id = ? AND account_id = ?', id(req.params.id), req.accountId);
      throw exists ? new HttpError(409, 'This broadcast was already sent') : new HttpError(404, 'Broadcast not found');
    }
    res.json(await deliverBroadcast(b));
  });
  // Send later: the job runner sends it when the time comes; cancel turns it back into a draft.
  api.post('/broadcasts/:id/schedule', async (req, res) => {
    const at = new Date(String(req.body?.at || ''));
    if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() - 60e3) throw new HttpError(400, 'Pick a time in the future');
    if (at.getTime() > Date.now() + 366 * 864e5) throw new HttpError(400, 'Pick a time within the next year');
    const r = await db.get("UPDATE broadcasts SET status = 'scheduled', scheduled_at = ? WHERE id = ? AND account_id = ? AND status IN ('draft', 'scheduled') RETURNING id",
      at.toISOString(), id(req.params.id), req.accountId);
    if (!r) throw new HttpError(409, 'Only drafts can be scheduled');
    res.json({ ok: true, scheduled_at: at.toISOString() });
  });
  api.post('/broadcasts/:id/unschedule', async (req, res) => {
    await db.run("UPDATE broadcasts SET status = 'draft', scheduled_at = NULL WHERE id = ? AND account_id = ? AND status = 'scheduled'", id(req.params.id), req.accountId);
    res.json({ ok: true });
  });

  registerEmailPlus(api, { getDb: () => db, HttpError, id });
  const files = registerFiles(app, api, { getDb: () => db, HttpError, getSecret: () => secret, publicBase: () => publicBase(), logEvent });
  api.get('/outbox', async (req, res) => {
    res.json(await db.all('SELECT * FROM email_log WHERE account_id = ? ORDER BY id DESC LIMIT 200', req.accountId));
  });

  people.register(api);
  workflows.register(api);
  moves.register(api);
  funnelKit = registerFunnelKit(api, { getDb: () => db, HttpError, id, getFunnel, getStep, beforePublish: (accountId, funnelId) => fillSeo(accountId, funnelId).catch(() => 0) });
  const onboarding = createOnboarding({ getDb: () => db, publicBase });
  digest = createDigest({ getDb: () => db, leversFor: (a) => leversFor(a), moves, publicBase });
  digest.register(api, { HttpError });
  // Runs background jobs now (same as the timer). Tests may pass a future `now` to skip waits.
  api.post('/jobs/run', async (req, res) => {
    const now = process.env.ALLOW_TIME_TRAVEL === '1' && req.body?.now ? new Date(req.body.now) : new Date();
    res.json(await app.runJobs(now));
  });
  registerUploads(app, api, { getDb: () => db, HttpError, baseUrl });
  registerLibrary(api, { getDb: () => db, HttpError, id, ownHost, clearDomainCache: () => domainCache.clear(), hostForms });
  registerPrint(api, app, { getDb: () => db, HttpError, id, logEvent, publicBase, toCsv: people.toCsv });
  registerAccounts(api, { getDb: () => db, HttpError, id, seed: (accountId) => workflows.seedDefaults(accountId), onChange: (userId) => billing.syncExtras(userId) });
  // How the business likes to sell (1 gentle … 5 direct).
  api.put('/account/sales-style', async (req, res) => {
    const v = require('./salesstyle').level(req.body?.style);
    await db.run('UPDATE accounts SET sales_style = ? WHERE id = ?', v, req.accountId);
    res.json({ style: v });
  });
  // The short name in customer addresses (/my/<handle>). Old signed links keep working.
  api.put('/account/handle', async (req, res) => {
    const h = handles.cleanHandle(req.body?.handle);
    if (!handles.valid(h)) throw new HttpError(400, 'Use 3 to 40 letters, numbers or dashes (not just numbers)');
    if (await db.get('SELECT 1 FROM accounts WHERE handle = ? AND id <> ?', h, req.accountId)) throw new HttpError(409, 'That name is taken. Try another.');
    await db.run('UPDATE accounts SET handle = ? WHERE id = ?', h, req.accountId);
    res.json({ handle: h });
  });
  api.put('/account/reviews', async (req, res) => {
    const url = String(req.body?.review_url || '').trim();
    if (url && !/^https:\/\/[^\s]+$/i.test(url)) throw new HttpError(400, 'Paste the full review link, starting with https://');
    await db.run('UPDATE accounts SET review_url = ?, review_after_booking = ?, review_after_purchase = ? WHERE id = ?',
      url.slice(0, 500), req.body?.after_booking === false ? 0 : 1, req.body?.after_purchase === false ? 0 : 1, req.accountId);
    res.json({ ok: true });
  });
  api.put('/account/gravatar', async (req, res) => {
    await db.run('UPDATE accounts SET gravatar = ? WHERE id = ?', req.body?.on ? 1 : 0, req.accountId);
    res.json({ ok: true });
  });
  // How every email looks: a plain letter, or branded with the logo and colour.
  api.put('/account/email-look', async (req, res) => {
    const look = req.body?.look === 'branded' ? 'branded' : 'letter';
    await db.run('UPDATE accounts SET email_look = ? WHERE id = ?', look, req.accountId);
    res.json({ look });
  });
  api.put('/account/recovery', async (req, res) => {
    await db.run('UPDATE accounts SET recover_checkouts = ? WHERE id = ?', req.body?.on ? 1 : 0, req.accountId);
    res.json({ ok: true });
  });
  // What kind of business this is, and which optional sections show.
  api.put('/account/business', async (req, res) => {
    const sets = [], vals = [];
    if (req.body?.business_type !== undefined) { sets.push('business_type = ?'); vals.push(business.cleanType(req.body.business_type)); }
    if (Array.isArray(req.body?.hidden_sections)) {
      sets.push('hidden_sections = ?');
      vals.push(JSON.stringify([...new Set(req.body.hidden_sections.filter((x) => business.OPTIONAL_SECTIONS[x]))]));
    }
    if (!sets.length && !req.body?.seed) throw new HttpError(400, 'Nothing to change');
    if (sets.length) await db.run(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`, ...vals, req.accountId);
    // The first time the kind of business is known (or setup is skipped): its starting follow-ups.
    if (req.body?.business_type !== undefined || req.body?.seed) await workflows.seedDefaults(req.accountId);
    res.json({ ok: true });
  });
  registerDashboard(api, { getDb: () => db, HttpError, leversFor, formatMoney, getAccount, weeklyMove: (accountId) => moves.current(accountId) });

  registerMetrics(api, { getDb: () => db });
  registerAnalytics(api, { getDb: () => db, formatMoney });
  const members = registerMembers(app, api, { getDb: () => db, HttpError, id, upsertContact, messaging, publicBase, getSecret: () => secret,
    createFunnel: (...x) => createFunnel(...x), getFunnel: (...x) => getFunnel(...x) });
  const courses = registerCourses(app, api, { getDb: () => db, HttpError, id, messaging, members, getFunnel: (...x) => getFunnel(...x), portalExtra: (...x) => community.portalCard(...x),
    downloadLink: async (productId, accountId, contactId) => productLink(productId && await db.get('SELECT deliver_url FROM products WHERE id = ?', productId), accountId, contactId) });
  const community = registerCommunity(app, api, { getDb: () => db, HttpError, id, upsertContact, logEvent, messaging, members, courses, ownerViewing: (...a) => ownerViewing(...a) });
  const texting = registerTexting(app, api, { getDb: () => db, HttpError, id, upsertContact, logEvent, messaging, publicBase, getSecret: () => secret });
  // No surprises: texting limits, email health, a daily checkout watchdog, the status page, help.
  const trust = registerTrust(app, api, { getDb: () => db, HttpError, mailer, publicBase, formatMoney,
    renderCheck: async (accountId, stepId) => {
      const s = await db.get('SELECT s.name, s.blocks, s.settings FROM funnel_steps s JOIN funnels f ON f.id = s.funnel_id WHERE s.id = ? AND f.account_id = ?', stepId, accountId);
      const html = renderPage({ title: s.name, blocks: JSON.parse(s.blocks || '[]'), settings: JSON.parse(s.settings || '{}'), products: await productsMap(accountId), testimonials: await approvedTestimonials(db, accountId) });
      if (!html.includes('</html>')) throw new Error('the page came out incomplete');
    } });
  messaging.smsAllowed = trust.smsAllowed;
  registerSetup(api, { getDb: () => db, HttpError, createFunnel, TEMPLATES, getAccount, saveLogoColors: (...a) => saveLogoColors(...a), seedDefaults: (id) => workflows.seedDefaults(id) });
  registerTasks(api, { getDb: () => db, HttpError, id });
  const reviews = registerReviews(app, { getDb: () => db, id, getSecret: () => secret, logEvent });
  const chat = registerChat(app, api, { getDb: () => db, HttpError, id, upsertContact, logEvent, messaging, publicBase, getSecret: () => secret });
  const invoices = registerInvoices(app, api, { getDb: () => db, HttpError, id, upsertContact, messaging, publicBase, stripe, orderToken: (...a) => orderToken(...a),
    ownerViewing: (req, x) => ownerViewing(req, x) });
  const checkout = registerCheckout(app, api, { getDb: () => db, HttpError, id, messaging, publicBase, stripe,
    findPublicStep: (...a) => findPublicStep(...a), findBlock: (...a) => findBlock(...a) });
  // Partners and referrals: links, commissions, payouts, the partner dashboard (/my/<business>/partner).
  const affiliates = registerAffiliates(app, api, { getDb: () => db, HttpError, id, upsertContact, logEvent, messaging, members, publicBase, checkout, toCsv: people.toCsv });
  // Fill-ins beyond the basics: {{referral_link}} and friends, and {{guide_link}} / {{guide_name}}
  // (the guide this person was sent, with their own tracked link).
  messaging.hooks.extraFields = async (account, person) => {
    const out = await affiliates.emailFields(account, person).catch(() => ({}));
    const g = await db.get("SELECT meta FROM events WHERE person_id = ? AND type = 'note' AND meta LIKE '%\"delivered\"%' ORDER BY id DESC LIMIT 1", person.id).catch(() => null);
    out.guide_line = '';
    if (g) {
      try {
        const m = JSON.parse(g.meta);
        const nice = String(m.what || 'your download').replace(/^(the|your)\s+/i, (x) => x.toLowerCase());
        out.guide_link = m.delivered; out.guide_name = nice;
        out.guide_line = ` Here it is: [${nice.replace(/^./, (c) => c.toUpperCase())}](${m.delivered})`;
      } catch { /* none */ }
    }
    return out;
  };
  // Booking calendar routes (registered before the API's not-found handler and the public page route).
  const blog = registerBlog(app, api, { getDb: () => db, HttpError, id, publicBase });
  // Calendar sync: the private bookings feed and busy times read from the owner's own calendar.
  const calsync = createCalSync({ getDb: () => db, HttpError, publicBase, settingsOf: bookingSettingsOf,
    sign: (text) => crypto.createHmac('sha256', secret).update(text).digest('hex') });
  const bookings = registerBookings(app, api, { getDb: () => db, HttpError, id, upsertContact, logEvent, messaging, mailer, publicBase,
    ownerViewing: (...a) => ownerViewing(...a), findPublicStep: (...a) => findPublicStep(...a), attachSource: (...a) => attachSource(...a),
    calsync, stripe, orderToken: (...a) => orderToken(...a), checkout, invoices, fulfilOrder: (...a) => fulfilOrder(...a) });
  // Webinars: seats, reminders, the watch room and replay.
  const webinars = require('./webinars').createWebinars({ getDb: () => db, upsertContact, logEvent, messaging, publicBase });
  webinars.routes(app);
  // The AI assistant: answers leads by text, email and form, books times, hands over to a person.
  // On Netlify, answers run in a background function so the webhook returns at once; locally, in-process.
  const onNetlify = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY) && !process.env.RILLY_IN_BACKGROUND;
  const assistant = createAssistant({ getDb: () => db, HttpError, id, messaging, bookings, formatMoney, publicBase, ai: require('./ai'), brain: assistantBrain,
    kick: onNetlify ? () => fetch(`${(process.env.URL || publicBase()).replace(/\/$/, '')}/.netlify/functions/assistant-background`, { method: 'POST', signal: AbortSignal.timeout(4000) }).catch((e) => console.error('assistant kick:', e.message)) : null });
  messaging.onLead = assistant.onLead;
  messaging.reachOut = assistant.reachOut;
  app.assistant = assistant;
  app.runAssistant = () => assistant.runQueue();
  assistant.routes(api);
  // Done-for-you: whole-business snapshots and usage rebilling for agencies.
  const isOwner = async (userId, accountId) => Boolean(await db.get("SELECT 1 FROM memberships WHERE user_id = ? AND account_id = ? AND role = 'owner'", userId, accountId));
  require('./snapshots').registerSnapshots(api, { getDb: () => db, HttpError, id, uniqueFunnelSlug, mine: isOwner });
  require('./rebill').registerRebill(api, { getDb: () => db, HttpError, id, invoices, formatMoney });
  // The template pack: ten finished business kits for paying customers.
  require('./kits').registerKits(api, { getDb: () => db, HttpError, createFunnel, upsertContact, logEvent, billing: require('./billing') });
  calsync.register(app, api);
  integrations.register(app, api); // also mounts the public API at /api/v1 (before /api below)
  api.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/api', api);

  app.get('/auth/magic/:token', async (req, res) => {
    const hash = crypto.createHash('sha256').update(String(req.params.token)).digest('hex');
    const link = await db.get(`UPDATE magic_links SET used_at = now() WHERE token_hash = ? AND used_at IS NULL
      AND expires_at > now() AND purpose = 'signin' RETURNING user_id`, hash);
    if (!link) return messagePage(res, 400, 'This sign-in link has expired or was already used. Request a new one.', '/');
    const m = await db.get('SELECT account_id FROM memberships WHERE user_id = ? ORDER BY account_id LIMIT 1', link.user_id);
    await auth.createSession(db, req, res, link.user_id, m.account_id);
    res.redirect(303, '/#/');
  });

  messaging.registerTracking(app);
  registerBounces(app, { getDb: () => db, logEvent, onReceived: (data) => texting.receiveEmail(data) });

  // ---------- Public funnel pages ----------
  const findPublicStep = async (funnelSlug, stepSlug) => {
    const funnel = await db.get('SELECT * FROM funnels WHERE slug = ?', funnelSlug);
    if (!funnel) return null;
    const step = stepSlug
      ? await db.get('SELECT * FROM funnel_steps WHERE funnel_id = ? AND slug = ?', funnel.id, stepSlug)
      : (funnel.entry_step_id && await db.get('SELECT * FROM funnel_steps WHERE id = ?', funnel.entry_step_id))
        || await db.get('SELECT * FROM funnel_steps WHERE funnel_id = ? ORDER BY position LIMIT 1', funnel.id);
    if (!step) return null;
    const [nextUrl, noUrl] = await Promise.all([linkUrl(step.next_step_id), linkUrl(step.no_step_id)]);
    return { funnel, step, nextUrl: nextUrl || '#', noUrl: noUrl || '#' };
  };

  // ---- Split tests: each visitor keeps seeing the same version (cookie). ----
  const cookieVal = (req, name) => auth.parseCookies(req.headers.cookie)[name];
  const variantFor = (req, res, step) => {
    if (!step.variant_blocks) return 'a';
    if (step.test_winner) return step.test_winner;
    let v = cookieVal(req, `ab${step.id}`);
    if (v !== 'a' && v !== 'b') {
      v = crypto.randomInt(2) ? 'b' : 'a';
      res?.cookie(`ab${step.id}`, v, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 30 * 864e5 });
    }
    return v;
  };
  const pageOf = (step, v) => ({
    blocks: JSON.parse(v === 'b' && step.variant_blocks ? step.variant_blocks : step.blocks),
    settings: JSON.parse(v === 'b' && step.variant_settings ? step.variant_settings : step.settings),
  });
  const findBlock = (step, type, blockId) => [...JSON.parse(step.blocks), ...JSON.parse(step.variant_blocks || '[]')]
    .find((x) => x.type === type && (!blockId || x.id === blockId));

  // ---- One-click upsells: a signed cookie remembers the order just paid. ----
  const buyerToken = (orderId) => `${orderId}.${crypto.createHmac('sha256', secret).update(`buyer:${orderId}`).digest('hex').slice(0, 20)}`;
  // Where this visitor came from (first touch, kept 90 days).
  const ownHostList = () => [...new Set([...(process.env.APP_HOSTS || '').split(','), process.env.PUBLIC_URL ? new URL(process.env.PUBLIC_URL).hostname : ''].map((h) => h.trim().toLowerCase()).filter(Boolean))];
  const visitSource = (req) => attribution.read(auth.parseCookies(req.headers.cookie));
  const attachSource = async (q, contactId, req) => {
    const a = visitSource(req);
    if (a && contactId) await q.run("UPDATE contacts SET attribution = ? WHERE id = ? AND attribution = ''", JSON.stringify(a), contactId);
    return a;
  };
  const rememberBuyer = (req, res, order) => res.cookie('ffbuyer', buyerToken(order.id), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 2 * 3600e3 });
  const buyerOrder = async (req, funnel) => {
    const t = String(cookieVal(req, 'ffbuyer') || '');
    const [oid] = t.split('.');
    if (!/^\d{1,9}$/.test(oid) || t !== buyerToken(Number(oid))) return null;
    const o = await db.get("SELECT * FROM orders WHERE id = ? AND status = 'paid' AND account_id = ?", Number(oid), funnel.account_id);
    return o && (o.mode === 'test' || o.stripe_payment_method) ? o : null;
  };

  // Links between pages, and for websites the menu (pages in order) and footer.
  // On the site's own domain, links are /page instead of /f/<site>/page.
  const siteChrome = async (req, funnel, step) => {
    const base = req.viaDomain ? req.domainBase ?? '' : `/f/${funnel.slug}`;
    const pageHref = (slug) => `${base}/${slug}`;
    if (funnel.kind !== 'website' && funnel.kind !== 'members') return { pageHref };
    const pages = await db.all('SELECT id, name, slug, settings FROM funnel_steps WHERE funnel_id = ? ORDER BY position, id', funnel.id);
    const home = base || '/';
    return {
      pageHref,
      site: { name: funnel.name, home, links: pages.filter((pg) => !JSON.parse(pg.settings || '{}').hideInMenu)
        .map((pg) => ({ label: pg.name, href: pg.id === funnel.entry_step_id ? home : pageHref(pg.slug), active: pg.id === step.id })) },
    };
  };

  // Draft funnels are visible only to the signed-in owner.
  const ownerViewing = async (req, funnel) => {
    const token = auth.parseCookies(req.headers.cookie).sid;
    if (!token) return false;
    const sess = await db.get('SELECT account_id FROM sessions WHERE token = ? AND expires_at > now()', token);
    return sess?.account_id === funnel.account_id;
  };
  const notPublished = (res) => res.status(404).type('html').send('<!doctype html><meta name="viewport" content="width=device-width"><title>Not published yet</title><p style="font:18px system-ui;text-align:center;margin-top:20vh;padding:0 20px"><b>This page isn’t live yet.</b><br><span style="font-size:15px;color:#5b6b6d">If it’s yours: sign in to Rilly in this browser to try it, or press <b>Publish</b> on the page to try the whole flow, from sign-up to thank-you page and emails.</span></p>');
  const notFound = (res) => res.status(404).type('html').send('<!doctype html><title>Not found</title><p style="font:18px system-ui;text-align:center;margin-top:20vh">Page not found.</p>');

  app.get('/f/:funnel{/:step}', async (req, res) => {
    const found = await findPublicStep(req.params.funnel, req.params.step);
    if (!found) return notFound(res);
    const { funnel, step, nextUrl, noUrl } = found;
    const draft = funnel.status !== 'live';
    if (draft && !await ownerViewing(req, funnel)) return notPublished(res);
    if (funnel.kind === 'members' && !await members.gate(req, res, funnel, ownerViewing)) return;
    const v = req.query.v === 'b' && draft ? 'b' : variantFor(req, res, step);
    const page = pageOf(step, v);
    const embed = req.query.embed === '1';
    const chrome = embed ? {} : await siteChrome(req, funnel, step);
    // Courses: lessons that haven't opened yet show when they open instead of their content.
    const course = funnel.kind === 'members' ? await courses.view(req, funnel, step, { owner: await ownerViewing(req, funnel),
      pageHref: chrome.pageHref || ((slug) => `/f/${funnel.slug}/${slug}`), home: chrome.site?.home || `/f/${funnel.slug}` }) : null;
    if (course?.locked) Object.assign(page, { blocks: course.lockedBlocks, settings: { ...page.settings, seoTitle: '', seoDescription: '', seoSummary: '' } });
    const buyer = page.blocks.some((x) => x.type === 'pricing') ? await buyerOrder(req, funnel) : null;
    const webinar = await webinars.pageData(funnel, page.blocks, draft ? null : req.query.s);
    const src = draft ? null : attribution.remember(req, res, auth.parseCookies(req.headers.cookie), [...ownHostList(), req.hostname.toLowerCase()]);
    if (!draft && req.query.ref) await affiliates.track(req, res, funnel.account_id);
    const [products] = await Promise.all([
      productsMap(funnel.account_id),
      draft || deviceOf(req.headers['user-agent']) === 'bot' ? null : db.run("INSERT INTO page_events (account_id, funnel_id, step_id, type, variant, source, device) VALUES (?, ?, ?, 'view', ?, ?, ?)", funnel.account_id, funnel.id, step.id, v, src?.source || '', deviceOf(req.headers['user-agent'])),
    ]);
    if (!draft) await funnelKit.decideWinner(step.id);
    if (draft) res.set('X-Robots-Tag', 'noindex');
    const withEmbed = (u) => (embed && u && u !== '#' && u.startsWith('/') ? `${u}${u.includes('?') ? '&' : '?'}embed=1` : u);
    // Website chat, when it's on, sits on every page (not in embedded copies).
    const chatTag = !embed && (await getAccount(funnel.account_id)).chat_on ? chat.tagFor({ id: funnel.account_id }) : '';
    res.type('html').send((draft && !embed ? '<div style="position:sticky;top:0;z-index:9;background:#fef3c7;color:#92400e;font:600 14px system-ui;text-align:center;padding:8px">Draft preview: only you can see this page until the funnel is published.</div>' : '') + withChat(chatTag, renderPage({
      title: step.name, blocks: page.blocks, settings: page.settings, embed, webinar,
      ...chrome, ...(course && !embed ? { course: course.course } : {}),
      nextUrl: withEmbed(nextUrl), noUrl: withEmbed(noUrl), formAction: withEmbed(`/f/${funnel.slug}/${step.slug}/optin`), buyAction: `/f/${funnel.slug}/${step.slug}/buy`,
      trackAction: draft ? '' : `/f/${funnel.slug}/${step.slug}/t`,
      products, oneClick: buyer ? `/f/${funnel.slug}/${step.slug}/oneclick` : null, coupons: page.blocks.some((x) => x.type === 'pricing') && await checkout.hasCoupons(funnel.account_id),
      testimonials: await approvedTestimonials(db, funnel.account_id), ...(await (async () => {
        const acct = await getAccount(funnel.account_id);
        let code = {}; try { code = JSON.parse(acct.page_code || '{}'); } catch { /* none */ }
        const entry = step.id === funnel.entry_step_id;
        const url = funnel.domain && funnel.status === 'live' ? `https://${funnel.domain}${entry ? '' : `/${step.slug}`}`
          : req.publicHost ? `https://${req.publicHost}${req.domainBase || ''}${entry ? '' : `/${step.slug}`}` || `https://${req.publicHost}/`
          : `${publicBase()}/f/${funnel.slug}${entry ? '' : `/${step.slug}`}`;
        return { business: acct.name, code, ownDomain: !ownHostList().includes(req.hostname.toLowerCase()), url, logo: acct.logo_url || '' };
      })()),
    })));
  });
  function withChat(tag, html) { return tag ? html.replace(/<\/body>(?![\s\S]*<\/body>)/, `${tag}</body>`) : html; }

  // Click tracking from live pages (see trackScript in render.js): a click on a button or
  // link, or how far down a visit got. Quiet: always 204, never an error page.
  app.post('/f/:funnel/:step/t', express.json({ limit: '2kb', type: () => true }), async (req, res) => {
    res.status(204).end();
    try {
      const b = req.body || {};
      const visit = String(b.v || '').replace(/[^a-z0-9]/gi, '').slice(0, 16);
      const block = Number.isInteger(b.b) && b.b >= -1 && b.b < 500 ? b.b : -1;
      if (!visit) return;
      const found = await findPublicStep(req.params.funnel, req.params.step);
      if (!found || found.funnel.status !== 'live') return;
      const { funnel, step } = found;
      if (b.k === 'c') {
        const label = String(b.l || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (!label) return;
        await db.run('INSERT INTO page_clicks (account_id, funnel_id, step_id, block, label, visit) VALUES (?, ?, ?, ?, ?, ?)', funnel.account_id, funnel.id, step.id, block, label, visit);
      } else if (b.k === 'r' && block >= 0) {
        await db.run(`INSERT INTO page_reach (step_id, visit, deepest) VALUES (?, ?, ?)
          ON CONFLICT (step_id, visit) DO UPDATE SET deepest = GREATEST(page_reach.deepest, excluded.deepest)`, step.id, visit, block);
      }
    } catch (e) { console.error('click tracking:', e.message); }
  });

  app.post('/f/:funnel/:step/optin', express.urlencoded({ extended: false, limit: '20kb' }), async (req, res) => {
    const found = await findPublicStep(req.params.funnel, req.params.step);
    if (!found) return notFound(res);
    const { funnel, step, nextUrl } = found;
    if (funnel.status !== 'live' && !await ownerViewing(req, funnel)) return notPublished(res);
    const back = `/f/${funnel.slug}/${step.slug}`;
    if (req.body.website) return res.redirect(303, nextUrl === '#' ? back : nextUrl); // honeypot: bots fill hidden field
    const block = findBlock(step, 'form', req.body.block) || findBlock(step, 'form') || {};
    let contact;
    try {
      contact = await upsertContact(db, funnel.account_id, {
        email: req.body.email, first_name: String(req.body.first_name || ''), phone: String(req.body.phone || ''),
        tags: parseTags(block.tag), source: 'funnel', entry: `${funnel.name} → ${step.name}`,
      });
    } catch (e) {
      if (e.status === 400) return res.status(400).type('html').send(`<!doctype html><p style="font:18px system-ui;text-align:center;margin-top:20vh">Please enter a valid email. <a href="${esc(back)}">Go back</a></p>`);
      throw e;
    }
    // What the form is for: a signup (lead), a newsletter subscription, or an inquiry to answer.
    const purpose = String(block.purpose || 'Sign up').toLowerCase();
    const meta = { funnel: funnel.name, funnel_id: funnel.id, step_id: step.id };
    if (purpose === 'newsletter') {
      const product = String(block.newsletter || 'Newsletter').trim().slice(0, 100) || 'Newsletter';
      if (!await db.get("SELECT 1 FROM subscriptions WHERE person_id = ? AND product = ? AND status = 'active'", contact.id, product)) {
        await db.run("INSERT INTO subscriptions (account_id, person_id, product, format) VALUES (?, ?, ?, 'email')", funnel.account_id, contact.id, product);
        await logEvent(db, funnel.account_id, { person_id: contact.id, type: 'subscribe', source: 'funnel', meta: { ...meta, product, format: 'email' } });
      }
    } else if (purpose === 'review') {
      // A review becomes a testimonial only with the person's permission, and only after the owner approves it.
      const words = String(req.body.message || '').trim().slice(0, 1000);
      if (words && req.body.share === '1') {
        await db.run("INSERT INTO testimonials (account_id, person_id, quote, name, source, approved) VALUES (?, ?, ?, ?, 'review form', 0)",
          funnel.account_id, contact.id, words, String(req.body.first_name || '').trim().slice(0, 40) || 'A customer');
      }
      await logEvent(db, funnel.account_id, { person_id: contact.id, type: 'note', source: 'funnel', meta: { ...meta, note: `Left a review${req.body.share === '1' ? ' (may be shown)' : ' (private)'}: ${words.slice(0, 300)}` } });
    } else if (purpose === 'inquiry') {
      await logEvent(db, funnel.account_id, { person_id: contact.id, type: 'inquiry', source: 'funnel', meta: { ...meta, note: String(req.body.message || '').slice(0, 2000) } });
      await texting.noteInquiry(funnel.account_id, contact.id, String(req.body.message || '').slice(0, 2000) || `Sent the “${funnel.name}” form`);
    } else {
      await logEvent(db, funnel.account_id, { person_id: contact.id, type: 'signup', source: 'funnel', meta });
    }
    if (block.collectBirthday && req.body.birthday) await db.run('UPDATE contacts SET birthday = ? WHERE id = ?', birthdayOf(req.body.birthday), contact.id);
    // SMS consent is recorded (with the exact wording shown) only when the form asked for it.
    if (block.smsOptIn && req.body.sms_consent === '1') {
      await db.run('UPDATE contacts SET sms_consent_at = COALESCE(sms_consent_at, now()) WHERE id = ?', contact.id);
      await logEvent(db, funnel.account_id, { person_id: contact.id, type: 'subscribe', source: 'funnel', meta: { ...meta, format: 'sms', consent: 'Yes, text me updates. Msg & data rates may apply. Msg frequency varies. Reply STOP to opt out, HELP for help. Consent is not a condition of purchase.', ip: req.ip } });
    }
    // Lead magnet: what they signed up for arrives straight away.
    if (block.deliverUrl && /^https?:\/\//i.test(block.deliverUrl)) {
      const account = await db.get('SELECT * FROM accounts WHERE id = ?', funnel.account_id);
      const what = String(block.deliverName || 'your free download').trim();
      const first = String(req.body.first_name || '').trim() || 'there';
      const fileId = files.ownFileId(block.deliverUrl);
      const own = fileId && await db.get('SELECT id FROM uploads WHERE id = ? AND account_id = ?', fileId, funnel.account_id);
      const link = own ? files.linkFor(contact.id, fileId) : block.deliverUrl;
      const series = await db.get("SELECT 1 FROM workflows WHERE account_id = ? AND funnel_id = ? AND status = 'active' AND graph LIKE '%{{guide\\_line}}%' LIMIT 1", funnel.account_id, funnel.id).catch(() => null);
      if (!series) await messaging.sendTransactional({ account, to: String(req.body.email || '').trim().toLowerCase(), contactId: contact.id, subject: `Here’s ${what}`,
        text: `Hi ${first},\n\nThanks for signing up. Here’s ${what}:\n${link}\n\nEnjoy, and just reply if you have any questions.\n\n${account.from_name || account.name}` })
        .catch((e) => console.error('lead magnet email:', e.message));
      await logEvent(db, funnel.account_id, { person_id: contact.id, type: 'note', source: 'funnel', meta: { ...meta, note: `Sent ${what}`, delivered: link, what, tracked: Boolean(own) } }, { recompute: false });
    }
    const seatToken = await webinars.seat({ funnelId: funnel.id, contact: { ...contact, email: String(req.body.email || contact.email || '').trim().toLowerCase(), first_name: String(req.body.first_name || '').trim() || contact.first_name } }).catch((e) => { console.error('webinar seat:', e.message); return null; });
    const optSrc = await attachSource(db, contact.id, req);
    await db.run("INSERT INTO page_events (account_id, funnel_id, step_id, type, contact_id, variant, source) VALUES (?, ?, ?, 'optin', ?, ?, ?)",
      funnel.account_id, funnel.id, step.id, contact.id, variantFor(req, null, step), optSrc?.source || '');
    await funnelKit.decideWinner(step.id);
    const emb = req.query.embed === '1';
    const withSeat = (u) => (seatToken && u.startsWith('/') ? `${u}${u.includes('?') ? '&' : '?'}s=${seatToken}` : u);
    if (nextUrl !== '#') return res.redirect(303, withSeat(emb && nextUrl.startsWith('/') ? `${nextUrl}${nextUrl.includes('?') ? '&' : '?'}embed=1` : nextUrl));
    res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width"><p style="font:20px system-ui;text-align:center;margin-top:${emb ? '40px' : '20vh'}">Thanks! You are subscribed.</p>${emb ? '<script>parent.postMessage({rillyEmbed:document.documentElement.scrollHeight},"*")</script>' : ''}`);
  });

  // ---------- Checkout ----------
  const messagePage = (res, status, text, link) => res.status(status).type('html').send(
    `<!doctype html><meta name="viewport" content="width=device-width"><title>${esc(text)}</title>
    <p style="font:20px system-ui;text-align:center;margin-top:20vh;padding:0 20px">${esc(text)}${link ? `<br><br><a href="${esc(link)}">Go back</a>` : ''}</p>`);

  app.post('/f/:funnel/:step/buy', express.urlencoded({ extended: false, limit: '5kb' }), async (req, res) => {
    const found = await findPublicStep(req.params.funnel, req.params.step);
    if (!found) return notFound(res);
    const { funnel, step } = found;
    if (funnel.status !== 'live' && !await ownerViewing(req, funnel)) return notPublished(res);
    const back = `/f/${funnel.slug}/${step.slug}`;
    // A pricing card sells its one product; a products shelf sells the one whose button was pressed.
    const shelf = !findBlock(step, 'pricing', req.body.block) && findBlock(step, 'products', req.body.block);
    const block = shelf || findBlock(step, 'pricing', req.body.block);
    const wanted = shelf ? Number(req.body.product) : block?.productId;
    const allowed = shelf ? (!Array.isArray(shelf.pick) || !shelf.pick.length || shelf.pick.map(Number).includes(wanted)) : true;
    const listed = wanted && allowed && await db.get(`SELECT p.*, ${CLAIMED_SQL} AS claimed FROM products p WHERE p.id = ? AND p.account_id = ?`,
      id(wanted), funnel.account_id);
    if (!listed) return messagePage(res, 404, 'This offer is no longer available.', back);
    const offer = offerState(listed);
    if (offer.soldOut) return messagePage(res, 410, `${listed.name} has sold out. All ${offer.limit} are claimed.`, back);
    const product = { ...listed, price_cents: offer.price_cents };
    // Order bump: only a one-time item in the same currency joins the payment.
    const bumpProduct = req.body.bump === '1' && block.bumpProductId && await db.get('SELECT * FROM products WHERE id = ? AND account_id = ?', id(block.bumpProductId), funnel.account_id);
    const bump = bumpProduct && bumpProduct.billing === 'one_time' && bumpProduct.currency === product.currency ? bumpProduct : null;
    // A code, pay-in-parts, or a free trial (checkout.js); a bad code says why.
    let price;
    const friendCode = String(req.body.coupon || '').trim() ? '' : await affiliates.friendCoupon(req, funnel.account_id, product, req.body.email);
    try { price = await checkout.priceOrder(product, { coupon: String(req.body.coupon || friendCode).slice(0, 40), plan: req.body.plan === '1' }); } catch (e) {
      if (e instanceof HttpError) return messagePage(res, 400, e.message, back);
      throw e;
    }
    const items = [price.item, ...(bump ? [{ name: bump.name, qty: 1, price_cents: bump.price_cents, bump: true }] : [])];
    const account = await db.get('SELECT stripe_secret_key FROM accounts WHERE id = ?', funnel.account_id);
    const email = EMAIL_RE.test(String(req.body.email || '').trim()) ? String(req.body.email).trim().toLowerCase() : '';
    const buyer = email ? await upsertContact(db, funnel.account_id, { email, source: 'funnel', entry: `${funnel.name} → ${step.name} (checkout)` }).catch(() => null) : null;
    const buySrc = buyer ? await attachSource(db, buyer.id, req) : visitSource(req);
    const total = price.today + (bump ? bump.price_cents : 0);
    const { id: orderId } = await db.get(`INSERT INTO orders (account_id, product_id, product_name, amount_cents, currency, mode, funnel_id, step_id, items, variant, email, contact_id, attribution, coupon_code, discount_cents, plan_parts, trial_days)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, funnel.account_id, product.id, bump ? `${product.name} + ${bump.name}` : product.name,
    total, product.currency, account.stripe_secret_key ? 'stripe' : 'test', funnel.id, step.id, JSON.stringify(items), variantFor(req, null, step), email, buyer?.id || null, buySrc ? JSON.stringify(buySrc) : '',
    price.coupon?.code || '', price.off, price.parts, price.trialDays);
    await affiliates.attachOrder(req, orderId, funnel.account_id);
    if (!account.stripe_secret_key) return res.redirect(303, `/checkout/test/${orderId}/${orderToken(orderId)}`);
    // Free with a code (one-time, nothing to charge): no card needed.
    if (!total && !price.parts && product.billing === 'one_time') {
      if (!email) return messagePage(res, 400, 'Enter your email to get this for free.', back);
      const order = await db.get('SELECT * FROM orders WHERE id = ?', orderId);
      await fulfilOrder(order, { email });
      rememberBuyer(req, res, order);
      const next = await stepAfter(step.id);
      return next ? res.redirect(303, next) : messagePage(res, 200, `Thank you! ${product.name} is yours.`);
    }
    try {
      const session = await stripe.createCheckoutSession(account.stripe_secret_key, {
        product, extra: bump, orderId, email: email || undefined,
        unitAmount: price.unit, planParts: price.parts, trialDays: price.trialDays, couponCode: price.coupon?.code || '',
        successUrl: `${baseUrl(req)}/checkout/success/${orderId}?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${baseUrl(req)}${back}`,
      });
      await db.run('UPDATE orders SET stripe_session_id = ? WHERE id = ?', session.id, orderId);
      res.redirect(303, session.url);
    } catch (e) {
      console.error('Stripe checkout failed:', e.message);
      messagePage(res, 502, 'Checkout is temporarily unavailable. Please try again in a moment.', back);
    }
  });

  // Buyer returns here from Stripe. We confirm the payment with Stripe
  // ourselves rather than trusting the URL.
  app.get('/checkout/success/:orderId', async (req, res) => {
    const order = await db.get('SELECT * FROM orders WHERE id = ?', id(req.params.orderId));
    if (!order || order.mode !== 'stripe') return notFound(res);
    if (order.status !== 'paid') {
      const account = await db.get('SELECT stripe_secret_key FROM accounts WHERE id = ?', order.account_id);
      try {
        const session = await stripe.retrieveCheckoutSession(account.stripe_secret_key, String(req.query.session_id || ''));
        if (String(session.client_reference_id) !== String(order.id) || !stripe.isPaid(session)) {
          return messagePage(res, 402, 'We couldn’t confirm your payment. If you were charged, please contact us.');
        }
        await fulfilOrder(order, { email: session.customer_details?.email, name: session.customer_details?.name || '', sessionId: session.id,
          customer: typeof session.customer === 'string' ? session.customer : session.customer?.id || null,
          paymentMethod: typeof session.payment_intent === 'object' ? (session.payment_intent?.payment_method?.id || session.payment_intent?.payment_method || null) : null });
        await checkout.afterSession(order, session);
      } catch (e) {
        console.error('Stripe confirmation failed:', e.message);
        return messagePage(res, 502, 'We couldn’t confirm your payment yet. Please refresh this page in a moment.');
      }
    }
    rememberBuyer(req, res, order);
    if (order.source === 'booking') { const back = await bookings.returnUrl(order); if (back) return res.redirect(303, back); }
    if (order.source === 'invoice') { const back = String(order.external_id || '').match(/^inv:(\d+):/) && await db.get('SELECT token FROM invoices WHERE id = ?', Number(order.external_id.split(':')[1])); if (back) return res.redirect(303, `/pay/${back.token}?paid=1`); }
    const next = order.step_id && await stepAfter(order.step_id);
    if (next) return res.redirect(303, next);
    messagePage(res, 200, `Thank you! Your purchase of ${order.product_name} is confirmed.`);
  });

  // One-click upsell: charge the card from the order just paid (test mode: no
  // charge). If the bank wants the buyer to confirm, fall back to normal checkout.
  app.post('/f/:funnel/:step/oneclick', express.urlencoded({ extended: false, limit: '5kb' }), async (req, res) => {
    const found = await findPublicStep(req.params.funnel, req.params.step);
    if (!found) return notFound(res);
    const { funnel, step } = found;
    const buyAt = `/f/${funnel.slug}/${step.slug}/buy`;
    const prev = await buyerOrder(req, funnel);
    const block = findBlock(step, 'pricing', req.body.block);
    const product = block?.productId && await db.get('SELECT * FROM products WHERE id = ? AND account_id = ?', id(block.productId), funnel.account_id);
    if (!product) return messagePage(res, 404, 'This offer is no longer available.', `/f/${funnel.slug}/${step.slug}`);
    if (!prev || product.billing !== 'one_time') return res.redirect(307, buyAt);
    const { id: orderId } = await db.get(`INSERT INTO orders (account_id, product_id, product_name, amount_cents, currency, mode, funnel_id, step_id, email, items, variant)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, funnel.account_id, product.id, product.name, product.price_cents, product.currency,
    prev.mode, funnel.id, step.id, prev.email, JSON.stringify([{ name: product.name, qty: 1, price_cents: product.price_cents, one_click: true }]), variantFor(req, null, step));
    await affiliates.attachOrder(req, orderId, funnel.account_id);
    const order = await db.get('SELECT * FROM orders WHERE id = ?', orderId);
    if (prev.mode === 'stripe') {
      const account = await db.get('SELECT stripe_secret_key FROM accounts WHERE id = ?', funnel.account_id);
      try {
        const pi = await stripe.chargeSaved(account.stripe_secret_key, { amount: product.price_cents, currency: product.currency,
          customer: prev.stripe_customer, paymentMethod: prev.stripe_payment_method, description: product.name, orderId });
        if (pi.status !== 'succeeded') throw new Error(`payment ${pi.status}`);
        await fulfilOrder(order, { email: prev.email, sessionId: pi.id, customer: prev.stripe_customer, paymentMethod: prev.stripe_payment_method });
      } catch (e) {
        console.error('One-click charge failed:', e.message);
        await db.run("UPDATE orders SET status = 'failed' WHERE id = ?", orderId);
        return res.redirect(307, buyAt); // the buyer confirms with their card the usual way
      }
    } else {
      await fulfilOrder(order, { email: prev.email });
    }
    const next = await stepAfter(step.id);
    if (next) return res.redirect(303, next);
    messagePage(res, 200, `Thank you! ${product.name} was added to your order.`);
  });

  // Test-mode checkout, used while a workspace hasn't connected Stripe. No
  // money moves; it lets you try the whole funnel end to end.
  const testOrder = async (req) => {
    const order = await db.get("SELECT * FROM orders WHERE id = ? AND mode = 'test'", id(req.params.orderId));
    const ok = order && req.params.token.length === 24
      && crypto.timingSafeEqual(Buffer.from(req.params.token), Buffer.from(orderToken(order.id)));
    return ok ? order : null;
  };
  app.get('/checkout/test/:orderId/:token', async (req, res) => {
    const order = await testOrder(req);
    if (!order) return notFound(res);
    res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Test checkout</title><style>body{font:16px system-ui;background:#f6f7fb;margin:0;display:grid;place-items:center;min-height:100vh;padding:20px;box-sizing:border-box}
.c{background:#fff;border-radius:14px;padding:28px;max-width:420px;width:100%;box-shadow:0 10px 30px rgba(0,0,0,.08)}
.t{background:#fef3c7;color:#92400e;padding:8px 12px;border-radius:8px;font-size:.85rem;margin-bottom:16px}
input,button{width:100%;padding:12px;border-radius:8px;font:inherit;box-sizing:border-box;margin-top:8px}input{border:1px solid #d1d5db}
button{background:#1f7f78;color:#fff;border:0;font-weight:600;cursor:pointer;margin-top:14px}.p{font-size:2rem;font-weight:800;margin:6px 0 14px}</style></head>
<body><form class="c" method="post"><div class="t"><b>Test mode.</b> Stripe isn’t connected for this business yet, so no card is charged.</div>
<div>${esc(order.product_name)}</div><div class="p">${esc(formatMoney(order.amount_cents, order.currency))}</div>
${checkout.orderTerms(order, order.product_id && await db.get('SELECT * FROM products WHERE id = ?', order.product_id)).map((x) => `<p style="margin:-6px 0 12px;color:#4b5563;font-size:.9rem">${esc(x)}</p>`).join('')}
${order.status === 'paid' ? '<p>This order is already paid.</p>' : `<label>Name<input name="name" autocomplete="name"></label>
<label>Email<input name="email" type="email" required autocomplete="email" value="${esc(order.email || '')}"></label><button>Complete test purchase</button>`}</form></body></html>`);
  });
  app.post('/checkout/test/:orderId/:token', express.urlencoded({ extended: false, limit: '5kb' }), async (req, res) => {
    const order = await testOrder(req);
    if (!order) return notFound(res);
    if (!EMAIL_RE.test(String(req.body.email || '').trim())) return messagePage(res, 400, 'Please enter a valid email.', req.originalUrl);
    await fulfilOrder(order, { email: String(req.body.email).trim(), name: String(req.body.name || '').trim() });
    rememberBuyer(req, res, order);
    if (order.source === 'booking') { const back = await bookings.returnUrl(order); if (back) return res.redirect(303, back); }
    if (order.source === 'invoice') { const back = String(order.external_id || '').match(/^inv:(\d+):/) && await db.get('SELECT token FROM invoices WHERE id = ?', Number(order.external_id.split(':')[1])); if (back) return res.redirect(303, `/pay/${back.token}?paid=1`); }
    const next = order.step_id && await stepAfter(order.step_id);
    if (next) return res.redirect(303, next);
    messagePage(res, 200, `Thank you! Your purchase of ${order.product_name} is confirmed.`);
  });

  // Stripe webhook: catches payments where the buyer closed the tab before
  // being redirected back. One endpoint per workspace, each with its own secret.
  app.post('/stripe/webhook/:accountId', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
    const account = await db.get('SELECT id, stripe_webhook_secret FROM accounts WHERE id = ?', id(req.params.accountId));
    if (!account?.stripe_webhook_secret) return res.status(404).json({ error: 'Webhook not configured' });
    let event;
    try {
      event = stripe.verifyWebhook(req.body.toString('utf8'), req.get('stripe-signature'), account.stripe_webhook_secret);
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
      const session = event.data.object;
      const order = await db.get('SELECT * FROM orders WHERE id = ? AND account_id = ?', id(session.client_reference_id), account.id);
      if (order && stripe.isPaid(session)) {
        await fulfilOrder(order, { email: session.customer_details?.email, name: session.customer_details?.name || '', sessionId: session.id });
        await checkout.afterSession(order, session);
      }
    }
    await affiliates.onStripeEvent(account.id, event).catch((e) => console.error('partner webhook:', e.message));
    res.json({ received: true });
  });

  // Mail apps' one-click unsubscribe button POSTs here (RFC 8058).
  app.post('/unsubscribe/:token', express.urlencoded({ extended: false, limit: '2kb' }), async (req, res) => {
    const token = String(req.params.token);
    const [contactId] = token.split('.');
    const expected = /^\d{1,9}$/.test(contactId) ? unsubToken(contactId) : '';
    if (!expected || token.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))) return res.status(400).type('text').send('Invalid link');
    const c = await db.get('UPDATE contacts SET unsubscribed = 1 WHERE id = ? AND unsubscribed = 0 RETURNING id, account_id', Number(contactId));
    if (c) await logEvent(db, c.account_id, { person_id: c.id, type: 'unsubscribe', source: 'email', meta: { reason: 'One-click unsubscribe' } });
    res.type('text').send('Unsubscribed');
  });
  app.get('/unsubscribe/:token', async (req, res) => {
    const token = String(req.params.token);
    const [contactId] = token.split('.');
    const expected = /^\d{1,9}$/.test(contactId) ? unsubToken(contactId) : '';
    const valid = Boolean(expected) && token.length === expected.length
      && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
    if (valid) {
      const c = await db.get('UPDATE contacts SET unsubscribed = 1 WHERE id = ? AND unsubscribed = 0 RETURNING id, account_id', Number(contactId));
      if (c) await logEvent(db, c.account_id, { person_id: c.id, type: 'unsubscribe', source: 'email' });
    }
    res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width"><p style="font:20px system-ui;text-align:center;margin-top:20vh">${
      valid ? 'You have been unsubscribed.' : 'This unsubscribe link is invalid.'}</p>`);
  });

  // ---------- Dashboard SPA (on Netlify these files are served by the CDN instead) ----------
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get('/', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

  app.use((err, req, res, next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status === 500) console.error(err);
    if (res.headersSent) return next(err);
    if (req.path.startsWith('/api')) return res.status(status).json({ error: status === 500 ? 'Something went wrong' : err.message });
    res.status(status).send(status === 500 ? 'Something went wrong' : esc(err.message));
  });

  async function sendScheduled(now = new Date()) {
    const due = await db.all("SELECT id FROM broadcasts WHERE status = 'scheduled' AND scheduled_at <= ?", now.toISOString());
    let sent = 0;
    for (const { id: bid } of due) {
      const b = await db.get("UPDATE broadcasts SET status = 'sending' WHERE id = ? AND status = 'scheduled' RETURNING *", bid);
      if (b) sent += (await deliverBroadcast(b)).sent;
    }
    // Subject tests that have run their time: the winning subject goes to everyone else.
    const tests = await db.all("SELECT id FROM broadcasts WHERE status = 'testing' AND ab_ends_at <= ?", now.toISOString());
    for (const { id: bid } of tests) {
      const b = await db.get("UPDATE broadcasts SET status = 'sending' WHERE id = ? AND status = 'testing' RETURNING *", bid);
      if (!b) continue;
      const stats = async (v) => db.get("SELECT COUNT(*)::int AS sent, COUNT(opened_at)::int AS opened FROM email_log WHERE broadcast_id = ? AND ab_variant = ?", b.id, v);
      const winner = pickWinner(await stats('a'), await stats('b'));
      const done = new Set((await db.all('SELECT contact_id FROM email_log WHERE broadcast_id = ?', b.id)).map((r) => r.contact_id));
      const account = await db.get('SELECT * FROM accounts WHERE id = ?', b.account_id);
      let n = 0;
      for (const c of (await audience(b.account_id, { tag: b.tag, segment: b.segment })).filter((x) => !done.has(x.id))) {
        const r = await messaging.sendToPerson({ account, person: c, subject: winner === 'b' ? b.subject_b : b.subject, body: b.body, preheader: b.preheader, broadcastId: b.id, abVariant: winner });
        if (r.status === 'sent' || r.status === 'logged') n++;
      }
      await db.run("UPDATE broadcasts SET status = 'sent', ab_winner = ?, sent_count = sent_count + ? WHERE id = ?", winner, n, b.id);
      sent += n;
    }
    return { scheduled_sent: sent };
  }

  // Review requests: a few hours after an appointment ends, or five days after
  // a purchase, ask once for a review on the owner's review link. At most once
  // every 90 days per person; sendToPerson skips anyone who unsubscribed.
  async function askForReviews(now = new Date()) {
    const at = (h) => new Date(now.getTime() - h * 3600e3).toISOString();
    const due = [
      ...(await db.all(`SELECT DISTINCT b.account_id, b.contact_id, 'booking' AS why FROM bookings b JOIN accounts a ON a.id = b.account_id
        WHERE a.review_url <> '' AND a.review_after_booking = 1 AND b.status = 'confirmed' AND b.contact_id IS NOT NULL
          AND b.ends_at <= ? AND b.ends_at > ?`, at(2), at(26))),
      ...(await db.all(`SELECT DISTINCT o.account_id, o.contact_id, 'purchase' AS why FROM orders o JOIN accounts a ON a.id = o.account_id
        WHERE a.review_url <> '' AND a.review_after_purchase = 1 AND o.status = 'paid' AND o.contact_id IS NOT NULL
          AND o.paid_at <= ? AND o.paid_at > ?`, at(5 * 24), at(6 * 24))),
    ];
    let sent = 0;
    for (const d of due) {
      const person = await db.get(`UPDATE contacts SET review_asked_at = ? WHERE id = ? AND account_id = ?
        AND (review_asked_at IS NULL OR review_asked_at < ?) RETURNING *`, now.toISOString(), d.contact_id, d.account_id, at(90 * 24));
      if (!person) continue;
      const account = await db.get('SELECT * FROM accounts WHERE id = ?', d.account_id);
      // The link opens a one-tap rating page; their words become a testimonial (after your approval),
      // and everyone is then offered the Google review button.
      const link = `${(process.env.PUBLIC_URL || publicBase()).replace(/\/$/, '')}/rv/${reviews.reviewToken(person.id)}`;
      const r = await messaging.sendToPerson({ account, person, subject: 'How did we do?',
        preheader: 'One tap. It helps a small business a lot.',
        body: `Hi {{first_name|there}},\n\nThank you for ${d.why === 'booking' ? 'your time today' : 'your order'}. How did we do? It takes ten seconds.\n\n[Rate us](${link})\n\nThank you!\n${account.from_name || account.name}` });
      if (r.status === 'sent' || r.status === 'logged') sent++;
    }
    return { reviews_asked: sent };
  }

  // Background jobs (workflow runner). Called by server.js every minute and by
  // the scheduled Netlify function.
  app.runJobs = async (now = new Date()) => {
    await init();
    trust.markJobs();
    const bill = require('./billing').planOf({ plan_status: 'trialing', created_at: now });
    return { ...(await assistant.runQueue(now)), ...(await trust.watchAll(now)), ...(await trust.trialReminders(now, { enabled: bill.enabled, trialDays: bill.trialDays, price: formatMoney(bill.priceCents, bill.currency) })), ...(await bookings.expireHolds(now)), ...(await workflows.processDue({ now })), ...(await digest.sendDue(now)), ...(await bookings.sendReminders(now)), ...(await webinars.sendDue(now)), ...(await checkout.recoverCheckouts(now)), ...(await askForReviews(now)), ...(await sendScheduled(now)), ...(await invoices.remindOverdue(now)), ...(await onboarding.sendDue(now)), ...(await reports.sendDue(now)), ...(await integrations.processDue(now)), ...(await courses.sendUnlocks(now)), ...(await community.runJobs(now)), ...(await calsync.syncDue(now)), ...(await affiliates.processDue(now)) };
  };
  app.getDb = () => db; // for tests (seeding history)
  app.messaging = messaging; // for tests (signing tracking links)

  app.close = async () => { if (ready) { await ready; await db.close(); } };
  return app;
}

module.exports = { createApp };
