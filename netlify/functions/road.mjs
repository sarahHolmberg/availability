/**
 * netlify/functions/road.mjs   (the page calls it as /api)
 * -----------------------------------------------------------------------
 * The people of the road, kept in the DATABASE (table road_people).
 *
 * For everyone:
 *   GET                                  -> { people: [{ name, done, days, agreed }], callTimes, taken }
 *        only people who have started; callTimes = the times to book a video call, taken = the ones already booked.
 *        This is what a guest sees: the people in HIDDEN are left out.
 *   POST { action: "view", name }        -> the same, as this person sees it (with the hidden people, unless the
 *        person is in HIDDEN.from)
 *   POST { action: "check", name }       -> { person }    is this username on the list? (403 if not)
 *   POST { action: "days", name, days, note } -> { person }  save this person's free days (they are then on step 1 or further)
 *   POST { action: "answer", name, form: "call", "games", "food" or "songs", answer } -> { person }  save their answers to that step
 *   POST { action: "agree", name }       -> { person }    they agree (only after the video call)
 *   POST { action: "join", name, role }  -> { person }    they join (the username must be on the list); role = dancer / videographer
 *   POST { action: "contract", name, url } -> { person }  they signed the contract (url = the link contract.mjs gave)
 * What a person does moves them along their own steps by itself (see STEPS_OF below).
 * A username that is not in the table is refused: the usernames are the code.
 *
 * For the organiser (the admin board /admin/, and the secret window on the roadmap). key = ADMIN_KEY (CHANGE IN
 * NETLIFY: Site configuration -> Environment variables -> ADMIN_KEY = a secret of your own; until then it is "password"):
 *   POST { action: "admin-list", key }               -> { people: [...everyone, with answers and note] }
 *   POST { action: "admin-save", key, name, ...fields } -> add a person, or change anything: active (false = off the road,
 *        everything kept; their username does not work until switched on again), role, done or by
 *        (by = +1 / -1: one step from where they are now), days, call, games, food, songs, agreed, note, contract
 *   POST { action: "admin-step-add", key, at, title, icon } / "admin-step-remove" { at } / "admin-step-edit" { at, title, icon }
 *        / "admin-step-move" { at, to }: the steps of the road (everybody stays on the step they are on)
 *   POST { action: "admin-event", key, event: { title, date, start, end, location, details } } -> the event for calendars
 *        -> the steps of the road (people's places move with them)
 *   POST { action: "admin-remove", key, name }       -> remove the person (their username stops working)
 *   POST { action: "admin-times", key, times }       -> save the times to book a video call ["2026-11-25T18:00", ...]
 * -----------------------------------------------------------------------
 */
import crypto from 'node:crypto';
import { getDatabase } from '@netlify/database';
import { run, tables, FIRST_STEPS } from '../shared/tables.mjs';

const MAX_DAYS = 120;   // CHANGE HERE: the most days one person can send
const MAX_STEP = 50;    // "done" can never be more than this
// CHANGE HERE if the steps in config.js move: the numbers of the steps the dancer does themself.
const ROLES = ['dancer', 'videographer'];
const SIGNED = /^https:\/\/[\w.-]+(:\d+)?\/api\/contract\?id=[a-f0-9]{32}$|^http:\/\/localhost(:\d+)?\/api\/contract\?id=[a-f0-9]{32}$/; // a link made by contract.mjs
// The steps with questions: what may be ticked (saved under pickKey) and which boxes may be written in
const FORMS = {
  call: { pickKey: 'times', fields: ['other'], one: true },
  games: { pickKey: 'games', fields: ['other'] },
  food: { pickKey: 'places', fields: ['order', 'soda'] },
  songs: { fields: ['song1', 'song2', 'song3'] }, // three songs they like to dance to: a name or a link
};
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/; // a call time: "2026-11-25T18:00"

// CHANGE HERE: people kept out of sight (usernames in small letters). Guests (no username typed yet) never see
// anything of them: not on the road, not on the calendar, not on the agree step. Nor do the usernames in "from".
// Everybody else who typed their username sees them as usual; the hidden person always sees themself.
const HIDDEN = { people: ['bisaje_navarrete'], from: ['navarrete_aiide'] };

