// Which classes of an olympiad series have a paper a student can start. Pure, so the rules are testable.
//
// The catalogue entry carries `availability: { <variant>: { <class>: 'ready' | 'building' | 'unavailable' } }`
// (GET /exams/categories). The spec call for one class is fresher, so a status passed in as `fresher` wins for that class.
// Only 'ready' means a paper exists; anything else is "not available yet". The spec call is still what gates Start.

// 'ready' | 'building' | 'unavailable' | null (not known: an older server, or the read failed).
export const classStatus = (exam, variant, cls, fresher = null) => fresher || exam?.availability?.[variant]?.[cls] || null;

// { ready: [6, 7], noneReady: bool, availableNow: 'Available now: Class 6, Class 7.' | '' }.
// noneReady is only true when EVERY class has a known status and none is ready: unknown is never reported as "not available".
export const readiness = (classes, statusOf) => {
  const known = classes.map(statusOf);
  const ready = classes.filter((c, i) => known[i] === 'ready');
  return {
    ready,
    noneReady: classes.length > 0 && known.every(Boolean) && ready.length === 0,
    // Only worth saying when some classes are not available; "everything is available" is not news.
    availableNow: ready.length && ready.length < classes.length ? `Available now: ${ready.map(c => `Class ${c}`).join(', ')}.` : '',
  };
};
