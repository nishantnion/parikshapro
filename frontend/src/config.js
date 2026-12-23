import { Capacitor } from '@capacitor/core';

// Hindi is switched off across the app for now — everything runs in English.
//
// The machinery behind it still works: papers can be generated bilingually,
// and a finished paper can be translated on demand (the backend's
// /exams/attempts/:id/translate endpoint and the translateToHindi helper).
// Only the controls that expose it are hidden. Flip this to true to bring the
// language selectors and the Hindi review toggle back.
export const MULTI_LANGUAGE = false;

// Where tapping a notification should land, for both the in-app list and a
// push from the tray. Kept here because the two had drifted: the in-app map
// sent exam_reminder to /my-tests, which only lists *submitted* attempts and
// cannot start anything — the Upcoming Tests list on the dashboard is the only
// place an exam actually opens from.
// Returns null when the notification has nowhere to go (a broadcast): the list
// then renders it as plain text rather than a dead tap, and a push tap just
// opens /notifications (native.js).
export function notificationDestination(type, metadata = {}) {
  switch (type) {
    case 'result_ready': {
      // Straight to the result when we know which one, rather than a list. The
      // id is interpolated into a path that becomes window.location.href on the
      // push path, so it is shape-checked: anything else here and a value like
      // "//evil.com" would be an open redirect inside the WebView.
      const id = String(metadata.attempt_id || '');
      return /^[0-9a-f-]{36}$/i.test(id) ? `/results/${id}` : '/my-tests';
    }
    case 'system': {
      // Forum replies are sent as 'system' with the post id attached; mentor
      // request updates with mentor_request_id (audience:'admin' marks the
      // founder's own "new request" alert, which has no student screen).
      if (metadata.mentor_request_id && metadata.audience !== 'admin') return '/mentors';
      // Shape-checked like the ids above: it ends up in a path (and in window.location.href on a push tap).
      const post = String(metadata.post_id || '');
      if (/^[0-9a-f-]{36}$/i.test(post)) return `/forum/${post}`;
      // "Plan activated" confirmations carry plan_id; billing may be hidden in a Play Store build of the Android app.
      if (metadata.plan_id && BILLING_VISIBLE) return '/billing';
      return null; // broadcast / welcome: nowhere to go
    }
    case 'exam_ready':
    case 'test_unfinished': {
      // Both open the test itself: TestInstructions calls POST /exams/:id/start
      // with this id, which hands back the generated paper. test_unfinished is no
      // longer sent (a left test is finished, not resumed); old rows still route here.
      // Shape-checked for the same open-redirect reason as result_ready above.
      const id = String(metadata.scheduled_exam_id || '');
      return /^[0-9a-f-]{36}$/i.test(id) ? `/test-instructions?exam=${id}` : '/dashboard';
    }
    case 'exam_reminder':
      return '/dashboard';
    case 'contest_result':
      return '/contests';
    case 'plan_expiry':
      return BILLING_VISIBLE ? '/billing' : null; // a Play Store build of the Android app has no billing screen
    case 'referral_bonus':
    case 'badge_earned':
      return '/profile';
    default:
      return null;
  }
}

// Can this account generate a paper right now? Generation used to be allow-listed
// per user (`users.test_mode`), and Home offered every new signup a "Take a mock
// test" button that ended in a 403. The daily-quota change replaced that allow-list
// with real limits (a global ceiling, a verified email, the test balance, Easy-only
// for free accounts), so every account can ask — and the server answers with a
// specific reason (503 ceiling, 403 unverified / plan_required) that the generating screen already
// explains. Kept as a function so every call site changes in one place if a gate
// ever returns.
export const canGenerate = () => true;

// Payments return a 503 until Razorpay is live. Anything on the web that offers a purchase
// has to check this first, or a student is sent to a page that cannot sell them anything.
// Off unless VITE_PAYMENTS_LIVE is exactly 'true' at build time, so going live is an env change on Vercel (plus the backend twin
// PAYMENTS_LIVE on Northflank and the same variable for the APK build), not a code change. Set them together, after a full test-mode run.
export const PAYMENTS_LIVE = import.meta.env?.VITE_PAYMENTS_LIVE === 'true';   // `?.`: the plain-Node unit tests import this file and have no import.meta.env

// A Play Store build of the Android app sells nothing and says nothing about where to buy (Play policy: no in-app
// digital purchases through Razorpay, and no steering to another payment route). There every link to /billing is
// hidden and the route is not registered (routes.jsx). A directly distributed APK (the GitHub Actions build) sets
// VITE_ANDROID_BILLING=true and shows the same Billing screen as the web. Buying still needs PAYMENTS_LIVE.
export const IS_NATIVE = Capacitor.isNativePlatform();
export const BILLING_VISIBLE = !IS_NATIVE || import.meta.env.VITE_ANDROID_BILLING === 'true';
export const CAN_BUY = PAYMENTS_LIVE && BILLING_VISIBLE;

// A rank among 1 or 2 students is true and means nothing, so Home waits until
// there is a small cohort to be ranked in. (Percentiles have their own, higher
// bar of 20 on the backend.)
export const MIN_RANK_COHORT = 3;
