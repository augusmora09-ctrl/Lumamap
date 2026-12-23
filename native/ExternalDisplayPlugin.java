package com.lumamap.app;

import android.app.Presentation;
import android.content.Context;
import android.hardware.display.DisplayManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

@CapacitorPlugin(name = "ExternalDisplay")
public class ExternalDisplayPlugin extends Plugin
        implements DisplayManager.DisplayListener {

    private DisplayManager manager;
    private MappingPresentation presentation;

    private String latestScene =
        "{\"meshes\":[],\"blackout\":false}";

    private final Handler handler =
        new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        manager = (DisplayManager)
            getContext().getSystemService(Context.DISPLAY_SERVICE);

        manager.registerDisplayListener(this, handler);
    }

    private Display findDisplay() {
        if (manager == null) return null;

        Display[] displays = manager.getDisplays(
            DisplayManager.DISPLAY_CATEGORY_PRESENTATION
        );

        return displays.length > 0 ? displays[0] : null;
    }

    @PluginMethod
    public void start(PluginCall call) {

        Display display = findDisplay();

        if (display == null) {
            JSObject result = new JSObject();
            result.put("connected", false);
            call.resolve(result);
            return;
        }

        showPresentation(display);

        JSObject result = new JSObject();
        result.put(
            "connected",
            presentation != null && presentation.isShowing()
        );
        result.put("displayName", display.getName());

        call.resolve(result);
    }

    private void showPresentation(Display display) {

        if (presentation != null) {
            presentation.dismiss();
            presentation = null;
        }

        try {
            presentation = new MappingPresentation(
                getContext(),
                display
            );

            presentation.show();
            presentation.pushScene(latestScene);

        } catch (Exception e) {
            presentation = null;
        }

        notifyStatus();
    }

    @PluginMethod
    public void update(PluginCall call) {

        JSObject scene = call.getObject("scene");

        if (scene != null) {
            latestScene = scene.toString();
        }

        handler.post(() -> {
            if (presentation != null) {
                presentation.pushScene(latestScene);
            }
        });

        call.resolve();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {

        Display display = findDisplay();

        JSObject result = new JSObject();

        result.put(
            "connected",
            presentation != null &&
            presentation.isShowing() &&
            display != null
        );

        if (display != null) {
            result.put("displayName", display.getName());
        }

        call.resolve(result);
    }

    private void notifyStatus() {

        Display display = findDisplay();

        JSObject result = new JSObject();

        result.put(
            "connected",
            presentation != null &&
            presentation.isShowing() &&
            display != null
        );

        if (display != null) {
            result.put("displayName", display.getName());
        }

        notifyListeners("displayStatus", result);
    }

    @Override
    public void onDisplayAdded(int id) {
        Display display = findDisplay();

        if (display != null) {
            showPresentation(display);
        }

        notifyStatus();
    }

    @Override
    public void onDisplayRemoved(int id) {

        if (presentation != null &&
            presentation.getDisplay().getDisplayId() == id) {

            presentation.dismiss();
            presentation = null;
        }

        notifyStatus();
    }

    @Override
    public void onDisplayChanged(int id) {
        Display display = findDisplay();

        if (display != null &&
            (presentation == null || !presentation.isShowing())) {
            showPresentation(display);
        }

        notifyStatus();
    }

    @Override
    protected void handleOnDestroy() {

        if (manager != null) {
            manager.unregisterDisplayListener(this);
        }

        if (presentation != null) {
            presentation.dismiss();
            presentation = null;
        }

        super.handleOnDestroy();
    }

    private static class MappingPresentation
            extends Presentation {

        private WebView webView;

        MappingPresentation(Context context, Display display) {
            super(context, display);
        }

        @Override
        protected void onCreate(Bundle savedInstanceState) {

            super.onCreate(savedInstanceState);

            getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_FULLSCREEN,
                WindowManager.LayoutParams.FLAG_FULLSCREEN
            );

            getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_FULLSCREEN |
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION |
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            );

            webView = new WebView(getContext());

            webView.setBackgroundColor(
                android.graphics.Color.BLACK
            );

            webView.getSettings().setJavaScriptEnabled(true);
            webView.getSettings().setDomStorageEnabled(true);

            webView.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(
                    WebView view,
                    String url
                ) {
                    pushScene(latestScene);
                }
            });

            setContentView(webView);

            webView.loadUrl(
                "file:///android_asset/public/projection.html"
            );
        }

        private String latestScene =
            "{\"meshes\":[],\"blackout\":false}";

        void pushScene(String json) {

            latestScene = json;

            if (webView == null) return;

            String quoted = JSONObject.quote(json);

            webView.post(() -> {

                if (webView != null) {

                    webView.evaluateJavascript(
                        "window.setProjectionData && " +
                        "window.setProjectionData(JSON.parse(" +
                        quoted + "));",
                        null
                    );
                }
            });
        }

        @Override
        protected void onStop() {
            super.onStop();
        }
    }
}
