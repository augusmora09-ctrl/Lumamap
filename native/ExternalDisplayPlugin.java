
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
import android.widget.Toast;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;
import org.json.JSONArray;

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

        if (manager != null) {
            manager.registerDisplayListener(this, handler);
        }
    }

    // Busca una pantalla externa compatible.
    private Display findDisplay() {
        if (manager == null) return null;

        Display[] displays = manager.getDisplays(
            DisplayManager.DISPLAY_CATEGORY_PRESENTATION
        );

        for (Display display : displays) {
            if (display.isValid()) return display;
        }

        // Si no aparece como PRESENTATION, busca otras pantallas.
        Display[] allDisplays = manager.getDisplays();

        for (Display display : allDisplays) {
            if (display.isValid() &&
                display.getDisplayId() != Display.DEFAULT_DISPLAY) {
                return display;
            }
        }

        return null;
    }

    // Devuelve información de todas las pantallas detectadas.
    @PluginMethod
    public void listDisplays(PluginCall call) {

        JSONArray array = new JSONArray();

        if (manager != null) {
            for (Display display : manager.getDisplays()) {

                JSONObject item = new JSONObject();

                try {
                    item.put("id", display.getDisplayId());
                    item.put("name", display.getName());
                    item.put("flags", display.getFlags());
                    item.put("state", display.getState());
                    item.put("valid", display.isValid());
                    item.put(
                        "presentation",
                        (display.getFlags() &
                        Display.FLAG_PRESENTATION) != 0
                    );

                    array.put(item);

                } catch (Exception e) {
                    // Continúa con la siguiente pantalla.
                }
            }
        }

        JSObject result = new JSObject();
        result.put("displays", array);

        call.resolve(result);
    }

    @PluginMethod
    public void start(PluginCall call) {

        Display[] allDisplays = manager != null
            ? manager.getDisplays()
            : new Display[0];

        Display display = findDisplay();

        JSObject result = new JSObject();
        JSONArray array = new JSONArray();

        for (Display d : allDisplays) {
            JSONObject item = new JSONObject();

            try {
                item.put("id", d.getDisplayId());
                item.put("name", d.getName());
                item.put("flags", d.getFlags());
                item.put("state", d.getState());
                item.put("valid", d.isValid());
                item.put(
                    "presentation",
                    (d.getFlags() & Display.FLAG_PRESENTATION) != 0
                );
                array.put(item);
            } catch (Exception e) {
                // Ignora entradas no disponibles.
            }
        }

        result.put("displays", array);

        if (display == null) {
            result.put("connected", false);

            Toast.makeText(
                getContext(),
                "No se detectaron pantallas externas",
                Toast.LENGTH_LONG
            ).show();

            call.resolve(result);
            return;
        }

        boolean opened = showPresentation(display);

        result.put("connected", opened);
        result.put("displayName", display.getName());
        result.put("displayId", display.getDisplayId());

        call.resolve(result);
    }

    private boolean showPresentation(Display display) {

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

            notifyStatus();
            return presentation.isShowing();

        } catch (Exception e) {
            presentation = null;
            notifyStatus();
            return false;
        }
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
            presentation.isShowing()
        );

        if (display != null) {
            result.put("displayName", display.getName());
            result.put("displayId", display.getDisplayId());
        }

        call.resolve(result);
    }

    private void notifyStatus() {

        Display display = findDisplay();

        JSObject result = new JSObject();

        result.put(
            "connected",
            presentation != null &&
            presentation.isShowing()
        );

        if (display != null) {
            result.put("displayName", display.getName());
            result.put("displayId", display.getDisplayId());
        }

        notifyListeners("displayStatus", result);
    }

    @Override
    public void onDisplayAdded(int id) {
        handler.post(() -> {
            Display display = findDisplay();

            if (display != null) {
                showPresentation(display);
            }

            notifyStatus();
        });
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
        handler.post(() -> {
            Display display = findDisplay();

            if (display != null &&
                (presentation == null || !presentation.isShowing())) {
                showPresentation(display);
            }

            notifyStatus();
        });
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

        private String latestScene =
            "{\"meshes\":[],\"blackout\":false}";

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
