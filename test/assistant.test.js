process.env.ALLOW_SIGNUPS = '1';
process.env.PREFLIGHT_PROMISES = 'off';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { costCents, pageText } = require('../src/assistant');

// A stand-in for the AI: decides from keywords, so tests never call the real API.
const seen = [];
const brain = async ({ rules, convo, slots }) => {
  seen.push({ rules, convo });
  const last = convo.split('\n').filter((l) => l.startsWith('Lead ['))[0 + 0] && convo.split('\n').filter((l) => l.startsWith('Lead [')).at(-1);
  const said = (last || '').toLowerCase();
  const base = { slot: '', handoff_reason: '', temperature: 'warm', upset: false, cents: 0.6 };
  if (/refund|furious|terrible/.test(said)) return { ...base, action: 'handoff', reply: '', handoff_reason: 'wants a refund', upset: /furious|terrible/.test(said) };
  if (/first one|that works/.test(said)) return { ...base, action: 'book', reply: 'Lovely, you’re all set.', slot: 'S1' };
  if (/price|cost/.test(said)) return { ...base, action: 'reply', reply: `It’s $49. Would one of these work for a quick call: ${slots.slice(0, 2).map((s) => s.label).join(' or ')}?` };
  return { ...base, action: 'reply', reply: 'Thanks for reaching out! What can I help with?' };
};

let app, server, base;
before(async () => {
  app = createApp(process.env.TEST_DATABASE_URL ? { assistantBrain: brain } : { dbPath: ':memory:', assistantBrain: brain });
  server = app.listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await app.close(); });
function client() {
  let cookie = '';
  return async (method, path, body, { form } = {}) => {
    const res = await fetch(base + path, { method, redirect: 'manual', headers: { cookie, 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' }, body: form ? new URLSearchParams(form) : body && JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
  };
}
const wait = async (fn, ms = 3000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };

async function shop(email) {
  const c = client();
  assert.equal((await c('POST', '/api/auth/signup', { name: 'Ann', email, password: 'password123', workspace: 'Fern & Co' })).status, 201);
  await c('POST', '/api/products', { name: 'Starter kit', price: '49', description: 'Everything to begin pottery at home.' });
  await c('PUT', '/api/bookings/settings', { tz: 'America/New_York', days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '17:00', length: 30, notice_hours: 1, horizon_days: 14 });
  const { id } = (await c('POST', '/api/funnels', { name: 'Contact', template: 'blank' })).body;
  const f = (await c('GET', `/api/funnels/${id}`)).body;
  await c('PUT', `/api/steps/${f.steps[0].id}`, { blocks: [{ id: 'h', type: 'heading', text: 'Pottery classes for beginners' }, { id: 'q', type: 'faq', items: 'Do you sell gift cards? | Yes, any amount.' }, { id: 'f', type: 'form', purpose: 'Inquiry', collectMessage: true, collectName: true }] });
  assert.equal((await c('POST', `/api/funnels/${id}/publish`)).status, 200);
  return { c, f, ask: (from, message) => fetch(`${base}/f/${f.slug}/${f.steps[0].slug}/optin`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ block: 'f', email: from, first_name: 'Sam', message }) }) };
}

test('what a reply costs (Opus 5.5 prices) and what a page says', () => {
  assert.equal(Math.round(costCents({ input_tokens: 10000, output_tokens: 1000 }) * 100) / 100, 6, '10k in + 1k out = 6¢');
  assert.ok(costCents({ cache_read_input_tokens: 10000 }) < costCents({ input_tokens: 10000 }));
  assert.match(pageText([{ type: 'heading', text: 'Hello *world*' }, { type: 'text', text: '[Your story]' }]), /^Hello world$/);
});

