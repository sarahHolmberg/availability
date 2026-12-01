// tools/preview/blobs.mjs: in the local preview, "@netlify/blobs" is a store in memory (empty at every start).
const stores = new Map();
const copy = (d) => (d && d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);
export function getStore(opts) {
  const name = typeof opts === 'string' ? opts : opts.name;
  if (!stores.has(name)) stores.set(name, new Map());
  const m = stores.get(name);
  return {
    async set(key, data, { metadata } = {}) { m.set(key, { data: data.slice ? data.slice() : data, metadata: metadata || {} }); },
    async getWithMetadata(key) { const v = m.get(key); return v ? { data: copy(v.data), metadata: v.metadata } : null; },
    async getMetadata(key) { const v = m.get(key); return v ? { metadata: v.metadata } : null; },
    async list({ prefix = '' } = {}) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), directories: [] }; },
    async delete(key) { m.delete(key); },
  };
}
