/**
 * netlify/functions/road.mjs   (the page calls it as /api)
 * -----------------------------------------------------------------------
 * The road, kept in the DATABASE. There can be several DAYS (dance days, "events"); the road runs through all of
 * them, each with the same steps and its date at the end. A person can be on several days:
 *   road_people : one row per person: who, name, role, active, and what carries over from day to day (games, food,
 *                 songs, note)
 *   road_part   : one row per person per day: done (the step they are on that day), days (free days), call (the video
 *                 call they booked), agreed, contract (the link to the contract they signed)
 *   road_settings 'events': the days [{ id, title, date, start, end, location, details }]
 *
 * For everyone:
 *   GET                              -> { people: [entries], events, steps, callTimes, taken }   what a guest sees
 *        entry = one person on one day: { name, role, event, done, days, agreed } (only people who have started)
 *   POST { action: "view", name }    -> the same, as this person sees it (see HIDDEN)
 *   POST { action: "check", name }   -> { entries }   this person on each of their days, with everything they gave
 *   POST { action: "join", name, role }                 -> { entries }
 *   POST { action: "days", name, event, days, note }    -> { entries }  their free days, for that day
 *   POST { action: "answer", name, form, answer, event } -> { entries } call (for that day), games, food, songs (all days)
 *   POST { action: "agree", name, event }               -> { entries }
 *   POST { action: "contract", name, event, url }       -> { entries }
 * What a person does moves them along their own steps by itself. A username that is not on the list is refused.
 *
 * For the organiser (the admin board /admin/). key = ADMIN_KEY (Netlify setting; "password" until it is set):
 *   POST { action: "admin-list", key }  -> { people: [{ ...person, parts: [{ event, done, days, call, agreed, contract }] }], events, steps, callTimes }
 *   POST { action: "admin-save", key, name, ...person fields (role, active, games, food, songs, note),
 *          event, ...day fields (on: true/false = on that day or not, done or by, days, call, agreed, contract) }
 *   POST { action: "admin-day-save", key, day: { id?, title, date, start, end, location, details } } / "admin-day-remove" { id }
 *   POST { action: "admin-step-add" | "admin-step-remove" | "admin-step-edit" | "admin-step-move", ... }  the steps
 *   POST { action: "admin-times", key, times } / "admin-remove" { name }
 * -----------------------------------------------------------------------
 */
import crypto from 'node:crypto';
import { getDatabase } from '@netlify/database';
import { run, tables, FIRST_STEPS } from '../shared/tables.mjs';

const MAX_DAYS = 120;   // CHANGE HERE: the most free days one person can send
const ROLES = ['dancer', 'videographer'];
const SIGNED = /^https:\/\/[\w.-]+(:\d+)?\/api\/contract\?id=[a-f0-9]{32}$|^http:\/\/localhost(:\d+)?\/api\/contract\?id=[a-f0-9]{32}$/; // a link made by contract.mjs
// The steps with questions: what may be ticked (saved under pickKey) and which boxes may be written in.
// call belongs to one day; games, food and songs carry over to every day.
const FORMS = {
  call: { pickKey: 'times', fields: ['other'], one: true },
  games: { pickKey: 'games', fields: ['other'] },
  food: { pickKey: 'places', fields: ['order', 'soda'] },
  songs: { fields: ['song1', 'song2', 'song3'] },
};
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/; // a call time: "2026-11-25T18:00"

// CHANGE HERE: people kept out of sight (usernames in small letters). Guests never see anything of them, nor do the
// usernames in "from". Everybody else who typed their username sees them as usual; the hidden person sees themself.
const HIDDEN = { people: ['bisaje_navarrete'], from: ['navarrete_aiide'] };

// The organiser key: the Netlify setting ADMIN_KEY, or "password" until that is set. CHANGE IT: set ADMIN_KEY in Netlify.
const ADMIN_KEY = process.env.ADMIN_KEY || 'password';
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

