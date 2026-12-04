/**
 * netlify/functions/migrate.mjs   (the admin board calls it as /api/migrate)
 * -----------------------------------------------------------------------
 * Copy everything from the OLD site into this one: the old site does not need any new code, because this site
 * asks it through what it can already do (its admin list, its contract and ticket links).
 * Every request needs this site's admin password (key) and the old site's address (from) and password (fromKey).
 *   POST { action: "people", key, from, fromKey }   -> the people, steps, call times and event: REPLACES them here
 *                                                       -> { people: [{ name, contract }], steps, callTimes, event }
 *   POST { action: "files", key, from, name, contracts } -> that person's signed contracts, own contract, tickets
 *   POST { action: "template", key, from }          -> the contract for everybody
 * The admin board runs them one after the other (each one stays short, so none of them runs out of time).
 * -----------------------------------------------------------------------
 */
import crypto from 'node:crypto';
import { getDatabase } from '@netlify/database';
import { getStore } from '@netlify/blobs';
import { run, tables } from '../shared/tables.mjs';

const ADMIN_KEY = process.env.ADMIN_KEY || 'password'; // this site's admin password ("password" until ADMIN_KEY is set)
// the one-time jobs of netlify/shared/tables.mjs: the copied data already has them done, so they must not run again here
const DONE_JOBS = ['first-people', 'add-navarrete_aiide', 'steps-2026-11', 'steps-2026-11-songs', 'steps-2026-12-contract', 'days-2026-12'];

const db = getDatabase();
const ensureTables = tables(db);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const norm = (s) => String(s || '').trim().replace(/^@/, '').toLowerCase().replace(/[^\w.]/g, '').slice(0, 30);
const json = (v) => (v === null || v === undefined ? null : JSON.stringify(v));

/** Ask the old site (short time limit, so one slow answer cannot stop everything). */
const ask = (from, path, opts = {}) => fetch(new URL(path, from), { ...opts, signal: AbortSignal.timeout(8000) });
const bytes = async (res) => new Uint8Array(await res.arrayBuffer());