/** The road as this viewer sees it (viewer = their row, or null for a guest). */
async function roadFor(viewer) {
  const seesHidden = !!viewer && !HIDDEN.from.includes(viewer.who);
  const rows = (await run(db.sql`SELECT * FROM road_people WHERE active AND (done > 0 OR days <> '[]') ORDER BY created_at, who`)) // switched-off people are not on the road
    .filter((r) => seesHidden || !HIDDEN.people.includes(r.who) || r.who === viewer?.who);
  const all = await run(db.sql`SELECT call FROM road_people WHERE active AND call IS NOT NULL`); // an inactive person's time is free
  const taken = all.flatMap((r) => parse(r.call, {}).times || []); // booked times, without names
  return { people: rows.map((r) => shape(r, false)), callTimes: await callTimes(), taken, steps: await steps(), event: await eventNow() };
}

/** The steps, as kept in the database (or the first ones). */
async function steps() {
  const v = parse((await run(db.sql`SELECT value FROM road_settings WHERE name = 'steps'`))[0]?.value, null);
  const list = Array.isArray(v) && v.length ? v : FIRST_STEPS.map((s) => ({ ...s }));
  for (const s of list) if (!s.id) s.id = s.kind === 'custom' ? 'c' + crypto.randomBytes(4).toString('hex') : s.kind;
  return list;
}
const saveSteps = (list) => run(db.sql`INSERT INTO road_settings (name, value) VALUES ('steps', ${JSON.stringify(list)}) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`);
/** The event (set on the admin board): what goes in the dancers' calendars after they signed the contract. */
const eventNow = async () => parse((await run(db.sql`SELECT value FROM road_settings WHERE name = 'event'`))[0]?.value, null);
const OWN = ['days', 'call', 'games', 'food', 'songs', 'agree', 'contract']; // the steps a dancer does themself
/** Has this person done a step of theirs (by what they saved)? */
function doneByData(kind, row) {
  const has = (col) => { const v = parse(row[col], null); return v && Object.values(v).some((x) => (Array.isArray(x) ? x.length : x)); };
  if (kind === 'days') return parse(row.days, []).length > 0;
  if (['call', 'games', 'food', 'songs'].includes(kind)) return !!has(kind);
  if (kind === 'agree') return !!row.agreed;
  if (kind === 'contract') return !!row.contract;
  return false; // our steps: moved on the admin board
}
/** How far a person has got by themself: each of their steps counts once the one before it is done. */
function reached(row, list) {
  let d = row.done;
  for (let i = d + 1; i <= list.length; i++) {
    if (d === i - 1 && doneByData(list[i - 1].kind, row)) d = i; else break;
  }
  return d;
}
/** After a person saved something: move them on as far as they have got. */
async function moveOn(who) {
  const row = await find(who), d = reached(row, await steps());
  if (d !== row.done) await run(db.sql`UPDATE road_people SET done = ${d} WHERE who = ${who}`);
  return find(who);
}
const callTimes = async () => parse((await run(db.sql`SELECT value FROM road_settings WHERE name = 'call_times'`))[0]?.value, []);

// The organiser key: the Netlify setting ADMIN_KEY, or "password" until that is set. CHANGE IT: set ADMIN_KEY in Netlify.
const ADMIN_KEY = process.env.ADMIN_KEY || 'password';
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b)); // constant-time compare
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

const db = getDatabase();
const ensureTables = tables(db);

const norm = (s) => (typeof s === 'string' ? s.trim().replace(/^@/, '').toLowerCase() : ''); // capitals and a leading @ do not matter
const parse = (text, empty) => { try { return JSON.parse(text) ?? empty; } catch { return empty; } };
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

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

/** A row of the table as the page gets it. full = with the answers and the note (the person themself, or the organiser). */
function shape(row, full) {
  const p = { name: row.name, done: row.done, days: parse(row.days, []), agreed: !!row.agreed, role: row.role || 'dancer', active: row.active !== false };
  if (full) { p.contract = row.contract || null; p.songs = parse(row.songs, null); p.call = parse(row.call, null); p.games = parse(row.games, null); p.food = parse(row.food, null); p.note = row.note || ''; }
  return p;
}
const find = async (name) => (await run(db.sql`SELECT * FROM road_people WHERE who = ${norm(name)}`))[0] || null;

