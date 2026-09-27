// Android-only behaviour for the Capacitor build. Every call is a no-op on the
// web build, so importing this from main.jsx is safe for both targets.
import { Capacitor, registerPlugin } from '@capacitor/core';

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
    if (canGoBack) window.history.back();
    else App.exitApp();
  });

  // The app is dark-themed, so the status bar needs light content on a dark bar
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#0a0a0f' });
    // Keep the page below the status bar instead of painting under it
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch {
    // Not fatal — some Android builds disallow setting the bar colour
  }

  await SplashScreen.hide();
}
