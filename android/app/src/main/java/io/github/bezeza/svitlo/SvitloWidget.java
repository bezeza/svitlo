package io.github.bezeza.svitlo;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;

public class SvitloWidget extends AppWidgetProvider {
    /** Півгодинний будильник: лише перемалювати з кешу, без завантаження (його робить RefreshJob). */
    private static final String TICK = "io.github.bezeza.svitlo.TICK";

    @Override
    public void onReceive(Context c, Intent intent) {
        if (TICK.equals(intent.getAction())) {
            draw(c);
            return;
        }
        super.onReceive(c, intent);
    }

    @Override
    public void onDeleted(Context c, int[] ids) {
        for (int id : ids) Store.forgetWidget(c, id);
    }

    /** Система кличе це, коли віджет додали, після перезавантаження й оновлення застосунку. */
    @Override
    public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
        draw(c);
        RefreshJob.schedule(c);
        RefreshJob.now(c);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager manager, int id, Bundle options) {
        draw(c);
    }

    @Override
    public void onDisabled(Context c) {
        if (allIds(c).length > 0) return; // ще лишилися віджети іншого розміру
        if (!Notices.active(c)) RefreshJob.cancel(c);
        c.getSystemService(AlarmManager.class).cancel(tick(c));
    }

    static boolean hasWidgets(Context c) {
        return allIds(c).length > 0;
    }

    private static int[] allIds(Context c) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        Class<?>[] kinds = {SvitloWidget.class, SmallWidget.class, StripWidget.class, BigWidget.class};
        return Arrays.stream(kinds)
            .flatMapToInt(k -> Arrays.stream(manager.getAppWidgetIds(new ComponentName(c, k))))
            .toArray();
    }

    /** Перемальовує всі віджети з кешу й ставить будильник на наступну півгодину. */
    static void draw(Context c) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        Notices.check(c); // сповіщенням віджет не потрібен
        int[] ids = allIds(c);
        if (ids.length == 0) return;

        ZonedDateTime now = ZonedDateTime.now(Schedule.KYIV);
        String queue = Store.queue(c);
        JSONObject json = Store.cached(c);
        Schedule s = null;
        try {
            if (json != null && queue != null) s = Schedule.of(json, queue, now.toLocalDate());
        } catch (Exception ignored) {
            // зіпсований кеш: покажемо «немає даних»
        }
        String updated = updated(json);
        float density = c.getResources().getDisplayMetrics().density;
        float fontScale = c.getResources().getConfiguration().fontScale;
        // у книжковій орієнтації віджет вузький і високий, в альбомній — навпаки
        boolean landscape = c.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        for (int id : ids) {
            int[] size = sizeOf(manager, id, landscape);
            int width = size[0], height = size[1];
            // свій PendingIntent на кожен віджет: меню вигляду графіка змінює саме той, на який натиснули
            Intent open = new Intent(c, MainActivity.class)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent tap = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
            String emergency = Store.emergency(c, now);
            v.setImageViewBitmap(R.id.picture,
                Painter.draw(width, height, density, fontScale, Store.theme(c), s, now, queue, updated, stale(json),
                    Store.newVersion(c), Store.spiral(c, id), emergency));
            v.setContentDescription(R.id.picture, warned(emergency)
                + description(s, queue, stale(json), now, Store.newVersion(c)));
            v.setOnClickPendingIntent(R.id.root, tap);
            manager.updateAppWidget(id, v);
        }

        long halfHour = 1800_000L;
        long at = (System.currentTimeMillis() / halfHour + 1) * halfHour + 2000;
        AlarmManager alarms = c.getSystemService(AlarmManager.class);
        // Будильник точний: звичайний Android відкладає на десятки хвилин, і віджет брехав би.
        // RTC не будить телефон: якщо екран вимкнений, спрацює, щойно його ввімкнуть.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExact(AlarmManager.RTC, at, tick(c));
        } else {
            alarms.set(AlarmManager.RTC, at, tick(c));
        }
    }

    /** Розмір віджета в dp: у книжковій орієнтації вузький і високий, в альбомній навпаки. */
    static int[] sizeOf(AppWidgetManager manager, int id, boolean landscape) {
        Bundle size = manager.getAppWidgetOptions(id);
        int width = size.getInt(landscape ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH
            : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int height = size.getInt(landscape ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT
            : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        return new int[]{width <= 0 ? 320 : width, height <= 0 ? 180 : height};
    }

    /** Що озвучить TalkBack замість картинки. */
    static String description(Schedule s, String queue, boolean stale, ZonedDateTime now, String newVersion) {
        String update = newVersion == null ? "" : " Вийшла нова версія " + newVersion + ": натисніть, щоб оновитись.";
        if (queue == null) return "Світло Полтавщина. Натисніть, щоб обрати чергу." + update;
        if (s == null) return "Немає даних для черги " + queue + ". Натисніть, щоб оновити." + update;
        return (stale ? "Дані застаріли. " : "") + "Черга " + queue + ". " + s.describe(now) + update;
    }

    /** Початок опису для TalkBack, коли оголошені аварійні відключення. */
    static String warned(String emergency) {
        return emergency == null ? "" : "Аварійні відключення з " + emergency + ". ";
    }

    static boolean stale(JSONObject json) {
        return json != null && !Store.fresh(Store.stamp(json), System.currentTimeMillis());
    }

    static String updated(JSONObject json) {
        if (json == null) return "";
        long stamp = Store.stamp(json);
        // джерело без позначки часу: краще чесно сказати, ніж показати 1970 рік
        if (stamp <= 0) return "⚠️ невідомо, коли оновлено";
        boolean old = stale(json);
        return (old ? "⚠️ дані від " : "оновлено ")
            + Instant.ofEpochMilli(stamp).atZone(Schedule.KYIV).format(DateTimeFormatter.ofPattern(old ? "dd.MM HH:mm" : "HH:mm"));
    }

    private static PendingIntent tick(Context c) {
        Intent i = new Intent(c, SvitloWidget.class).setAction(TICK);
        return PendingIntent.getBroadcast(c, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