const db = getDatabase();
const ensureTables = tables(db);
const norm = (s) => (typeof s === 'string' ? s.trim().replace(/^@/, '').toLowerCase() : '');
const parse = (t, empty) => { try { return JSON.parse(t) ?? empty; } catch { return empty; } };
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const setting = async (name, empty) => parse((await run(db.sql`SELECT value FROM road_settings WHERE name = ${name}`))[0]?.value, empty);
const keep = (name, value) => run(db.sql`INSERT INTO road_settings (name, value) VALUES (${name}, ${JSON.stringify(value)}) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`);

/** Only real days "2026-12-10", each once, sorted. null = this is not a list of days. */
function cleanDays(days) {
  if (!Array.isArray(days) || days.length > MAX_DAYS) return null;
  const out = new Set();
  for (const d of days) {
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(new Date(d + 'T12:00:00Z'))) return null;
    out.add(d);
  }
  return [...out].sort();
}
/** An answer to a step's questions, cleaned. */
function cleanAnswer(form, a) {
  a = a && typeof a === 'object' ? a : {};
  const out = form.pickKey ? { [form.pickKey]: (Array.isArray(a[form.pickKey]) ? a[form.pickKey] : []).map((x) => text(x, 40)).filter(Boolean).slice(0, form.one ? 1 : 12) } : {};
  for (const f of form.fields) out[f] = text(a[f], 200);
  return out;
}

// ---------------- the steps and the days ----------------
async function steps() {
  const v = await setting('steps', null);
  const list = Array.isArray(v) && v.length ? v : FIRST_STEPS.map((s) => ({ ...s }));
  for (const s of list) if (!s.id) s.id = s.kind === 'custom' ? 'c' + crypto.randomBytes(4).toString('hex') : s.kind;
  return list;
}
/** The days, in the order of their dates (days without a date last). */
async function events() {
  const list = await setting('events', []);
  return (Array.isArray(list) ? list : []).slice().sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
}
/** The day a new person goes on: the first one still to come, else the last one. */
async function upcoming() {
  const list = await events(), today = new Date().toISOString().slice(0, 10);
  return list.find((e) => !e.date || e.date >= today) || list[list.length - 1] || null;
}
const callTimes = () => setting('call_times', []);

// ---------------- people ----------------
const find = async (name) => (await run(db.sql`SELECT * FROM road_people WHERE who = ${norm(name)}`))[0] || null;
const partsOf = (who) => run(db.sql`SELECT * FROM road_part WHERE who = ${who}`);
const part = async (who, event) => (await run(db.sql`SELECT * FROM road_part WHERE who = ${who} AND event = ${event}`))[0] || null;

/** Has this person done a step of theirs on this day (by what they saved)? */
function doneByData(kind, person, p) {
  const has = (v) => { v = parse(v, null); return v && Object.values(v).some((x) => (Array.isArray(x) ? x.length : x)); };
  if (kind === 'days') return parse(p.days, []).length > 0;
  if (kind === 'call') return !!has(p.call);
  if (['games', 'food', 'songs'].includes(kind)) return !!has(person[kind]);
  if (kind === 'agree') return !!p.agreed;
  if (kind === 'contract') return !!p.contract;
  return false; // our steps: moved on the admin board
}
/** After a person saved something: on each of their days, move them on as far as they have got by themself. */
async function moveOn(who) {
  const person = await find(who), list = await steps();
  for (const p of await partsOf(who)) {
    let d = p.done;
    for (let i = d + 1; i <= list.length; i++) { if (d === i - 1 && doneByData(list[i - 1].kind, person, p)) d = i; else break; }
    if (d !== p.done) await run(db.sql`UPDATE road_part SET done = ${d} WHERE who = ${who} AND event = ${p.event}`);
  }
}

