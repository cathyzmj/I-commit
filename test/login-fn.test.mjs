// Tests /api/login (Sign in with Google) with a fake Google token endpoint.
import assert from 'node:assert';
import { handle } from '../server/login.mjs';
import { syncStorageName } from '../server/sync.mjs';
import { memoryStore } from './sync-fn-store.mjs';

const ORIGIN = 'https://commit.example';
const env = { GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'shh' };
const store = memoryStore(), syncStore = memoryStore();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const idToken = (c) => `${b64({ alg: 'RS256' })}.${b64({ iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, exp: Date.now() / 1000 + 3600, email_verified: true, ...c })}.sig`;
let google = null, sent = null;
const fetchImpl = async (url, opts) => { sent = { url, body: new URLSearchParams(opts.body) }; return new Response(JSON.stringify(google), { status: google.error ? 400 : 200 }); };
const ctx = (e = env) => ({ store, syncStore, env: e, fetchImpl });
const get = (path) => handle(new Request(`${ORIGIN}${path}`), ctx());
const finish = (state, key) => handle(new Request(`${ORIGIN}/api/login`, { method: 'POST', headers: key ? { authorization: `Bearer ${key}` } : {}, body: JSON.stringify({ state }) }), ctx())
  .then(async (r) => ({ status: r.status, body: await r.json() }));
const S = (n) => String(n).repeat(43).slice(0, 43);

// --- setup
assert.equal((await handle(new Request(`${ORIGIN}/api/login/config`), ctx({}))).status, 503, 'not set up yet');
assert.match((await (await handle(new Request(`${ORIGIN}/api/login/config`), ctx({ GOOGLE_CLIENT_ID: '5027', GOOGLE_CLIENT_SECRET: 'x' }))).json()).error, /looks wrong/, 'a cut-off client ID is caught');
const cfg = await (await get('/api/login/config')).json();
assert.equal(cfg.clientId, env.GOOGLE_CLIENT_ID);
assert.equal(cfg.redirectUri, `${ORIGIN}/api/login/callback`);

// --- a device that already syncs signs in for the first time: its data becomes the account's
const OLD = 'k'.repeat(43);
await syncStore.setJSON(await syncStorageName(OLD), { version: 3, records: {}, tombs: {} }, { onlyIfNew: true });
assert.deepEqual((await finish(S(1), OLD)).body, { pending: true }, 'waits for Google');
google = { id_token: idToken({ sub: 'g-cathy', email: 'Cathy@Example.com', name: 'Cathy' }) };
const cb = await get(`/api/login/callback?state=${S(1)}&code=abc`);
assert.match(await cb.text(), /signed in as cathy@example\.com/);
assert.equal(sent.body.get('code'), 'abc');
assert.equal(sent.body.get('redirect_uri'), `${ORIGIN}/api/login/callback`);
const first = await finish(S(1), OLD);
assert.equal(first.body.idToken, google.id_token, 'hands over Google\'s token for Supabase');
delete first.body.idToken;
assert.deepEqual(first.body, { syncKey: OLD, email: 'cathy@example.com', name: 'Cathy', fresh: false }, 'keeps this device\'s data');
assert.deepEqual((await finish(S(1), OLD)).body, { pending: true }, 'a state works once');

// --- the same account on a new device gets the same data
await get(`/api/login/callback?state=${S(2)}&code=def`);
assert.equal((await finish(S(2))).body.syncKey, OLD);

// --- a new person with no data gets a fresh key
google = { id_token: idToken({ sub: 'g-han', email: 'han@example.com', name: 'Han' }) };
await get(`/api/login/callback?state=${S(3)}&code=ghi`);
const han = await finish(S(3));
assert.equal(han.body.fresh, true);
assert.match(han.body.syncKey, /^[A-Za-z0-9_-]{43}$/);
assert.notEqual(han.body.syncKey, OLD);

// --- someone else can't claim a data key that already belongs to an account
google = { id_token: idToken({ sub: 'g-mallory', email: 'm@example.com' }) };
await get(`/api/login/callback?state=${S(4)}&code=jkl`);
const mal = await finish(S(4), OLD);
assert.notEqual(mal.body.syncKey, OLD, 'an account\'s data key stays with that account');

// --- tokens for another app, unverified email, or Google errors are refused
google = { id_token: idToken({ sub: 'x', email: 'x@example.com', aud: 'someone-else' }) };
assert.match(await (await get(`/api/login/callback?state=${S(5)}&code=x`)).text(), /failed/);
google = { id_token: idToken({ sub: 'x', email: 'x@example.com', email_verified: false }) };
assert.match(await (await get(`/api/login/callback?state=${S(5)}&code=x`)).text(), /failed/);
google = { error: 'invalid_grant' };
assert.match(await (await get(`/api/login/callback?state=${S(5)}&code=x`)).text(), /failed/);
assert.deepEqual((await finish(S(5))).body, { pending: true });
assert.match(await (await get(`/api/login/callback?state=${S(6)}&error=access_denied`)).text(), /cancelled/);
assert.equal((await finish('short')).status, 400);