test('off by plan, then on: a form inquiry gets an answer in seconds, marked as the assistant’s, from what Rilly knows', async () => {
  const { c, ask } = await shop('as-1@example.com');
  const s = (await c('PUT', '/api/assistant', { on: true, notes: 'Classes are Tuesdays at 6pm.' })).body.settings;
  assert.equal(s.on, true); assert.deepEqual(s.channels, ['sms', 'email', 'form']);
  const k = (await c('GET', '/api/assistant')).body;
  assert.match(k.knowledge, /Starter kit: \$49/); assert.match(k.knowledge, /gift cards/); assert.match(k.knowledge, /Tuesdays at 6pm/); assert.match(k.knowledge, /BOOKINGS: Free consultation/);
  assert.equal(k.cap_cents, 1000, 'every plan includes $10 a month of AI');
  assert.equal((await c('PUT', '/api/assistant', { cap: 500 })).status, 200);
  assert.equal((await c('GET', '/api/assistant')).body.cap_cents, 1000, 'the limit can be lowered, never raised past the allowance');
  await c('PUT', '/api/assistant', { cap: null });
  await ask('lead1@example.com', 'How much does the starter kit cost?');
  const conv = await wait(async () => { const inbox = (await c('GET', '/api/inbox')).body.conversations; return inbox.find((x) => x.email === 'lead1@example.com' && x.direction === 'out') || null; });
  assert.ok(conv, 'answered'); assert.equal(conv.ai, 1);
  const thread = (await c('GET', `/api/inbox/${conv.id}`)).body.messages;
  const reply = thread.find((m) => m.ai === 1);
  assert.match(reply.body, /\$49/); assert.match(reply.body, /Fern & Co’s assistant/, 'the first message says who it is');
  assert.match(seen.at(-1).rules, /Never invent prices/); assert.match(seen.at(-1).convo, /S1 = /, 'real open times offered');
});

test('a lead who says yes to a time is booked; a refund request is handed to a person and the assistant pauses', async () => {
  const { c, ask } = await shop('as-2@example.com');
  await c('PUT', '/api/account/plan-tier', { tier: 'for' });
  await c('PUT', '/api/assistant', { on: true });
  await ask('lead2@example.com', 'What does it cost?');
  const conv = await wait(async () => (await c('GET', '/api/inbox')).body.conversations.find((x) => x.email === 'lead2@example.com' && x.direction === 'out'));
  await ask('lead2@example.com', 'The first one works for me');
  const booked = await wait(async () => (await c('GET', '/api/bookings')).body.bookings?.find((b) => b.email === 'lead2@example.com') || (await c('GET', '/api/bookings')).body.find?.((b) => b.email === 'lead2@example.com'));
  assert.ok(booked, 'booked into the calendar');
  const thread = (await c('GET', `/api/inbox/${conv.id}`)).body.messages;
  assert.match(thread.filter((m) => m.ai).at(-1).body, /You’re booked:/);
  await ask('lead3@example.com', 'I want a refund, this is terrible');
  const paused = await wait(async () => (await c('GET', '/api/inbox')).body.conversations.find((x) => x.email === 'lead3@example.com' && x.ai_paused));
  assert.ok(paused); assert.match(paused.ai_pause_reason, /refund/);
  const t = (await c('GET', '/api/tasks')).body;
  assert.ok(JSON.stringify(t).includes('wants a refund'), 'a task for the owner');
  // Paused: the next message waits for a person.
  const before = seen.length;
  await ask('lead3@example.com', 'Hello?');
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(seen.length, before, 'the assistant stays quiet once handed over');
  assert.equal((await c('PUT', `/api/inbox/${paused.id}/assistant`, { paused: false })).body.paused, false);
  const st = (await c('GET', '/api/assistant')).body;
  assert.ok(st.spent_cents > 0); assert.match(st.week, /answered \d+ lead/); assert.match(st.week, /booked 1 call/);
});

test('the monthly AI limit stops answers; a preview never sends', async () => {
  const { c, ask } = await shop('as-3@example.com');
  await c('PUT', '/api/assistant', { on: true, cap: 0.01 });
  const t = (await c('POST', '/api/assistant/try', { message: 'How much does it cost?', channel: 'sms' })).body;
  assert.match(t.reply, /\$49/);
  assert.equal((await c('POST', '/api/assistant/try', { message: 'Hi' })).status, 200, '0.6¢ of a 1¢ limit');
  assert.equal((await c('POST', '/api/assistant/try', { message: 'Hi' })).status, 402, 'previews count toward the limit');
  await ask('lead4@example.com', 'Hi there');
  await new Promise((r) => setTimeout(r, 400));
  const conv = (await c('GET', '/api/inbox')).body.conversations.find((x) => x.email === 'lead4@example.com');
  assert.equal(conv.direction, 'in', 'over the limit: it comes to you, unanswered');
  assert.equal((await c('PUT', '/api/assistant', { cap: -5 })).status, 400);
});
