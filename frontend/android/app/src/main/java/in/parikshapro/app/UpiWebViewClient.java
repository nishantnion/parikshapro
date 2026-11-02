package in.parikshapro.app;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

import java.net.URISyntaxException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Razorpay Checkout runs inside the WebView and hands a UPI payment to the phone's UPI apps by navigating (in the
 * main frame or in its iframe) to a upi:/app-scheme/intent: URL. Capacitor's default client treats every off-origin
 * URL as "open in whatever handles it", with no allow-list, no NEW_TASK flag and no catch for SecurityException,
 * and it cannot resolve intent: URLs at all. This client takes over only the UPI schemes below; every other URL
 * (including every http/https, file:, content:, javascript:, market: ...) goes to Capacitor unchanged.
 */
public class UpiWebViewClient extends BridgeWebViewClient {
  // Schemes a UPI app registers for a payment request. "intent" is handled separately (sanitised below).
  private static final Set<String> SCHEMES = new HashSet<>(Arrays.asList(
      "upi", "tez", "gpay", "phonepe", "paytmmp", "bhim", "credpay"));
  private static final String FALLBACK_EXTRA = "browser_fallback_url";

  private final Context context;

  public UpiWebViewClient(Bridge bridge) {
    super(bridge);
    this.context = bridge.getContext();
  }

  @Override
  public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
    // Fires for the main frame and for sub-frames (the Checkout iframe), so no isForMainFrame() check on purpose.
    Uri url = request.getUrl();
    String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase(Locale.ROOT);
    if (SCHEMES.contains(scheme)) {
      Intent i = new Intent(Intent.ACTION_VIEW, url);
      i.addCategory(Intent.CATEGORY_BROWSABLE);
      start(i);
      return true;
    }
    if (scheme.equals("intent")) {
      openIntentUrl(url.toString());
      return true;
    }
    return super.shouldOverrideUrlLoading(view, request);
  }

  private void openIntentUrl(String url) {
    Intent i;
    try {
      i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
    } catch (URISyntaxException | RuntimeException e) {
      return;
    }
    // Read the fallback before extras are dropped; only an https one is ever used.
    String fallback = i.getStringExtra(FALLBACK_EXTRA);
    Uri data = i.getData();
    String scheme = data == null || data.getScheme() == null ? "" : data.getScheme().toLowerCase(Locale.ROOT);
    // Only a UPI-scheme payload, and never one aimed at this app.
    boolean ok = SCHEMES.contains(scheme) && !context.getPackageName().equals(i.getPackage());
    if (ok) {
      i.setComponent(null);
      i.setSelector(null);
      i.replaceExtras((Bundle) null);
      i.setAction(Intent.ACTION_VIEW);
      i.addCategory(Intent.CATEGORY_BROWSABLE);
      if (start(i)) return;
    }
    if (fallback != null && fallback.regionMatches(true, 0, "https://", 0, 8)) {
      Intent f = new Intent(Intent.ACTION_VIEW, Uri.parse(fallback));
      f.addCategory(Intent.CATEGORY_BROWSABLE);
      start(f);
    }
  }

  private boolean start(Intent i) {
    i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK); // replaces any flags that came in with an intent: URL
    try {
      context.startActivity(i);
      return true;
    } catch (ActivityNotFoundException | SecurityException e) {
      return false; // no UPI app for it: Checkout shows its own failure/retry state
    }
  }
}
