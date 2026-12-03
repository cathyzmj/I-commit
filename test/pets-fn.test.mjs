// Tests /api/pets: pet pictures kept in your account, newest change wins, and nobody else can read them.
import assert from 'node:assert';
import { handle } from '../server/pets.mjs';
import { memoryStore } from './sync-fn-store.mjs';

const loginStore = memoryStore(), store = memoryStore();
const hex = async (s) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('hex');
const A = 'a'.repeat(43), B = 'b'.repeat(43);
for (const [sub, key] of [['g-a', A], ['g-b', B]]) {
  await loginStore.setJSON(`user:${sub}`, { sub, email: `${sub}@example.com` });
  await loginStore.setJSON(`key:${await hex(key)}`, { sub });
}
const call = (key, method = 'GET', body, query = '') => handle(new Request(`https://commit.example/api/pets${query}`, {
  method, headers: key ? { authorization: `Bearer ${key}` } : {}, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
}), { store, loginStore }).then(async (r) => ({ status: r.status, body: await r.json() }));
const pack = (stamp) => ({ v: 1, stamp, pets: [{ id: 'corgi' }] });

assert.equal((await call(null)).status, 401);
assert.equal((await call('z'.repeat(43))).status, 401, 'a key that is no account');
assert.deepEqual((await call(A)).body, { at: 0, id: '', idAt: 0 }, 'nothing yet');

assert.equal((await call(A, 'PUT', { at: 2000, pack: pack('2') })).status, 200);
assert.deepEqual((await call(A)).body.pack, pack('2'), 'another device gets the pictures');
assert.equal((await call(A, 'GET', undefined, '?have=2000')).body.pack, undefined, 'not sent again to a device that has them');
await call(A, 'PUT', { at: 1000, pack: pack('1') });
assert.deepEqual((await call(A)).body.pack, pack('2'), 'older pictures don\'t replace newer ones');
assert.deepEqual((await call(B)).body, { at: 0, id: '', idAt: 0 }, 'another account sees nothing');

await call(A, 'PUT', { id: 'calico', idAt: 500 });
await call(A, 'PUT', { id: 'husky', idAt: 400 });
assert.equal((await call(A)).body.id, 'calico', 'the newer choice wins');

await call(A, 'PUT', { at: 3000, pack: null });
assert.deepEqual((await call(A, 'GET', undefined, '?have=2000')).body, { at: 3000, id: 'calico', idAt: 500, pack: null }, 'removal reaches other devices');

assert.equal((await call(A, 'PUT', { at: 4000, pack: { v: 2 } })).status, 400);
assert.equal((await call(A, 'PUT', { id: '../x', idAt: 600 })).status, 400);
assert.equal((await call(A, 'PUT', 'nonsense')).status, 400);
assert.equal((await call(A, 'PUT', 'x'.repeat(2e6))).status, 413);
assert.equal((await call(A, 'DELETE')).status, 405);
console.log('ALL PETS FUNCTION TESTS PASSED');
