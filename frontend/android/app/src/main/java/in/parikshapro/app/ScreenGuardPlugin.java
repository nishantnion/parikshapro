package in.parikshapro.app;

import android.view.WindowManager;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Lets the exam player turn FLAG_SECURE on and off.
//
// FLAG_SECURE blocks screenshots (they come out black), blocks screen
// recording, and hides the app in the Recents thumbnail. That is what we want
// during an exam and nowhere else — a student sharing a screenshot of their
// result is free marketing, and the founder needs to be able to screenshot the
// app to report bugs.
//
// Android only. There is no equivalent on the web build or on iOS.
@CapacitorPlugin(name = "ScreenGuard")
public class ScreenGuardPlugin extends Plugin {

  @PluginMethod
  public void enable(PluginCall call) {
    getActivity().runOnUiThread(() -> getActivity().getWindow().setFlags(
        WindowManager.LayoutParams.FLAG_SECURE,
        WindowManager.LayoutParams.FLAG_SECURE));
    call.resolve();
  }

  @PluginMethod
  public void disable(PluginCall call) {
    getActivity().runOnUiThread(() -> getActivity().getWindow().clearFlags(
        WindowManager.LayoutParams.FLAG_SECURE));
    call.resolve();
  }
}
