package io.github.davissribeiro.hubia;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.widget.Toast;

import java.io.File;

/**
 * Receives callbacks from {@link PackageInstaller.Session#commit(android.content.IntentSender)}.
 * Launches the Android confirmation dialog directly when user action is required, cleans up
 * temporary APK files, and reports status back to the active WebView.
 */
public class InstallResultReceiver extends BroadcastReceiver {

    static final String EXTRA_APP_ID = "hubia_app_id";
    static final String EXTRA_APP_NAME = "hubia_app_name";
    static final String EXTRA_APK_PATH = "hubia_apk_path";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;

        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        String rawMessage = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        String appId = intent.getStringExtra(EXTRA_APP_ID);
        String appName = intent.getStringExtra(EXTRA_APP_NAME);
        String apkPath = intent.getStringExtra(EXTRA_APK_PATH);

        if (appId == null) appId = "";
        if (appName == null || appName.trim().isEmpty()) appName = "app";

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmIntent = getConfirmIntent(intent);
            if (confirmIntent != null) {
                confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    context.startActivity(confirmIntent);
                    MainActivity.dispatchInstallEvent(
                            appId,
                            "confirming",
                            100,
                            0,
                            0,
                            "Confirme a instalação na tela do Android"
                    );
                } catch (Exception e) {
                    deleteQuietly(apkPath);
                    String err = "Não foi possível abrir o instalador do Android";
                    MainActivity.dispatchInstallEvent(appId, "error", 0, 0, 0, err);
                    Toast.makeText(context, err, Toast.LENGTH_LONG).show();
                }
            } else {
                deleteQuietly(apkPath);
                String err = "Instalador indisponível neste aparelho";
                MainActivity.dispatchInstallEvent(appId, "error", 0, 0, 0, err);
            }
            return;
        }

        // Terminal status: remove temporary downloaded APK
        deleteQuietly(apkPath);

        if (status == PackageInstaller.STATUS_SUCCESS) {
            String msg = appName + " instalado com sucesso!";
            MainActivity.dispatchInstallEvent(appId, "installed", 100, 0, 0, msg);
            return;
        }

        if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            MainActivity.dispatchInstallEvent(appId, "cancelled", 0, 0, 0, "Instalação cancelada");
            return;
        }

        String friendlyError = mapErrorMessage(status, rawMessage);
        MainActivity.dispatchInstallEvent(appId, "error", 0, 0, 0, friendlyError);
    }

    @SuppressWarnings("deprecation")
    private static Intent getConfirmIntent(Intent intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
        }
        return intent.getParcelableExtra(Intent.EXTRA_INTENT);
    }

    private static String mapErrorMessage(int status, String rawMessage) {
        switch (status) {
            case PackageInstaller.STATUS_FAILURE_CONFLICT:
                return "Conflito com versão já instalada (assinatura diferente). Desinstale o app antigo uma vez e tente novamente.";
            case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE:
                return "APK incompatível com este aparelho ou versão do Android.";
            case PackageInstaller.STATUS_FAILURE_INVALID:
                return "Arquivo APK inválido ou corrompido.";
            case PackageInstaller.STATUS_FAILURE_STORAGE:
                return "Espaço insuficiente no aparelho para instalar.";
            case PackageInstaller.STATUS_FAILURE_BLOCKED:
                return "Instalação bloqueada pelo Android ou Play Protect.";
            default:
                if (rawMessage != null && !rawMessage.trim().isEmpty()) {
                    return "Falha na instalação: " + rawMessage.trim();
                }
                return "Não foi possível instalar o aplicativo.";
        }
    }

    private static void deleteQuietly(String path) {
        if (path == null || path.isEmpty()) return;
        try {
            File file = new File(path);
            if (file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        } catch (Exception ignored) {
        }
    }
}
