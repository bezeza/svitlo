package io.github.bezeza.svitlo;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.function.IntConsumer;

/**
 * Оновлення без переходу на GitHub: качає APK з адреси, зашитої в застосунок, перевіряє, що це наш
 * застосунок новішої версії з нашим підписом, і віддає системному встановлювачу. Систему не обійти:
 * вона сама погодиться лише на APK з тим самим підписом і сама спитає людину.
 */
final class Updater {
    static final String APK_URL = "https://github.com/bezeza/svitlo/releases/latest/download/svitlo.apk";
    static final String ACTION_RESULT = "io.github.bezeza.svitlo.INSTALL_RESULT";
    static final int MAX_BYTES = 8_000_000;

    /** Завантажує APK у кеш. Викликати не з головного потоку. */
    static File download(Context c, IntConsumer percent) throws IOException {
        File file = new File(c.getCacheDir(), "update.apk");
        HttpURLConnection con = (HttpURLConnection) new URL(APK_URL).openConnection();
        con.setConnectTimeout(10_000);
        con.setReadTimeout(15_000);
        try (InputStream in = con.getInputStream(); OutputStream out = new FileOutputStream(file)) {
            long size = con.getContentLengthLong();
            if (size > MAX_BYTES) throw new IOException("Файл завеликий");
            int[] last = {-1};
            Store.copy(in, out, MAX_BYTES, done -> {
                int now = size > 0 ? (int) (done * 100 / size) : 0;
                if (now != last[0]) {
                    last[0] = now;
                    percent.accept(now);
                }
            });
        } catch (IOException e) {
            file.delete();
            throw e;
        } finally {
            con.disconnect();
        }
        return file;
    }

    /** Текст помилки або null, якщо файл — наш застосунок новішої версії з нашим підписом. */
    static String check(Context c, File apk) {
        PackageManager pm = c.getPackageManager();
        try {
            PackageInfo mine = pm.getPackageInfo(c.getPackageName(), flags());
            PackageInfo file = pm.getPackageArchiveInfo(apk.getPath(), flags());
            if (file == null) return "Файл пошкоджений";
            if (!c.getPackageName().equals(file.packageName)) return "Це не наш застосунок";
            if (versionCode(file) <= BuildConfig.VERSION_CODE) return "Це не новіша версія";
            if (!signers(mine).equals(signers(file))) return "Підпис не збігається з нашим";
            return null;
        } catch (PackageManager.NameNotFoundException e) {
            return "Не вдалося перевірити файл";
        }
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    @SuppressWarnings("deprecation")
    private static int flags() {
        return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }

    @SuppressWarnings("deprecation")
    private static HashSet<Signature> signers(PackageInfo info) {
        Signature[] list = Build.VERSION.SDK_INT >= 28
            ? (info.signingInfo == null ? new Signature[0] : info.signingInfo.getApkContentsSigners())
            : info.signatures;
        return new HashSet<>(Arrays.asList(list == null ? new Signature[0] : list));
    }

    /** Передає файл системному встановлювачу; результат прийде в InstallResult. */
    static void install(Context c, File apk) throws IOException {
        PackageInstaller installer = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(c.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) {
            // де система дозволяє, наступні оновлення пройдуть без зайвих запитань
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        int id = installer.createSession(params);
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("svitlo.apk", 0, apk.length())) {
                Store.copy(in, out, MAX_BYTES, done -> { });
                session.fsync(out);
            }
            Intent result = new Intent(c, InstallResult.class).setAction(ACTION_RESULT).setPackage(c.getPackageName());
            // системі треба дописати до цього наміру результат, тому MUTABLE
            PendingIntent pending = PendingIntent.getBroadcast(c, id, result,
                PendingIntent.FLAG_MUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            session.commit(pending.getIntentSender());
        }
    }
}