// --- Sign in with Apple (iPhone and Mac apps): Apple's identity token, signed with Apple's key
const BUNDLE = 'com.example.commitments';
const appleEnv = { ...env, APPLE_CLIENT_IDS: `other.app, ${BUNDLE}` };
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwks = { keys: [{ ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'apple-1', use: 'sig', alg: 'RS256' }] };
const hexOf = async (s) => Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('hex');
async function appleToken(c, { key = pair.privateKey, kid = 'apple-1' } = {}) {
  const body = `${b64({ alg: 'RS256', kid })}.${b64({ iss: 'https://appleid.apple.com', aud: BUNDLE, exp: Math.floor(Date.now() / 1000) + 600, ...c })}`;
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body))).toString('base64url');
  return `${body}.${sig}`;
}
let keysAsked = 0;
const appleFetch = async (url) => { assert.equal(url, 'https://appleid.apple.com/auth/keys'); keysAsked++; return new Response(JSON.stringify(jwks)); };
const appleCtx = (e = appleEnv) => ({ store, syncStore, env: e, fetchImpl: appleFetch });
const apple = (body, key, e) => handle(new Request(`${ORIGIN}/api/login/apple`, { method: 'POST', headers: key ? { authorization: `Bearer ${key}` } : {}, body: JSON.stringify(body) }), appleCtx(e))
  .then(async (r) => ({ status: r.status, body: await r.json() }));
const NONCE = 'n'.repeat(43);

assert.equal((await apple({}, null, env)).status, 503, 'not set up without APPLE_CLIENT_IDS');
assert.equal((await (await handle(new Request(`${ORIGIN}/api/login/config`), appleCtx())).json()).apple, true, 'config says Apple is on');
assert.equal((await (await get('/api/login/config')).json()).apple, undefined, 'and off when it isn\'t set up');

// a new person: fresh key, name from the app (Apple only sends it once), the token handed back for Supabase
const tok = await appleToken({ sub: '001.abc', email: 'Zoe@privaterelay.appleid.com', nonce: await hexOf(NONCE) });
const zoe = await apple({ identityToken: tok, nonce: NONCE, name: 'Zoe Li' });
assert.equal(zoe.status, 200);
assert.equal(zoe.body.fresh, true);
assert.equal(zoe.body.email, 'zoe@privaterelay.appleid.com');
assert.equal(zoe.body.name, 'Zoe Li');
assert.equal(zoe.body.provider, 'apple');
assert.equal(zoe.body.idToken, tok);
assert.equal((await store.getWithMetadata('user:apple:001.abc')).data.syncKey, zoe.body.syncKey, 'kept apart from Google accounts');

// signing in again (no name this time, maybe no email): same data, name kept
const again = await apple({ identityToken: await appleToken({ sub: '001.abc', nonce: await hexOf(NONCE) }), nonce: NONCE });
assert.deepEqual([again.body.syncKey, again.body.fresh, again.body.name, again.body.email], [zoe.body.syncKey, false, 'Zoe Li', 'zoe@privaterelay.appleid.com']);

// a device that already syncs keeps its data, like with Google
const MINE = 'q'.repeat(43);
await syncStore.setJSON(await syncStorageName(MINE), { version: 1, records: {}, tombs: {} }, { onlyIfNew: true });
const kai = await apple({ identityToken: await appleToken({ sub: '002.kai', email: 'kai@icloud.com', nonce: await hexOf(NONCE) }), nonce: NONCE }, MINE);
assert.deepEqual([kai.body.syncKey, kai.body.fresh], [MINE, false]);

// refused: wrong nonce, no nonce, another app, expired, wrong issuer, unknown key, forged signature, no email the first time
const badRes = async (claims, opts, body = {}) => apple({ identityToken: await appleToken({ sub: '003.x', email: 'x@icloud.com', nonce: await hexOf(NONCE), ...claims }, opts), nonce: NONCE, ...body });
const bad = async (...a) => (await badRes(...a)).status;
assert.match((await badRes({ aud: 'com.typo.app' })).body.error, /the token is for com\.typo\.app, but the server's APPLE_CLIENT_IDS is /, 'says which check failed');
assert.match((await badRes({}, {}, { nonce: 'm'.repeat(43) })).body.error, /nonce doesn’t match/);
assert.equal(await bad({}, {}, { nonce: 'm'.repeat(43) }), 401, 'nonce must match');
assert.equal(await bad({ nonce: undefined }), 401, 'nonce is required');
assert.equal(await bad({ aud: 'someone.else' }), 401, 'another app\'s token');
assert.equal(await bad({ exp: Math.floor(Date.now() / 1000) - 3600 }), 401, 'expired');
assert.equal(await bad({ iss: 'https://accounts.google.com' }), 401, 'not from Apple');
assert.equal(await bad({}, { kid: 'nope' }), 401, 'unknown key');
const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
assert.equal(await bad({}, { key: other.privateKey }), 401, 'forged signature');
assert.equal(await bad({ email: undefined }), 400, 'a new account needs an email');
assert.equal((await apple({ identityToken: 'not.a.token', nonce: NONCE })).status, 401);
assert.equal((await apple({ nonce: NONCE })).status, 401);
assert.equal(await store.getWithMetadata('user:apple:003.x'), null, 'nothing made by refused tries');
assert(keysAsked > 0);
console.log('ALL LOGIN FUNCTION TESTS PASSED');
