process.env.ALLOW_SIGNUPS = '1';
process.env.ALLOW_TIME_TRAVEL = '1';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { scheduleOf, phaseOf } = require('../src/webinars');
const { renderPage } = require('../src/render');

let app, server, base;
before(async () => {
  app = createApp(process.env.TEST_DATABASE_URL ? {} : { dbPath: ':memory:' });
  server = app.listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await app.close(); });
function client() {
  const jar = {};
  return async (method, path, body) => {
    const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + path, { method, redirect: 'manual', headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const type = res.headers.get('content-type') || '';
    return { status: res.status, location: res.headers.get('location'), body: type.includes('json') ? await res.json() : await res.text() };
  };
}
// The wall-clock time in New York for an instant, as the editor's date-and-time field holds it.
const nyLocal = (d) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
const at = (start, ms) => new Date(start.getTime() + ms).toISOString();
const H = 3600e3;

async function webinar(email, start) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/signup', { name: 'Wes', email, password: 'password123', workspace: 'Wes Teaches' })).status, 201);
  const { id } = (await c('POST', '/api/funnels', { name: 'Free class', template: 'webinar' })).body;
  const f = (await c('GET', `/api/funnels/${id}`)).body;
  assert.deepEqual(f.steps.map((s) => s.slug), ['class', 'registered', 'watch', 'checkout', 'confirmed']);
  const first = f.steps[0];
  const blocks = first.blocks.map((b) => (b.type === 'webinar' ? { ...b, title: 'Typing in a weekend', when: nyLocal(start), tz: 'America/New_York', minutes: 60, video: 'https://youtu.be/dQw4w9WgXcQ', replayHours: 48 } : b));
  await c('PUT', `/api/steps/${first.id}`, { blocks });
  const prod = (await c('POST', '/api/products', { name: 'Typing course', price: '99' })).body;
  const co = f.steps.find((s) => s.slug === 'checkout');
  await c('PUT', `/api/steps/${co.id}`, { blocks: co.blocks.map((b) => (b.type === 'pricing' ? { ...b, productId: prod.id } : b)) });
  const pub = await c('POST', `/api/funnels/${id}/publish`); assert.equal(pub.status, 200, JSON.stringify(pub.body));
  const form = blocks.find((b) => b.type === 'form');
  const signUp = (to, name = 'Sam') => fetch(`${base}/f/${f.slug}/class/optin`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ block: form.id, email: to, first_name: name }) });
  const outbox = async (to) => (await c('GET', '/api/outbox')).body.filter((m) => m.to_email === to);
  return { c, f, id, blocks, signUp, outbox };
}

test('the schedule: a time in the owner’s zone, the class, the replay, then closed', () => {
  const w = scheduleOf({ when: '2026-12-10T19:00', tz: 'America/New_York', minutes: 60, replayHours: 48 });
  assert.equal(w.start.toISOString(), '2026-12-11T00:00:00.000Z', '7pm in New York in December is midnight UTC');
  assert.equal(phaseOf(w, new Date('2026-12-10T23:00:00Z')), 'soon');
  assert.equal(phaseOf(w, new Date('2026-12-11T00:30:00Z')), 'on');
  assert.equal(phaseOf(w, new Date('2026-12-12T00:00:00Z')), 'replay');
  assert.equal(phaseOf(w, new Date('2026-12-13T02:00:00Z')), 'closed');
  assert.equal(scheduleOf({ when: '' }), null, 'no date yet');
});

