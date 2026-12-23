// What the Android hardware Back button does on a screen that has not claimed it for itself (the exam player and
// /welcome and /intro do that in native.js). Kept free of imports so it can be exercised without a device.
//
// The four tabs are peers, not a stack: MobileShell moves between them with `replace`, so whatever sits behind
// them in history is how the student GOT here (the login form, the intro, the welcome slides). Back from a
// tab must not walk into that, it leaves the app like any Android home screen does.
export const HOME_PATHS = ['/dashboard', '/my-tests', '/analysis', '/profile'];

export const androidBackAction = (pathname, canGoBack) => {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (HOME_PATHS.includes(p)) return 'exit';
  return canGoBack ? 'back' : 'exit';
};
