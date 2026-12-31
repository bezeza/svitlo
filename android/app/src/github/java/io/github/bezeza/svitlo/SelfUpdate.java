package io.github.bezeza.svitlo;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.widget.Button;

import java.io.File;

/** Кнопка «Оновитись до версії …» для APK з GitHub. У версії для Google Play її нема. */
final class SelfUpdate {
    /** Звідки качати нову версію. Адреса зашита в застосунок, а не береться з мережі. */
    private static final String DOWNLOAD = "https://github.com/bezeza/svitlo/releases/latest";

    private final Activity a;
    private final Button button;
    private boolean updating;

    SelfUpdate(Activity a, Button button) {
        this.a = a;
        this.button = button;
        button.setOnClickListener(v -> update());
    }

    void show() {
        String newVersion = Store.newVersion(a);
        button.setVisibility(newVersion == null ? View.GONE : View.VISIBLE);
        if (newVersion != null && !updating) button.setText("🎉 Оновитись до версії " + newVersion);
    }

    /** Оновлення прямо тут: дозвіл, завантаження, перевірка, системний встановлювач. */
    private void update() {
        if (updating) return;
        if (!a.getPackageManager().canRequestPackageInstalls()) {
            new AlertDialog.Builder(a, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Дозвіл на оновлення")
                .setMessage("Щоб оновитись прямо тут, дозвольте застосунку встановлювати оновлення. "
                    + "Потім поверніться й натисніть кнопку ще раз.")
                .setPositiveButton("Відкрити налаштування", (d, i) -> a.startActivity(
                    new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + a.getPackageName()))))
                .setNegativeButton("Через GitHub", (d, i) -> openGitHub())
                .show();
            return;
        }
        updating = true;
        button.setEnabled(false);
        button.setText("Завантажую…");
        new Thread(() -> {
            String error;
            try {
                File apk = Updater.download(a,
                    percent -> a.runOnUiThread(() -> button.setText("Завантажую… " + percent + "%")));
                error = Updater.check(a, apk);
                if (error == null) {
                    a.runOnUiThread(() -> button.setText("Встановлюю…"));
                    Updater.install(a, apk);
                }
            } catch (Exception e) {
                error = "Не вдалося завантажити";
            }
            String message = error;
            a.runOnUiThread(() -> {
                if (message != null) {
                    updating = false;
                    button.setEnabled(true);
                    show();
                    new AlertDialog.Builder(a, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                        .setTitle("Оновлення не вдалося")
                        .setMessage(message + ". Можна завантажити файл зі сторінки на GitHub.")
                        .setPositiveButton("Відкрити GitHub", (d, i) -> openGitHub())
                        .setNegativeButton("Закрити", null)
                        .show();
                }
                // при успіху систему питає людину, а застосунок після заміни перезапуститься сам
            });
        }).start();
    }

    private void openGitHub() {
        a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(DOWNLOAD)));
    }
}
