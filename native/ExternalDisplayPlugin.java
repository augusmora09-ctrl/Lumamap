
package com.lumamap.app;

import android.app.Presentation;
import android.content.Context;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;

import java.io.OutputStream;
import android.content.DialogInterface;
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
import org.json.JSONArray;

@CapacitorPlugin(name = "ExternalDisplay")
public class ExternalDisplayPlugin extends Plugin
        implements DisplayManager.DisplayListener {

    private DisplayManager manager;
    private MappingPresentation presentation;

    private String latestScene =
        "{\"meshes\":[],\"blackout\":false}";

    private String lastError = "";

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

    private Display findDisplay() {

        if (manager == null) return null;

        Display[] displays = manager.getDisplays(
            DisplayManager.DISPLAY_CATEGORY_PRESENTATION
        );

        for (Display display : displays) {
            if (display.isValid() &&
                (display.getFlags() & Display.FLAG_PRESENTATION) != 0) {
                return display;
            }
        }

        return null;
    }


    @PluginMethod
    public void savePng(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            JSObject result = new JSObject();
            result.put("saved", false);
            result.put("error", "Guardar en galería requiere Android 10 o superior.");
            call.resolve(result);
            return;
        }

        String dataUrl = call.getString("dataUrl");
        String filename = call.getString("filename", "lumamap-plano.png");

        if (dataUrl == null || !dataUrl.startsWith("data:image/png;base64,")) {
            JSObject result = new JSObject();
            result.put("saved", false);
            result.put("error", "Los datos PNG no son válidos.");
            call.resolve(result);
            return;
        }

        Uri imageUri = null;

        try {
            String encoded = dataUrl.substring(dataUrl.indexOf(",") + 1);
            byte[] imageBytes = Base64.decode(encoded, Base64.DEFAULT);

            // Evita nombres de archivo con rutas o caracteres problemáticos.
            filename = filename.replaceAll("[^A-Za-z0-9._-]", "_");
            if (!filename.toLowerCase().endsWith(".png")) {
                filename += ".png";
            }

            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, filename);
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            values.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/LumaMap");
            values.put(MediaStore.Images.Media.IS_PENDING, 1);

            imageUri = getContext().getContentResolver().insert(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                values
            );

            if (imageUri == null) {
                throw new Exception("Android no pudo crear el archivo de imagen.");
            }

            try (OutputStream output = getContext()
                    .getContentResolver().openOutputStream(imageUri)) {
                if (output == null) {
                    throw new Exception("No se pudo abrir el archivo de destino.");
                }
                output.write(imageBytes);
                output.flush();
            }

            ContentValues completed = new ContentValues();
            completed.put(MediaStore.Images.Media.IS_PENDING, 0);

            getContext().getContentResolver().update(
                imageUri,
                completed,
                null,
                null
            );

            JSObject result = new JSObject();
            result.put("saved", true);
            result.put("uri", imageUri.toString());
            call.resolve(result);

        } catch (Exception e) {
            if (imageUri != null) {
                try {
                    getContext().getContentResolver().delete(imageUri, null, null);
                } catch (Exception ignored) {
                }
            }

            JSObject result = new JSObject();
            result.put("saved", false);
            result.put("error", e.getMessage() == null
                ? e.getClass().getSimpleName()
                : e.getMessage());
            call.resolve(result);
        }
    }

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
                    android.util.Log.e(
                        "LumaMap",
                        "Error leyendo pantalla",
                        e
                    );
                }
            }
        }

        JSObject result = new JSObject();
        result.put("displays", array);

        call.resolve(result);
    }

    @PluginMethod
    public void start(PluginCall call) {

        handler.post(() -> {

            JSObject result = new JSObject();

            Display display = findDisplay();

            if (display == null) {
                result.put("connected", false);
                result.put(
                    "error",
                    "No se encontró una pantalla compatible."
                );

                call.resolve(result);
                return;
            }

            boolean opened = showPresentation(display);

            result.put("connected", opened);
            result.put("displayName", display.getName());
            result.put("displayId", display.getDisplayId());
            result.put("error", lastError);

            call.resolve(result);
        });
    }

    private boolean showPresentation(Display display) {

        lastError = "";

        if (display == null || !display.isValid()) {
            lastError = "La pantalla no está disponible.";
            return false;
        }

        // Si ya existe una presentación en esa pantalla,
        // reutilizarla en lugar de cerrarla y crear otra.

        if (presentation != null) {

            try {
                if (presentation.isShowing() &&
                    presentation.getDisplay().getDisplayId()
                    == display.getDisplayId()) {

                    presentation.pushScene(latestScene);
                    return true;
                }

                presentation.dismiss();

            } catch (Exception e) {
                android.util.Log.e(
                    "LumaMap",
                    "Error cerrando presentación anterior",
                    e
                );
            }

            presentation = null;
        }

        try {

            MappingPresentation candidate =
                new MappingPresentation(getContext(), display);

            candidate.setOnDismissListener(dialog -> {

                if (presentation == candidate) {
                    presentation = null;
                }

                notifyStatus();
            });

            presentation = candidate;

            candidate.show();

            candidate.pushScene(latestScene);

            notifyStatus();

            return candidate.isShowing();

        } catch (Exception e) {

            lastError =
                e.getClass().getSimpleName() +
                ": " +
                String.valueOf(e.getMessage());

            android.util.Log.e(
                "LumaMap",
                "No se pudo abrir la presentación",
                e
            );

            if (presentation != null) {
                try {
                    if (presentation.isShowing()) {
                        presentation.dismiss();
                    }
                } catch (Exception ignored) {
                }
            }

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
            if (presentation != null &&
                presentation.isShowing()) {
                presentation.pushScene(latestScene);
            }
        });

        call.resolve();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {

        JSObject result = new JSObject();

        result.put(
            "connected",
            presentation != null &&
            presentation.isShowing()
        );

        result.put("error", lastError);

        Display display = findDisplay();

        if (display != null) {
            result.put("displayName", display.getName());
            result.put("displayId", display.getDisplayId());
        }

        call.resolve(result);
    }

    private void notifyStatus() {

        JSObject result = new JSObject();

        result.put(
            "connected",
            presentation != null &&
            presentation.isShowing()
        );

        result.put("error", lastError);

        Display display = findDisplay();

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

        handler.post(() -> {

            if (presentation != null &&
                presentation.getDisplay().getDisplayId() == id) {

                try {
                    presentation.dismiss();
                } catch (Exception e) {
                    android.util.Log.e(
                        "LumaMap",
                        "Error cerrando pantalla",
                        e
                    );
                }

                presentation = null;
            }

            notifyStatus();
        });
    }

    @Override
    public void onDisplayChanged(int id) {

        handler.post(() -> {

            Display display = findDisplay();

            if (display != null &&
                (presentation == null ||
                !presentation.isShowing())) {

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
            try {
                presentation.dismiss();
            } catch (Exception e) {
                android.util.Log.e(
                    "LumaMap",
                    "Error al destruir presentación",
                    e
                );
            }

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