test('sign up: a seat, the link by email, the countdown page, the room link and calendar file; reminders go once each', async () => {
  const start = new Date(Math.ceil((Date.now() + 3 * 24 * H) / 60e3) * 60e3);
  const { c, f, signUp, outbox, id, blocks } = await webinar('wes@example.com', start);
  const page = (await c('GET', `/f/${f.slug}/class`)).body;
  assert.match(page, /data-wb=/); assert.match(page, /Typing in a weekend/);

  const r = await signUp('sam@example.com');
  assert.equal(r.status, 303);
  const token = new URL(r.headers.get('location'), base).searchParams.get('s');
  assert.match(r.headers.get('location'), /\/registered\?s=/, 'on to the confirmation page, which knows their seat');
  const conf = (await outbox('sam@example.com'))[0];
  assert.match(conf.subject, /^You’re in: Typing in a weekend/);
  assert.ok(conf.body.includes(`/w/${token}`), 'their private link');
  assert.match((await c('GET', `/f/${f.slug}/registered?s=${token}`)).body, /data-wb=/, 'the confirmation shows the time and countdown');
  await signUp('sam@example.com'); // twice: still one seat
  assert.equal((await outbox('sam@example.com')).length, 1);

  const go = await c('GET', `/w/${token}`);
  assert.equal(go.status, 302); assert.match(go.location, new RegExp(`/f/${f.slug}/watch\\?s=${token}$`));
  const cal = await c('GET', `/w/${token}/calendar`);
  assert.match(cal.body, /BEGIN:VEVENT/); assert.match(cal.body, /SUMMARY:Typing in a weekend/);
  assert.equal((await c('GET', '/w/nope')).status, 404);

  // The day before, an hour before, at the start: each once.
  const run = async (when) => (await c('POST', '/api/jobs/run', { now: when })).body.webinarEmails;
  assert.equal(await run(at(start, -20 * H)), 1);
  assert.equal(await run(at(start, -20 * H)), 0, 'once');
  assert.equal(await run(at(start, -30 * 60e3)), 1);
  assert.equal(await run(at(start, 5 * 60e3)), 1);
  assert.equal(await run(at(start, 3 * H)), 1, 'the replay');
  assert.equal(await run(at(start, 45 * H)), 1, 'last call before the replay closes');
  assert.deepEqual((await outbox('sam@example.com')).map((m) => m.subject.split(':')[0]).sort(), ['In one hour', 'Starting now', 'The replay', 'The replay closes soon', 'Tomorrow', 'You’re in'].sort());

  // Moving the date before it happens moves everyone, and the reminders start again.
  const later = new Date(start.getTime() + 7 * 24 * H);
  await c('PUT', `/api/steps/${f.steps[0].id}`, { blocks: blocks.map((b) => (b.type === 'webinar' ? { ...b, when: nyLocal(later) } : b)) });
  await c('POST', `/api/funnels/${id}/publish`);
  assert.equal(await run(at(start, -10 * H)), 0, 'the jobs notice the new date before the old one comes');
  assert.equal(await run(at(later, -20 * H)), 1, 'reminded about the new date');
});

test('the watch room: open while the class is on counts as attending, and the offer waits for its minute', async () => {
  const start = new Date(Math.floor((Date.now() - 10 * 60e3) / 60e3) * 60e3); // started ten minutes ago
  const { c, f, signUp, outbox } = await webinar('wes2@example.com', start);
  const r = await signUp('ann@example.com', 'Ann');
  const token = new URL(r.headers.get('location'), base).searchParams.get('s');
  assert.match((await outbox('ann@example.com'))[0].subject, /^Watch Typing in a weekend now/, 'already on: watch now');
  const room = (await c('GET', `/f/${f.slug}/watch?s=${token}`)).body;
  assert.match(room, /data-room=/); assert.match(room, /dQw4w9WgXcQ/);
  assert.match(room, /data-at="2700"/, 'the offer shows at 45:00 of the class');
  const ann = (await c('GET', '/api/contacts?q=ann%40example.com')).body[0];
  assert.ok(ann.tags.includes('attended webinar'));
  await c('GET', `/f/${f.slug}/watch?s=${token}`);
  const timeline = (await c('GET', `/api/people/${ann.id}`)).body;
  assert.equal(JSON.stringify(timeline).match(/Watched Typing in a weekend/g)?.length, 1, 'counted once');
});

test('video sales letter: blocks wait for their moment in the video; the editor preview labels them', async () => {
  const blocks = [{ type: 'video', url: 'https://youtu.be/dQw4w9WgXcQ' }, { type: 'button', label: 'Buy', showAt: '5:00' }, { type: 'text', text: 'Always', showAt: '' }, { type: 'text', text: 'Later', showAt: '1:02:03' }, { type: 'text', text: 'Mins', showAt: '12' }];
  const live = renderPage({ title: 'VSL', blocks });
  assert.match(live, /data-at="300"/); assert.match(live, /data-at="3723"/); assert.match(live, /data-at="720"/, 'a plain number is minutes');
  assert.equal(live.match(/data-at="/g).length, 3);
  assert.match(live, /rly-at:/, 'progress is remembered');
  const prev = renderPage({ title: 'VSL', blocks, preview: true });
  assert.doesNotMatch(prev, /data-at="/); assert.match(prev, /data-atlabel="Shows at 5:00"/);

  const c = client();
  await c('POST', '/api/auth/signup', { name: 'Vi', email: 'vi@example.com', password: 'password123', workspace: 'Vi Sells' });
  const { id } = (await c('POST', '/api/funnels', { name: 'My VSL', template: 'vsl' })).body;
  const kit = (await c('GET', `/api/funnels/${id}/preflight`)).body;
  if (Array.isArray(kit?.problems)) assert.ok(kit.problems.every((p) => !/webinar/i.test(p.text)));
  const f = (await c('GET', `/api/funnels/${id}`)).body;
  assert.deepEqual(f.steps.map((s) => s.slug), ['watch', 'checkout', 'confirmed']);
  assert.ok(f.steps[0].blocks.find((b) => b.type === 'button').showAt);
});