export default async (req) => {
  if (req.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
  const body = await req.json().catch(() => ({}));
  if (typeof body.key !== 'string' || !body.key || !crypto.timingSafeEqual(sha(body.key), sha(ADMIN_KEY))) return reply({ error: 'Wrong password.' }, 403);
  let from;
  try { from = new URL(String(body.from || '')); if (from.protocol !== 'https:' && from.hostname !== 'localhost') throw 0; } catch { return reply({ error: 'The old address must start with https://' }, 400); }
  from = from.origin;
  const here = new URL(req.url).origin;
  try {
    await ensureTables();

    // ---------------- the people and the settings ----------------
    if (body.action === 'people') {
      const res = await ask(from, '/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'admin-list', key: body.fromKey || '' }) });
      if (res.status === 403) return reply({ error: "The old site's password is wrong." }, 400);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || !Array.isArray(data.people)) return reply({ error: `The old site did not answer as expected (${res.status}).` }, 502);
      await run(db.sql`DELETE FROM road_part`);
      await run(db.sql`DELETE FROM road_people`);
      const fix = (u) => (typeof u === 'string' ? u.replace(/^https?:\/\/[^/]+/, here) : null); // the signed copy is copied here too
      // the days: the old site's days, or (an old site with one event) that event as the first day
      const days = Array.isArray(data.events) && data.events.length ? data.events
        : [{ id: 'e1', title: data.event?.title || 'Dance meet', date: data.event?.date || '', start: data.event?.start || '', end: data.event?.end || '', location: data.event?.location || '', details: data.event?.details || '' }];
      for (const p of data.people) {
        const who = norm(p.name);
        if (!who) continue;
        await run(db.sql`
          INSERT INTO road_people (who, name, done, days, food, games, songs, note, role, active)
          VALUES (${who}, ${String(p.name).slice(0, 31)}, 0, '[]', ${json(p.food)}, ${json(p.games)}, ${json(p.songs)}, ${String(p.note || '').slice(0, 500)},
                  ${p.role === 'videographer' ? 'videographer' : 'dancer'}, ${p.active !== false})`);
        const parts = Array.isArray(p.parts) ? p.parts : [{ event: days[0].id, done: p.done, days: p.days, call: p.call, agreed: p.agreed, contract: p.contract }];
        for (const r of parts) {
          await run(db.sql`
            INSERT INTO road_part (who, event, done, days, call, agreed, contract)
            VALUES (${who}, ${String(r.event)}, ${Number(r.done) || 0}, ${JSON.stringify(Array.isArray(r.days) ? r.days : [])}, ${json(r.call)}, ${!!r.agreed}, ${fix(r.contract)})
            ON CONFLICT DO NOTHING`);
        }
      }
      const keep = async (name, value) => run(db.sql`INSERT INTO road_settings (name, value) VALUES (${name}, ${JSON.stringify(value)}) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`);
      if (Array.isArray(data.steps) && data.steps.length) await keep('steps', data.steps);
      if (Array.isArray(data.callTimes)) await keep('call_times', data.callTimes);
      await keep('events', days);
      for (const job of DONE_JOBS) await run(db.sql`INSERT INTO road_meta (name) VALUES (${job}) ON CONFLICT DO NOTHING`);
      console.log(`[MIGRATE] copied ${data.people.length} people from ${from}.`);
      return reply({
        people: data.people.map((p) => ({ name: p.name, contracts: (Array.isArray(p.parts) ? p.parts.map((r) => r.contract) : [p.contract]).filter(Boolean) })),
        steps: Array.isArray(data.steps) ? data.steps.length : null, callTimes: (data.callTimes || []).length, days: days.length,
      });
    }

    // ---------------- one person's files ----------------
    if (body.action === 'files') {
      const who = norm(body.name), out = { signed: 0, own: 0, tickets: 0, missed: [] };
      if (!who) return reply({ error: 'Whose files?' }, 400);
      const contracts = getStore({ name: 'contracts', consistency: 'strong' }), tickets = getStore({ name: 'tickets', consistency: 'strong' });
      // the signed contract (same code, so the link stays the same apart from the address)
      for (const link of [].concat(body.contracts || body.contract || [])) {
      const m = typeof link === 'string' && link.match(/[?&]id=([a-f0-9]{32})/);
      if (!m) continue;
      {
        const r = await ask(from, `/api/contract?id=${m[1]}`);
        if (r.ok) {
          const file = (r.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'contract.pdf';
          await contracts.set(m[1], await bytes(r), { metadata: { name: body.name, file, at: new Date().toISOString() } });
          out.signed++;
        } else out.missed.push('signed contract');
      }
      }
      // their own contract to sign
      const info = await ask(from, `/api/contract?template=1&info=1&for=${encodeURIComponent(who)}`);
      const d = info.ok ? await info.json().catch(() => ({})) : {};
      if (d.own) {
        const r = await ask(from, `/api/contract?template=1&for=${encodeURIComponent(who)}`);
        if (r.ok) { await contracts.set(`template:${who}`, await bytes(r), { metadata: { file: d.file || 'contract.pdf', at: d.at || new Date().toISOString() } }); out.own++; }
        else out.missed.push('own contract');
      }
      // the tickets (same codes, so the ticket links keep working)
      const lr = await ask(from, `/api/tickets?for=${encodeURIComponent(who)}`);
      const list = lr.ok ? (await lr.json().catch(() => ({}))).tickets || [] : [];
      for (const t of list) {
        if (!/^[a-f0-9]{24}$/.test(t.id || '')) continue;
        const r = await ask(from, `/api/tickets?for=${encodeURIComponent(who)}&id=${t.id}`);
        if (!r.ok) { out.missed.push(t.file || 'a ticket'); continue; }
        await tickets.set(`${who}/${t.id}`, await bytes(r), { metadata: { file: t.file || 'ticket', type: t.type || 'image', mime: t.mime || r.headers.get('content-type') || '', at: t.at || new Date().toISOString(), ...(t.event ? { event: t.event } : {}) } });
        out.tickets++;
      }
      console.log(`[MIGRATE] ${who}: ${out.signed} signed, ${out.own} own contract, ${out.tickets} tickets.`);
      return reply(out);
    }

    // ---------------- the contract for everybody ----------------
    if (body.action === 'template') {
      const info = await ask(from, '/api/contract?template=1&info=1');
      if (!info.ok) return reply({ template: false });
      const d = await info.json().catch(() => ({}));
      const r = await ask(from, '/api/contract?template=1');
      if (!r.ok) return reply({ template: false });
      await getStore({ name: 'contracts', consistency: 'strong' }).set('template', await bytes(r), { metadata: { file: d.file || 'contract.pdf', at: d.at || new Date().toISOString() } });
      return reply({ template: true, file: d.file || 'contract.pdf' });
    }
    return reply({ error: 'Unknown action.' }, 400);
  } catch (err) {
    console.error('[MIGRATE] error:', err);
    return reply({ error: err.name === 'TimeoutError' ? 'The old site took too long to answer. Try again.' : 'Something went wrong while copying. Try again.' }, 500);
  }
};
