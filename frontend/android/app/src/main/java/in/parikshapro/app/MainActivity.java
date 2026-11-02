package in.parikshapro.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    // Screenshot blocking is switched on by the exam player and off again when
    // it closes, rather than being set for the whole app — see ScreenGuardPlugin.
    registerPlugin(ScreenGuardPlugin.class);
    super.onCreate(savedInstanceState);
    // UPI apps from inside Razorpay Checkout — see UpiWebViewClient. Everything else behaves as Capacitor's own client.
    getBridge().setWebViewClient(new UpiWebViewClient(getBridge()));
  }
}
