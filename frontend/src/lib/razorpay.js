// Razorpay Checkout options, one place. In the Android app (a WebView) Checkout only offers the installed UPI apps
// when `webview_intent: true` is passed (Razorpay docs: webview/upi-intent-android). Nothing else differs, and on
// the web the options are returned untouched (same object), so the web checkout is exactly what it was.
export const checkoutOptions = (options, isNative) => (isNative ? { ...options, webview_intent: true } : options);
