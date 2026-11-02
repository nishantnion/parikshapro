import { idTokenFrom, NO_ID_TOKEN } from './googleSignIn';

// Opens the Android Google account chooser (Credential Manager) and returns a Google ID token whose audience is the WEB client id.
// Only imported from GoogleButton's native branch, and the plugin itself is imported on first tap, so the web never loads it.
// Rejects with the plugin's { message, code } (see nativeGoogleErrorMessage), or with code NO_ID_TOKEN. This code never logs the token; Capacitor's bridge logging is off (capacitor.config.json). The plugin's own native log lines are outside our control.
let ready = null;
export async function nativeGoogleIdToken(webClientId) {
  const { SocialLogin } = await import('@capgo/capacitor-social-login');
  // initialize() once per app start. skipAuthOnlyAuthorizationAfterSignIn: all we want is the ID token (sign-in only, no Google API scopes),
  // and the stock MainActivity cannot route the extra authorization screen the plugin would otherwise start.
  if (!ready) ready = SocialLogin.initialize({ google: { webClientId: webClientId.trim(), mode: 'online', skipAuthOnlyAuthorizationAfterSignIn: true } }).catch((e) => { ready = null; throw e; });
  await ready;
  const res = await SocialLogin.login({ provider: 'google', options: { style: 'standard' } });
  const idToken = idTokenFrom(res);
  // Do not leave Google's tokens in the plugin's storage, or the account pre-selected: the next tap shows the chooser again. Best effort.
  SocialLogin.logout({ provider: 'google' }).catch(() => {});
  if (!idToken) throw Object.assign(new Error('no id token'), { code: NO_ID_TOKEN });
  return idToken;
}
