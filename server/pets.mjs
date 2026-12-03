// /api/pets — your pet pictures, kept in your account so your other devices (your iPhone) show the same animal
// without loading a file. Only a signed-in account can read or write its own; nothing here is public, and the
// app itself ships with no pictures.
//   GET /api/pets?have=<at>      -> { at, id, idAt, pack? }   pack only if `at` isn't what you have; null = removed
//   PUT /api/pets { at, pack }   new pictures (pack: null removes them); the newer `at` wins
//   PUT /api/pets { id, idAt }   which animal is chosen; the newer `idAt` wins
// Requests carry "Authorization: Bearer <data key>" of a signed-in account.
// Records, in the pets store: info:<account> { at, id, idAt }, pack:<account> the pictures (a pet file's JSON).
import { accountOf } from './account.mjs';

const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const MAX_BYTES = 1900 * 1000; // a D1 value holds 2 MB
const ID_RE = /^[a-z0-9-]{1,30}$/;
const validTime = (t) => Number.isFinite(t) && t > 0 && t < Date.now() + 864e5;

export async function handle(req, { store, loginStore }) {
  const account = await accountOf(req, loginStore);
  if (!account) return json(401, { error: 'Sign in first.' });
  const infoKey = `info:${account.sub}`, packKey = `pack:${account.sub}`;
  const info = { at: 0, id: '', idAt: 0, ...((await store.getWithMetadata(infoKey))?.data || {}) };

  if (req.method === 'GET') {
    const have = Number(new URL(req.url).searchParams.get('have')) || 0;
    if (!info.at || info.at === have) return json(200, info);
    return json(200, { ...info, pack: (await store.getWithMetadata(packKey))?.data || null });
  }
  if (req.method !== 'PUT') return json(405, { error: 'Method not allowed.' });
  const text = await req.text();
  if (new TextEncoder().encode(text).length > MAX_BYTES) return json(413, { error: 'That pet file is too big to share between devices.' });
  let body;
  try { body = JSON.parse(text); } catch { return json(400, { error: 'Expected JSON.' }); }
  if (!body || typeof body !== 'object') return json(400, { error: 'Expected JSON.' });

  if (body.pack !== undefined) {
    const p = body.pack;
    if (!validTime(body.at) || !(p === null || (p && p.v === 1 && Array.isArray(p.pets) && p.pets.length))) return json(400, { error: 'That isn’t a pet file.' });
    if (body.at > info.at) {
      if (p) await store.setJSON(packKey, p); else await store.delete(packKey);
      info.at = body.at;
    }
  }
  if (body.id !== undefined) {
    if (!ID_RE.test(String(body.id)) || !validTime(body.idAt)) return json(400, { error: 'Unknown pet.' });
    if (body.idAt > info.idAt) { info.id = String(body.id); info.idAt = body.idAt; }
  }
  await store.setJSON(infoKey, info);
  return json(200, info);
}
