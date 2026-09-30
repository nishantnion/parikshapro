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

module.exports = { notify };
