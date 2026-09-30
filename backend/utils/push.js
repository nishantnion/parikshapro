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
// Pasted into Northflank with literal \n sequences — unescape on read.
const FCM_PRIVATE_KEY = process.env.FCM_PRIVATE_KEY ? process.env.FCM_PRIVATE_KEY.replace(/\\n/g, '\n') : null;

const PUSH_CONFIGURED = !!(FCM_PROJECT_ID && FCM_CLIENT_EMAIL && FCM_PRIVATE_KEY);
if (!PUSH_CONFIGURED) {
  console.log('[push] FCM_PROJECT_ID / FCM_CLIENT_EMAIL / FCM_PRIVATE_KEY not set — push notifications disabled');
}

// Overridable so QA can point these at a local stub instead of Google's real
// endpoints — there is no way to prove the JWT-sign-and-exchange path without
// real credentials otherwise.
const TOKEN_URL = process.env.FCM_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const SEND_URL = process.env.FCM_SEND_URL || (FCM_PROJECT_ID ? `https://fcm.googleapis.com/v1/projects/${FCM_PROJECT_ID}/messages:send` : null);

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
  });
  if (!res.ok) throw new Error(`FCM token exchange failed: ${res.status} ${await res.text()}`);
  const data = await res.json();

  cachedToken = { accessToken: data.access_token, expiresAt: Date.now() + 55 * 60 * 1000 };
  return cachedToken.accessToken;
};

const getAccessToken = async () => {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.accessToken;
  if (!pendingExchange) {
    pendingExchange = exchangeToken().finally(() => { pendingExchange = null; });
  }
  return pendingExchange;
};

const sendOne = async (token, message) => {
  const accessToken = await getAccessToken();
  const res = await fetch(SEND_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ message: { token, ...message } }),
  });
  if (res.ok) return { token, ok: true };
  const errBody = await res.json().catch(() => ({}));
  return { token, ok: false, status: errBody?.error?.status, error: errBody?.error };
};

// FCM returns UNREGISTERED (token no longer exists) or INVALID_ARGUMENT
// (malformed token, e.g. from a different Firebase project) for tokens that
// will never succeed again — those rows are deleted so they stop being tried.
const DEAD_TOKEN_STATUSES = ['UNREGISTERED', 'INVALID_ARGUMENT'];

const sendPush = async ({ tokens, title, body, data = {} }) => {
  if (!PUSH_CONFIGURED || !tokens || !tokens.length) return { sent: 0, pruned: [] };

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

  return { sent: results.filter(r => r.ok).length, pruned: dead };
};

module.exports = { sendPush, PUSH_CONFIGURED };