/** One person on one day, as the page gets it. full = with everything they gave (themself, or the organiser). */
function entry(person, p, full) {
  const e = { name: person.name, role: person.role || 'dancer', event: p.event, done: p.done, days: parse(p.days, []), agreed: !!p.agreed };
  if (full) Object.assign(e, { call: parse(p.call, null), contract: p.contract || null, games: parse(person.games, null), food: parse(person.food, null), songs: parse(person.songs, null), note: person.note || '' });
  return e;
}
/** This person on each of their days, with everything. */
async function entriesOf(who) {
  const person = await find(who);
  return { entries: (await partsOf(who)).map((p) => entry(person, p, true)) };
}

/** The road as this viewer sees it (viewer = their row, or null for a guest). */
async function roadFor(viewer) {
  const seesHidden = !!viewer && !HIDDEN.from.includes(viewer.who);
  const rows = await run(db.sql`
    SELECT p.*, r.event, r.done AS part_done, r.days AS part_days, r.agreed AS part_agreed
    FROM road_part r JOIN road_people p ON p.who = r.who
    WHERE p.active AND (r.done > 0 OR r.days <> '[]') ORDER BY p.created_at, p.who`);
  const people = rows
    .filter((r) => seesHidden || !HIDDEN.people.includes(r.who) || r.who === viewer?.who)
    .map((r) => entry(r, { event: r.event, done: r.part_done, days: r.part_days, agreed: r.part_agreed }, false));
  const booked = await run(db.sql`SELECT r.call FROM road_part r JOIN road_people p ON p.who = r.who WHERE p.active AND r.call IS NOT NULL`);
  const taken = booked.flatMap((r) => parse(r.call, {}).times || []); // booked times (an inactive person's time is free)
  return { people, events: await events(), steps: await steps(), callTimes: await callTimes(), taken };
}

