// POST /api/nudge  { pact, kind: 'nudge' | 'five' }  with  Authorization: Bearer <Supabase access token>
// Sends your tree buddies a notification on their iPhones through Apple (APNs).
// The database (supabase/push.sql, function push_nudge) checks you're in that tree, applies the rate
// limit and hands back their phones' addresses; this file signs the request to Apple and sends it.
// Secrets (npx wrangler secret put …): APNS_KEY (the whole .p8 file), APNS_KEY_ID, APNS_TEAM_ID, and
// APNS_TOPIC (the iPhone app's bundle ID).
// Uses SUPABASE_URL and SUPABASE_KEY, the same ones sign-in uses.

const HOSTS = { production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' };
const MESSAGES = {
  five: 'Hey! I just finished the five things 🌱',
  nudge: 'Our tree needs you today 🌱 Finish today’s tasks so it grows!',
};
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

// Apple's sign-in token for us lasts an hour; make a new one every 50 minutes.
let cached = { jwt: '', at: 0, key: '' };
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (s) => b64url(new TextEncoder().encode(s));
async function appleToken(env) {
  const now = Math.floor(Date.now() / 1000);
  const id = `${env.APNS_KEY_ID}:${env.APNS_TEAM_ID}`;
  if (cached.jwt && cached.key === id && now - cached.at < 50 * 60) return cached.jwt;
  const pem = env.APNS_KEY.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = `${b64urlText(JSON.stringify({ alg: 'ES256', kid: env.APNS_KEY_ID }))}.${b64urlText(JSON.stringify({ iss: env.APNS_TEAM_ID, iat: now }))}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(head));
  cached = { jwt: `${head}.${b64url(sig)}`, at: now, key: id };
  return cached.jwt;
}

export async function handle(req, { env }) {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer \S+$/.test(auth)) return json({ error: 'Sign in first' }, 401);
  if (!env.APNS_KEY || !env.APNS_KEY_ID || !env.APNS_TEAM_ID || !env.APNS_TOPIC || !env.SUPABASE_URL || !env.SUPABASE_KEY) {
    return json({ error: 'Notifications aren’t set up on the server yet', sent: 0 }, 503);
  }
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
  const kind = body && body.kind === 'five' ? 'five' : 'nudge';
  const pact = String((body && body.pact) || '');
  if (!/^[0-9a-f-]{36}$/i.test(pact)) return json({ error: 'Bad request' }, 400);

  // Ask the database as the signed-in person (their token), so its rules apply.
  const r = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/push_nudge`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_KEY, authorization: auth, 'content-type': 'application/json' },
    body: JSON.stringify({ p_pact: pact, p_kind: kind }),
  });
  const rows = await r.json().catch(() => null);
  if (!r.ok) return json({ error: (rows && rows.message) || 'Couldn’t send the nudge', sent: 0 }, r.status === 401 ? 401 : 400);
  if (!Array.isArray(rows) || !rows.length) return json({ sent: 0, devices: 0 });

  const from = String(rows[0].sender || 'Your buddy').split(/\s+/)[0].slice(0, 40);
  const payload = JSON.stringify({
    aps: { alert: { title: `From ${from}`, body: MESSAGES[kind] }, sound: 'default', 'thread-id': `tree-${pact}` },
    page: 'buddy',
  });
  const jwt = await appleToken(env);
  const results = await Promise.all(rows.filter((d) => d.platform === 'ios').map(async (d) => {
    const res = await fetch(`${HOSTS[d.env] || HOSTS.production}/3/device/${encodeURIComponent(d.token)}`, {
      method: 'POST',
      headers: {
        authorization: `bearer ${jwt}`, 'apns-topic': env.APNS_TOPIC, 'apns-push-type': 'alert',
        'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 12 * 3600),
        'content-type': 'application/json',
      },
      body: payload,
    }).catch(() => null);
    if (res && res.ok) return true;
    const why = res ? await res.json().then((x) => x.reason).catch(() => res.status) : 'network';
    console.log('APNs refused a nudge:', why);
    return false;
  }));
  return json({ sent: results.filter(Boolean).length, devices: rows.length });
}
