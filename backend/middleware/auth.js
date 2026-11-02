const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');
const { User } = require('../models');
const { tokenOf } = require('../utils/bearer');

// A deleted account (routes/account.js) keeps its row, anonymised, because payment records still
// point at it. The marker is the placeholder email it is given, on `.invalid`, a reserved TLD that
// can never receive mail, so no new column is needed. Register refuses the domain, so a live account
// can never carry it. Rows deleted before the tag existed are `deleted-<uuid>@deleted.invalid`.
const DELETED_DOMAIN = '@deleted.invalid';
const isDeleted = (u) => typeof u?.email === 'string' && u.email.toLowerCase().endsWith(DELETED_DOMAIN);
const notDeleted = { email: { [Op.notLike]: `%${DELETED_DOMAIN}` } }; // where-clause for "live accounts"

// The placeholder is `deleted-<tag>-<random>@deleted.invalid`, tag = 32 hex of HMAC-SHA256(normalised
// email). It lets /register recognise an address that deleted an account before (no fresh free tests,
// no referral bonus: delete-and-re-register must not be a credit refill) without storing the address.
// The key is derived from JWT_SECRET with a fixed label, so there is no new secret to manage; rotating
// JWT_SECRET forgets every tag (returning addresses get normal sign-up credits again). The random suffix
// keeps the column unique when the same address deletes more than once.
const tagKey = () => crypto.createHmac('sha256', process.env.JWT_SECRET || '').update('parikshapro/deleted-email-tag/v1').digest();
const deletedTag = (email) => crypto.createHmac('sha256', tagKey()).update(String(email).trim().toLowerCase()).digest('hex').slice(0, 32);
const deletedEmailFor = (email) => `deleted-${deletedTag(email)}-${crypto.randomBytes(6).toString('hex')}${DELETED_DOMAIN}`;
// The placeholder for an UNVERIFIED row that Google sign-in retires (routes/auth.js /google: nobody ever proved that address, so the row is
// cleared out of the way). Same marker domain, so isDeleted() makes its already-issued access tokens 401, but NO keyed tag: the prefix is not
// `deleted-<32 hex>-`, so deletedBefore() never matches it and the real owner of the address is not treated as a returning, gift-less address.
const retiredEmail = () => `deleted-unclaimed-${crypto.randomBytes(8).toString('hex')}${DELETED_DOMAIN}`;
const deletedBefore = async (email) => !!(await User.findOne({ where: { email: { [Op.startsWith]: `deleted-${deletedTag(email)}-` } }, attributes: ['id'] }));

// An access JWT stays cryptographically valid until it expires, so the user row is the only thing
// that can revoke it: a deleted account is rejected here on every request. `allowDeleted` is for
// DELETE /user/account alone, so a retry after a lost response is answered "already deleted".
//
// These 401s must NEVER carry a `reason`. The frontend refreshes the token and replays a 401 unless it
// is an answer with a reason (wrong_password); a reason here would stop sessions from refreshing.
const load = (allowDeleted) => async (req, res, next) => {
  try {
    const token = tokenOf(req);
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

// Superadmin only, fail closed: the role must be exactly 'superadmin' (an admin is refused, and so is anything
// unexpected). Loads the user row through `auth`, so a demoted or deleted account loses access on the next request.
const superadminAuth = async (req, res, next) => {
  await auth(req, res, () => {
    if (req.user.role !== 'superadmin') return res.status(403).json({ error: 'Superadmin access required', reason: 'superadmin_required' });
    next();
  });
};

const optionalAuth = async (req, res, next) => {
  try {
    const token = tokenOf(req);
    if (token) {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findByPk(decoded.id, { attributes: { exclude: ['password_hash', 'otp', 'refresh_token', 'reset_token'] } });
      req.user = isDeleted(user) ? null : user;
    }
  } catch {}
  next();
};

module.exports = { auth, adminAuth, superadminAuth, optionalAuth, authAllowDeleted, isDeleted, notDeleted, DELETED_DOMAIN, deletedEmailFor, retiredEmail, deletedBefore };
