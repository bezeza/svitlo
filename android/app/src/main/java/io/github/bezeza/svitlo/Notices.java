package io.github.bezeza.svitlo;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONObject;

import java.time.ZonedDateTime;
import java.util.HashSet;
import java.util.Set;

/** Сповіщення перед вимкненням: будильник на «за N хвилин до початку», а коли настав — повідомлення. */
public class Notices extends BroadcastReceiver {
    private static final String CHANNEL = "outage";

    /** За скільки хвилин попереджати; 0 — не сповіщати. */
    static int lead(Context c) {
        return Store.prefs(c).getInt("lead", 0);
    }

    /** Будильник, а також перезавантаження телефона й оновлення застосунку, після яких будильники зникають. */
    @Override
    public void onReceive(Context c, Intent intent) {
        if (lead(c) > 0) RefreshJob.schedule(c);
        check(c);
    }

    /** Надсилає те, чому вже час, і ставить будильник на наступне. Кличемо після будь-якої зміни даних чи вибору. */
    static synchronized void check(Context c) {
        AlarmManager alarms = c.getSystemService(AlarmManager.class);
        PendingIntent alarm = PendingIntent.getBroadcast(c, 2, new Intent(c, Notices.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        alarms.cancel(alarm);

        int lead = lead(c);
        String queue = Store.queue(c);
        JSONObject json = Store.cached(c);
        if (lead == 0 || queue == null || json == null) return;
        ZonedDateTime now = ZonedDateTime.now(Schedule.KYIV);
        Schedule s;
        try {
            s = Schedule.of(json, queue, now.toLocalDate());
        } catch (Exception e) {
            return; // зіпсований кеш
        }

        // уже надіслані, «черга@час»; минулі забуваємо
        SharedPreferences prefs = Store.prefs(c);
        Set<String> sent = new HashSet<>();
        for (String at : prefs.getStringSet("sent", new HashSet<>())) {
            if (Long.parseLong(at.substring(at.indexOf('@') + 1)) > System.currentTimeMillis()) sent.add(at);
        }

        for (Schedule.Outage o = s.upcoming(Schedule.slotOf(now)); o != null; o = s.upcoming(o.from)) {
            long start = Schedule.millis(now.toLocalDate(), o.from);
            String key = queue + "@" + start; // після зміни черги той самий час — уже інше відключення
            if (sent.contains(key)) continue;
            long at = start - lead * 60_000L;
            if (at > System.currentTimeMillis()) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
                    alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm);
                } else {
                    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm);
                }
                break;
            }
            // заборонені в системі: не позначаємо надісланим, щоб дозвіл ще встиг спрацювати
            if (!c.getSystemService(NotificationManager.class).areNotificationsEnabled()) continue;
            post(c, o, queue, SvitloWidget.stale(json));
            sent.add(key);
        }
        prefs.edit().putStringSet("sent", sent).apply();
    }

    private static void post(Context c, Schedule.Outage o, String queue, boolean stale) {
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel(CHANNEL, "Перед вимкненням", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class),
            PendingIntent.FLAG_IMMUTABLE);
        String text = o.details() + " · черга " + queue + (stale ? " · дані могли застаріти" : "");
        manager.notify(1, new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(o.headline())
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build());
    }
}
