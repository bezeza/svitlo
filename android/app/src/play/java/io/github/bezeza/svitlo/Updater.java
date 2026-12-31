package io.github.bezeza.svitlo;

import android.content.Context;

import java.io.File;
import java.util.function.IntConsumer;

/** У версії з Google Play оновлює сам магазин; ці методи ніхто не викликає. */
final class Updater {
    static File download(Context c, IntConsumer percent) {
        throw new UnsupportedOperationException();
    }

    static String check(Context c, File apk) {
        throw new UnsupportedOperationException();
    }

    static void install(Context c, File apk) {
        throw new UnsupportedOperationException();
    }
}