export default async (req) => {
  try {
    await ensureTables();

    if (req.method === 'GET') return reply(await roadFor(null)); // a guest
    if (req.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
    const body = await req.json().catch(() => ({}));
    const action = body.action;

    // ---------------- The organiser ----------------
    if (typeof action === 'string' && action.startsWith('admin-')) {
      if (typeof body.key !== 'string' || !body.key || !same(body.key, ADMIN_KEY)) {
        console.warn('[ROAD] REFUSED: wrong organiser key.');
        await sleep(500); // slows down guessing
        return reply({ error: 'Wrong key.' }, 403);
      }
      if (action === 'admin-save') {
        // Add a person, or change anything about them. Only the fields sent change.
        const who = norm(body.name);
        if (!/^[\w.]{2,30}$/.test(who)) return reply({ error: 'A username is 2 to 30 letters, numbers, dots or _.' }, 400);
        const old = await find(who);
        if (!old) await run(db.sql`INSERT INTO road_people (who, name) VALUES (${who}, ${text(body.name, 31).replace(/^@/, '')})`);
        const set = async (col, val) => {
          const v = val === null ? null : typeof val === 'string' ? val : JSON.stringify(val);
          if (col === 'role') await run(db.sql`UPDATE road_people SET role = ${v} WHERE who = ${who}`);
          if (col === 'days') await run(db.sql`UPDATE road_people SET days = ${v} WHERE who = ${who}`);
          if (col === 'call') await run(db.sql`UPDATE road_people SET call = ${v} WHERE who = ${who}`);
          if (col === 'games') await run(db.sql`UPDATE road_people SET games = ${v} WHERE who = ${who}`);
          if (col === 'food') await run(db.sql`UPDATE road_people SET food = ${v} WHERE who = ${who}`);
          if (col === 'songs') await run(db.sql`UPDATE road_people SET songs = ${v} WHERE who = ${who}`);
          if (col === 'note') await run(db.sql`UPDATE road_people SET note = ${v || ''} WHERE who = ${who}`);
          if (col === 'contract') await run(db.sql`UPDATE road_people SET contract = ${v} WHERE who = ${who}`);
        };
        if (body.role !== undefined) await set('role', ROLES.includes(body.role) ? body.role : 'dancer');
        if (body.days !== undefined) { const d = cleanDays(body.days); if (!d) return reply({ error: 'The days are not right.' }, 400); await set('days', d); }
        for (const f of ['call', 'games', 'food', 'songs']) {
          if (body[f] === undefined) continue;
          if (body[f] === null) { await set(f, null); continue; }
          const form = FORMS[f], a = typeof body[f] === 'object' ? body[f] : {};
          const ans = form.pickKey ? { [form.pickKey]: (Array.isArray(a[form.pickKey]) ? a[form.pickKey] : []).map((x) => text(x, 40)).filter(Boolean).slice(0, 12) } : {};
          for (const k of form.fields) ans[k] = text(a[k], 200);
          await set(f, ans);
        }
        if (body.note !== undefined) await set('note', text(body.note, 500));
        if (body.contract !== undefined) {
          if (body.contract !== null && !(typeof body.contract === 'string' && SIGNED.test(body.contract))) return reply({ error: 'That is not a signed contract link.' }, 400);
          await set('contract', body.contract);
        }
        if (body.agreed !== undefined) await run(db.sql`UPDATE road_people SET agreed = ${!!body.agreed} WHERE who = ${who}`);
        if (body.active !== undefined) {
          await run(db.sql`UPDATE road_people SET active = ${!!body.active} WHERE who = ${who}`); // off: gone from the road, everything kept, their call time free
          if (body.active) { // back on: if someone booked their call time meanwhile, they book a new one
            const me = await find(who), mine = parse(me.call, {})?.times?.[0];
            const others = mine ? await run(db.sql`SELECT call FROM road_people WHERE who <> ${who} AND active AND call IS NOT NULL`) : [];
            if (mine && others.some((r) => (parse(r.call, {}).times || []).includes(mine))) {
              await run(db.sql`UPDATE road_people SET call = ${JSON.stringify({ ...parse(me.call, {}), times: [] })} WHERE who = ${who}`);
              console.log(`[ROAD] ${who}'s call time was taken while they were off: they book a new one.`);
            }
          }
        }
        // the step: a number (done), or one on / one back (by) from where they are now
        const now = (await find(who)).done, list = await steps();
        if (body.by !== undefined || body.done !== undefined) {
          const want = body.by !== undefined ? now + Math.sign(Number(body.by) || 0) : Number(body.done);
          const d = Number.isFinite(want) ? Math.max(0, Math.min(list.length, Math.round(want))) : now;
          await run(db.sql`UPDATE road_people SET done = ${d} WHERE who = ${who}`);
        } else {
          await moveOn(who); // what they did counts
        }
        await run(db.sql`UPDATE road_people SET updated_at = now() WHERE who = ${who}`);
        console.log(`[ROAD] organiser saved ${who}.`);
      } else if (action === 'admin-step-add') {
        // a new step (ours: you move people past it); at = its place, 1 = first; people from there on move one on
        const list = await steps(), at = Math.max(1, Math.min(list.length + 1, Math.round(Number(body.at) || list.length + 1)));
        const title = text(body.title, 60);
        if (!title) return reply({ error: 'The step needs a name.' }, 400);
        list.splice(at - 1, 0, { kind: 'custom', id: 'c' + crypto.randomBytes(4).toString('hex'), icon: text(body.icon, 8) || '⭐', title });
        await saveSteps(list);
        await run(db.sql`UPDATE road_people SET done = done + 1 WHERE done >= ${at}`);
        console.log(`[ROAD] organiser added the step "${title}" at ${at}.`);
      } else if (action === 'admin-step-remove') {
        // take a step away; people on it or past it move one back
        const list = await steps(), at = Math.round(Number(body.at));
        if (!(at >= 1 && at <= list.length)) return reply({ error: 'No such step.' }, 400);
        if (list.length <= 1) return reply({ error: 'The road needs at least one step.' }, 400);
        const [gone] = list.splice(at - 1, 1);
        await saveSteps(list);
        await run(db.sql`UPDATE road_people SET done = done - 1 WHERE done >= ${at}`);
        console.log(`[ROAD] organiser removed the step "${gone.title}".`);
      } else if (action === 'admin-step-move') {
        // a step to another place; everybody stays on the step they are on
        const old = await steps(), at = Math.round(Number(body.at)), to = Math.round(Number(body.to));
        if (!(at >= 1 && at <= old.length && to >= 1 && to <= old.length)) return reply({ error: 'No such step.' }, 400);
        const list = old.slice(), [moved] = list.splice(at - 1, 1);
        list.splice(to - 1, 0, moved);
        await saveSteps(list);
        for (const r of await run(db.sql`SELECT who, done FROM road_people WHERE done > 0`)) {
          const id = old[Math.min(r.done, old.length) - 1].id, d = list.findIndex((x) => x.id === id) + 1;
          if (d !== r.done) await run(db.sql`UPDATE road_people SET done = ${d} WHERE who = ${r.who}`);
        }
        console.log(`[ROAD] organiser moved the step "${moved.title}" from ${at} to ${to}.`);
      } else if (action === 'admin-event') {
        const e = body.event && typeof body.event === 'object' ? body.event : {};
        const date = /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : '';
        const hm = (t) => (/^\d{2}:\d{2}$/.test(t) ? t : '');
        const event = date ? { title: text(e.title, 120) || 'Dance meet', date, start: hm(e.start), end: hm(e.end), location: text(e.location, 200), details: text(e.details, 1000) } : null;
        await run(db.sql`INSERT INTO road_settings (name, value) VALUES ('event', ${JSON.stringify(event)}) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`);
        console.log('[ROAD] organiser saved the event.');
      } else if (action === 'admin-step-edit') {
        const list = await steps(), at = Math.round(Number(body.at));
        if (!(at >= 1 && at <= list.length)) return reply({ error: 'No such step.' }, 400);
        if (body.title !== undefined) list[at - 1].title = text(body.title, 60) || list[at - 1].title;
        if (body.icon !== undefined) list[at - 1].icon = text(body.icon, 8) || list[at - 1].icon;
        await saveSteps(list);
      } else if (action === 'admin-times') {
        const times = [...new Set((Array.isArray(body.times) ? body.times : []).filter((t) => typeof t === 'string' && TIME.test(t)))].sort().slice(0, 60);
        await run(db.sql`INSERT INTO road_settings (name, value) VALUES ('call_times', ${JSON.stringify(times)})
          ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`);
        console.log(`[ROAD] organiser saved ${times.length} call times.`);
      } else if (action === 'admin-remove') {
        await run(db.sql`DELETE FROM road_people WHERE who = ${norm(body.name)}`);
        console.log(`[ROAD] organiser removed ${norm(body.name)}.`);
      } else if (action !== 'admin-list') {
        return reply({ error: 'Unknown action.' }, 400);
      }
      const rows = await run(db.sql`SELECT * FROM road_people ORDER BY created_at, who`);
      return reply({ people: rows.map((r) => shape(r, true)), callTimes: await callTimes(), steps: await steps(), event: await eventNow() });
    }

    // ---------------- A person: the username is the code ----------------
    const found = await find(body.name), row = found && found.active !== false ? found : null; // switched off = not on the list for now
    if (!row) {
      console.warn('[ROAD] REFUSED: username not on the list:', norm(body.name).slice(0, 40));
      await sleep(400); // slows down guessing
      return reply({ error: 'That username is not on the list.' }, 403);
    }
    if (action === 'check') return reply({ person: shape(row, true) });
    if (action === 'view') return reply(await roadFor(row));

    if (action === 'join') {
      const role = ROLES.includes(body.role) ? body.role : 'dancer';
      await run(db.sql`UPDATE road_people SET role = ${role}, updated_at = now() WHERE who = ${row.who}`);
      console.log(`[ROAD] ${row.who} joined as ${role}.`);
      return reply({ person: shape(await find(row.who), true) });
    }

    if (action === 'contract') {
      if (typeof body.url !== 'string' || !SIGNED.test(body.url)) return reply({ error: 'That is not a signed contract link.' }, 400);
      await run(db.sql`UPDATE road_people SET contract = ${body.url}, updated_at = now() WHERE who = ${row.who}`);
      console.log(`[ROAD] ${row.who} signed the contract.`);
      return reply({ person: shape(await moveOn(row.who), true) });
    }

    if (action === 'days') {
      const days = cleanDays(body.days);
      if (!days) return reply({ error: 'The days are not right.' }, 400);
      await run(db.sql`
        UPDATE road_people SET days = ${JSON.stringify(days)}, note = ${text(body.note, 500)}, updated_at = now() WHERE who = ${row.who}`);
      console.log(`[ROAD] ${row.who} saved ${days.length} days.`);
      return reply({ person: shape(await moveOn(row.who), true) });
    }

    if (action === 'answer') {
      const form = FORMS[body.form];
      if (!form) return reply({ error: 'Unknown question.' }, 400);
      const a = body.answer && typeof body.answer === 'object' ? body.answer : {};
      const answer = form.pickKey ? { [form.pickKey]: (Array.isArray(a[form.pickKey]) ? a[form.pickKey] : []).map((x) => text(x, 40)).filter(Boolean).slice(0, form.one ? 1 : 12) } : {};
      for (const f of form.fields) answer[f] = text(a[f], 200);
      if (body.form === 'call' && answer.times?.length) {
        // only one of the organiser's times, and not one someone else booked
        if (!(await callTimes()).includes(answer.times[0])) return reply({ error: 'That time is not offered.' }, 400);
        const others = await run(db.sql`SELECT call FROM road_people WHERE who <> ${row.who} AND active AND call IS NOT NULL`);
        if (others.some((r) => (parse(r.call, {}).times || []).includes(answer.times[0]))) return reply({ error: 'Someone just booked that time. Pick another.' }, 409);
      }
      const json = JSON.stringify(answer);
      if (body.form === 'call') await run(db.sql`UPDATE road_people SET call = ${json}, updated_at = now() WHERE who = ${row.who}`);
      else if (body.form === 'games') await run(db.sql`UPDATE road_people SET games = ${json}, updated_at = now() WHERE who = ${row.who}`);
      else if (body.form === 'songs') await run(db.sql`UPDATE road_people SET songs = ${json}, updated_at = now() WHERE who = ${row.who}`);
      else await run(db.sql`UPDATE road_people SET food = ${json}, updated_at = now() WHERE who = ${row.who}`);
      console.log(`[ROAD] ${row.who} saved their ${body.form} answers.`);
      return reply({ person: shape(await moveOn(row.who), true) });
    }

    if (action === 'agree') {
      const at = (await steps()).findIndex((st) => st.kind === 'agree') + 1;
      if (at && row.done < at - 1) return reply({ error: 'First the step before.' }, 400);
      await run(db.sql`UPDATE road_people SET agreed = true, updated_at = now() WHERE who = ${row.who}`);
      console.log(`[ROAD] ${row.who} agreed.`);
      return reply({ person: shape(await moveOn(row.who), true) });
    }
    return reply({ error: 'Unknown action.' }, 400);
  } catch (err) {
    console.error('[ROAD] error:', err);
    return reply({ error: 'The database could not be reached. Try again in a moment.' }, 500);
  }
};
