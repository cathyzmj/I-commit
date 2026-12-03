import { syncStorageName } from './sync.mjs';

// The signed-in account a data key belongs to ("Authorization: Bearer <data key>"), from the
// records Sign in with Google (or Apple) keeps (server/login.mjs): { sub, email, name } or null.
const hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function accountOf(req, loginStore) {
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!key) return null;
  const link = await loginStore.getWithMetadata(`key:${await hex(key)}`);
  const user = link && await loginStore.getWithMetadata(`user:${link.data.sub}`);
  return user ? { sub: String(user.data.sub), email: user.data.email, name: user.data.name || '' } : null;
}

// DELETE /api/account — deletes the signed-in account and everything the server keeps for it:
// the account record, its data key, the synced copy, the calendar link, the Moodle connection and pet pictures.
// (The Work Buddy database is Supabase's: the app deletes that part first, with delete_my_account()
// from supabase/delete-account.sql.) Other devices still holding the data key find their sync
// "turned off on another device" and keep only what they have on screen until they sign out.
//   Requests carry "Authorization: Bearer <data key>".
const json = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
export async function handleDelete(req, { loginStore, syncStore, feedStore, moodleStore, petStore }) {
  if (req.method !== 'DELETE') return json(405, { error: 'Method not allowed.' });
  const key = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) return json(401, { error: 'Sign in first.' });
  const keyName = `key:${await hex(key)}`;
  const link = await loginStore.getWithMetadata(keyName);
  // gone: no account holds this key (never signed in, or deleted already from another device).
  if (!link) return json(404, { error: 'This device isn’t signed in to an account.', gone: true });
  const sub = String(link.data.sub);
  const user = await loginStore.getWithMetadata(`user:${sub}`);
  const feed = (await feedStore.getWithMetadata(`feed:${sub}`))?.data;
  if (feed && feed.token) await feedStore.delete(`tok:${feed.token}`);
  await feedStore.delete(`feed:${sub}`);
  await moodleStore.delete(`m:${(await hex(sub)).slice(0, 32)}`);
  await petStore.delete(`pack:${sub}`);
  await petStore.delete(`info:${sub}`);
  await syncStore.delete(await syncStorageName(key));
  // An account's data key could in principle differ from the one this device holds; remove both.
  if (user && user.data.syncKey && user.data.syncKey !== key) {
    await syncStore.delete(await syncStorageName(user.data.syncKey));
    await loginStore.delete(`key:${await hex(user.data.syncKey)}`);
  }
  await loginStore.delete(keyName);
  await loginStore.delete(`user:${sub}`);
  return json(200, { deleted: true });
}
