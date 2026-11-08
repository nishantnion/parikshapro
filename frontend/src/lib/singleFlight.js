// One shared in-flight promise per wrapped function: callers that arrive while it runs get the SAME promise (same result, same rejection), and it is
// cleared when it settles, so the next call starts a fresh run. Used for the 401 token refresh (api/index.js): a page that fires several requests
// at once gets several 401s, and they must share one /refresh instead of each spending (and racing on) the stored refresh token.
export const singleFlight = (fn) => {
  let inflight = null;
  return (...args) => {
    if (!inflight) inflight = Promise.resolve().then(() => fn(...args)).finally(() => { inflight = null; });
    return inflight;
  };
};
