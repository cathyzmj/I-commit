// Tests DELETE /api/account: deleting an account removes everything the server keeps for it, and
// nothing of anyone else's.
import assert from 'node:assert';
import { handleDelete } from '../server/account.mjs';
import { syncStorageName } from '../server/sync.mjs';
import { memoryStore } from './sync-fn-store.mjs';

const loginStore = memoryStore(), syncStore = memoryStore(), feedStore = memoryStore(), moodleStore = memoryStore();
const petStore = memoryStore();
const ctx = { loginStore, syncStore, feedStore, moodleStore, petStore };
const hex = async (s) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('hex');
const del = (key, method = 'DELETE') => handleDelete(new Request('https://commit.example/api/account', { method, headers: key ? { authorization: `Bearer ${key}` } : {} }), ctx)
  .then(async (r) => ({ status: r.status, body: await r.json() }));

// Two accounts, each with synced data, a calendar link and a Moodle connection.
async function account(sub, key) {
  await loginStore.setJSON(`user:${sub}`, { sub, email: `${sub}@example.com`, name: sub, syncKey: key });
  await loginStore.setJSON(`key:${await hex(key)}`, { sub });
  await syncStore.setJSON(await syncStorageName(key), { version: 1, records: {}, tombs: {} });
  await feedStore.setJSON(`feed:${sub}`, { token: `tok-${sub}`, items: [] });
  await feedStore.setJSON(`tok:tok-${sub}`, { sub });
  await moodleStore.setJSON(`m:${(await hex(sub)).slice(0, 32)}`, { token: 'moodle' });
  await petStore.setJSON(`info:${sub}`, { at: 1 });
  await petStore.setJSON(`pack:${sub}`, { v: 1 });
}
const CATHY = 'c'.repeat(43), HAN = 'h'.repeat(43);
await account('g-cathy', CATHY);
await account('apple:001.han', HAN);
const sizes = () => [loginStore.mem.size, syncStore.mem.size, feedStore.mem.size, moodleStore.mem.size];
assert.deepEqual(sizes(), [4, 2, 4, 2]);

// --- refused without a key, with a key that isn't an account's, or with the wrong method
assert.equal((await del(null)).status, 401);
assert.equal((await del('nope')).status, 401);
assert.deepEqual((await del('z'.repeat(43))), { status: 404, body: { error: 'This device isn’t signed in to an account.', gone: true } });
assert.equal((await del(CATHY, 'POST')).status, 405);
assert.deepEqual(sizes(), [4, 2, 4, 2], 'nothing deleted by refused requests');

// --- Cathy deletes the account: everything of Cathy's goes, everything of Han's stays
assert.deepEqual(await del(CATHY), { status: 200, body: { deleted: true } });
assert.equal(await loginStore.getWithMetadata('user:g-cathy'), null);
assert.equal(await loginStore.getWithMetadata(`key:${await hex(CATHY)}`), null);
assert.equal(await syncStore.getWithMetadata(await syncStorageName(CATHY)), null);
assert.equal(await feedStore.getWithMetadata('feed:g-cathy'), null);
assert.equal(await feedStore.getWithMetadata('tok:tok-g-cathy'), null, 'the calendar link stops working');
assert.equal(await moodleStore.getWithMetadata(`m:${(await hex('g-cathy')).slice(0, 32)}`), null);
assert.deepEqual(sizes(), [2, 1, 2, 1], 'Han\'s things are all still there');
assert.equal((await loginStore.getWithMetadata('user:apple:001.han')).data.syncKey, HAN);

assert.deepEqual([...petStore.mem.keys()].sort(), ['info:apple:001.han', 'pack:apple:001.han'], 'only Han\'s pet pictures are left');

// --- a second try (another device) finds nothing to delete
assert.equal((await del(CATHY)).status, 404);

// --- an account whose data key differs from the device's: both go
const OLD = 'o'.repeat(43), NEW = 'n'.repeat(43);
await account('g-eve', NEW);
await loginStore.setJSON(`key:${await hex(OLD)}`, { sub: 'g-eve' });
await syncStore.setJSON(await syncStorageName(OLD), { version: 1, records: {}, tombs: {} });
assert.equal((await del(OLD)).status, 200);
assert.equal(await syncStore.getWithMetadata(await syncStorageName(NEW)), null);
assert.equal(await loginStore.getWithMetadata(`key:${await hex(NEW)}`), null);
assert.deepEqual(sizes(), [2, 1, 2, 1]);
console.log('ALL ACCOUNT FUNCTION TESTS PASSED');
