# UPI apps in the Android app (Razorpay inside the WebView)

## The problem

In the directly installed APK, Razorpay Checkout opened but did not offer PhonePe, Google Pay, Paytm and the other UPI apps on the phone.

## What was changed

1. `frontend/src/lib/razorpay.js` (used by `Billing.jsx` and `Contests.jsx`): in the app only, Checkout gets one extra option, `webview_intent: true`. Razorpay's WebView docs say this is what turns on UPI intent. On the web the options are exactly the same as before. The `handler` and the `/payments/verify` call are untouched.
2. `AndroidManifest.xml`: a `<queries>` block. Since Android 11 an app cannot see other apps unless it asks. It asks for "any app that handles `upi:`" plus these packages: Google Pay `com.google.android.apps.nbu.paisa.user`, PhonePe `com.phonepe.app`, Paytm `net.one97.paytm`, BHIM `in.org.npci.upiapp`, CRED `com.dreamplug.androidapp`, Amazon `in.amazon.mShop.android.shopping`, WhatsApp `com.whatsapp`. All were checked against their Google Play listing. MobiKwik (`com.mobikwik_new`) was left out because that listing could not be confirmed. The `upi:` entry already finds MobiKwik if it is installed.
3. `UpiWebViewClient.java` (set in `MainActivity`): when Checkout (or its iframe) opens a UPI link, the app starts the UPI app. It handles only these schemes: `upi`, `tez`, `gpay`, `phonepe`, `paytmmp`, `bhim`, `credpay`, and `intent:` links. `intent:` links are cleaned first: the target component, selector, extras and flags are dropped, the link must carry one of the schemes above, it can never point at this app, and a `browser_fallback_url` is used only if it is `https`. Every other link goes to Capacitor's normal code unchanged. No WebView setting was widened and no JavaScript interface was added.

Why the custom client: Capacitor's default already tries to open any off-site link with another app, but it has no allow-list, cannot read `intent:` links and does not catch every error. We replaced that for UPI links only.

Not added on purpose: `callback_url` with `redirect: true`. It would send the whole app to another page after payment and needs a new server endpoint. The existing `handler` callback already tells us when the payment is done. `modal`/`retry` options are also not needed for UPI per the docs.

## How to test on a phone

1. Install the APK from the branch's Android workflow run (Actions, `android.yml`, artifact).
2. Open the app, log in, go to Billing.
3. Pick the Rs 19 pack and tap buy.
4. Expected: Checkout opens and, under UPI, shows the UPI apps installed on the phone.
5. Choose an app, pay. You should return to RankDesk and see the pack activated.
6. Refund the Rs 19 payment from the Razorpay dashboard.
7. Also try card, netbanking and UPI-ID (collect) once, to confirm they still work.

## If it still fails, send back

- The exact screen (a photo of the phone is fine) and what you tapped.
- Phone model and Android version.
- Which UPI app you chose and whether it opened at all.

## Known limits

- This was not tested with a real payment by the developer; only a phone can confirm it.
- Razorpay itself recommends its native Android SDK instead of the WebView. We chose the WebView first because no tested Capacitor 8 Razorpay plugin is known.
- Methods that need a file download, such as bank transfer, do not work in a WebView.
- If the chosen UPI app is not installed, nothing opens and Checkout shows its own failure or retry state.
