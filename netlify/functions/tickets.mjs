/**
 * netlify/functions/tickets.mjs   (the pages call it as /api/tickets)
 * -----------------------------------------------------------------------
 * Each person's tickets (pictures or PDFs), kept in Netlify Blobs (store "tickets", one entry per ticket: "who/id").
 *   GET   ?for=username            -> { tickets: [{ id, file, type, url }] }   (the link /username/tickets shows them)
 *   GET   ?for=username&id=...     -> the ticket itself
 *   POST  ?for=username            (header X-Key = the organiser key, X-File = name; the file as the body) -> add one
 *         (and the person moves past the Tickets step, unless they are further already)
 *   POST  ?for=username&remove=id  (header X-Key)                                                           -> take one away
 * Anyone with a person's link can see their tickets, so keep the link to that person.
 * -----------------------------------------------------------------------
 */
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { getDatabase } from '@netlify/database';
import { run, tables, FIRST_STEPS } from '../shared/tables.mjs';

const db = getDatabase();
const ensureTables = tables(db);
/** Tickets uploaded: the person is past the Tickets step (if there is one, and they are not further already). */
async function pastTickets(who) {
  await ensureTables();
  const v = (await run(db.sql`SELECT value FROM road_settings WHERE name = 'steps'`))[0]?.value;
  let list = FIRST_STEPS;
  try { const p = JSON.parse(v); if (Array.isArray(p) && p.length) list = p; } catch {}
  const at = list.findIndex((s) => s.kind === 'tickets') + 1;
  if (at) await run(db.sql`UPDATE road_people SET done = ${at}, updated_at = now() WHERE who = ${who} AND done < ${at}`);
}

const MAX_BYTES = 5.5 * 1024 * 1024; // CHANGE HERE: the biggest ticket (Netlify takes about 6 MB per request)
const TYPES = { 'application/pdf': 'pdf', 'image/png': 'image', 'image/jpeg': 'image', 'image/webp': 'image', 'image/gif': 'image' };
const ADMIN_KEY = process.env.ADMIN_KEY || 'password'; // the organiser key (Netlify setting; "password" until it is set)
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const header = (req, name, max) => { try { return decodeURIComponent(req.headers.get(name) || '').slice(0, max); } catch { return ''; } };
const norm = (s) => String(s || '').trim().replace(/^@/, '').toLowerCase().replace(/[^\w.]/g, '').slice(0, 30);

/** The tickets of one person, oldest first. */
async function list(store, who, origin) {
  const { blobs } = await store.list({ prefix: `${who}/` });
  const out = [];
  for (const b of blobs) {
    const m = (await store.getMetadata(b.key))?.metadata || {};
    const id = b.key.slice(who.length + 1);
    out.push({ id, file: m.file || 'ticket', type: m.type || 'image', mime: m.mime || '', at: m.at || '', url: `${origin}/api/tickets?for=${who}&id=${id}` });
  }
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

export default async (req) => {
  const store = getStore({ name: 'tickets', consistency: 'strong' });
  const url = new URL(req.url), who = norm(url.searchParams.get('for'));
  if (!who) return reply({ error: 'Whose tickets?' }, 400);
  try {
    if (req.method === 'GET') {
      const id = url.searchParams.get('id');
      if (!id) return reply({ tickets: await list(store, who, url.origin) });
      if (!/^[a-f0-9]{24}$/.test(id)) return reply({ error: 'Not found.' }, 404);
      const found = await store.getWithMetadata(`${who}/${id}`, { type: 'arrayBuffer' });
      if (!found) return reply({ error: 'Not found.' }, 404);
      const name = String(found.metadata?.file || 'ticket').replace(/[^\w .()-]/g, '_');
      return new Response(found.data, { headers: {
        'Content-Type': found.metadata?.mime || 'application/octet-stream',
        'Content-Disposition': `inline; filename="${name}"`,
        'Cache-Control': 'private, max-age=3600', // a ticket does not change: the second look is instant
        'X-Robots-Tag': 'noindex',
      } });
    }
    if (req.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);
    const key = req.headers.get('x-key') || '';
    if (!key || !crypto.timingSafeEqual(sha(key), sha(ADMIN_KEY))) return reply({ error: 'Wrong key.' }, 403);
    const remove = url.searchParams.get('remove');
    if (remove) {
      if (/^[a-f0-9]{24}$/.test(remove)) await store.delete(`${who}/${remove}`);
      console.log(`[TICKETS] removed a ticket of ${who}.`);
      return reply({ tickets: await list(store, who, url.origin) });
    }
    const mime = (req.headers.get('content-type') || '').split(';')[0].trim();
    if (!TYPES[mime]) return reply({ error: 'A ticket is a picture (PNG, JPG, WEBP) or a PDF.' }, 400);
    const body = new Uint8Array(await req.arrayBuffer());
    if (!body.length) return reply({ error: 'The file is empty.' }, 400);
    if (body.length > MAX_BYTES) return reply({ error: 'The ticket is too big (the most is 5.5 MB).' }, 413);
    const id = crypto.randomBytes(12).toString('hex');
    await store.set(`${who}/${id}`, body, { metadata: { file: header(req, 'x-file', 160) || 'ticket', type: TYPES[mime], mime, at: new Date().toISOString() } });
    console.log(`[TICKETS] added a ticket for ${who} (${body.length} bytes).`);
    await pastTickets(who).catch((err) => console.error('[TICKETS] could not move them on:', err));
    return reply({ tickets: await list(store, who, url.origin) });
  } catch (err) {
    console.error('[TICKETS] error:', err);
    return reply({ error: 'The tickets could not be reached. Try again in a moment.' }, 500);
  }
};
