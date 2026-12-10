package io.github.bezeza.svitlo;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.time.ZonedDateTime;

/** Один екран: стан зараз, вибір черги, додати віджет. */
public class MainActivity extends Activity {
    private TextView status;
    private Button queueButton;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        int pad = Math.round(24 * getResources().getDisplayMetrics().density);
        root.setPadding(pad, pad, pad, pad);

        status = new TextView(this);
        status.setTextSize(20);
        status.setTextColor(0xFFFFFFFF);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, 0, 0, pad);
        root.addView(status);

        queueButton = button(root, "", v -> chooseQueue());
        AppWidgetManager manager = getSystemService(AppWidgetManager.class);
        if (manager.isRequestPinAppWidgetSupported()) {
            button(root, "Додати віджет на екран",
                v -> manager.requestPinAppWidget(new ComponentName(this, SvitloWidget.class), null, null));
        }
        button(root, "Оновити", v -> refresh());
        button(root, "Відкрити сайт",
            v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://bezeza.github.io/svitlo/"))));

        TextView note = new TextView(this);
        note.setText("Неофіційний застосунок. Показує графік з poe.pl.ua, а не фактичну наявність світла.");
        note.setGravity(Gravity.CENTER);
        note.setAlpha(0.6f);
        note.setPadding(0, pad, 0, 0);
        root.addView(note);
        FrameLayout screen = new FrameLayout(this);
        screen.setFitsSystemWindows(true);
        screen.setBackgroundColor(0xFF0B0F14);
        screen.addView(root);
        setContentView(screen);

        RefreshJob.schedule(this);
        refresh();
    }

    private Button button(LinearLayout root, String text, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setOnClickListener(click);
        root.addView(b, new LinearLayout.LayoutParams(-1, -2));
        return b;
    }

    private void chooseQueue() {
        new AlertDialog.Builder(this)
            .setTitle("Ваша черга")
            .setItems(Store.QUEUES, (d, i) -> {
                Store.prefs(this).edit().putString("queue", Store.QUEUES[i]).apply();
                show();
                SvitloWidget.draw(this);
            })
            .show();
    }

    private void refresh() {
        show();
        new Thread(() -> {
            boolean ok = Store.refresh(this);
            SvitloWidget.draw(getApplicationContext());
            runOnUiThread(() -> {
                show();
                if (!ok) status.append("\n\n⚠️ Не вдалося оновити, перевірте інтернет");
            });
        }).start();
    }

    private void show() {
        String queue = Store.queue(this);
        queueButton.setText("Черга " + queue + " · змінити");
        JSONObject json = Store.cached(this);
        if (json == null) {
            status.setText("Завантаження…");
            return;
        }
        try {
            ZonedDateTime now = ZonedDateTime.now(Schedule.KYIV);
            Schedule s = Schedule.of(json, queue, now.toLocalDate());
            status.setText(Schedule.status(s.slots[Schedule.slotOf(now)]) + "\n" + s.next(now));
        } catch (Exception e) {
            status.setText("Не вдалося прочитати графік");
        }
    }
}
