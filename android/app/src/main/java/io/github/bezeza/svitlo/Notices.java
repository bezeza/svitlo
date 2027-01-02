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
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.time.ZonedDateTime;
import java.util.HashSet;
import java.util.Set;

/** Сповіщення перед вимкненням і таймер у шторці. Один будильник — на найближчу з цих подій. */
public class Notices extends BroadcastReceiver {
    private static final String CHANNEL = "outage";

    /** За скільки хвилин попереджати; 0 — не сповіщати. */
    static int lead(Context c) {
        return Store.prefs(c).getInt("lead", 0);
    }

    /** Чи показувати в шторці відлік до увімкнення чи вимкнення. */
    static boolean timer(Context c) {
        return Store.prefs(c).getBoolean("timer", false);
    }

    /** Чи є щось, заради чого працювати без віджетів. */
    static boolean active(Context c) {
        return lead(c) > 0 || timer(c);
    }

    /** Будильник, а також перезавантаження телефона й оновлення застосунку, після яких будильники зникають. */
    @Override
    public void onReceive(Context c, Intent intent) {
        if (active(c)) RefreshJob.schedule(c);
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
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        boolean timer = timer(c) && queue != null && json != null;
        if (!timer) manager.cancel(TIMER_ID);
        if ((lead == 0 && !timer) || queue == null || json == null) return;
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

        long wake = timer ? showTimer(c, s, now, queue, json) : Long.MAX_VALUE;
        for (Schedule.Outage o = lead == 0 ? null : s.upcoming(Schedule.slotOf(now)); o != null; o = s.upcoming(o.from)) {
            long start = Schedule.millis(now.toLocalDate(), o.from);
            String key = queue + "@" + start; // після зміни черги той самий час — уже інше відключення
            if (sent.contains(key)) continue;
            long at = start - lead * 60_000L;
            if (at > System.currentTimeMillis()) {
                wake = Math.min(wake, at);
                break;
            }
            // заборонені в системі: не позначаємо надісланим, щоб дозвіл ще встиг спрацювати
            if (!c.getSystemService(NotificationManager.class).areNotificationsEnabled()) continue;
            post(c, o, queue, SvitloWidget.stale(json));
            sent.add(key);
        }
        prefs.edit().putStringSet("sent", sent).apply();

        if (wake == Long.MAX_VALUE) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, wake, alarm);
        } else {
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, wake, alarm);
        }
    }

    private static final int TIMER_ID = 2;
    private static final String TIMER_CHANNEL = "timer";

    /** Постійне тихе повідомлення з відліком; його веде сама система. Повертає, коли його оновити. */
    private static long showTimer(Context c, Schedule s, ZonedDateTime now, String queue, JSONObject json) {
        boolean stale = SvitloWidget.stale(json);
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel(TIMER_CHANNEL, "Таймер у шторці", NotificationManager.IMPORTANCE_LOW));
        int cur = Schedule.slotOf(now);
        int change = s.changeAt(cur);
        // коли змін не видно, оновимось опівночі: графік стане іншою добою
        long until = Schedule.millis(now.toLocalDate(), change < 0 ? 48 : change);
        String emergency = Store.emergency(c, now);
        // у згорнутому вигляді видно лише стан і відлік, тож позначка стоїть біля стану
        // крапка в тексті, бо деякі оболонки замість значка показують чорну іконку застосунку
        String dot = s.slots[cur] == Schedule.ON ? "🟢 " : s.slots[cur] == Schedule.OFF ? "🔴 "
            : s.slots[cur] == Schedule.MAYBE ? "🟡 " : "⚪ ";
        String state = dot + Schedule.plain(s.slots[cur]) + (emergency == null ? "" : " · ⚠️ аварійні");
        String note = (emergency == null ? "" : "⚠️ аварійні з " + emergency + " · ")
            + "черга " + queue + (stale ? " · дані могли застаріти" : "");
        // значок у шторці фарбуємо за станом: тими ж кольорами, що й графік
        Theme t = Store.theme(c);
        int color = s.slots[cur] == Schedule.ON ? t.on : s.slots[cur] == Schedule.OFF ? t.off
            : s.slots[cur] == Schedule.MAYBE ? t.maybe : t.unknown;
        // та сама смужка, що й у віджеті; позначку «зараз» посуває фонове оновлення раз на 15 хвилин
        float font = c.getResources().getConfiguration().fontScale;
        android.graphics.Bitmap graph = Painter.draw(360, Math.round(96 * Store.textScale(font)),
            c.getResources().getDisplayMetrics().density, font, t, s, now, queue,
            SvitloWidget.updated(json), stale, null, false, null);
        String verb = change < 0 ? null : Schedule.verb(s.slots[cur], s.slots[change]);
        long left = until - System.currentTimeMillis();
        RemoteViews small = timerView(c, state, verb, left, note);
        small.setViewVisibility(R.id.note, View.GONE);
        small.setViewVisibility(R.id.graph, View.GONE);
        RemoteViews big = timerView(c, state, verb, left, note);
        big.setImageViewBitmap(R.id.graph, graph);
        Notification.Builder b = new Notification.Builder(c, TIMER_CHANNEL)
            .setSmallIcon(R.drawable.ic_notify)
            .setColor(color)
            // ці два рядки — для годинників і читачів екрана; на телефоні видно власний вигляд
            .setContentTitle(state)
            .setContentText(s.next(now) + " · " + note)
            .setStyle(new Notification.DecoratedCustomViewStyle())
            .setCustomContentView(small)
            .setCustomBigContentView(big)
            .setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false);
        // якщо телефон проспав зміну, краще зникнути, ніж рахувати в мінус
        if (change >= 0) b.setTimeoutAfter(left + 60_000);
        manager.notify(TIMER_ID, b.build());
        return until;
    }

    /** «Увімкнуть через 42:10»: секунди відраховує сама система. verb == null — змін не видно. */
    private static RemoteViews timerView(Context c, String state, String verb, long left, String note) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.notify_timer);
        v.setTextViewText(R.id.state, state);
        v.setTextViewText(R.id.note, note);
        if (verb == null) {
            v.setViewVisibility(R.id.countdown, View.GONE);
        } else {
            v.setChronometerCountDown(R.id.countdown, true);
            v.setChronometer(R.id.countdown, SystemClock.elapsedRealtime() + left, verb + " через %s", true);
        }
        return v;
    }

    private static void post(Context c, Schedule.Outage o, String queue, boolean stale) {
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(
            new NotificationChannel(CHANNEL, "Перед вимкненням", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class),
            PendingIntent.FLAG_IMMUTABLE);
        String emergency = Store.emergency(c, ZonedDateTime.now(Schedule.KYIV));
        String text = o.details() + " · черга " + queue + (stale ? " · дані могли застаріти" : "")
            + (emergency == null ? "" : " · ⚠️ аварійні з " + emergency);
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
