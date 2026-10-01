// FCM HTTP v1 sender. No firebase-admin — jsonwebtoken is already a dependency
// and Node 20 has global fetch, so the whole thing is: sign an RS256 JWT with
// the service-account key, exchange it for an access token, POST the message.
//
// Mirrors utils/email.js's no-op behaviour: if the service-account env vars
// are missing, every call quietly does nothing. Push must never break a flow
// that works today.
const jwt = require('jsonwebtoken');

const FCM_PROJECT_ID = process.env.FCM_PROJECT_ID;
const FCM_CLIENT_EMAIL = process.env.FCM_CLIENT_EMAIL;
// The value is copied out of a service-account JSON file, so it arrives with
// literal \n sequences and, often, with the JSON string's own quotes still
// wrapped around it. Both are handled here rather than left as a footgun — a
// stray quote makes jsonwebtoken throw "must be an asymmetric key", which
// says nothing about what actually went wrong.
const FCM_PRIVATE_KEY = process.env.FCM_PRIVATE_KEY
  ? process.env.FCM_PRIVATE_KEY.trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n')
  : null;

const PUSH_CONFIGURED = !!(FCM_PROJECT_ID && FCM_CLIENT_EMAIL && FCM_PRIVATE_KEY);
if (!PUSH_CONFIGURED) {
  console.log('[push] FCM_PROJECT_ID / FCM_CLIENT_EMAIL / FCM_PRIVATE_KEY not set — push notifications disabled');
} else {
  // Says the vars arrived and the key is shaped like a PEM. It does NOT say the
  // credentials are good — only an exchange proves that, which GET
  // /api/admin/push/status does on demand.
  console.log(`[push] FCM configured for project ${FCM_PROJECT_ID}`);
}

// Overridable so QA can point these at a local stub instead of Google's real
// endpoints — there is no way to prove the JWT-sign-and-exchange path without
// real credentials otherwise. Ignored in production: FCM_SEND_URL would send a
// live access token (scope firebase.messaging, ~1h) as a Bearer header to
// wherever it points, and a QA override left in production config is a real
// way for that to happen by accident.
const allowUrlOverride = process.env.NODE_ENV !== 'production';
const TOKEN_URL = (allowUrlOverride && process.env.FCM_TOKEN_URL) || 'https://oauth2.googleapis.com/token';
const SEND_URL = (allowUrlOverride && process.env.FCM_SEND_URL)
  || (FCM_PROJECT_ID ? `https://fcm.googleapis.com/v1/projects/${FCM_PROJECT_ID}/messages:send` : null);

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

// Same concurrency-cap shape as runWithLimit in utils/ai.js. Copied rather
// than imported — utils/ai.js is outside this change's file ownership.
const MAX_PARALLEL_SENDS = Number(process.env.PUSH_MAX_PARALLEL) || 5;
const runWithLimit = async (items, limit, fn) => {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]);
      }
    })
  );
  return results;
};

// Cached in module scope for 55 minutes — the real token lasts ~1h, so this
// never straddles the actual expiry, and a burst of sends shares one exchange.
let cachedToken = null; // { accessToken, expiresAt }
// A batch of sends runs several `sendOne` calls concurrently (runWithLimit),
// and the very first batch always starts with a cache miss — without this,
// every one of those concurrent callers would see `cachedToken === null` and
// each fire its own token exchange. In-flight promise is shared instead.
let pendingExchange = null;
let lastFailureAt = 0;

const exchangeToken = async () => {
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign(
    { iss: FCM_CLIENT_EMAIL, scope: FCM_SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 },
    FCM_PRIVATE_KEY,
    { algorithm: 'RS256' }
  );

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    // Node's fetch has no default timeout. Without this a blackholed oauth2
    // endpoint holds the caller for minutes — and /admin/push/status is a route
    // a human sits and waits on.
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`FCM token exchange failed: ${res.status} ${await res.text()}`);
  const data = await res.json();

  // Google's own expires_in, minus a margin — assuming an hour meant a shorter
  // token would leave push dark until the assumed window ran out.
  const ttlSeconds = Number(data.expires_in) || 3600;
  cachedToken = { accessToken: data.access_token, expiresAt: Date.now() + Math.max(60, ttlSeconds - 300) * 1000 };
  return cachedToken.accessToken;
};

const getAccessToken = async () => {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.accessToken;
  // Briefly remember a failure too. Clearing the slot the moment an exchange
  // rejects meant every remaining token in the batch started its own — with
  // bad credentials, one broadcast becomes N signs and N POSTs to Google.
  if (lastFailureAt && Date.now() - lastFailureAt < 10000) throw new Error('FCM token exchange failed recently');
  if (!pendingExchange) {
    pendingExchange = exchangeToken()
      .catch(err => { lastFailureAt = Date.now(); throw err; })
      .finally(() => { pendingExchange = null; });
  }
  return pendingExchange;
};

const postMessage = async (token, message, accessToken) => fetch(SEND_URL, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
  body: JSON.stringify({ message: { token, ...message } }),
});

