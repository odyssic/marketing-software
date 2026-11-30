'use strict';
// Webinars: a class at a set time, with sign-up, reminders, a watch room and a replay.
//
// - The schedule lives in a "webinar" block (usually on the sign-up page): title, date and time with
//   its time zone, length, the video (a YouTube or Vimeo recording, or a live stream) and how long the
//   replay stays up. Anywhere it sits, it shows the time in the visitor's own zone and a countdown.
// - The "room" block is the watch room: before the start a countdown, then the video (a recording
//   starts where the class is up to, so everyone watches together), then the replay until it closes.
//   Any block can be held back until a minute of the class ("Show from"), e.g. the offer at 45:00.
// - Signing up on any page of the flow saves a seat with a private link (/w/<token>). Emails: the link
//   straight away, a day before, an hour before, "starting now", the replay, and a last call before it
//   closes. Opening the room adds the tag "attended webinar" so follow-ups can treat them differently.
// - Moving the date before it happens moves everyone with it; after a class has happened, a new date
//   is a new class and only new sign-ups are reminded about it.
const crypto = require('crypto');
const { zonedToUtc } = require('./bookings');

const MIN = 60e3, HOUR = 60 * MIN;
const validTz = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return Boolean(tz); } catch { return false; } };
const whenText = (d, tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d);

// The class as configured in a webinar block (null when no date is set yet).
function scheduleOf(block, fallbackTz = 'America/New_York') {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(block?.when || ''));
  if (!m) return null;
  const tz = validTz(block.tz) ? block.tz : fallbackTz;
  const start = zonedToUtc(+m[1], +m[2], +m[3], +m[4], +m[5], tz);
  const minutes = Math.min(600, Math.max(5, Number(block.minutes) || 60));
  const replayHours = Math.min(24 * 30, Math.max(0, Number(block.replayHours ?? 48) || 0));
  const end = new Date(start.getTime() + minutes * MIN);
  return { title: String(block.title || 'Free class').trim(), start, end, minutes, tz, video: String(block.video || '').trim(), live: Boolean(block.live),
    replayHours, replayUntil: new Date(end.getTime() + replayHours * HOUR) };
}
// What the room shows at this moment.
function phaseOf(w, now = new Date()) {
  if (!w) return 'unset';
  if (now < w.start) return 'soon';
  if (now < w.end) return 'on';
  return now < w.replayUntil ? 'replay' : 'closed';
}

