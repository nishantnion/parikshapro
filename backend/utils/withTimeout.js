// Rejects after `ms` if `p` has not settled. The underlying work cannot be cancelled; its result is simply dropped.
const withTimeout = (p, ms, msg = 'timed out') => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(t)); };
module.exports = { withTimeout };
