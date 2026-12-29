package io.github.davissribeiro.hubia;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String APP_HOST = "hubia.local";
    private static final String APP_START_URL = "https://" + APP_HOST + "/index.html";
    private static final String ASSET_PREFIX = "www/";

    private static volatile WeakReference<MainActivity> activeInstance = new WeakReference<>(null);

    private WebView webView;
    private ApkInstallerManager installerManager;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = new WeakReference<>(this);
        installerManager = new ApkInstallerManager(this);

        webView = new WebView(this);
        webView.setFitsSystemWindows(true);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setBackgroundColor(Color.WHITE);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new AndroidBridge(this), "AndroidBridge");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new LocalAssetWebViewClient());

        setContentView(webView);
        applySystemBarsTheme(false);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(APP_START_URL);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        activeInstance = new WeakReference<>(this);
        if (installerManager != null) {
            installerManager.resumePendingIfAllowed(this);
        }
        if (webView != null) {
            webView.evaluateJavascript(
                    "if (window.hubOnResume) { window.hubOnResume(); }",
                    null
            );
        }
    }

    @Override
    protected void onDestroy() {
        if (activeInstance.get() == this) {
            activeInstance = new WeakReference<>(null);
        }
        if (installerManager != null) {
            installerManager.shutdown();
        }
        super.onDestroy();
    }

    static void dispatchInstallEvent(
            String appId,
            String status,
            int progress,
            long downloadedBytes,
            long totalBytes,
            String message
    ) {
        MainActivity activity = activeInstance.get();
        if (activity == null || activity.isFinishing()) return;
        activity.runOnUiThread(() -> {
            if (activity.webView == null) return;
            try {
                JSONObject payload = new JSONObject();
                payload.put("appId", appId != null ? appId : "");
                payload.put("status", status != null ? status : "");
                payload.put("progress", progress);
                payload.put("downloadedBytes", downloadedBytes);
                payload.put("totalBytes", totalBytes);
                payload.put("message", message != null ? message : "");
                String js = "if (window.hubInstallEvent) { window.hubInstallEvent("
                        + payload.toString() + "); }";
                activity.webView.evaluateJavascript(js, null);
            } catch (Exception ignored) {
            }
        });
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){ return window.hubGoBack ? window.hubGoBack() : false; })()",
                    value -> {
                        if (!"true".equals(value)) {
                            if (webView.canGoBack()) {
                                webView.goBack();
                            } else {
                                MainActivity.super.onBackPressed();
                            }
                        }
                    }
            );
        } else {
            super.onBackPressed();
        }
    }

    private void applySystemBarsTheme(boolean isDark) {
        runOnUiThread(() -> {
            int bgColor = isDark ? Color.parseColor("#131416") : Color.WHITE;
            webView.setBackgroundColor(bgColor);

            Window window = getWindow();
            window.getDecorView().setBackgroundColor(bgColor);
            window.setStatusBarColor(bgColor);
            window.setNavigationBarColor(bgColor);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                WindowInsetsController controller = window.getInsetsController();
                if (controller != null) {
                    int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    controller.setSystemBarsAppearance(isDark ? 0 : flags, flags);
                }
            } else {
                int vis = window.getDecorView().getSystemUiVisibility();
                if (isDark) {
                    vis &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vis &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    }
                } else {
                    vis |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vis |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    }
                }
                window.getDecorView().setSystemUiVisibility(vis);
            }
        });
    }

    private void openExternalUrl(String url) {
        if (!isSafeHttpUrl(url)) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Nenhum navegador encontrado", Toast.LENGTH_SHORT).show();
        }
    }

    private void startApkDownload(String url, String filename) {
        if (!isSafeHttpUrl(url)) return;
        try {
            String safeName = (filename == null || filename.trim().isEmpty())
                    ? "app.apk"
                    : filename.replaceAll("[^a-zA-Z0-9._-]", "_");
            if (!safeName.toLowerCase().endsWith(".apk")) {
                safeName += ".apk";
            }

            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            request.setTitle(safeName);
            request.setDescription("Baixando APK pelo Hub IA");
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
            );
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName);

            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) {
                dm.enqueue(request);
            } else {
                openExternalUrl(url);
            }
        } catch (Exception e) {
            openExternalUrl(url);
        }
    }

    private void shareText(String title, String text, String url) {
        try {
            String body = (text != null && !text.isEmpty() ? text + "\n" : "")
                    + (url != null ? url : "");
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("text/plain");
            sendIntent.putExtra(Intent.EXTRA_SUBJECT, title != null ? title : "Hub IA");
            sendIntent.putExtra(Intent.EXTRA_TEXT, body.trim());
            startActivity(Intent.createChooser(sendIntent, "Compartilhar"));
        } catch (Exception ignored) {
        }
    }

    private static boolean isSafeHttpUrl(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();
        return "https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme);
    }

    private static String guessMimeType(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".js")) return "application/javascript";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private class LocalAssetWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (APP_HOST.equalsIgnoreCase(uri.getHost())) {
                String path = uri.getPath();
                if (path == null || path.isEmpty() || "/".equals(path)) {
                    path = "/index.html";
                }
                if (path.startsWith("/")) {
                    path = path.substring(1);
                }
                if (path.contains("..")) {
                    return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null, null);
                }
                try {
                    InputStream is = getAssets().open(ASSET_PREFIX + path);
                    String mime = guessMimeType(path);
                    String encoding = mime.startsWith("text/")
                            || mime.contains("json")
                            || mime.contains("javascript")
                            || mime.contains("svg")
                            ? "UTF-8"
                            : null;
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Cache-Control", "no-cache");
                    return new WebResourceResponse(mime, encoding, 200, "OK", headers, is);
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
                }
            }
            return super.shouldInterceptRequest(view, request);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (APP_HOST.equalsIgnoreCase(uri.getHost())) {
                return false;
            }
            openExternalUrl(uri.toString());
            return true;
        }
    }

    private String getInstalledAppInfoJson(String packageName) {
        JSONObject result = new JSONObject();
        try {
            if (packageName == null || packageName.trim().isEmpty()) {
                result.put("installed", false);
                return result.toString();
            }
            String pkg = packageName.trim();
            PackageManager pm = getPackageManager();
            PackageInfo info = pm.getPackageInfo(pkg, 0);
            result.put("installed", true);
            result.put("packageName", pkg);
            result.put("versionName", info.versionName != null ? info.versionName : "");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                result.put("versionCode", info.getLongVersionCode());
            } else {
                result.put("versionCode", info.versionCode);
            }
        } catch (PackageManager.NameNotFoundException e) {
            try {
                result.put("installed", false);
            } catch (Exception ignored) {
            }
        } catch (Exception e) {
            try {
                result.put("installed", false);
            } catch (Exception ignored) {
            }
        }
        return result.toString();
    }

    private boolean launchInstalledApp(String packageName) {
        try {
            if (packageName == null || packageName.trim().isEmpty()) return false;
            PackageManager pm = getPackageManager();
            Intent launchIntent = pm.getLaunchIntentForPackage(packageName.trim());
            if (launchIntent == null) {
                return false;
            }
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(launchIntent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void startApkInstall(String url, String filename, String appId, String appName) {
        if (!isSafeHttpUrl(url)) return;
        runOnUiThread(() -> {
            if (installerManager != null) {
                installerManager.startInstall(this, url, filename, appId, appName);
            } else {
                startApkDownload(url, filename);
            }
        });
    }

    public class AndroidBridge {
        private final MainActivity activity;

        AndroidBridge(MainActivity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public void setTheme(boolean isDark) {
            activity.applySystemBarsTheme(isDark);
        }

        @JavascriptInterface
        public void openExternal(String url) {
            activity.openExternalUrl(url);
        }

        @JavascriptInterface
        public void downloadApk(String url, String filename) {
            activity.startApkDownload(url, filename);
        }

        @JavascriptInterface
        public void installApk(String url, String filename, String appId, String appName) {
            activity.startApkInstall(url, filename, appId, appName);
        }

        @JavascriptInterface
        public void cancelApkInstall(String appId) {
            if (activity.installerManager != null) {
                activity.installerManager.cancel(appId);
            }
        }

        @JavascriptInterface
        public boolean canInstallPackages() {
            return activity.installerManager != null && activity.installerManager.canInstallPackages();
        }

        @JavascriptInterface
        public void openUnknownSourcesSettings() {
            activity.runOnUiThread(() -> {
                if (activity.installerManager != null) {
                    activity.installerManager.openUnknownSourcesSettings(activity);
                }
            });
        }

        @JavascriptInterface
        public void share(String title, String text, String url) {
            activity.shareText(title, text, url);
        }

        @JavascriptInterface
        public String getInstalledAppInfo(String packageName) {
            return activity.getInstalledAppInfoJson(packageName);
        }

        @JavascriptInterface
        public boolean openApp(String packageName) {
            return activity.launchInstalledApp(packageName);
        }

        @JavascriptInterface
        public String getSelfPackageName() {
            return activity.getPackageName();
        }
    }
}
