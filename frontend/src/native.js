// Android-only behaviour for the Capacitor build. Every call is a no-op on the
// web build, so importing this from main.jsx is safe for both targets.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { notificationDestination } from './config';
import { deepLinkToPath } from './lib/deepLink';
// Both of these are already in the main bundle (useAuth.jsx and friends import
// them statically), so there is no lazy-load win in dynamically importing them
// here — plain imports, unlike the native-only plugins below.
import { userAPI } from './api';
import toast from 'react-hot-toast';

const ScreenGuard = registerPlugin('ScreenGuard');

// Blocks screenshots and screen recording while an exam is open, and releases
// it afterwards so students can still share their results. Android only — the
// web build and iOS have no equivalent, and this resolves silently there.
export async function setExamScreenGuard(on) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await (on ? ScreenGuard.enable() : ScreenGuard.disable());
  } catch {
    // An older APK without the plugin — not worth interrupting the exam over
  }
}

// The key a registered FCM token is cached under locally. Needed at logout to
// tell the backend which token to drop — by then the plugin itself has moved
// on and won't hand it back to us.
const PUSH_TOKEN_KEY = 'pp_push_token';
let pushInitialized = false;
// Asked once per app launch. A denial is permanent until the user flips it in
// system settings, so re-prompting on every login is pure nagging.
let permissionDenied = false;

// Tapping a push lands in the same place the equivalent in-app notification
// does — one shared map in config.js, so the two cannot drift apart again.

// Registers this device for push and wires up the three listeners that
// matter. Safe to call more than once per page-load (login → logout → login
// without a full reload) — `unregisterPush` resets the guard below.
export async function initPush() {
  if (!Capacitor.isNativePlatform()) return;
  // A token with nobody attached to it is useless to the backend and just
  // means one more row to clean up later — only register signed-in devices.
  if (!localStorage.getItem('pp_access_token')) return;
  if (pushInitialized || permissionDenied) return;
  pushInitialized = true;

  const { PushNotifications } = await import('@capacitor/push-notifications');

  try {
    // Android 13+ (API 33) requires this at runtime; older Android grants it
    // at install time and this resolves immediately. A denial is permanent
    // until the user flips it in system settings, so ask once and drop it —
    // no in-app nagging to "enable notifications".
    const perm = await PushNotifications.requestPermissions();
    if (perm.receive !== 'granted') { permissionDenied = true; return; }
  } catch {
    pushInitialized = false;
    return; // Older APK without the plugin, or the OS refused — not fatal
  }

  PushNotifications.addListener('registration', async ({ value: token }) => {
    localStorage.setItem(PUSH_TOKEN_KEY, token);
    try {
      await userAPI.registerDevice(token);
    } catch {
      // Best-effort — FCM re-fires 'registration' on its own schedule, and
      // the next app open retries via the app-start path below.
    }
  });

  PushNotifications.addListener('registrationError', (err) => {
    // Not fatal to the app — the student just doesn't get pushes this session
    console.error('Push registration failed', err);
  });

  PushNotifications.addListener('pushNotificationReceived', (notification) => {
    // Android does not surface a tray banner while the app is foregrounded.
    // A toast substitutes for it; the sidebar's existing notification poll
    // is what actually adds the row, so there is nothing else to do here.
    toast(notification.body || notification.title || 'Naya notification aaya', { icon: '🔔' });
  });

  PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    // A full navigation, not a router push — this module has no access to
    // the app's <Router>, and the action can fire from a cold start where no
    // route tree exists yet anyway.
    // Never yank a candidate out of a live exam. The hardware back button
    // already refuses to (initNative below); a notification tap must too —
    // the answers survive, but the clock does not stop while they find their
    // way back in.
    if (window.location.pathname === '/exam') return;
    const d = action.notification?.data || {};
    window.location.href = notificationDestination(d.type, d);
  });

  try {
    await PushNotifications.register();
  } catch (err) {
    console.error('Push register() failed', err);
  }
}

