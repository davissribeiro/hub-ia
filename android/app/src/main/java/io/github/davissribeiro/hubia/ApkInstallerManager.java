package io.github.davissribeiro.hubia;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Downloads APKs into app cache with progress reporting and installs them via
 * Android's built-in {@link PackageInstaller} (no external Downloads notification or
 * extra dependencies required).
 */
final class ApkInstallerManager {

    private static final String CACHE_SUBDIR = "apk_updates";
    private static final String USER_AGENT = "HubIA-Android/1.3";
    private static final int MAX_REDIRECTS = 8;
    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 30_000;
    private static final long PROGRESS_INTERVAL_MS = 120L;
    private static final long STALE_FILE_MS = 15 * 60 * 1000L;

    private final Context appContext;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, ActiveTask> activeTasks = new ConcurrentHashMap<>();

    private volatile PendingInstall pendingInstall;

    ApkInstallerManager(Context context) {
        this.appContext = context.getApplicationContext();
        cleanupStaleCache();
    }

    boolean canInstallPackages() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return appContext.getPackageManager().canRequestPackageInstalls();
        }
        return true;
    }

    void openUnknownSourcesSettings(Context activityContext) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                Intent intent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + appContext.getPackageName())
                );
                activityContext.startActivity(intent);
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                    activityContext.startActivity(fallback);
                } catch (Exception ignored) {
                }
            }
        }
    }

    void startInstall(Context activityContext, String url, String filename, String appId, String appName) {
        final String key = (appId == null || appId.trim().isEmpty()) ? filename : appId.trim();
        final String displayName = (appName == null || appName.trim().isEmpty()) ? "app" : appName.trim();

        if (!canInstallPackages()) {
            pendingInstall = new PendingInstall(url, filename, key, displayName);
            MainActivity.dispatchInstallEvent(
                    key,
                    "permission_required",
                    0,
                    0,
                    0,
                    "Ative \"Instalar apps desconhecidos\" para o HubIA e volte"
            );
            openUnknownSourcesSettings(activityContext);
            return;
        }

        pendingInstall = null;

        if (activeTasks.containsKey(key)) {
            return;
        }

        String safeName = sanitizeFilename(filename);
        ActiveTask task = new ActiveTask();
        activeTasks.put(key, task);

        MainActivity.dispatchInstallEvent(key, "downloading", 0, 0, 0, "Iniciando download...");

        executor.execute(() -> runDownloadAndInstall(key, displayName, url, safeName, task));
    }

    void resumePendingIfAllowed(Context activityContext) {
        PendingInstall pending = pendingInstall;
        if (pending == null) return;
        pendingInstall = null;

        if (canInstallPackages()) {
            startInstall(activityContext, pending.url, pending.filename, pending.appId, pending.appName);
        }
    }

    void cancel(String appId) {
        if (appId == null) return;
        ActiveTask task = activeTasks.get(appId.trim());
        if (task != null) {
            task.cancelled.set(true);
            HttpURLConnection conn = task.connection;
            if (conn != null) {
                executor.execute(() -> {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                    }
                });
            }
        }
    }

    void shutdown() {
        for (ActiveTask task : activeTasks.values()) {
            task.cancelled.set(true);
        }
        executor.shutdownNow();
    }

    private void runDownloadAndInstall(
            String appId,
            String appName,
            String rawUrl,
            String safeName,
            ActiveTask task
    ) {
        File cacheDir = new File(appContext.getCacheDir(), CACHE_SUBDIR);
        if (!cacheDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            cacheDir.mkdirs();
        }
        File targetFile = new File(cacheDir, System.currentTimeMillis() + "-" + safeName);

        HttpURLConnection conn = null;
        try {
            conn = openWithRedirects(rawUrl, task);
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("HTTP " + code);
            }

            String contentType = conn.getContentType();
            if (contentType != null && contentType.toLowerCase().startsWith("text/html")) {
                throw new IOException("O link não retornou um arquivo APK válido.");
            }

            long totalBytes = getContentLengthCompat(conn);
            long downloaded = 0;
            int lastPercent = -1;
            long lastEmit = 0;

            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream out = new FileOutputStream(targetFile)) {

                byte[] buffer = new byte[64 * 1024];
                byte[] magic = new byte[2];
                int magicLen = 0;
                int read;

                while ((read = in.read(buffer)) != -1) {
                    if (task.cancelled.get()) {
                        deleteQuietly(targetFile);
                        MainActivity.dispatchInstallEvent(appId, "cancelled", 0, 0, 0, "Download cancelado");
                        return;
                    }

                    if (magicLen < 2) {
                        int copy = Math.min(2 - magicLen, read);
                        System.arraycopy(buffer, 0, magic, magicLen, copy);
                        magicLen += copy;
                        if (magicLen == 2 && (magic[0] != 'P' || magic[1] != 'K')) {
                            throw new IOException("O arquivo baixado não é um APK válido.");
                        }
                    }

                    out.write(buffer, 0, read);
                    downloaded += read;

                    long now = System.currentTimeMillis();
                    int percent = totalBytes > 0
                            ? (int) Math.min(100, (downloaded * 100L) / totalBytes)
                            : 0;

                    boolean shouldEmit = (now - lastEmit >= PROGRESS_INTERVAL_MS)
                            || (totalBytes > 0 && percent != lastPercent && percent % 2 == 0)
                            || (totalBytes > 0 && downloaded == totalBytes);

                    if (shouldEmit) {
                        lastEmit = now;
                        lastPercent = percent;
                        MainActivity.dispatchInstallEvent(
                                appId,
                                "downloading",
                                percent,
                                downloaded,
                                totalBytes,
                                "Baixando..."
                        );
                    }
                }
                out.flush();
            }

            if (downloaded <= 0) {
                throw new IOException("Arquivo APK vazio.");
            }

            if (task.cancelled.get()) {
                deleteQuietly(targetFile);
                MainActivity.dispatchInstallEvent(appId, "cancelled", 0, 0, 0, "Download cancelado");
                return;
            }

            MainActivity.dispatchInstallEvent(
                    appId,
                    "preparing",
                    100,
                    downloaded,
                    downloaded,
                    "Preparando instalação..."
            );

            commitToPackageInstaller(appId, appName, targetFile);
        } catch (Exception e) {
            deleteQuietly(targetFile);
            if (task.cancelled.get()) {
                MainActivity.dispatchInstallEvent(appId, "cancelled", 0, 0, 0, "Download cancelado");
            } else {
                String detail = e.getMessage();
                String msg = (detail != null && !detail.trim().isEmpty())
                        ? "Falha ao baixar APK: " + detail.trim()
                        : "Falha ao baixar o APK.";
                MainActivity.dispatchInstallEvent(appId, "error", 0, 0, 0, msg);
            }
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
            activeTasks.remove(appId);
        }
    }

    private HttpURLConnection openWithRedirects(String initialUrl, ActiveTask task) throws IOException {
        URL current = new URL(initialUrl);
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            if (task.cancelled.get()) {
                throw new IOException("Cancelado");
            }
            String protocol = current.getProtocol();
            if (!"https".equalsIgnoreCase(protocol)) {
                throw new IOException("Apenas links HTTPS são suportados.");
            }

            HttpURLConnection conn = (HttpURLConnection) current.openConnection();
            task.connection = conn;
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestProperty("User-Agent", USER_AGENT);
            conn.connect();

            int status = conn.getResponseCode();
            if (status == HttpURLConnection.HTTP_MOVED_PERM
                    || status == HttpURLConnection.HTTP_MOVED_TEMP
                    || status == HttpURLConnection.HTTP_SEE_OTHER
                    || status == 307
                    || status == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new IOException("Redirecionamento inválido (HTTP " + status + ")");
                }
                current = new URL(current, location.trim());
                continue;
            }
            return conn;
        }
        throw new IOException("Redirecionamentos demais ao baixar o APK.");
    }

    private void commitToPackageInstaller(String appId, String appName, File apkFile) throws IOException {
        PackageInstaller packageInstaller = appContext.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        long fileSize = apkFile.length();
        params.setSize(fileSize);

        int sessionId = packageInstaller.createSession(params);
        PackageInstaller.Session session = null;
        try {
            session = packageInstaller.openSession(sessionId);

            try (InputStream in = new FileInputStream(apkFile);
                 OutputStream out = session.openWrite("base.apk", 0, fileSize)) {
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = in.read(buffer)) != -1) {
                    out.write(buffer, 0, read);
                }
                session.fsync(out);
            }

            Intent callbackIntent = new Intent(appContext, InstallResultReceiver.class);
            callbackIntent.putExtra(InstallResultReceiver.EXTRA_APP_ID, appId);
            callbackIntent.putExtra(InstallResultReceiver.EXTRA_APP_NAME, appName);
            callbackIntent.putExtra(InstallResultReceiver.EXTRA_APK_PATH, apkFile.getAbsolutePath());

            int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                pendingFlags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getBroadcast(
                    appContext,
                    sessionId,
                    callbackIntent,
                    pendingFlags
            );

            session.commit(pendingIntent.getIntentSender());
        } catch (IOException | RuntimeException e) {
            if (session != null) {
                try {
                    session.abandon();
                } catch (Exception ignored) {
                }
            }
            throw e;
        } finally {
            if (session != null) {
                try {
                    session.close();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void cleanupStaleCache() {
        try {
            File dir = new File(appContext.getCacheDir(), CACHE_SUBDIR);
            if (!dir.exists()) return;
            File[] files = dir.listFiles();
            if (files == null) return;
            long cutoff = System.currentTimeMillis() - STALE_FILE_MS;
            for (File file : files) {
                if (file.isFile() && file.lastModified() < cutoff) {
                    //noinspection ResultOfMethodCallIgnored
                    file.delete();
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static long getContentLengthCompat(HttpURLConnection conn) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            return conn.getContentLengthLong();
        }
        return conn.getContentLength();
    }

    private static String sanitizeFilename(String filename) {
        String safe = (filename == null || filename.trim().isEmpty())
                ? "app.apk"
                : filename.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!safe.toLowerCase().endsWith(".apk")) {
            safe += ".apk";
        }
        return safe;
    }

    private static void deleteQuietly(File file) {
        try {
            if (file != null && file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        } catch (Exception ignored) {
        }
    }

    private static final class ActiveTask {
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        volatile HttpURLConnection connection;
    }

    private static final class PendingInstall {
        final String url;
        final String filename;
        final String appId;
        final String appName;

        PendingInstall(String url, String filename, String appId, String appName) {
            this.url = url;
            this.filename = filename;
            this.appId = appId;
            this.appName = appName;
        }
    }
}
