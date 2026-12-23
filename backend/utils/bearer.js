// The ONE way a request's token is read, shared by the auth middleware and the rate limiters. They must agree: if auth accepts `Authorization: x <jwt>`
// but a limiter only recognises `Bearer <jwt>`, that request is authenticated yet keyed by IP, and a per-user limit can be sidestepped by changing the scheme word.
const tokenOf = (req) => (req.headers.authorization || '').split(' ')[1];
module.exports = { tokenOf };
