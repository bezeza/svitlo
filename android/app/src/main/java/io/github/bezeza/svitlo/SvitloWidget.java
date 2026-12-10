package io.github.bezeza.svitlo;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;

public class SvitloWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
        draw(c);
        RefreshJob.schedule(c);
        RefreshJob.now(c);
    }

    @Override
    public void onDisabled(Context c) {
        RefreshJob.cancel(c);
        c.getSystemService(AlarmManager.class).cancel(tick(c));
    }

    /** Перемальовує всі віджети з кешу й ставить будильник на наступну півгодину. */
    static void draw(Context c) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        int[] ids = manager.getAppWidgetIds(new ComponentName(c, SvitloWidget.class));
        if (ids.length == 0) return;

        ZonedDateTime now = ZonedDateTime.now(Schedule.KYIV);
        String queue = Store.queue(c);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        JSONObject json = Store.cached(c);
        Schedule s = null;
        try {
            if (json != null) s = Schedule.of(json, queue, now.toLocalDate());
        } catch (Exception ignored) {
            // зіпсований кеш: покажемо «немає даних»
        }
        if (s == null) {
            v.setTextViewText(R.id.status, "Немає даних");
            v.setTextViewText(R.id.next, "Перевірте інтернет і натисніть тут");
            v.setTextViewText(R.id.foot, "Черга " + queue);
        } else {
            v.setTextViewText(R.id.status, Schedule.status(s.slots[Schedule.slotOf(now)]));
            v.setTextViewText(R.id.next, s.next(now));
            v.setImageViewBitmap(R.id.bar, bar(s, now));
            long stamp = Store.stamp(json);
            ZonedDateTime at = Instant.ofEpochMilli(stamp).atZone(Schedule.KYIV);
            boolean old = System.currentTimeMillis() - stamp > 6 * 3600_000L;
            v.setTextViewText(R.id.foot, "Черга " + queue + " · за графіком · " + (old ? "⚠️ дані від " : "оновлено ")
                + at.format(DateTimeFormatter.ofPattern(old ? "dd.MM HH:mm" : "HH:mm")));
        }
        Intent open = new Intent(c, MainActivity.class);
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE));
        manager.updateAppWidget(ids, v);

        long halfHour = 1800_000L;
        long at = (System.currentTimeMillis() / halfHour + 1) * halfHour + 2000;
        c.getSystemService(AlarmManager.class).set(AlarmManager.RTC, at, tick(c));
    }

    private static PendingIntent tick(Context c) {
        Intent i = new Intent(c, SvitloWidget.class)
            .setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS,
                AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, SvitloWidget.class)));
        return PendingIntent.getBroadcast(c, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Смужка доби: біле є світло, червоне нема, жовте можуть вимкнути; трикутник показує «зараз». */
    private static Bitmap bar(Schedule s, ZonedDateTime now) {
        int w = 960, h = 108;
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float top = 20, bottom = 68, cell = w / 48f;

        Path clip = new Path();
        clip.addRoundRect(new RectF(0, top, w, bottom), 14, 14, Path.Direction.CW);
        cv.save();
        cv.clipPath(clip);
        for (int i = 0; i < 48; i++) {
            int st = s.slots[i];
            p.setColor(st == Schedule.ON ? 0xFFF2F4F7 : st == Schedule.OFF ? 0xFFE5484D
                : st == Schedule.MAYBE ? 0xFFFFC53D : 0xFF3A424D);
            cv.drawRect(i * cell, top, (i + 1) * cell + 1, bottom, p);
        }
        p.setColor(0x550B0F14);
        for (int hour = 1; hour < 24; hour++) cv.drawRect(hour * 40 - 1, top, hour * 40 + 1, bottom, p);
        cv.restore();

        float x = (now.getHour() * 60 + now.getMinute()) / 1440f * w;
        x = Math.max(12, Math.min(w - 12, x));
        p.setColor(0xFF4CC2FF);
        Path mark = new Path();
        mark.moveTo(x - 12, 0);
        mark.lineTo(x + 12, 0);
        mark.lineTo(x, 18);
        mark.close();
        cv.drawPath(mark, p);
        cv.drawRect(x - 3, top, x + 3, bottom, p);

        p.setColor(0xFFAAB3BF);
        p.setTextSize(30);
        for (int hour = 0; hour <= 24; hour += 6) {
            p.setTextAlign(hour == 0 ? Paint.Align.LEFT : hour == 24 ? Paint.Align.RIGHT : Paint.Align.CENTER);
            cv.drawText(String.valueOf(hour), hour * 40, 104, p);
        }
        return bmp;
    }
}
