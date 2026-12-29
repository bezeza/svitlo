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

/** Маленьке вікно знизу поверх головного екрана: графік, черга, тема. */
public class MainActivity extends Activity {
    private ImageView preview;
    private TextView problem;
    private Button queueButton;
    private Button noticeButton;
    private Button download;
    private boolean updating;
    private Button refreshButton;
    private TextView note;
    private final View[] swatches = new View[Theme.ALL.length];
    private TextView themeName;
    /** Віджет, з якого відкрито застосунок: меню вигляду графіка змінює саме його. INVALID — відкрито з іконки. */
    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private TextView graphTitle;
    private LinearLayout graphRow;
    private final LinearLayout[] graphCard = new LinearLayout[2];
    private final ImageView[] graphImage = new ImageView[2];
    private final TextView[] graphCaption = new TextView[2];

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

        LinearLayout themes = row(sheet);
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
        themeName = new TextView(this);
        themeName.setTextColor(0xFFB8BDC7);
        themeName.setTextSize(13);
        themeName.setGravity(Gravity.CENTER);
        themeName.setPadding(0, dp(2), 0, 0);
        sheet.addView(themeName);

        // меню вигляду графіка з картинками: лише коли застосунок відкрито натисканням на віджет
        graphTitle = new TextView(this);
        graphTitle.setText("Графік у цьому віджеті");
        graphTitle.setTextColor(0xFFB8BDC7);
        graphTitle.setTextSize(13);
        graphTitle.setGravity(Gravity.CENTER);
        graphTitle.setPadding(0, dp(10), 0, dp(4));
        sheet.addView(graphTitle);
        graphRow = new LinearLayout(this);
        for (int i = 0; i < 2; i++) {
            final boolean spiral = i == 1;
            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setGravity(Gravity.CENTER_HORIZONTAL);
            card.setPadding(dp(6), dp(6), dp(6), dp(6));
            card.setOnClickListener(v -> {
                Store.setSpiral(this, widgetId, spiral);
                show();
                SvitloWidget.draw(this);
            });
            ImageView image = new ImageView(this);
            image.setAdjustViewBounds(true);
            card.addView(image, new LinearLayout.LayoutParams(-1, -2));
            TextView caption = new TextView(this);
            caption.setTextSize(13);
            caption.setGravity(Gravity.CENTER);
            caption.setPadding(0, dp(4), 0, 0);
            card.addView(caption, new LinearLayout.LayoutParams(-1, -2));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
            lp.setMargins(dp(3), 0, dp(3), 0);
            graphRow.addView(card, lp);
            graphCard[i] = card;
            graphImage[i] = image;
            graphCaption[i] = caption;
        }
        sheet.addView(graphRow, new LinearLayout.LayoutParams(-1, -2));

