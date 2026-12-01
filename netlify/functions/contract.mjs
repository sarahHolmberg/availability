/**
 * netlify/functions/contract.mjs   (the page calls it as /api/contract)
 * -----------------------------------------------------------------------
 * The signed contracts from the contract signer (/contract-signer/), kept in Netlify Blobs (store "contracts").
 *   POST  (the signed PDF as the body; headers X-Name = who signed, X-File = the file name)  -> { id, url }
 *   GET   ?id=...   -> the signed PDF (the link in the email)
 *   GET   ?template=1          -> the contract the dancers sign on the roadmap (404 when none is uploaded yet)
 *   GET   ?template=1&info=1   -> { file, at } of that contract, or 404
 *   ...&for=username             -> that person's own contract (else the one for everybody); &own=1: only their own
 *   POST  ?template=1 (header X-Key = ADMIN_KEY, X-File = name; the PDF as the body) -> upload that contract
 * The id is long and random, so only someone with the link can open a contract.
 * -----------------------------------------------------------------------
 */
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

const MAX_BYTES = 5.5 * 1024 * 1024; // CHANGE HERE: the biggest contract (Netlify takes about 6 MB per request)
const ADMIN_KEY = process.env.ADMIN_KEY || 'password'; // the organiser key (Netlify setting; "password" until it is set)
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const header = (req, name, max) => { try { return decodeURIComponent(req.headers.get(name) || '').slice(0, max); } catch { return ''; } };

export default async (req) => {
  const store = getStore({ name: 'contracts', consistency: 'strong' });
  const url = new URL(req.url);
  try {
    const template = url.searchParams.has('template');
    // a person's own contract to sign (?for=username), else the one for everybody
    const who = (url.searchParams.get('for') || '').trim().replace(/^@/, '').toLowerCase().replace(/[^\w.]/g, '').slice(0, 30);
    const slot = who ? `template:${who}` : 'template';
    if (template && req.method === 'GET') {
      let found = await store.getWithMetadata(slot, { type: 'arrayBuffer' });
      const own = !!found;
      if (!found && who && !url.searchParams.has('own')) found = await store.getWithMetadata('template', { type: 'arrayBuffer' });
      if (!found) return reply({ error: 'No contract uploaded yet.' }, 404);
      if (url.searchParams.has('info')) return reply({ file: found.metadata?.file || 'contract.pdf', at: found.metadata?.at || null, own });
      return new Response(found.data, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
    }
    if (req.method === 'GET') {
      const id = url.searchParams.get('id') || '';
      if (!/^[a-f0-9]{32}$/.test(id)) return reply({ error: 'Not found.' }, 404);
      const found = await store.getWithMetadata(id, { type: 'arrayBuffer' });
      if (!found) return reply({ error: 'Not found.' }, 404);
      const file = String(found.metadata?.file || 'contract.pdf').replace(/[^\w .()-]/g, '_');
      return new Response(found.data, { headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${file}"`,
        'Cache-Control': 'private, no-store',
        'X-Robots-Tag': 'noindex',
      } });
    }
    if (req.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);

    const body = new Uint8Array(await req.arrayBuffer());
    if (body.length > MAX_BYTES) return reply({ error: 'The contract is too big.' }, 413);
    if (new TextDecoder().decode(body.slice(0, 5)) !== '%PDF-') return reply({ error: 'That is not a PDF.' }, 400);
    if (template) { // the organiser uploads the contract to sign
      const key = req.headers.get('x-key') || '';
      if (!key || !crypto.timingSafeEqual(sha(key), sha(ADMIN_KEY))) return reply({ error: 'Wrong key.' }, 403);
      await store.set(slot, body, { metadata: { file: header(req, 'x-file', 160) || 'contract.pdf', at: new Date().toISOString() } });
      console.log(`[CONTRACT] the contract to sign was uploaded (${body.length} bytes).`);
      return reply({ ok: true });
    }
    const id = crypto.randomBytes(16).toString('hex');
    const metadata = { name: header(req, 'x-name', 80), file: header(req, 'x-file', 160) || 'contract.pdf', at: new Date().toISOString() };
    await store.set(id, body, { metadata });
    console.log(`[CONTRACT] stored ${id}: ${metadata.file}, signed by ${metadata.name}, ${body.length} bytes.`);
    return reply({ id, url: `${url.origin}/api/contract?id=${id}` });
  } catch (err) {
    console.error('[CONTRACT] error:', err);
    return reply({ error: 'The contract could not be stored. Try again in a moment.' }, 500);
  }
};
