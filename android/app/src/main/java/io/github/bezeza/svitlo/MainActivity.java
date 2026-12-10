package io.github.bezeza.svitlo;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import java.time.ZonedDateTime;

/** Один екран: як виглядатиме віджет, вибір черги й теми. */
public class MainActivity extends Activity {
    private ImageView preview;
    private TextView problem;
    private Button queueButton, themeButton;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(dp(20), dp(20), dp(20), dp(20));

        preview = new ImageView(this);
        preview.setAdjustViewBounds(true);
        root.addView(preview, new LinearLayout.LayoutParams(-1, -2));

        problem = text("⚠️ Не вдалося оновити, перевірте інтернет", 0xFFFFC53D);
        problem.setVisibility(View.GONE);
        root.addView(problem);

        queueButton = button(root, "", v -> chooseQueue());
        themeButton = button(root, "", v -> chooseTheme());
        AppWidgetManager manager = getSystemService(AppWidgetManager.class);
        if (manager.isRequestPinAppWidgetSupported()) {
            button(root, "Додати віджет на екран",
                v -> manager.requestPinAppWidget(new ComponentName(this, SvitloWidget.class), null, null));
        }
        button(root, "Оновити", v -> refresh());
        button(root, "Відкрити сайт",
            v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://bezeza.github.io/svitlo/"))));

        TextView note = text("Неофіційний застосунок. Показує графік з poe.pl.ua, а не фактичну наявність світла.", 0xFF7E848E);
        note.setPadding(0, dp(18), 0, 0);
        root.addView(note);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(root);
        FrameLayout screen = new FrameLayout(this);
        screen.setFitsSystemWindows(true);
        screen.setBackgroundColor(0xFF111216);
        screen.addView(scroll);
        setContentView(screen);

        RefreshJob.schedule(this);
        refresh();
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private TextView text(String s, int color) {
        TextView v = new TextView(this);
        v.setText(s);
        v.setTextColor(color);
        v.setGravity(Gravity.CENTER);
        return v;
    }

    private Button button(LinearLayout root, String label, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(0xFFF7F3EA);
        b.setTextSize(15);
        b.setStateListAnimator(null);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF1E2026);
        bg.setCornerRadius(dp(14));
        bg.setStroke(dp(1), 0x40D9B877);
        b.setBackground(bg);
        b.setOnClickListener(click);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(50));
        lp.topMargin = dp(10);
        root.addView(b, lp);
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

    private void chooseTheme() {
        String[] names = new String[Theme.ALL.length];
        for (int i = 0; i < names.length; i++) names[i] = Theme.ALL[i].name;
        new AlertDialog.Builder(this)
            .setTitle("Тема віджета")
            .setItems(names, (d, i) -> {
                Store.prefs(this).edit().putInt("theme", i).apply();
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
                problem.setVisibility(ok ? View.GONE : View.VISIBLE);
            });
        }).start();
    }

    private void show() {
        String queue = Store.queue(this);
        Theme theme = Store.theme(this);
        queueButton.setText("Черга " + queue + " · змінити");
        themeButton.setText("Тема: " + theme.name);
        ZonedDateTime now = ZonedDateTime.now(Schedule.KYIV);
        JSONObject json = Store.cached(this);
        Schedule s = null;
        try {
            if (json != null) s = Schedule.of(json, queue, now.toLocalDate());
        } catch (Exception ignored) {
            // покажемо «немає даних»
        }
        float density = getResources().getDisplayMetrics().density;
        int width = Math.round(getResources().getDisplayMetrics().widthPixels / density) - 40;
        preview.setImageBitmap(Painter.draw(width, 210, density, theme, s, now, queue, SvitloWidget.updated(json)));
    }
}