function createWebinars({ getDb, upsertContact, logEvent, messaging, publicBase }) {
  const db = () => getDb();
  const blocksOf = (s) => { try { return JSON.parse(s.blocks || '[]'); } catch { return []; } };

  // A flow's webinar: its schedule, and the page that is the watch room.
  async function forFunnel(funnelId) {
    const steps = await db().all('SELECT id, slug, blocks FROM funnel_steps WHERE funnel_id = ? ORDER BY position, id', funnelId);
    let block = null, room = null;
    for (const s of steps) {
      const bl = blocksOf(s);
      if (!block) block = bl.find((b) => b.type === 'webinar') || null;
      if (!room && bl.some((b) => b.type === 'room')) room = s;
    }
    if (!block) return null;
    const f = await db().get('SELECT f.id, f.slug, f.name, f.account_id, a.booking FROM funnels f JOIN accounts a ON a.id = f.account_id WHERE f.id = ?', funnelId);
    let tz = 'America/New_York'; try { tz = JSON.parse(f.booking || '{}').tz || tz; } catch { /* default */ }
    return { funnel: f, schedule: scheduleOf(block, tz), roomSlug: room?.slug || null };
  }
  const roomUrl = (wb) => `${publicBase()}/f/${wb.funnel.slug}${wb.roomSlug ? `/${wb.roomSlug}` : ''}`;
  const seatLink = (token) => `${publicBase()}/w/${token}`;

  // Signing up on a page of a flow with a webinar saves a seat and sends the link.
  async function seat({ funnelId, contact }) {
    const wb = await forFunnel(funnelId);
    if (!wb?.schedule || !contact?.email) return null;
    const w = wb.schedule;
    if (phaseOf(w) === 'closed') return null;
    const had = await db().get('SELECT token FROM webinar_seats WHERE funnel_id = ? AND contact_id = ? AND starts_at = ?', funnelId, contact.id, w.start.toISOString());
    if (had) return had.token;
    const token = crypto.randomBytes(12).toString('base64url');
    await db().run('INSERT INTO webinar_seats (account_id, funnel_id, contact_id, token, starts_at) VALUES (?, ?, ?, ?, ?)', wb.funnel.account_id, funnelId, contact.id, token, w.start.toISOString());
    const account = await db().get('SELECT * FROM accounts WHERE id = ?', wb.funnel.account_id);
    const first = contact.first_name || 'there';
    const live = phaseOf(w) !== 'soon';
    await messaging.sendTransactional({ account, to: contact.email, contactId: contact.id, subject: live ? `Watch ${w.title} now` : `You’re in: ${w.title}, ${whenText(w.start, w.tz)}`,
      text: `Hi ${first},\n\n${live ? `${w.title} is ready to watch:` : `Your seat for ${w.title} is saved.\n\nWhen: ${whenText(w.start, w.tz)} (${w.minutes} minutes)\nYour link:`}\n${seatLink(token)}\n${live ? '' : `\nAdd it to your calendar: ${seatLink(token)}/calendar\n`}\nSee you there,\n${account.from_name || account.name}`,
    }).catch((e) => console.error('webinar seat email:', e.message));
    return token;
  }

  // The emails before and after, run by the job runner. Each goes once per seat.
  const STAGES = [
    { key: 'day', from: (w) => w.start - 24 * HOUR, to: (w) => w.start - 2 * HOUR, joinedBy: (w) => w.start - 26 * HOUR,
      subject: (w) => `Tomorrow: ${w.title}`, body: (w, link) => `A reminder that ${w.title} is tomorrow, ${whenText(w.start, w.tz)}.\n\nYour link:\n${link}` },
    { key: 'hour', from: (w) => w.start - HOUR, to: (w) => w.start - 10 * MIN, joinedBy: (w) => w.start - 70 * MIN,
      subject: (w) => `In one hour: ${w.title}`, body: (w, link) => `${w.title} starts in an hour. Grab a drink and a notepad.\n\nYour link:\n${link}` },
    { key: 'now', from: (w) => w.start, to: (w) => w.start.getTime() + 15 * MIN, joinedBy: (w) => w.start,
      subject: (w) => `Starting now: ${w.title}`, body: (w, link) => `We’re starting now. Come on in:\n${link}` },
    { key: 'replay', when: (w) => w.replayHours > 0, from: (w) => w.end, to: (w) => w.replayUntil - HOUR, joinedBy: (w) => w.end,
      subject: (w) => `The replay: ${w.title}`, body: (w, link) => `Missed some of it, or want to watch again? The replay is up until ${whenText(w.replayUntil, w.tz)}:\n${link}` },
    { key: 'last', when: (w) => w.replayHours >= 24, from: (w) => w.replayUntil - 6 * HOUR, to: (w) => w.replayUntil - 30 * MIN, joinedBy: (w) => w.replayUntil - 12 * HOUR,
      subject: (w) => `The replay closes soon: ${w.title}`, body: (w, link) => `The replay of ${w.title} comes down at ${whenText(w.replayUntil, w.tz)}. Here it is one last time:\n${link}` },
  ];
  async function sendDue(now = new Date()) {
    let sent = 0;
    const funnels = await db().all("SELECT DISTINCT funnel_id FROM webinar_seats WHERE created_at > ? ", new Date(now - 45 * 24 * HOUR).toISOString());
    for (const { funnel_id: fid } of funnels) {
      const wb = await forFunnel(fid);
      const w = wb?.schedule;
      if (!w) continue;
      const startIso = w.start.toISOString();
      // A new time for a class that hasn't happened yet: everyone moves with it.
      await db().run("UPDATE webinar_seats SET starts_at = ?, sent = '' WHERE funnel_id = ? AND starts_at <> ? AND starts_at > ?", startIso, fid, startIso, new Date(now - HOUR).toISOString());
      const live = STAGES.filter((s) => (!s.when || s.when(w)) && now >= s.from(w) && now < s.to(w));
      if (!live.length) continue;
      const account = await db().get('SELECT * FROM accounts WHERE id = ?', wb.funnel.account_id);
      for (const st of live) {
        const seats = await db().all(`SELECT s.id, s.token, c.id AS contact_id, c.email, c.first_name, c.unsubscribed FROM webinar_seats s JOIN contacts c ON c.id = s.contact_id
          WHERE s.funnel_id = ? AND s.starts_at = ? AND s.created_at <= ? AND position(? IN s.sent) = 0`, fid, startIso, new Date(st.joinedBy(w)).toISOString(), `,${st.key}`);
        for (const s of seats) {
          const claimed = await db().get("UPDATE webinar_seats SET sent = sent || ? WHERE id = ? AND position(? IN sent) = 0 RETURNING id", `,${st.key}`, s.id, `,${st.key}`);
          if (!claimed || !s.email || s.unsubscribed) continue;
          await messaging.sendTransactional({ account, to: s.email, contactId: s.contact_id, subject: st.subject(w),
            text: `Hi ${s.first_name || 'there'},\n\n${st.body(w, seatLink(s.token))}\n\n${account.from_name || account.name}` }).catch((e) => console.error('webinar email:', e.message));
          sent++;
        }
      }
    }
    return { webinarEmails: sent };
  }

  // What a page needs to show the class: the schedule (as plain numbers for the browser) and, in the
  // room, the person's seat. Opening the room while it's on (or the replay) counts as attending.
  async function pageData(funnel, blocks, token) {
    if (!blocks.some((b) => ['webinar', 'room', 'classtime'].includes(b.type))) return null;
    const wb = await forFunnel(funnel.id);
    const w = wb?.schedule;
    if (w && token && blocks.some((b) => b.type === 'room') && ['on', 'replay'].includes(phaseOf(w))) {
      const s = await db().get('SELECT s.id, s.attended_at, c.email FROM webinar_seats s JOIN contacts c ON c.id = s.contact_id WHERE s.token = ? AND s.funnel_id = ?', String(token).slice(0, 40), funnel.id);
      if (s && !s.attended_at) {
        await db().run('UPDATE webinar_seats SET attended_at = now() WHERE id = ?', s.id);
        const c = await upsertContact(db(), funnel.account_id, { email: s.email, tags: ['attended webinar'] });
        await logEvent(db(), funnel.account_id, { person_id: c.id, type: 'note', source: 'funnel', meta: { funnel: funnel.name, funnel_id: funnel.id, note: `Watched ${w.title}${phaseOf(w) === 'replay' ? ' (replay)' : ''}` } });
      }
    }
    return w ? { title: w.title, start: w.start.getTime(), end: w.end.getTime(), replayUntil: w.replayUntil.getTime(), minutes: w.minutes, tz: w.tz,
      video: w.video, live: w.live, room: wb.roomSlug ? `/f/${funnel.slug}/${wb.roomSlug}` : '' } : { unset: true };
  }

  function routes(app) {
    // The private link from the emails: straight into the room.
    app.get('/w/:token', async (req, res) => {
      const s = await db().get('SELECT funnel_id, token FROM webinar_seats WHERE token = ?', String(req.params.token).slice(0, 40));
      if (!s) return res.status(404).type('html').send('<!doctype html><p style="font:18px system-ui;text-align:center;margin-top:20vh">This link isn’t right. Check the email it came in.</p>');
      const wb = await forFunnel(s.funnel_id);
      res.redirect(302, `${wb ? roomUrl(wb) : publicBase()}?s=${encodeURIComponent(s.token)}`);
    });
    // Add to calendar.
    app.get('/w/:token/calendar', async (req, res) => {
      const s = await db().get('SELECT funnel_id, token FROM webinar_seats WHERE token = ?', String(req.params.token).slice(0, 40));
      const wb = s && await forFunnel(s.funnel_id);
      if (!wb?.schedule) return res.status(404).end();
      const { ics } = require('./bookings');
      res.type('text/calendar').set('Content-Disposition', 'attachment; filename="class.ics"')
        .send(ics({ uid: `w-${s.token}`, start: wb.schedule.start, end: wb.schedule.end, title: wb.schedule.title, description: `Your link: ${seatLink(s.token)}`, location: seatLink(s.token) }));
    });
  }

  return { forFunnel, seat, sendDue, pageData, routes };
}

module.exports = { createWebinars, scheduleOf, phaseOf };
