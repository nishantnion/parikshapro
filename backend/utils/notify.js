// The one place the rest of the app should call instead of Notification.create
// directly — writes the in-app row exactly as before, and additionally fires a
// push to every device the user has registered. A push failure (missing FCM
// env vars, a dead token, a network error) is caught and logged here; it must
// never roll back the Notification row or 500 the request that triggered it.
const { Notification, DeviceToken } = require('../models');
const { sendPush } = require('./push');

const notify = async ({ user_id, type, title, body, metadata = {}, push = true }) => {
  const notification = await Notification.create({ user_id, type, title, body, metadata });

  // Deliberately not awaited. The in-app row is what the caller depends on;
  // the push is best-effort, and an FCM round trip on the critical path would
  // add latency to every request that happens to produce a notification (a
  // forum reply, a submitted exam). The process is long-lived, so the promise
  // still runs to completion — it just doesn't hold the response.
  if (push) {
    DeviceToken.findAll({ where: { user_id }, attributes: ['token'] })
      .then(devices => devices.length && sendPush({ tokens: devices.map(d => d.token), title, body, data: { type, ...metadata } }))
      .catch(err => console.error('[notify] push failed:', err.message));
  }

  return notification;
};

// Batched twin of notify() for cron jobs that fan out to many users. One
// bulkCreate for the in-app rows and ONE token query for everyone — a notify()
// per user is N inserts + N token lookups against a 5-connection pool (the shape
// the admin broadcast had to be rewritten away from). The rows are written
// FIRST and awaited: callers use "a row exists" as their once-only guard, so a
// push must never go out for a notification that has no row. FCM has no
// per-user bodies in one call, so users with an identical message share a
// sendPush, and the distinct messages go out five at a time, unawaited.
const notifyMany = async (items) => {
  if (!items.length) return [];
  const rows = await Notification.bulkCreate(items.map(({ user_id, type, title, body, metadata = {} }) => ({ user_id, type, title, body, metadata })));
  DeviceToken.findAll({ where: { user_id: [...new Set(items.map(i => i.user_id))] }, attributes: ['user_id', 'token'] })
    .then(async (devices) => {
      const tokensOf = {};
      devices.forEach(d => { (tokensOf[d.user_id] = tokensOf[d.user_id] || []).push(d.token); });
      const groups = new Map();
      items.forEach(({ user_id, type, title, body, metadata = {} }) => {
        if (!tokensOf[user_id]) return;
        const key = JSON.stringify([type, title, body, metadata]);
        if (!groups.has(key)) groups.set(key, { title, body, data: { type, ...metadata }, tokens: [] });
        groups.get(key).tokens.push(...tokensOf[user_id]);
      });
      const list = [...groups.values()];
      for (let i = 0; i < list.length; i += 5) await Promise.all(list.slice(i, i + 5).map(g => sendPush(g).catch(err => console.error('[notifyMany] push failed:', err.message))));
    })
    .catch(err => console.error('[notifyMany] push failed:', err.message));
  return rows;
};

module.exports = { notify, notifyMany };
