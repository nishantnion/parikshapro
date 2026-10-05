const jwt = require('jsonwebtoken');
const { User } = require('../models');

// A deleted account (routes/account.js) keeps its row, anonymised, because payment records still
// point at it. The marker is the placeholder email it is given — `deleted-<uuid>@deleted.invalid`,
// a reserved TLD that can never receive mail — so no new column is needed. Register refuses the
// domain, so a live account can never carry it.
const DELETED_DOMAIN = '@deleted.invalid';
const isDeleted = (u) => typeof u?.email === 'string' && u.email.toLowerCase().endsWith(DELETED_DOMAIN);

// An access JWT stays cryptographically valid until it expires, so the user row is the only thing
// that can revoke it: a deleted account is rejected here on every request. `allowDeleted` is for
// DELETE /user/account alone, so a retry after a lost response is answered "already deleted".
const load = (allowDeleted) => async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'No token provided' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findByPk(decoded.id, {
      attributes: { exclude: ['password_hash', 'otp', 'refresh_token', 'reset_token'] }
    });
    if (!user || (!allowDeleted && isDeleted(user))) return res.status(401).json({ error: 'User not found' });
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
};
const auth = load(false);
const authAllowDeleted = load(true);

const adminAuth = async (req, res, next) => {
  await auth(req, res, () => {
    if (!['admin', 'superadmin'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    next();
  });
};

const optionalAuth = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (token) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findByPk(decoded.id, { attributes: { exclude: ['password_hash', 'otp', 'refresh_token', 'reset_token'] } });
      req.user = isDeleted(user) ? null : user;
    }
  } catch {}
  next();
};

module.exports = { auth, adminAuth, optionalAuth, authAllowDeleted, isDeleted, DELETED_DOMAIN };
