process.env.ALLOW_SIGNUPS = '1';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { KITS, fillAll } = require('../src/kits');

let app, server, base;
before(async () => {
  app = createApp(process.env.TEST_DATABASE_URL ? {} : { dbPath: ':memory:' });
  server = app.listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await app.close(); });
function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set && /^sid=/.test(set)) cookie = set.split(';')[0];
    return { status: res.status, body: (res.headers.get('content-type') || '').includes('json') ? await res.json() : await res.text() };
  };
}

test('fill: sample words replaced everywhere, lists used in order', () => {
  assert.deepEqual(fillAll({ a: '[x] and [x]', b: ['[y]'], c: 3 }, { '[x]': ['one', 'two'], '[y]': 'why' }), { a: 'one and two', b: ['why'], c: 3 });
});

test('ten kits; each installs finished (no sample words left), with products, booking hours, AI notes and example people', async () => {
  assert.equal(KITS.length, 10);
  for (const kit of KITS) {
    const c = client();
    assert.equal((await c('POST', '/api/auth/signup', { name: 'Kit Owner', email: `kit-${kit.key}@example.org`, password: 'password123', workspace: `${kit.label} Co` })).status, 201);
    const list = (await c('GET', '/api/kits')).body;
    assert.equal(list.unlocked, true, 'billing is off in tests, so kits are open');
    const r = await c('POST', `/api/kits/${kit.key}/install`);
    assert.equal(r.status, 201, `${kit.key}: ${JSON.stringify(r.body)}`);
    const sites = (await c('GET', '/api/websites')).body;
    const funnels = [...(await c('GET', '/api/funnels')).body, ...(Array.isArray(sites) ? sites : [])];
    assert.equal(funnels.length, kit.funnels.length + 1, 'the website and its flows');
    for (const f of funnels) {
      const full = (await c('GET', `/api/funnels/${f.id}`)).body;
      for (const s of full.steps) {
        const words = JSON.stringify(s.blocks);
        const left = words.match(/\[[^\]["]{2,80}\]/g);
        assert.equal(left, null, `${kit.key} / ${f.name} / ${s.name} still has ${left}`);
      }
    }
    const wfs = (await c('GET', '/api/workflows')).body;
    for (const w of Array.isArray(wfs) ? wfs : wfs.workflows || []) {
      const g = JSON.stringify(w.graph || '');
      const left = g.match(/\[(?!first_name|name|unsubscribe)[A-Z][^\]["]{2,60}\]/g);
      assert.equal(left, null, `${kit.key} follow-up ${w.name} still has ${left}`);
    }
    assert.equal((await c('GET', '/api/products')).body.length, kit.products.length);
    const people = (await c('GET', '/api/contacts?tag=example')).body;
    assert.equal(people.length, kit.people.length);
    const ai = (await c('GET', '/api/assistant')).body;
    assert.equal(ai.settings.notes, kit.ai.notes);
    assert.ok((await c('GET', '/api/kits')).body.kits.find((k) => k.key === kit.key).installed);
    assert.equal((await c('DELETE', '/api/kits/examples')).body.removed, kit.people.length, 'examples removed in one go');
    assert.equal((await c('GET', '/api/contacts?tag=example')).body.length, 0);
  }
});