        LinearLayout buttons = row(sheet);
        queueButton = button(buttons, "", v -> chooseQueue());
        refreshButton = button(buttons, "Оновити", v -> refresh());
        button(buttons, "Сайт",
            v -> startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://bezeza.github.io/svitlo/"))));

        noticeButton = button(row(sheet), "", v -> chooseLead());

        download = button(row(sheet), "", v -> update());
        // яскрава золота кнопка: на неї мають натиснути
        download.setTextColor(0xFF15161B);
        download.setTypeface(download.getTypeface(), android.graphics.Typeface.BOLD);
        GradientDrawable gold = new GradientDrawable();
        gold.setColor(0xFFD9B877);
        gold.setCornerRadius(dp(13));
        download.setBackground(gold);

        AppWidgetManager manager = getSystemService(AppWidgetManager.class);
        if (manager.isRequestPinAppWidgetSupported()) {
            button(row(sheet), "Додати віджет на екран", v -> chooseSize(manager));
        }

        note = new TextView(this);
        note.setTextColor(0xFF7E848E);
        note.setTextSize(11);
        note.setGravity(Gravity.CENTER);
        note.setPadding(0, dp(10), 0, 0);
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
        if (SvitloWidget.hasWidgets(this) || Notices.lead(this) > 0) RefreshJob.schedule(this);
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
                if (LEADS[i] > 0) {
                    RefreshJob.schedule(this);
                    // Android 13+ питає дозвіл сам; раніші версії — лише через налаштування
                    if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(
                            android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 1);
                    } else if (!notificationsAllowed()) {
                        askInSettings();
                    }
                }
                show();
                SvitloWidget.draw(this);
            })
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
        refreshButton.setText("Оновлюю…");
        new Thread(() -> {
            boolean ok = Store.refresh(this);
            SvitloWidget.draw(getApplicationContext());
            runOnUiThread(() -> {
                show();
                problem.setVisibility(ok ? View.GONE : View.VISIBLE);
                refreshButton.setEnabled(true);
                refreshButton.setText(ok ? "✓ Перевірено" : "✗ Нема зв’язку");
                // кілька секунд показуємо результат, потім кнопка знову готова
                refreshButton.postDelayed(() -> refreshButton.setText("Оновити"), 3000);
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

    /** Дві картинки (смужка, спіраль) з поточними даними й темою; вибрана має золоту рамку. */
    private void showGraphMenu(Schedule s, ZonedDateTime now, String queue, Theme theme, String updated, boolean stale) {
        boolean ofWidget = widgetId != AppWidgetManager.INVALID_APPWIDGET_ID;
        graphTitle.setVisibility(ofWidget ? View.VISIBLE : View.GONE);
        graphRow.setVisibility(ofWidget ? View.VISIBLE : View.GONE);
        if (!ofWidget) return;
        boolean chosen = Store.spiral(this, widgetId);
        int[] size = SvitloWidget.sizeOf(getSystemService(AppWidgetManager.class), widgetId,
            getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE);
        boolean fits = Painter.spiralFits(size[0], size[1], getResources().getConfiguration().fontScale);
        float density = Math.min(2f, getResources().getDisplayMetrics().density);
        for (int i = 0; i < 2; i++) {
            boolean spiral = i == 1;
            graphImage[i].setImageBitmap(Painter.draw(320, spiral ? 360 : 250, density, 1f, theme, s, now, queue,
                updated, stale, null, spiral));
            boolean on = spiral == chosen;
            GradientDrawable frame = new GradientDrawable();
            frame.setColor(on ? 0x22D9B877 : 0x00000000);
            frame.setCornerRadius(dp(14));
            frame.setStroke(dp(on ? 2 : 1), on ? 0xFFD9B877 : 0x33FFFFFF);
            graphCard[i].setBackground(frame);
            String name = spiral ? "Спіраль" : "Смужка";
            boolean tooLow = spiral && !fits;
            graphCaption[i].setText(tooLow ? name + " · віджет замалий" : name);
            graphCaption[i].setTextColor(on ? 0xFFD9B877 : 0xFFB8BDC7);
            graphCard[i].setContentDescription("Графік: " + name + (on ? ", вибрано" : "")
                + (tooLow ? ". Віджет замалий для спіралі, поки що показує смужку" : ""));
        }
    }

    private void show() {
        String queue = Store.queue(this);
        Theme theme = Store.theme(this);
        queueButton.setText(queue == null ? "Обрати чергу" : "Черга " + queue);
        themeName.setText("Тема: " + theme.name);
        int lead = Notices.lead(this);
        noticeButton.setText(lead == 0 ? "🔕 Сповіщення вимкнені"
            : !notificationsAllowed() ? "⚠️ Сповіщення заборонені в телефоні"
            : "🔔 Сповіщати за " + (lead == 60 ? "1 годину" : lead + " хв"));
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
        int height = Math.round((128 + rows * 27) * Store.textScale(fontScale));
        showGraphMenu(s, now, queue, theme, SvitloWidget.updated(json), SvitloWidget.stale(json));
        preview.setImageBitmap(
            Painter.draw(width, height, density, fontScale, theme, s, now, queue,
                SvitloWidget.updated(json), SvitloWidget.stale(json), newVersion, false));
        preview.setContentDescription(SvitloWidget.description(s, queue, SvitloWidget.stale(json), now, newVersion));
    }
}
