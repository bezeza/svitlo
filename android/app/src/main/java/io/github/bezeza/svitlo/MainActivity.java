package io.github.bezeza.svitlo;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationManager;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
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

/** Маленьке вікно знизу поверх головного екрана: графік, черга, сповіщення, вигляд. */
public class MainActivity extends Activity {
    private ImageView preview;
    private TextView problem;
    private Button queueButton;
    private Button noticeButton;
    private Button timerButton;
    private Button download;
    private boolean updating;
    private Button refreshButton;
    private TextView note;
    private final View[] swatches = new View[Theme.ALL.length];
    private TextView themeName;
    /** Віджет, з якого відкрито застосунок: меню вигляду графіка змінює саме його. INVALID — відкрито з іконки. */
    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private LinearLayout graphRow;
    private final Button[] graphButton = new Button[2];

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        LinearLayout sheet = new LinearLayout(this);
        sheet.setOrientation(LinearLayout.VERTICAL);
        sheet.setPadding(dp(16), dp(16), dp(16), dp(14));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF15161B);
        bg.setCornerRadius(dp(26));
        bg.setStroke(dp(1), 0x33D9B877);
        sheet.setBackground(bg);
        sheet.setClickable(true); // дотик по вікну не закриває його

        preview = new ImageView(this);
        preview.setAdjustViewBounds(true);
        sheet.addView(preview, new LinearLayout.LayoutParams(-1, -2));

        problem = new TextView(this);
        problem.setText("⚠️ Не вдалося оновити, перевірте інтернет");
        problem.setTextColor(0xFFFFC53D);
        problem.setGravity(Gravity.CENTER);
        problem.setVisibility(View.GONE);
        sheet.addView(problem);

        // доки черга не обрана, на картинці написано «натисніть тут»
        preview.setOnClickListener(v -> {
            if (Store.queue(this) == null) chooseQueue();
        });

        download = button(row(sheet), "", v -> update());
        // яскрава золота кнопка: на неї мають натиснути
        download.setTextColor(0xFF15161B);
        download.setTypeface(download.getTypeface(), android.graphics.Typeface.BOLD);
        GradientDrawable gold = new GradientDrawable();
        gold.setColor(0xFFD9B877);
        gold.setCornerRadius(dp(13));
        download.setBackground(gold);

        // головна дія під картинкою: велика кнопка з золотою рамкою
        refreshButton = button(row(sheet), "Перевірити графік", v -> refresh());
        refreshButton.setTextColor(0xFFD9B877);
        refreshButton.setTextSize(17);
        refreshButton.setTypeface(refreshButton.getTypeface(), android.graphics.Typeface.BOLD);
        refreshButton.setMinHeight(dp(56));
        refreshButton.setMinimumHeight(dp(56));
        GradientDrawable framed = new GradientDrawable();
        framed.setColor(0xFF33302A);
        framed.setCornerRadius(dp(13));
        framed.setStroke(dp(2), 0xFFD9B877);
        refreshButton.setBackground(framed);

        queueButton = button(row(sheet), "", v -> chooseQueue());
        noticeButton = button(row(sheet), "", v -> chooseLead());
        timerButton = button(row(sheet), "", v -> toggleTimer());

        themeName = new TextView(this);
        themeName.setTextColor(0xFFB8BDC7);
        themeName.setTextSize(13);
        themeName.setGravity(Gravity.CENTER);
        themeName.setPadding(0, dp(12), 0, 0);
        sheet.addView(themeName);
        LinearLayout themes = new LinearLayout(this);
        sheet.addView(themes, new LinearLayout.LayoutParams(-1, -2));
        for (int i = 0; i < Theme.ALL.length; i++) {
            final int index = i;
            View dot = new View(this);
            LinearLayout cell = new LinearLayout(this);
            cell.setGravity(Gravity.CENTER);
            cell.setContentDescription("Тема " + Theme.ALL[i].name);
            // натискається вся клітинка 48 dp, а не лише кружок
            cell.setOnClickListener(v -> {
                Store.prefs(this).edit().putInt("theme", index).apply();
                show();
                SvitloWidget.draw(this);
            });
            swatches[i] = dot;
            cell.addView(dot, new LinearLayout.LayoutParams(dp(34), dp(34)));
            themes.addView(cell, new LinearLayout.LayoutParams(0, dp(TOUCH), 1));
        }
        // смужка чи спіраль: лише коли застосунок відкрито натисканням на віджет
        graphRow = row(sheet);
        graphRow.setBaselineAligned(false); // інакше напис у два рядки обрізається
        for (int i = 0; i < 2; i++) {
            final boolean spiral = i == 1;
            graphButton[i] = button(graphRow, "", v -> {
                Store.setSpiral(this, widgetId, spiral);
                show();
                SvitloWidget.draw(this);
            });
        }

        AppWidgetManager manager = getSystemService(AppWidgetManager.class);
        if (manager.isRequestPinAppWidgetSupported()) {
            button(row(sheet), "Додати віджет на екран", v -> chooseSize(manager));
        }

        LinearLayout links = row(sheet);
        link(links, "Сайт",
            v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://bezeza.github.io/svitlo/"))));

        note = new TextView(this);
        note.setTextColor(0xFF7E848E);
        note.setTextSize(11);
        note.setGravity(Gravity.CENTER);
        note.setPadding(0, dp(2), 0, 0);
        sheet.addView(note);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(sheet);
        FrameLayout screen = new FrameLayout(this);
        screen.setFitsSystemWindows(true);
        screen.setOnClickListener(v -> finish()); // дотик повз вікно закриває
        FrameLayout.LayoutParams bottom = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        bottom.setMargins(dp(8), dp(8), dp(8), dp(8));
        screen.addView(scroll, bottom);
        setContentView(screen);

        // фонове оновлення потрібне віджетам і сповіщенням; без них вистачить оновлення при відкритті
        if (SvitloWidget.hasWidgets(this) || Notices.active(this)) RefreshJob.schedule(this);
        refresh();
        if (saved == null && Store.queue(this) == null) chooseQueue();
    }

    /** Найменша зона дотику за рекомендаціями Android, dp. */
    private static final int TOUCH = 48;

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private LinearLayout row(LinearLayout parent) {
        LinearLayout r = new LinearLayout(this);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(10);
        parent.addView(r, lp);
        return r;
    }

    private Button button(LinearLayout row, String label, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(0xFFF7F3EA);
        b.setTextSize(14);
        b.setStateListAnimator(null);
        b.setPadding(dp(4), 0, dp(4), 0);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF23252C);
        bg.setCornerRadius(dp(13));
        b.setBackground(bg);
        b.setOnClickListener(click);
        // висота зростає разом із шрифтом, щоб напис не обрізався
        b.setMinHeight(dp(TOUCH));
        b.setMinimumHeight(dp(TOUCH));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
        if (row.getChildCount() > 0) lp.leftMargin = dp(8);
        row.addView(b, lp);
        return b;
    }

    /** Другорядна дія: дрібний напис без тла, але з тією ж зоною дотику. */
    private Button link(LinearLayout row, String label, View.OnClickListener click) {
        Button b = button(row, label, click);
        b.setBackground(null);
        b.setTextSize(12);
        b.setTextColor(0xFFB8BDC7);
        return b;
    }

    private void chooseQueue() {
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Ваша черга")
            .setItems(Store.QUEUES, (d, i) -> {
                Store.prefs(this).edit().putString("queue", Store.QUEUES[i]).apply();
                show();
                SvitloWidget.draw(this);
            })
            .show();
    }

    private static final int[] LEADS = {0, 15, 30, 60};
    private static final String[] LEAD_NAMES = {"Не сповіщати", "За 15 хв", "За 30 хв", "За 1 годину"};

    private void chooseLead() {
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Сповіщати перед вимкненням")
            .setItems(LEAD_NAMES, (d, i) -> {
                Store.prefs(this).edit().putInt("lead", LEADS[i]).apply();
                if (LEADS[i] > 0) allowNotifications();
                show();
                SvitloWidget.draw(this);
            })
            .show();
    }

    private void toggleTimer() {
        boolean on = !Notices.timer(this);
        Store.prefs(this).edit().putBoolean("timer", on).apply();
        if (on) allowNotifications();
        show();
        SvitloWidget.draw(this);
    }

    private void allowNotifications() {
        RefreshJob.schedule(this);
        // Android 13+ питає дозвіл сам; раніші версії — лише через налаштування
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(
                android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else if (!notificationsAllowed()) {
            askInSettings();
        }
        if (BuildConfig.PLAY) askExactAlarms();
    }

    /** У версії з Play точний будильник на Android 12+ вмикає сама людина. */
    private void askExactAlarms() {
        if (android.os.Build.VERSION.SDK_INT < 31
                || getSystemService(android.app.AlarmManager.class).canScheduleExactAlarms()) return;
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Щоб сповіщення не запізнювались")
            .setMessage("Дозвольте «Світлу» будильники та нагадування. Без цього сповіщення можуть приходити з запізненням.")
            .setPositiveButton("Відкрити налаштування", (d, i) -> startActivity(
                new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.parse("package:" + getPackageName()))))
            .setNegativeButton("Пізніше", null)
            .show();
    }

    private boolean notificationsAllowed() {
        return getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (!notificationsAllowed()) askInSettings();
        show();
        SvitloWidget.draw(this);
    }

    private void askInSettings() {
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Сповіщення заборонені")
            .setMessage("Дозвольте сповіщення для «Світла» в налаштуваннях телефона.")
            .setPositiveButton("Відкрити налаштування", (d, i) -> startActivity(
                new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName())))
            .setNegativeButton("Закрити", null)
            .show();
    }

    /** Повернулись із налаштувань: напис на кнопці й будильник мають знати про новий дозвіл. */
    @Override
    protected void onResume() {
        super.onResume();
        show();
        Notices.check(this);
    }

    /** Які бувають віджети: назва для людини і клас із маніфесту. */
    private static final String[] SIZES = {"Маленький 2×1", "Смужка 4×1", "Звичайний 4×2", "Із завтра 4×3"};
    private static final Class<?>[] KINDS = {SmallWidget.class, StripWidget.class, SvitloWidget.class, BigWidget.class};

    private void chooseSize(AppWidgetManager manager) {
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
            .setTitle("Який віджет додати")
            .setItems(SIZES, (d, i) -> manager.requestPinAppWidget(new ComponentName(this, KINDS[i]), null, null))
            .show();
    }

    /** Оновлення прямо тут: дозвіл, завантаження, перевірка, системний встановлювач. */
    private void update() {
        if (updating) return;
        if (!getPackageManager().canRequestPackageInstalls()) {
            new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Дозвіл на оновлення")
                .setMessage("Щоб оновитись прямо тут, дозвольте застосунку встановлювати оновлення. "
                    + "Потім поверніться й натисніть кнопку ще раз.")
                .setPositiveButton("Відкрити налаштування", (d, i) -> startActivity(
                    new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName()))))
                .setNegativeButton("Через GitHub", (d, i) -> openGitHub())
                .show();
            return;
        }
        updating = true;
        download.setEnabled(false);
        download.setText("Завантажую…");
        new Thread(() -> {
            String error;
            try {
                java.io.File apk = Updater.download(this,
                    percent -> runOnUiThread(() -> download.setText("Завантажую… " + percent + "%")));
                error = Updater.check(this, apk);
                if (error == null) {
                    runOnUiThread(() -> download.setText("Встановлюю…"));
                    Updater.install(this, apk);
                }
            } catch (Exception e) {
                error = "Не вдалося завантажити";
            }
            String message = error;
            runOnUiThread(() -> {
                if (message != null) {
                    updating = false;
                    download.setEnabled(true);
                    show();
                    new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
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
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Store.DOWNLOAD)));
    }

    private void refresh() {
        show();
        refreshButton.setEnabled(false);
        refreshButton.setText("Перевіряю…");
        new Thread(() -> {
            boolean ok = Store.refresh(this);
            SvitloWidget.draw(getApplicationContext());
            runOnUiThread(() -> {
                show();
                problem.setVisibility(ok ? View.GONE : View.VISIBLE);
                refreshButton.setEnabled(true);
                refreshButton.setText(ok ? "✓ Перевірено" : "✗ Нема зв’язку");
                // кілька секунд показуємо результат, потім кнопка знову готова
                refreshButton.postDelayed(() -> refreshButton.setText("Перевірити графік"), 3000);
            });
        }).start();
    }

    /** «перевірено 15:42», а якщо не сьогодні, то з датою. */
    private String checkedText() {
        long checked = Store.checked(this);
        if (checked == 0) return "ще не перевіряли";
        ZonedDateTime time = java.time.Instant.ofEpochMilli(checked).atZone(Schedule.KYIV);
        boolean today = time.toLocalDate().equals(ZonedDateTime.now(Schedule.KYIV).toLocalDate());
        return "перевірено " + time.format(java.time.format.DateTimeFormatter.ofPattern(today ? "HH:mm" : "dd.MM HH:mm"));
    }

    /** Віджет натиснули, поки застосунок уже відкритий: меню стає меню саме цього віджета. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        show();
    }

    /** Кнопки «Смужка» і «Спіраль»; вибрана має золоту рамку. Повертає, чи показувати зверху спіраль. */
    private boolean showGraphChoice(int previewWidth, int previewHeight) {
        boolean ofWidget = widgetId != AppWidgetManager.INVALID_APPWIDGET_ID;
        graphRow.setVisibility(ofWidget ? View.VISIBLE : View.GONE);
        if (!ofWidget) return false;
        boolean chosen = Store.spiral(this, widgetId);
        float fontScale = getResources().getConfiguration().fontScale;
        int[] size = SvitloWidget.sizeOf(getSystemService(AppWidgetManager.class), widgetId,
            getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE);
        boolean fits = Painter.spiralFits(size[0], size[1], fontScale);
        for (int i = 0; i < 2; i++) {
            boolean spiral = i == 1;
            boolean on = spiral == chosen;
            GradientDrawable frame = new GradientDrawable();
            frame.setColor(on ? 0xFF33302A : 0xFF23252C);
            frame.setCornerRadius(dp(13));
            frame.setStroke(dp(on ? 2 : 0), 0xFFD9B877);
            graphButton[i].setBackground(frame);
            graphButton[i].setTextColor(on ? 0xFFD9B877 : 0xFFF7F3EA);
            String name = spiral ? "Спіраль" : "Смужка";
            boolean tooLow = spiral && !fits;
            graphButton[i].setText(tooLow ? name + " (збільште віджет)" : name);
            graphButton[i].setContentDescription("Графік: " + name + (on ? ", вибрано" : "")
                + (tooLow ? ". Віджет замалий для спіралі, поки що показує смужку" : ""));
        }
        return chosen && Painter.spiralFits(previewWidth, previewHeight, fontScale);
    }

    private void show() {
        String queue = Store.queue(this);
        Theme theme = Store.theme(this);
        queueButton.setText(queue == null ? "Оберіть свою чергу" : "Ваша черга: " + queue);
        themeName.setText("Вигляд: " + theme.name);
        int lead = Notices.lead(this);
        noticeButton.setText(lead == 0 ? "🔕 Сповіщення: вимкнені"
            : !notificationsAllowed() ? "⚠️ Сповіщення заборонені в телефоні"
            : "🔔 Сповіщення: за " + (lead == 60 ? "1 годину" : lead + " хв"));
        timerButton.setText(!Notices.timer(this) ? "⏱ Таймер у шторці: вимкнений"
            : !notificationsAllowed() ? "⚠️ Таймер: сповіщення заборонені"
            : "⏱ Таймер у шторці: увімкнений");
        for (int i = 0; i < swatches.length; i++) {
            Theme t = Theme.ALL[i];
            GradientDrawable dot = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{t.top | 0xFF000000, t.accent});
            dot.setShape(GradientDrawable.OVAL);
            dot.setStroke(dp(t == theme ? 3 : 1), t == theme ? 0xFFFFFFFF : 0x44FFFFFF);
            swatches[i].setBackground(dot);
        }
        ZonedDateTime now = ZonedDateTime.now(Schedule.KYIV);
        JSONObject json = Store.cached(this);
        Schedule s = null;
        try {
            if (json != null && queue != null) s = Schedule.of(json, queue, now.toLocalDate());
        } catch (Exception ignored) {
            // покажемо «немає даних»
        }
        note.setText("Неофіційний застосунок, графік з poe.pl.ua\nВерсія " + BuildConfig.VERSION_NAME
            + " · " + checkedText());
        String newVersion = Store.newVersion(this);
        download.setVisibility(newVersion == null ? View.GONE : View.VISIBLE);
        if (newVersion != null && !updating) download.setText("🎉 Оновитись до версії " + newVersion);
        float density = getResources().getDisplayMetrics().density;
        int width = Math.round(getResources().getDisplayMetrics().widthPixels / density) - 48;
        int rows = s == null ? 1 : Math.max(1, s.outages(0).size());
        float fontScale = getResources().getConfiguration().fontScale;
        String emergency = Store.emergency(this, now);
        // рядок попередження не має забирати місце у відключень
        int height = Math.round((128 + rows * 27 + (emergency == null ? 0 : 16)) * Store.textScale(fontScale));
        // про нову версію тут каже золота кнопка, тому на картинці напису немає
        int spiralHeight = width * 9 / 8;
        boolean spiral = showGraphChoice(width, spiralHeight);
        preview.setImageBitmap(
            Painter.draw(width, spiral ? spiralHeight : height, density, fontScale, theme, s, now, queue,
                SvitloWidget.updated(json), SvitloWidget.stale(json), null, spiral, emergency));
        preview.setContentDescription(SvitloWidget.warned(emergency)
            + SvitloWidget.description(s, queue, SvitloWidget.stale(json), now, null));
    }
}