const sendOne = async (token, message) => {
  let res = await postMessage(token, message, await getAccessToken());
  // A rejected token means the cached one went stale early (clock drift, or a
  // revoked key). Drop it and try once more rather than staying dark for the
  // rest of the cache window.
  if (res.status === 401) {
    cachedToken = null;
    res = await postMessage(token, message, await getAccessToken());
  }
  if (res.ok) return { token, ok: true };
  const errBody = await res.json().catch(() => ({}));
  return { token, ok: false, status: errBody?.error?.status, error: errBody?.error };
};

// UNREGISTERED means the token is genuinely gone — the app was uninstalled or
// the token rotated — so the row is deleted and stops being retried.
//
// INVALID_ARGUMENT is deliberately NOT in this list. FCM returns it for a
// malformed *message* as much as a malformed token: a reserved data key, a
// payload over 4KB, an oversized title. One bad notification would fail for
// every token in the batch and take the whole device_tokens table with it —
// on the admin broadcast path, that is every user's devices at once.
const DEAD_TOKEN_STATUSES = ['UNREGISTERED'];

const sendPush = async ({ tokens, title, body, data = {} }) => {
  if (!PUSH_CONFIGURED || !tokens || !tokens.length) {
    return { sent: 0, pruned: [], failed: [], skipped: PUSH_CONFIGURED ? 'no_tokens' : 'not_configured' };
  }

  const message = {
    notification: { title, body },
    // FCM data payload values must all be strings.
    data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
  };

  const results = await runWithLimit(tokens, MAX_PARALLEL_SENDS, async (token) => {
    try {
      return await sendOne(token, message);
    } catch (err) {
      console.error('[push] send failed:', err.message);
      return { token, ok: false, error: err.message };
    }
  });

  const dead = results.filter(r => !r.ok && DEAD_TOKEN_STATUSES.includes(r.status)).map(r => r.token);
  if (dead.length) {
    const { DeviceToken } = require('../models');
    await DeviceToken.destroy({ where: { token: dead } }).catch(err => console.error('[push] token prune failed:', err.message));
  }

  // Why each token failed, not just how many did. Without this the only answer
  // a diagnostic can give is "0 sent", which is identical for an unconfigured
  // server, a message FCM rejected, and a token exchange that threw — the exact
  // ambiguity /admin/push/test exists to resolve. Additive: callers that read
  // sent/pruned are unaffected. No token values: the token is a credential, and
  // the status is what identifies the problem anyway.
  const failed = results.filter(r => !r.ok).map(r => ({
    status: r.status || 'UNKNOWN',
    error: String(r.error?.message || r.error || 'unknown error').slice(0, 200),
  }));

  return { sent: results.filter(r => r.ok).length, pruned: dead, failed };
};

// Admin-only probe. Push fails silently by design — a missing env var or a bad
// key makes every send a no-op and the only trace is a console line nobody
// reads. This answers "is push actually working" without a shell on the box.
//
// Returns booleans and shapes, never values: the client email and the private
// key must not come back over HTTP even to an admin.
const pushDiagnostics = async () => {
  const key = FCM_PRIVATE_KEY;
  const out = {
    configured: PUSH_CONFIGURED,
    project_id_set: !!FCM_PROJECT_ID,
    client_email_set: !!FCM_CLIENT_EMAIL,
    private_key_set: !!key,
    // Catches the two ways this var is usually wrong:
    //
    //  - google-services.json pasted instead of the service-account JSON, so
    //    the value is not a PEM at all;
    //  - the right key pasted into a secrets UI that collapsed its newlines.
    //    That one matters more and is far easier to miss — the header and the
    //    footer both survive, so a bare startsWith/endsWith pair calls it fine
    //    while jwt.sign rejects it. A real key is ~28 lines, so requiring a
    //    newline is what actually separates the two.
    //
    // `RSA PRIVATE KEY` is PKCS#1. Google only ever issues PKCS#8, but
    // jsonwebtoken accepts both, so a key someone ran through `openssl rsa` is
    // still valid and must not be reported as broken.
    private_key_pem_ok: !!key
      && /^-----BEGIN (RSA )?PRIVATE KEY-----/.test(key)
      && /-----END (RSA )?PRIVATE KEY-----$/.test(key.trimEnd())
      && key.includes('\n'),
    token_exchange: 'skipped',
  };
  if (!PUSH_CONFIGURED) return out;

  // Deliberately bypasses getAccessToken's cache and its failure backoff: a
  // cached token proves nothing about the credentials right now, and "failed
  // recently" is not a diagnosis.
  try {
    await exchangeToken();
    out.token_exchange = 'ok';
  } catch (err) {
    out.token_exchange = 'failed';
    // Google's reply names the problem ("Invalid JWT Signature", "Invalid
    // grant: account not found") and does not echo the assertion back. But
    // slice() keeps the START of the string, so the cap bounds length and
    // redacts nothing — check explicitly rather than leaning on the endpoint
    // staying well behaved. FCM_TOKEN_URL is overridable off production, and
    // this value leaves the process over HTTP.
    const message = String(err.message);
    const leaked = message.includes('PRIVATE KEY')
      || (FCM_CLIENT_EMAIL && message.includes(FCM_CLIENT_EMAIL));
    out.error = leaked
      ? 'Token exchange failed and the reply echoed credential material — redacted. See server logs.'
      : message.slice(0, 300);
  }
  return out;
};

module.exports = { sendPush, pushDiagnostics };
