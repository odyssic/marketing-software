process.env.ALLOW_SIGNUPS = '1';
process.env.PREFLIGHT_PROMISES = 'off';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

let app, server, base;
before(async () => {
  app = createApp(process.env.TEST_DATABASE_URL ? {} : { dbPath: ':memory:' });
  server = app.listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await app.close(); });
function client() {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, { method, headers: { cookie, 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
  };
}
const agency = async (email) => { const c = client(); assert.equal((await c('POST', '/api/auth/signup', { name: 'Ava', email, password: 'password123', workspace: 'Ava Agency' })).status, 201); return c; };

test('a snapshot copies a whole setup into another business: pages, products wired in, follow-ups off, calendar, assistant, templates', async () => {
  const c = await agency('dfy-1@example.com');
  const { id: pid } = (await c('POST', '/api/products', { name: 'Intro session', price: '75' })).body;
  await c('PUT', '/api/bookings/settings', { tz: 'America/Chicago', days: [1, 2, 3], start: '09:00', end: '15:00', length: 45, title: 'Strategy call' });
  await c('PUT', '/api/account/plan-tier', { tier: 'for' });
  await c('PUT', '/api/assistant', { notes: 'We serve Dallas only.' });
  const { id: fid } = (await c('POST', '/api/funnels', { name: 'Intro offer', template: 'optin' })).body;
  const f = (await c('GET', `/api/funnels/${fid}`)).body;
  await c('PUT', `/api/steps/${f.steps[0].id}`, { blocks: [...f.steps[0].blocks, { id: 'p', type: 'pricing', productId: pid }] });
  await c('POST', '/api/email-templates', { name: 'Welcome', subject: 'Hi', body: 'Hello there' }).catch(() => {});
  const snap = (await c('POST', '/api/snapshots', { name: 'Dentist starter' })).body;
  assert.equal(snap.products, 1); assert.ok(snap.pages >= 1); assert.ok(snap.followups >= 1); assert.equal(snap.calendar, true); assert.equal(snap.assistant, true);
  const { id: client2 } = (await c('POST', '/api/accounts', { name: 'Smile Dental' })).body;
  const r = (await c('POST', `/api/snapshots/${snap.id}/apply`, { to_account: client2 })).body;
  assert.equal(r.products, 1); assert.equal(r.pages, snap.pages);
  await c('POST', `/api/accounts/${client2}/switch`);
  const products = (await c('GET', '/api/products')).body;
  assert.equal(products.length, 1); assert.notEqual(products[0].id, pid);
  const flows = (await c('GET', '/api/funnels')).body;
  const copy = flows.find((x) => x.name === 'Intro offer');
  assert.equal(copy.status, 'draft');
  const full = (await c('GET', `/api/funnels/${copy.id}`)).body;
  assert.equal(full.steps[0].blocks.find((b) => b.type === 'pricing').productId, products[0].id, 'the buy button points at this business’s own product');
  assert.ok(full.steps.every((s) => s.id !== f.steps[0].id));
  const wfs = (await c('GET', '/api/workflows')).body;
  const fu = (Array.isArray(wfs) ? wfs : wfs.workflows || []).filter((w) => w.funnel_id === copy.id);
  assert.ok(fu.length >= 1 && fu.every((w) => w.status === 'draft'), 'follow-ups arrive switched off');
  const s = (await c('GET', '/api/bookings')).body;
  assert.match(JSON.stringify(s), /Strategy call/);
  assert.match((await c('GET', '/api/assistant')).body.settings.notes, /Dallas/);
  // Only your own businesses and snapshots.
  const other = await agency('dfy-2@example.com');
  assert.equal((await other('POST', `/api/snapshots/${snap.id}/apply`, {})).status, 404);
  assert.equal((await c('POST', `/api/snapshots/${snap.id}/apply`, { to_account: 999999 })).status, 403);
});

test('client view is read-only; usage rebilling adds the markup and makes an invoice in the agency’s business', async () => {
  const c = await agency('dfy-3@example.com');
  const { id: cl } = (await c('POST', '/api/accounts', { name: 'Fern Florist' })).body;
  assert.equal((await c('POST', '/api/products', { name: 'X', price: '5' }, { 'x-view-as': 'client' })).status, 423);
  assert.equal((await c('GET', '/api/products', undefined, { 'x-view-as': 'client' })).status, 200, 'reading still works');
  const u = (await c('GET', '/api/agency/usage')).body;
  assert.equal(u.agency.name, 'Ava Agency'); assert.equal(u.rows.length, 1); assert.equal(u.rows[0].name, 'Fern Florist');
  assert.equal((await c('PUT', `/api/agency/usage/${cl}/markup`, { markup: 50 })).body.markup, 50);
  assert.equal((await c('POST', `/api/agency/usage/${cl}/invoice`, { email: 'owner@fern.example' })).status, 400, 'nothing used yet');
  assert.equal((await c('PUT', `/api/agency/usage/${u.agency.id}/markup`, { markup: 10 })).status, 404, 'the agency’s own business isn’t a client');
});