export default async (req) => {
  try {
    await ensureTables();
    if (req.method === 'GET') return reply(await roadFor(null));
    if (req.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
    const body = await req.json().catch(() => ({}));
    const action = body.action;

    // ======================= The organiser =======================
    if (typeof action === 'string' && action.startsWith('admin-')) {
      if (typeof body.key !== 'string' || !body.key || !same(body.key, ADMIN_KEY)) {
        console.warn('[ROAD] REFUSED: wrong organiser key.');
        await sleep(500);
        return reply({ error: 'Wrong key.' }, 403);
      }
      const list = await steps();

      if (action === 'admin-save') {
        const who = norm(body.name);
        if (!/^[\w.]{2,30}$/.test(who)) return reply({ error: 'A username is 2 to 30 letters, numbers, dots or _.' }, 400);
        const isNew = !(await find(who));
        if (isNew) await run(db.sql`INSERT INTO road_people (who, name) VALUES (${who}, ${text(body.name, 31).replace(/^@/, '')})`);
        // --- what carries over from day to day ---
        if (body.role !== undefined) await run(db.sql`UPDATE road_people SET role = ${ROLES.includes(body.role) ? body.role : 'dancer'} WHERE who = ${who}`);
        if (body.note !== undefined) await run(db.sql`UPDATE road_people SET note = ${text(body.note, 500)} WHERE who = ${who}`);
        for (const f of ['games', 'food', 'songs']) {
          if (body[f] === undefined) continue;
          const v = body[f] === null ? null : JSON.stringify(cleanAnswer(FORMS[f], body[f]));
          if (f === 'games') await run(db.sql`UPDATE road_people SET games = ${v} WHERE who = ${who}`);
          if (f === 'food') await run(db.sql`UPDATE road_people SET food = ${v} WHERE who = ${who}`);
          if (f === 'songs') await run(db.sql`UPDATE road_people SET songs = ${v} WHERE who = ${who}`);
        }
        if (body.active !== undefined) {
          await run(db.sql`UPDATE road_people SET active = ${!!body.active} WHERE who = ${who}`); // off: gone from the road, everything kept, their call times free
          if (body.active) { // back on: a call time someone else booked meanwhile is theirs no more
            const others = await run(db.sql`SELECT r.call FROM road_part r JOIN road_people p ON p.who = r.who WHERE r.who <> ${who} AND p.active AND r.call IS NOT NULL`);
            const taken = new Set(others.flatMap((r) => parse(r.call, {}).times || []));
            for (const p of await partsOf(who)) {
              const c = parse(p.call, null), t = c?.times?.[0];
              if (t && taken.has(t)) await run(db.sql`UPDATE road_part SET call = ${JSON.stringify({ ...c, times: [] })} WHERE who = ${who} AND event = ${p.event}`);
            }
          }
        }
        // --- one day ---
        let ev = body.event;
        if (isNew && !ev) ev = (await upcoming())?.id; // a new person: on the coming day
        if (ev) {
          if (!(await events()).some((e) => e.id === ev)) return reply({ error: 'No such day.' }, 400);
          if (body.on === false) await run(db.sql`DELETE FROM road_part WHERE who = ${who} AND event = ${ev}`);
          else {
            await run(db.sql`INSERT INTO road_part (who, event) VALUES (${who}, ${ev}) ON CONFLICT DO NOTHING`);
            if (body.days !== undefined) { const d = cleanDays(body.days); if (!d) return reply({ error: 'The days are not right.' }, 400); await run(db.sql`UPDATE road_part SET days = ${JSON.stringify(d)} WHERE who = ${who} AND event = ${ev}`); }
            if (body.call !== undefined) await run(db.sql`UPDATE road_part SET call = ${body.call === null ? null : JSON.stringify(cleanAnswer(FORMS.call, body.call))} WHERE who = ${who} AND event = ${ev}`);
            if (body.agreed !== undefined) await run(db.sql`UPDATE road_part SET agreed = ${!!body.agreed} WHERE who = ${who} AND event = ${ev}`);
            if (body.contract !== undefined) {
              if (body.contract !== null && !(typeof body.contract === 'string' && SIGNED.test(body.contract))) return reply({ error: 'That is not a signed contract link.' }, 400);
              await run(db.sql`UPDATE road_part SET contract = ${body.contract} WHERE who = ${who} AND event = ${ev}`);
            }
            if (body.by !== undefined || body.done !== undefined) {
              const now = (await part(who, ev)).done;
              const want = body.by !== undefined ? now + Math.sign(Number(body.by) || 0) : Number(body.done);
              const d = Number.isFinite(want) ? Math.max(0, Math.min(list.length, Math.round(want))) : now;
              await run(db.sql`UPDATE road_part SET done = ${d} WHERE who = ${who} AND event = ${ev}`);
            }
          }
        }
        if (body.done === undefined && body.by === undefined) await moveOn(who); // what they did counts
        await run(db.sql`UPDATE road_people SET updated_at = now() WHERE who = ${who}`);
        console.log(`[ROAD] organiser saved ${who}${ev ? ` (day ${ev})` : ''}.`);
      } else if (action === 'admin-day-save') {
        const d = body.day && typeof body.day === 'object' ? body.day : {};
        const hm = (t) => (/^\d{2}:\d{2}$/.test(t || '') ? t : '');
        const day = { id: /^e[\w]{1,20}$/.test(d.id || '') ? d.id : 'e' + crypto.randomBytes(4).toString('hex'), title: text(d.title, 120) || 'Dance meet',
          date: /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : '', start: hm(d.start), end: hm(d.end), location: text(d.location, 200), details: text(d.details, 1000) };
        const all = await setting('events', []), i = all.findIndex((e) => e.id === day.id);
        if (i >= 0) all[i] = day; else all.push(day);
        await keep('events', all);
        console.log(`[ROAD] organiser saved the day ${day.title} (${day.date || 'no date'}).`);
      } else if (action === 'admin-day-remove') {
        const all = await setting('events', []);
        if (all.length <= 1) return reply({ error: 'The road needs at least one day.' }, 400);
        await keep('events', all.filter((e) => e.id !== body.id));
        await run(db.sql`DELETE FROM road_part WHERE event = ${String(body.id || '')}`);
        console.log(`[ROAD] organiser removed the day ${body.id}.`);
      } else if (action === 'admin-step-add') {
        const at = Math.max(1, Math.min(list.length + 1, Math.round(Number(body.at) || list.length + 1)));
        const title = text(body.title, 60);
        if (!title) return reply({ error: 'The step needs a name.' }, 400);
        list.splice(at - 1, 0, { kind: 'custom', id: 'c' + crypto.randomBytes(4).toString('hex'), icon: text(body.icon, 8) || '⭐', title });
        await keep('steps', list);
        await run(db.sql`UPDATE road_part SET done = done + 1 WHERE done >= ${at}`);
      } else if (action === 'admin-step-remove') {
        const at = Math.round(Number(body.at));
        if (!(at >= 1 && at <= list.length)) return reply({ error: 'No such step.' }, 400);
        if (list.length <= 1) return reply({ error: 'The road needs at least one step.' }, 400);
        list.splice(at - 1, 1);
        await keep('steps', list);
        await run(db.sql`UPDATE road_part SET done = done - 1 WHERE done >= ${at}`);
      } else if (action === 'admin-step-move') {
        const at = Math.round(Number(body.at)), to = Math.round(Number(body.to));
        if (!(at >= 1 && at <= list.length && to >= 1 && to <= list.length)) return reply({ error: 'No such step.' }, 400);
        const old = list.slice(), [moved] = list.splice(at - 1, 1);
        list.splice(to - 1, 0, moved);
        await keep('steps', list);
        for (const r of await run(db.sql`SELECT who, event, done FROM road_part WHERE done > 0`)) { // everybody stays on the step they are on
          const id = old[Math.min(r.done, old.length) - 1].id, d = list.findIndex((x) => x.id === id) + 1;
          if (d !== r.done) await run(db.sql`UPDATE road_part SET done = ${d} WHERE who = ${r.who} AND event = ${r.event}`);
        }
      } else if (action === 'admin-step-edit') {
        const at = Math.round(Number(body.at));
        if (!(at >= 1 && at <= list.length)) return reply({ error: 'No such step.' }, 400);
        if (body.title !== undefined) list[at - 1].title = text(body.title, 60) || list[at - 1].title;
        if (body.icon !== undefined) list[at - 1].icon = text(body.icon, 8) || list[at - 1].icon;
        await keep('steps', list);
      } else if (action === 'admin-times') {
        const times = [...new Set((Array.isArray(body.times) ? body.times : []).filter((t) => typeof t === 'string' && TIME.test(t)))].sort().slice(0, 60);
        await keep('call_times', times);
      } else if (action === 'admin-remove') {
        await run(db.sql`DELETE FROM road_part WHERE who = ${norm(body.name)}`);
        await run(db.sql`DELETE FROM road_people WHERE who = ${norm(body.name)}`);
        console.log(`[ROAD] organiser removed ${norm(body.name)}.`);
      } else if (action !== 'admin-list') {
        return reply({ error: 'Unknown action.' }, 400);
      }
      const people = await run(db.sql`SELECT * FROM road_people ORDER BY created_at, who`);
      const parts = await run(db.sql`SELECT * FROM road_part`);
      return reply({
        people: people.map((p) => ({
          name: p.name, role: p.role || 'dancer', active: p.active !== false, note: p.note || '',
          games: parse(p.games, null), food: parse(p.food, null), songs: parse(p.songs, null),
          parts: parts.filter((r) => r.who === p.who).map((r) => ({ event: r.event, done: r.done, days: parse(r.days, []), call: parse(r.call, null), agreed: !!r.agreed, contract: r.contract || null })),
        })),
        events: await events(), steps: await steps(), callTimes: await callTimes(),
      });
    }

    // ======================= A person: the username is the code =======================
    const found = await find(body.name), row = found && found.active !== false ? found : null; // switched off = not on the list for now
    if (!row) {
      console.warn('[ROAD] REFUSED: username not on the list:', norm(body.name).slice(0, 40));
      await sleep(400);
      return reply({ error: 'That username is not on the list.' }, 403);
    }
    const who = row.who;
    if (action === 'check') return reply(await entriesOf(who));
    if (action === 'view') return reply(await roadFor(row));
    if (action === 'join') {
      await run(db.sql`UPDATE road_people SET role = ${ROLES.includes(body.role) ? body.role : 'dancer'}, updated_at = now() WHERE who = ${who}`);
      return reply(await entriesOf(who));
    }
    // a day of theirs, for what belongs to one day
    const dayPart = async () => (typeof body.event === 'string' ? part(who, body.event) : null);

    if (action === 'days') {
      const p = await dayPart();
      if (!p) return reply({ error: 'You are not on that day.' }, 400);
      const days = cleanDays(body.days);
      if (!days) return reply({ error: 'The days are not right.' }, 400);
      await run(db.sql`UPDATE road_part SET days = ${JSON.stringify(days)} WHERE who = ${who} AND event = ${p.event}`);
      if (body.note !== undefined) await run(db.sql`UPDATE road_people SET note = ${text(body.note, 500)} WHERE who = ${who}`);
      await moveOn(who);
      return reply(await entriesOf(who));
    }
    if (action === 'answer') {
      const form = FORMS[body.form];
      if (!form) return reply({ error: 'Unknown question.' }, 400);
      const answer = cleanAnswer(form, body.answer), json = JSON.stringify(answer);
      if (body.form === 'call') {
        const p = await dayPart();
        if (!p) return reply({ error: 'You are not on that day.' }, 400);
        if (answer.times.length) { // only one of the organiser's times, and not one someone else booked
          if (!(await callTimes()).includes(answer.times[0])) return reply({ error: 'That time is not offered.' }, 400);
          const others = await run(db.sql`SELECT r.call FROM road_part r JOIN road_people pp ON pp.who = r.who WHERE NOT (r.who = ${who} AND r.event = ${p.event}) AND pp.active AND r.call IS NOT NULL`);
          if (others.some((r) => (parse(r.call, {}).times || []).includes(answer.times[0]))) return reply({ error: 'Someone just booked that time. Pick another.' }, 409);
        }
        await run(db.sql`UPDATE road_part SET call = ${json} WHERE who = ${who} AND event = ${p.event}`);
      } else if (body.form === 'games') await run(db.sql`UPDATE road_people SET games = ${json}, updated_at = now() WHERE who = ${who}`);
      else if (body.form === 'songs') await run(db.sql`UPDATE road_people SET songs = ${json}, updated_at = now() WHERE who = ${who}`);
      else await run(db.sql`UPDATE road_people SET food = ${json}, updated_at = now() WHERE who = ${who}`);
      await moveOn(who);
      return reply(await entriesOf(who));
    }
    if (action === 'agree') {
      const p = await dayPart();
      if (!p) return reply({ error: 'You are not on that day.' }, 400);
      const at = (await steps()).findIndex((st) => st.kind === 'agree') + 1;
      if (at && p.done < at - 1) return reply({ error: 'First the step before.' }, 400);
      await run(db.sql`UPDATE road_part SET agreed = true WHERE who = ${who} AND event = ${p.event}`);
      await moveOn(who);
      return reply(await entriesOf(who));
    }
    if (action === 'contract') {
      if (typeof body.url !== 'string' || !SIGNED.test(body.url)) return reply({ error: 'That is not a signed contract link.' }, 400);
      const p = (await dayPart()) || (await partsOf(who)).sort((a, b) => a.done - b.done).slice(-1)[0]; // no day said: the one they are furthest on
      if (!p) return reply({ error: 'You are not on any day.' }, 400);
      await run(db.sql`UPDATE road_part SET contract = ${body.url} WHERE who = ${who} AND event = ${p.event}`);
      await moveOn(who);
      return reply(await entriesOf(who));
    }
    return reply({ error: 'Unknown action.' }, 400);
  } catch (err) {
    console.error('[ROAD] error:', err);
    return reply({ error: 'The database could not be reached. Try again in a moment.' }, 500);
  }
};
