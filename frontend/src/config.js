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
    case 'system':
      // Forum replies are sent as 'system' with the post id attached; mentor
      // request updates with mentor_request_id (audience:'admin' marks the
      // founder's own "new request" alert, which has no student screen).
      if (metadata.mentor_request_id && metadata.audience !== 'admin') return '/mentors';
      return metadata.post_id ? '/forum' : '/notifications';
    case 'exam_ready':
    case 'test_unfinished': {
      // Both open the test itself: TestInstructions calls POST /exams/:id/start
      // with this id, which hands back the generated paper (exam_ready) or the
      // saved in-progress attempt with its answers (test_unfinished). Shape-
      // checked for the same open-redirect reason as result_ready above.
      const id = String(metadata.scheduled_exam_id || '');
      return /^[0-9a-f-]{36}$/i.test(id) ? `/test-instructions?exam=${id}` : '/dashboard';
    }
    case 'exam_reminder':
      return '/dashboard';
    case 'contest_result':
      return '/contests';
    case 'plan_expiry':
      return '/billing';
    case 'referral_bonus':
    case 'badge_earned':
      return '/profile';
    default:
      return '/notifications';
  }
}