// Best-effort device-token teardown so a shared phone stops receiving the
// previous user's pushes after logout. Never throws — if the DELETE fails,
// the backend's token-upsert on the next login's registration re-points the
// same row at the new user anyway, so this is a safety net, not the only guard.
export async function unregisterPush() {
  if (!Capacitor.isNativePlatform()) return;
  const token = localStorage.getItem(PUSH_TOKEN_KEY);
  if (token) {
    try {
      await userAPI.unregisterDevice(token);
    } catch {
      // See function comment — not the only guard against a stale token.
    }
  }
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await PushNotifications.removeAllListeners();
  } catch {
    // Nothing to remove listeners from if the plugin never initialised
  }
  localStorage.removeItem(PUSH_TOKEN_KEY);
  pushInitialized = false;
}

export async function initNative() {
  if (!Capacitor.isNativePlatform()) return;

  const [{ App }, { StatusBar, Style }, { SplashScreen }] = await Promise.all([
    import('@capacitor/app'),
    import('@capacitor/status-bar'),
    import('@capacitor/splash-screen'),
  ]);

  // Without this the hardware back button closes the app outright — including
  // mid-exam, which would lose the attempt.
  App.addListener('backButton', ({ canGoBack }) => {
    if (window.location.pathname === '/exam') {
      // The exam player owns this decision; let it prompt rather than leaving.
      window.dispatchEvent(new CustomEvent('android-back-during-exam'));
      return;
    }
    // A screen that owns the back gesture listens for this and calls
    // preventDefault(). Today that is only /welcome and /intro. Without it, a
    // screen like /welcome cannot stop back from dropping a brand-new account
    // onto /login, because arriving from /register makes canGoBack true.
    const handled = !window.dispatchEvent(new CustomEvent('pp-android-back', { cancelable: true }));
    if (handled) return;

    if (canGoBack) window.history.back();
    else App.exitApp();
  });

  // Verified App Links: a https link to our site (an email button) opens here
  // when the app is installed. deepLinkToPath is the allow-list — wrong host,
  // wrong scheme or a route we do not have comes back null and nothing happens.
  // A full navigation, same as a notification tap above, and for the same
  // reasons: no access to the <Router> here, and a cold start has no route tree
  // yet. A signed-out student lands on /login (ProtectedRoute does not
  // remember the target).
  const LAUNCH_KEY = 'pp_launch_url_handled';
  const openLink = (url) => {
    // Never yank a candidate out of a live exam (see the push tap above)
    if (window.location.pathname === '/exam') return;
    const path = deepLinkToPath(url);
    if (path && path !== window.location.pathname + window.location.search) window.location.href = path;
  };
  // Link tapped while the app is already running (singleTask reuses it)
  App.addListener('appUrlOpen', ({ url }) => openLink(url));
  // Link that started the app. getLaunchUrl keeps returning it for the life of
  // the process, and every full navigation above re-runs this function, so
  // without the marker a later notification tap would bounce back to the link.
  // Not awaited: a slow bridge call must not hold the splash screen up.
  App.getLaunchUrl().then((launch) => {
    if (!launch?.url || sessionStorage.getItem(LAUNCH_KEY) === launch.url) return;
    sessionStorage.setItem(LAUNCH_KEY, launch.url);
    openLink(launch.url);
  }).catch(() => {
    // Older APK without the plugin method, or storage blocked — the link just opens the app
  });

  // The app surface is light, so the status bar needs dark content on a light
  // bar. Capacitor names its styles after the BACKGROUND they are for, not the
  // content: Style.Light is "dark text for light backgrounds". The old value
  // was Style.Dark on #0a0a0f, correct for the dark app and wrong the moment
  // the surface turned white.
  try {
    await StatusBar.setStyle({ style: Style.Light });
    await StatusBar.setBackgroundColor({ color: '#F5F7FA' });
    // Keep the page below the status bar instead of painting under it
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch {
    // Not fatal — some Android builds disallow setting the bar colour
  }

  await SplashScreen.hide();
}
