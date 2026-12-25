// The ONE way a request's token is read, shared by the auth middleware and the rate limiters. They must agree: if auth accepts `Authorization: x <jwt>`
// but a limiter only recognises `Bearer <jwt>`, that request is authenticated yet keyed by IP, and a per-user limit can be sidestepped by changing the scheme word.
const tokenOf = (req) => (req.headers.authorization || '').split(' ')[1];
const jwt = require('jsonwebtoken');
// The ONE way an ACCESS token is verified. The algorithm is pinned (never taken from the token header: no "none", no RS/HS confusion), and a
// REFRESH token (it carries `rem`) is refused even if the two secrets were ever configured equal, so a 60-day refresh token can never act as a 1-hour access token.
const verifyAccess = (token) => { const d = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }); if (d.rem !== undefined) throw new jwt.JsonWebTokenError('not an access token'); return d; };
module.exports = { tokenOf, verifyAccess };
