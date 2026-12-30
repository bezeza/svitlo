package io.github.bezeza.svitlo;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;

import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;

/** Малює весь віджет картинкою: так вигляд однаковий на всіх лаунчерах. Одиниці — dp. */
final class Painter {
    private final Canvas cv;
    private final Theme t;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float w, h;

    private Painter(Canvas cv, Theme t, float w, float h) {
        this.cv = cv;
        this.t = t;
        this.w = w;
        this.h = h;
    }

    private static final float RADIUS = 20;

    /** Найнижчий віджет (dp полотна), на якому вміщується спіраль; нижче лишається смужка. */
    static final float SPIRAL_HEIGHT = 330;

    private String updated = "";
    private boolean stale;
    private String newVersion;
    /** З котрої години оголошені аварійні відключення, або null. */
    private String emergency;

    /** Вигляд за розміром полотна: 2×1, смужка 4×1, повний 4×2 і 4×3. */
    enum Mode { SMALL, STRIP, FULL }

    /** Вужче за це (у dp полотна) малюємо 2×1. */
    static final float SMALL_WIDTH = 230;
    /** Нижче за це повний вигляд не вміщує статус, графік доби й два відключення: тоді смужка. */
    static final float FULL_HEIGHT = 104;

    static Mode modeFor(float width, float height) {
        if (width < SMALL_WIDTH) return Mode.SMALL;
        return height < FULL_HEIGHT ? Mode.STRIP : Mode.FULL;
    }

    /** s == null, коли даних немає взагалі. stale — дані давно не оновлювались. */
    static Bitmap draw(int widthDp, int heightDp, float density, float fontScale, Theme theme, Schedule s,
                       ZonedDateTime now, String queue, String updated, boolean stale, String newVersion,
                       boolean spiral, String emergency) {
        float scale = Math.min(density, 3f);
        // Великий системний шрифт: малюємо на меншому «полотні» й збільшуємо, усе росте разом з текстом
        float k = Store.textScale(fontScale);
        Mode mode = modeFor(widthDp / k, heightDp / k);
        // Спіраль малюється лише у своєму віджеті і сама заповнює його; замалий для неї лишається смужкою
        boolean spiralOk = spiral && mode == Mode.FULL && heightDp / k >= SPIRAL_HEIGHT;
        // Вузький віджет (2×1 і подібні) теж росте разом з розміром, а не висить маленьким у великій плитці
        if (queue != null && s != null && mode == Mode.SMALL) k *= smallGrowth(widthDp / k, heightDp / k);
        // Великий віджет: усе росте разом з ним, щоб вміст заповнював висоту, а не висів маленьким посередині
        if (queue != null && s != null && mode == Mode.FULL && !spiralOk) {
            k *= growth(widthDp / k, heightDp / k);
        }
        float lw = widthDp / k, lh = heightDp / k;
        Bitmap bmp = Bitmap.createBitmap(Math.round(widthDp * scale), Math.round(heightDp * scale), Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);
        cv.scale(scale * k, scale * k);
        Painter painter = new Painter(cv, theme, lw, lh);
        painter.updated = updated;
        painter.stale = stale;
        painter.newVersion = newVersion;
        painter.emergency = emergency;
        painter.background();
        if (queue == null) painter.message("Оберіть чергу", "натисніть тут");
        else if (s == null) painter.message("Немає даних", "Черга " + queue + " · натисніть тут");
        else if (spiralOk) painter.spiralFull(s, now, queue);
        else switch (mode) {
            case SMALL: painter.small(s, now, queue); break;
            case STRIP: painter.strip(s, now, queue); break;
            default: painter.full(s, now, queue);
        }
        return bmp;
    }

    private void background() {
        RectF r = new RectF(0.75f, 0.75f, w - 0.75f, h - 0.75f);
        // фон завжди непрозорий: віджет читається на будь-яких шпалерах
        p.setShader(new LinearGradient(0, 0, w * 0.4f, h, t.top | 0xFF000000, t.bottom | 0xFF000000,
            Shader.TileMode.CLAMP));
        cv.drawRoundRect(r, RADIUS, RADIUS, p);
        p.setShader(null);
        if (t.motif) Motif.japan(cv, p, w, h);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1);
        p.setColor(t.edge);
        cv.drawRoundRect(r, RADIUS, RADIUS, p);
        p.setStyle(Paint.Style.FILL);
    }

    private void message(String title, String hint) {
        title = fitText(title, 17, w - 16, true);
        text(title, w / 2, h / 2 - 2, p.getTextSize(), t.text, true, Paint.Align.CENTER);
        hint = fitText(hint, 12, w - 16, false);
        text(hint, w / 2, h / 2 + 18, p.getTextSize(), t.soft, false, Paint.Align.CENTER);
    }

    /** Нижче цього заввишки (dp полотна) у малому вигляді вміщується один рядок. */
    static final float SMALL_TWO_LINES = 38;

    private void small(Schedule s, ZonedDateTime now, String queue) {
        int state = s.slots[Schedule.slotOf(now)];
        float mid = h / 2;
        String urgent = emergency == null ? null : "⚠️ Аварійні з " + emergency;
        boolean tall = h >= 90;
        boolean two = h >= SMALL_TWO_LINES;
        float room = w - 26;
        // одного рядка мало: застарілі дані важливіші за стан, тож говоримо про них
        boolean oldOnly = !two && (stale || urgent != null);
        String word = !oldOnly ? Schedule.plain(state) : urgent != null ? "Аварійні з " + emergency : "Дані застаріли";
        fit(word, 18, room, true);
        if (p.measureText(word) > room && !oldOnly) word = Schedule.brief(state);
        word = fitText(word, 18, room, true);
        float size = p.getTextSize();
        float width = p.measureText(word);
        float x = (w - width - 16) / 2;
        float y = !two ? mid + size * 0.34f : tall ? mid - 6 : mid - 3;
        dot(x + 5, y - size * 0.34f, oldOnly ? Schedule.MAYBE : state);
        text(word, x + 16, y, size, oldOnly ? t.warn : t.text, true, Paint.Align.LEFT);
        if (!two) return;
        boolean third = tall && h >= 100;
        if ((stale || urgent != null) && !third) {
            String old = fitText(urgent != null ? urgent : "⚠️ Дані застаріли", 13, w - 12, true);
            text(old, w / 2, y + 22, p.getTextSize(), t.warn, true, Paint.Align.CENTER);
            return;
        }
        // коли третього рядка нема, черга стоїть поруч із часом
        String till = third ? s.shortNext(now) : queue + " · " + s.shortNext(now);
        till = fitText(till, 15, w - 16, true);
        text(till, w / 2, y + 22, p.getTextSize(), t.accent, true, Paint.Align.CENTER);
        if (third) {
            String last = stale ? "⚠️ Дані застаріли" : "Черга " + queue + " · за графіком";
            if (!stale && w < 150) last = "Черга " + queue;
            if (urgent != null) last = urgent;
            text(fitText(last, 11, w - 12, true), w / 2, y + 40, p.getTextSize(),
                stale || urgent != null ? t.warn : t.faint, stale || urgent != null, Paint.Align.CENTER);
        }
    }

    // Смужка: заголовок, потім графік доби, підписи годин і відключення, поки вони вміщуються.
    // Нижче STRIP_BAR графіка нема взагалі: це режим 4×1 заввишки близько 40 dp.
    private static final float STRIP_PAD = 6, STRIP_HEAD = 20, STRIP_GAP = 5, STRIP_BAR_H = 14,
        STRIP_LABELS = 12, STRIP_TIMES = 17;
    static final float STRIP_BAR = 2 * STRIP_PAD + STRIP_HEAD + STRIP_GAP + STRIP_BAR_H;
    static final float STRIP_LABELED = STRIP_BAR + STRIP_LABELS;
    static final float STRIP_FULL = STRIP_LABELED + STRIP_TIMES + STRIP_GAP;

    private void strip(Schedule s, ZonedDateTime now, String queue) {
        float pad = 16;
        boolean bar = h >= STRIP_BAR, labels = h >= STRIP_LABELED, times = h >= STRIP_FULL;
        float body = STRIP_HEAD + (bar ? STRIP_GAP + STRIP_BAR_H : 0) + (labels ? STRIP_LABELS : 0)
            + (times ? STRIP_TIMES + STRIP_GAP : 0);
        float top = Math.max(2, (h - body) / 2);
        int state = s.slots[Schedule.slotOf(now)];
        dot(pad + 5, top + 10, state);
        String word = Schedule.plain(state);
        float wordRoom = (w - pad * 2 - 18) * 0.6f;
        fit(word, 16, wordRoom, true);
        if (p.measureText(word) > wordRoom) word = Schedule.brief(state);
        word = fitText(word, 16, wordRoom, true);
        float used = p.measureText(word);
        text(word, pad + 18, top + 15, p.getTextSize(), t.text, true, Paint.Align.LEFT);
        float room = w - pad * 2 - used - 28;
        boolean warn = stale || emergency != null;
        String till = emergency != null ? "⚠️ Аварійні з " + emergency
            : stale ? "⚠️ Дані застаріли" : "черга " + queue + " · " + s.shortNext(now);
        fit(till, 14, room, true);
        if (p.measureText(till) > room && !warn) till = s.shortNext(now);
        till = fitText(till, 14, room, true);
        text(till, w - pad, top + 15, p.getTextSize(), warn ? t.warn : t.accent, true, Paint.Align.RIGHT);
        if (!bar) return;
        float y = top + STRIP_HEAD + STRIP_GAP;
        bar(s, 0, now, pad, y, w - pad * 2, STRIP_BAR_H, labels);
        if (!times) return;
        String line = fitText(s.summary(Schedule.slotOf(now)), 13, w - pad * 2, true);
        text(line, w / 2, y + STRIP_BAR_H + STRIP_LABELS + 13, p.getTextSize(), t.soft, true, Paint.Align.CENTER);
    }

    // Повний вигляд складається з блоків, які Plan розкладає за висотою. Усе вміщується без зменшення
    // шрифту: бракує місця — зникають підписи годин і зайві рядки відключень, а не дрібнішає все.
    private static final float PAD_V = 5, HEAD_H = 20, CHANGE_H = 15, BAR_H = 12, BAR_GAP = 4, AFTER_BAR = 3,
        LABELS_H = 12, ROW_H = 20, ROW_GAP = 2, DAY_H = 18, DAY_BAR = 4 + BAR_H, LEGEND_H = 16, FOOT_H = 14, PILL_H = 24;
    private static final int MAX_ROWS = 6;
    private static final float GAP_MAX = 72;
    /** Найвужче логічне полотно, на якому повний вигляд ще читається, і найбільше збільшення великого віджета. */
    static final float GROW_MIN_WIDTH = 220, GROW_MAX = 2f;

    /** Чи вміщується спіраль у віджет такого розміру (dp) при цьому масштабі шрифту; інакше малюється смужка. */
    static boolean spiralFits(int widthDp, int heightDp, float fontScale) {
        float k = Store.textScale(fontScale);
        return modeFor(widthDp / k, heightDp / k) == Mode.FULL && heightDp / k >= SPIRAL_HEIGHT;
    }

    /** Найменша плитка «маленького» вигляду (dp) і найбільше його збільшення. */
    static final float SMALL_BASE_W = 110, SMALL_BASE_H = 100, SMALL_GROW_MAX = 2f;

    /** У скільки разів збільшити «маленький» вигляд на полотні lw×lh (dp): 1, коли воно не більше за 2×1. */
    static float smallGrowth(float lw, float lh) {
        return Math.max(1f, Math.min(Math.min(lw / SMALL_BASE_W, lh / SMALL_BASE_H), SMALL_GROW_MAX));
    }

    /** Скільки відключень на добу закладено в масштаб великого віджета. */
    private static final int TYPICAL_ROWS = 3;

    /**
     * У скільки разів збільшити великий віджет. Залежить лише від його розміру: коли з’являється чи зникає
     * графік на завтра або міняється кількість відключень, шрифти й смужки лишаються тими самими.
     */
    static float growth(float lw, float lh) {
        float need = plan(1000, TYPICAL_ROWS, TYPICAL_ROWS, false, false).used;
        float g = Math.min(Math.min(lw / GROW_MIN_WIDTH, lh / need), GROW_MAX);
        return Math.max(1f, g);
    }

    static final class Plan {
        int todayRows, tomorrowRows;
        boolean labels, tomorrow, legend, footer, pill;
        float used;
    }

    static Plan plan(float height, int todayCount, int tomorrowCount,
                     boolean stale, boolean hasUpdate) {
        Plan pl = new Plan();
        float base = 2 * PAD_V + HEAD_H + CHANGE_H + BAR_GAP + BAR_H + AFTER_BAR;
        float left = height - base;
        // попередження про старі дані й плашка оновлення важливіші за завтра: місце під них беремо першим,
        // а попередження стоїть над плашкою
        if (stale) {
            pl.footer = true;
            left -= FOOT_H;
        }
        if (hasUpdate) {
            pl.pill = true;
            left -= PILL_H;
        }
        float row = ROW_H + ROW_GAP;
        int wantToday = Math.min(MAX_ROWS, Math.max(1, todayCount));
        if (left >= row) {
            pl.todayRows = 1;
            left -= row;
        }
        if (wantToday > 1 && pl.todayRows == 1 && left >= row) {
            pl.todayRows = 2;
            left -= row;
        }
        if (left >= LABELS_H) {
            pl.labels = true;
            left -= LABELS_H;
        }
        float day = DAY_H + DAY_BAR;
        if (pl.todayRows >= Math.min(2, wantToday) && left >= day) {
            pl.tomorrow = true;
            left -= day;
            if (left >= LEGEND_H) {
                pl.legend = true;
                left -= LEGEND_H;
            }
        }
        if (!pl.footer && !pl.pill && left >= FOOT_H) {
            pl.footer = true;
            left -= FOOT_H;
        }
        int wantTomorrow = pl.tomorrow ? Math.min(MAX_ROWS, Math.max(1, tomorrowCount)) : 0;
        // лишок роздаємо рядкам: спершу перший рядок завтра, далі по черзі сьогодні й завтра
        while (left >= row && (pl.todayRows < wantToday || pl.tomorrowRows < wantTomorrow)) {
            if (pl.tomorrowRows == 0 && wantTomorrow > 0) pl.tomorrowRows++;
            else if (pl.todayRows < wantToday && (pl.todayRows <= pl.tomorrowRows || pl.tomorrowRows >= wantTomorrow)) pl.todayRows++;
            else pl.tomorrowRows++;
            left -= row;
        }
        pl.used = height - left;
        return pl;
    }

    /** Відключення в n рядків: одне чи кілька, решта одним рядком «ще: …». n == 1 і багато відключень — лише «ще: …». */
    private static Schedule.Shown shownFor(List<Schedule.Outage> all, int n, int now) {
        if (n >= 2) return Schedule.fitRows(all, n, now);
        int start = 0;
        while (all.size() - start > 1 && now >= 0 && all.get(start).to <= now) start++;
        List<Schedule.Outage> rest = all.subList(start, all.size());
        if (rest.size() <= 1) return new Schedule.Shown(rest, new ArrayList<>());
        return new Schedule.Shown(new ArrayList<>(), rest);
    }

    private static int rowCount(Schedule.Shown shown) {
        return Math.max(1, shown.rows.size() + (shown.later.isEmpty() ? 0 : 1));
    }

    private void full(Schedule s, ZonedDateTime now, String queue) {
        float pad = 16, inner = w - pad * 2;
        List<Schedule.Outage> today = s.outages(0), tomorrow = s.outages(48);
        boolean known = s.slots[48] != Schedule.NONE;
        Plan plan = plan(h, today.size(), Math.max(TYPICAL_ROWS, tomorrow.size()), stale || emergency != null, newVersion != null);
        int nowSlot = Schedule.slotOf(now);
        Schedule.Shown first = shownFor(today, plan.todayRows, nowSlot);
        Schedule.Shown second = shownFor(tomorrow, plan.tomorrowRows, -1);

        // вільне місце розподіляємо між блоками (не більше GAP_MAX на проміжок), решту лишаємо по краях
        // графіка на завтра ще немає: місце під нього лишаємо, щоб нічого не зсувалося й не міняло розмір
        int gaps = 2 + (plan.todayRows > 0 ? 1 : 0) + (plan.tomorrow ? 1 : 0);
        float gap = Math.min(GAP_MAX, Math.max(0, h - plan.used) / gaps);
        float spare = Math.max(0, h - plan.used - gap * gaps);
        cv.save();
        cv.translate(0, spare / 2 + PAD_V);
        int state = s.slots[nowSlot];
        dot(pad + 6, 10, state);
        String pill = "Черга " + queue;
        font(11, true);
        float pillW = p.measureText(pill) + 18;
        p.setColor(t.chip);
        cv.drawRoundRect(new RectF(w - pad - pillW, 0, w - pad, HEAD_H), 10, 10, p);
        text(pill, w - pad - pillW / 2, 14, 11, t.accent, true, Paint.Align.CENTER);
        float statusRoom = inner - pillW - 28;
        String status = Schedule.plain(state);
        fit(status, 19, statusRoom, true);
        if (p.measureText(status) > statusRoom) status = Schedule.brief(state);
        status = fitText(status, 19, statusRoom, true);
        text(status, pad + 21, 15, p.getTextSize(), t.text, true, Paint.Align.LEFT);
        text(fitText(s.next(now), 13, inner, false), pad, HEAD_H + 11, p.getTextSize(), t.soft, false, Paint.Align.LEFT);

        float y = HEAD_H + CHANGE_H + BAR_GAP + gap;
        bar(s, 0, now, pad, y, inner, BAR_H, plan.labels);
        y += BAR_H + (plan.labels ? LABELS_H : 0) + AFTER_BAR + gap;
        if (plan.todayRows > 0) {
            rows(first, s.known(0), pad, y, inner, nowSlot);
            y += rowCount(first) * (ROW_H + ROW_GAP) + gap;
        }
        if (plan.tomorrow) {
            text(known ? "Завтра" : "Завтра: графіка ще немає", pad, y + 13, 13, t.accent, true, Paint.Align.LEFT);
            y += DAY_H;
            bar(s, 48, null, pad, y, inner, BAR_H, false); // без графіка смужка сіра
            y += DAY_BAR;
            if (plan.tomorrowRows > 0) {
                if (known) rows(second, s.known(48), pad, y, inner, -1);
                y += plan.tomorrowRows * (ROW_H + ROW_GAP);
            }
            y += gap;
        }
        if (plan.legend) {
            legend(y + 1, pad, inner);
            y += LEGEND_H;
        }
        if (stale || emergency != null) {
            // попередження стоїть над плашкою оновлення, а не замість неї
            String since = updated.replace("⚠️ ", "").replace("дані від ", "від ");
            String old = emergency != null
                ? "⚠️ Аварійні відключення з " + emergency + (stale ? " · дані застаріли" : "")
                : "⚠️ Дані застаріли" + (since.isEmpty() ? "" : " · " + since);
            text(fitText(old, 11, inner, true), w / 2, y + 11, p.getTextSize(), t.warn, true, Paint.Align.CENTER);
            y += FOOT_H;
        }
        if (plan.pill) updatePill(y + 2, pad, inner);
        else if (plan.footer && !stale && emergency == null) {
            text(fitText("за графіком · " + updated, 10, inner, false), w / 2, y + 11, p.getTextSize(), t.faint, false,
                Paint.Align.CENTER);
        }
        cv.restore();
    }

    /** Підвищений вигляд: заголовок, подвійне коло доби (0–12 всередині, 12–24 зовні), легенда. */
    private void spiralFull(Schedule s, ZonedDateTime now, String queue) {
        float pad = 16, inner = w - pad * 2;
        int nowSlot = Schedule.slotOf(now);
        int state = s.slots[nowSlot];
        cv.save();
        cv.translate(0, PAD_V);
        dot(pad + 6, 10, state);
        String pill = "Черга " + queue;
        font(11, true);
        float pillW = p.measureText(pill) + 18;
        p.setColor(t.chip);
        cv.drawRoundRect(new RectF(w - pad - pillW, 0, w - pad, HEAD_H), 10, 10, p);
        text(pill, w - pad - pillW / 2, 14, 11, t.accent, true, Paint.Align.CENTER);
        float statusRoom = inner - pillW - 28;
        String status = fitText(Schedule.plain(state), 19, statusRoom, true);
        text(status, pad + 21, 15, p.getTextSize(), t.text, true, Paint.Align.LEFT);
        text(fitText(s.next(now), 13, inner, false), pad, HEAD_H + 11, p.getTextSize(), t.soft, false, Paint.Align.LEFT);

        float top = HEAD_H + CHANGE_H + 8;
        float below = LEGEND_H + FOOT_H + 4;
        float size = Math.min(inner, h - 2 * PAD_V - top - below);
        // високий віджет: вільне місце ділимо між колом, легендою і рядками, щоб не лишати порожнечі
        float sg = Math.min(GAP_MAX, Math.max(0, h - 2 * PAD_V - top - size - below - (ROW_H + ROW_GAP + 8)) / 3);
        top += sg;
        float cx = w / 2, cy = top + size / 2, r = size / 2;
        dial(s, nowSlot, cx, cy, r);
        // у центрі: дата і підсумок доби
        int off = 0, on = 0;
        for (int i = 0; i < 48; i++) {
            if (s.slots[i] == Schedule.OFF) off++;
            else if (s.slots[i] == Schedule.ON) on++;
        }
        String[] wd = {"пн", "вт", "ср", "чт", "пт", "сб", "нд"};
        text("Сьогодні", cx, cy - r * 0.17f, Math.max(11, r * 0.12f), t.text, true, Paint.Align.CENTER);
        text(wd[now.getDayOfWeek().getValue() - 1] + " " + String.format("%02d.%02d.%d", now.getDayOfMonth(),
            now.getMonthValue(), now.getYear()), cx, cy - r * 0.03f, Math.max(9, r * 0.08f), t.soft, false, Paint.Align.CENTER);
        // підсумок словами: цифри без підпису (−8 · 3 · +14,5) ніхто не розумів
        float ny = cy + r * 0.2f, fs = Math.max(9, r * 0.075f);
        text(hours(off) + " год без світла", cx, ny, fs, t.off, true, Paint.Align.CENTER);
        text(hours(on) + " год зі світлом", cx, ny + fs * 1.45f, fs, t.on, true, Paint.Align.CENTER);
        float y = top + size + 4 + sg;
        legend(y, pad, inner);
        y += LEGEND_H + 2 + sg;
        // вільне місце під колом: рядки відключень
        int room = (int) ((h - 2 * PAD_V - y - FOOT_H - 4) / (ROW_H + ROW_GAP));
        List<Schedule.Outage> today = s.outages(0);
        if (room >= 1 && !today.isEmpty()) {
            Schedule.Shown shown = shownFor(today, Math.min(room, Math.min(MAX_ROWS, 4)), nowSlot);
            rows(shown, s.known(0), pad, y, inner, nowSlot);
            y += rowCount(shown) * (ROW_H + ROW_GAP);
        }
        String foot = emergency == null ? "за графіком · " + updated : "⚠️ Аварійні відключення з " + emergency;
        text(fitText(foot, 10, inner, emergency != null), w / 2, y + 11, p.getTextSize(),
            emergency == null ? t.faint : t.warn, emergency != null, Paint.Align.CENTER);
        cv.restore();
    }

    /** Години з півгодинних слотів: 19 слотів → «9,5». */
    private static String hours(int slots) {
        return slots / 2 + (slots % 2 == 1 ? ",5" : "");
    }

    /**
     * Спіраль на два витки: одна стрічка, радіус якої росте безперервно від 0:00 (всередині) до 24:00 (зовні).
     * Перший виток — години 0–12, другий — 12–24; 12:00 і 0:00 угорі. Слот — півгодини, 15° кута.
     */
    private void dial(Schedule s, int nowSlot, float cx, float cy, float r) {
        float th = r * 0.18f, pitch = r * 0.20f;
        float rEnd = r - th / 2, rStart = rEnd - 2 * pitch;
        float step = 1f / 4;               // підкроків на слот: стрічка плавно вигинається
        p.setStyle(Paint.Style.FILL);
        for (int i = 0; i < 48; i++) {
            int st = s.slots[i];
            p.setColor(st == Schedule.ON ? t.on : st == Schedule.OFF ? t.off : st == Schedule.MAYBE ? t.maybe : t.unknown);
            Path seg = new Path();
            int n = Math.round(1 / step);
            for (int k = 0; k <= n; k++) {
                float x = i + k * step + (k == n ? 0.04f : 0);
                float rc = rStart + pitch * x / 24f + th / 2;
                double a = Math.toRadians(-90 + x * 15);
                float px = cx + (float) Math.cos(a) * rc, py = cy + (float) Math.sin(a) * rc;
                if (k == 0) seg.moveTo(px, py); else seg.lineTo(px, py);
            }
            for (int k = n; k >= 0; k--) {
                float x = i + k * step + (k == n ? 0.04f : 0);
                float rc = rStart + pitch * x / 24f - th / 2;
                double a = Math.toRadians(-90 + x * 15);
                seg.lineTo(cx + (float) Math.cos(a) * rc, cy + (float) Math.sin(a) * rc);
            }
            seg.close();
            cv.drawPath(seg, p);
        }
        // межі годин поперек стрічки
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1);
        p.setColor(0x33000000);
        for (int hh = 0; hh < 24; hh++) {
            float x = hh * 2;
            float rc = rStart + pitch * x / 24f;
            double a = Math.toRadians(-90 + x * 15);
            cv.drawLine(cx + (float) Math.cos(a) * (rc - th / 2), cy + (float) Math.sin(a) * (rc - th / 2),
                cx + (float) Math.cos(a) * (rc + th / 2), cy + (float) Math.sin(a) * (rc + th / 2), p);
        }
        // години на стрічці
        float fs = Math.max(9, th * 0.6f);
        for (int hh = 0; hh < 24; hh++) {
            float x = hh * 2;
            float rc = rStart + pitch * x / 24f;
            double a = Math.toRadians(-90 + x * 15);
            float px = cx + (float) Math.cos(a) * rc, py = cy + (float) Math.sin(a) * rc + fs * 0.35f;
            int st = s.slots[hh * 2];
            int bg = st == Schedule.ON ? t.on : st == Schedule.OFF ? t.off : st == Schedule.MAYBE ? t.maybe : t.unknown;
            boolean light = (0.299f * Color.red(bg) + 0.587f * Color.green(bg) + 0.114f * Color.blue(bg)) > 140;
            int ink = light ? 0xFF111111 : 0xFFFFFFFF, halo = light ? 0x99FFFFFF : 0x99000000;
            font(fs, true);
            p.setTextAlign(Paint.Align.CENTER);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(fs * 0.22f);
            p.setColor(halo);
            cv.drawText(String.valueOf(hh), px, py, p);
            p.setStyle(Paint.Style.FILL);
            p.setColor(ink);
            cv.drawText(String.valueOf(hh), px, py, p);
            p.setTextAlign(Paint.Align.LEFT);
        }
        // зараз: біла риска поперек стрічки в середині поточного слота
        float xn = nowSlot + 0.5f;
        float rn = rStart + pitch * xn / 24f;
        double an = Math.toRadians(-90 + xn * 15);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(2.5f);
        p.setColor(0xFFFFFFFF);
        cv.drawLine(cx + (float) Math.cos(an) * (rn - th / 2 - 1), cy + (float) Math.sin(an) * (rn - th / 2 - 1),
            cx + (float) Math.cos(an) * (rn + th / 2 + 1), cy + (float) Math.sin(an) * (rn + th / 2 + 1), p);
        p.setStyle(Paint.Style.FILL);
    }

    /** Що означають кольори смужки доби. */
    private void legend(float top, float x, float width) {
        int[] states = {Schedule.ON, Schedule.OFF, Schedule.MAYBE, Schedule.NONE};
        String[] names = {"є", "нема", "можливо", "невідомо"};
        float[] at = new float[states.length];
        float total = 0;
        for (int i = 0; i < states.length; i++) {
            font(10, false);
            at[i] = total;
            total += 12 + p.measureText(names[i]) + 12;
        }
        float start = x + (width - total + 12) / 2;
        for (int i = 0; i < states.length; i++) {
            int c = states[i] == Schedule.ON ? t.on : states[i] == Schedule.OFF ? t.off
                : states[i] == Schedule.MAYBE ? t.maybe : t.unknown;
            p.setColor(c);
            cv.drawRoundRect(new RectF(start + at[i], top + 3, start + at[i] + 8, top + 11), 2, 2, p);
            text(names[i], start + at[i] + 12, top + 11, 10, t.soft, false, Paint.Align.LEFT);
        }
    }

    /** Яскрава плашка про оновлення: її видно одразу, а натискання веде до кнопки оновлення. */
    private void updatePill(float top, float x, float width) {
        p.setColor(t.accent);
        cv.drawRoundRect(new RectF(x, top, x + width, top + 22), 11, 11, p);
        String line = fitText("🎉 Ух ти, оновлення є! Ану, друже, оновись", 12, width - 16, true);
        text(line, x + width / 2, top + 15.5f, p.getTextSize(), t.bottom | 0xFF000000, true, Paint.Align.CENTER);
    }

    private void dot(float x, float y, int state) {
        int color = state == Schedule.ON ? t.on
            : state == Schedule.OFF ? t.off : state == Schedule.MAYBE ? t.maybe : t.unknown;
        p.setColor(color & 0x00FFFFFF | 0x38000000);
        cv.drawCircle(x, y, 9.5f, p);
        p.setColor(color);
        cv.drawCircle(x, y, 5.5f, p);
    }

    /** Смужка доби висотою height; підписи годин під нею, якщо labels. */
    private void bar(Schedule s, int from, ZonedDateTime now, float x, float y, float width, float height,
                     boolean labels) {
        float cell = width / 48f;
        Path clip = new Path();
        clip.addRoundRect(new RectF(x, y, x + width, y + height), height / 2.5f, height / 2.5f, Path.Direction.CW);
        cv.save();
        cv.clipPath(clip);
        for (int i = 0; i < 48; i++) {
            int st = s.slots[from + i];
            p.setColor(st == Schedule.ON ? t.on : st == Schedule.OFF ? t.off : st == Schedule.MAYBE ? t.maybe : t.unknown);
            cv.drawRect(x + i * cell, y, x + (i + 1) * cell + 0.5f, y + height, p);
        }
        p.setShader(new LinearGradient(0, y, 0, y + height, 0x40FFFFFF, 0x1A000000, Shader.TileMode.CLAMP));
        cv.drawRect(x, y, x + width, y + height, p);
        p.setShader(null);
        for (int hour = 1; hour < 24; hour++) {
            p.setColor(hour % 2 == 0 ? 0x44000000 : 0x2E000000);
            cv.drawRect(x + hour * 2 * cell - 0.5f, y, x + hour * 2 * cell + 0.5f, y + height, p);
        }
        cv.restore();
        if (labels) {
            // непарні години без цифр позначаємо рискою
            p.setColor(t.faint);
            for (int hour = 1; hour < 24; hour += 2) {
                cv.drawRect(x + hour * 2 * cell - 0.5f, y + height + 2, x + hour * 2 * cell + 0.5f, y + height + 5, p);
            }
        }
        if (now != null) {
            float at = x + (now.getHour() * 60 + now.getMinute()) / 1440f * width;
            // тонка лінія кольору акценту, трохи вища за смужку
            p.setColor(t.accent);
            cv.drawRoundRect(new RectF(at - 1, y - 2, at + 1, y + height + 2), 1, 1, p);
        }
        if (!labels) return;
        // на вузькому полотні (великий шрифт) підписуємо кожні 4 години, щоб цифри не злипались
        for (int hour = 0; hour <= 24; hour += width < 220 ? 4 : 2) {
            Paint.Align align = hour == 0 ? Paint.Align.LEFT : hour == 24 ? Paint.Align.RIGHT : Paint.Align.CENTER;
            text(String.valueOf(hour), x + hour * 2 * cell, y + height + 11, 9.5f, t.soft, false, align);
        }
    }

    /** Кожне відключення окремим рядком: з котрої до котрої і скільки триває. now — поточна півгодина або -1. */
    private void rows(Schedule.Shown shown, boolean known, float x, float y, float width, int now) {
        List<Schedule.Outage> list = shown.rows;
        if (list.isEmpty() && shown.later.isEmpty()) {
            text(Schedule.nothing(known), x + width / 2, y + 14, 13, t.soft, true, Paint.Align.CENTER);
            return;
        }
        for (int i = 0; i < list.size(); i++) {
            Schedule.Outage o = list.get(i);
            float top = y + i * (ROW_H + ROW_GAP);
            boolean past = now >= 0 && o.to <= now;
            boolean current = now >= o.from && now < o.to;
            RectF r = new RectF(x, top, x + width, top + ROW_H);
            p.setColor(t.chip);
            cv.drawRoundRect(r, 8, 8, p);
            if (current) {
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(1.2f);
                p.setColor(t.accent);
                cv.drawRoundRect(r, 8, 8, p);
                p.setStyle(Paint.Style.FILL);
            }
            int mark = o.sure() ? t.off : t.maybe;
            p.setColor(past ? mark & 0x00FFFFFF | 0x66000000 : mark);
            cv.drawRoundRect(new RectF(x + 7, top + 5, x + 11, top + ROW_H - 5), 2, 2, p);

            String range = o.sure() ? range(o.offFrom, o.offTo) : range(o.from, o.to);
            text(range, x + 19, top + 14.5f, 14, past ? t.faint : t.text, true, Paint.Align.LEFT);
            float used = 19 + p.measureText(range) + 10;
            String note = o.note();
            float room = width - used - 8;
            fit(note, 12, room, false);
            // на вузькому полотні довга примітка налізає на час: скорочуємо, а якщо й так ні, прибираємо
            if (p.measureText(note) > room && note.startsWith("можливо ")) {
                note = note.substring("можливо ".length());
                fit(note, 12, room, false);
            }
            if (p.measureText(note) <= room) {
                text(note, x + width - 9, top + 14, p.getTextSize(), past ? t.faint : t.soft, false, Paint.Align.RIGHT);
            }
        }
        if (!shown.later.isEmpty()) {
            float top = y + list.size() * (ROW_H + ROW_GAP);
            p.setColor(t.chip);
            cv.drawRoundRect(new RectF(x, top, x + width, top + ROW_H), 8, 8, p);
            String more = fitText("ще: " + Schedule.join(shown.later, ",  "), 13.5f, width - 18, true);
            text(more, x + width / 2, top + 14.5f, p.getTextSize(), t.soft, true, Paint.Align.CENTER);
        }
    }

    private static String range(int from, int to) {
        return "з " + Schedule.time(from) + " до " + Schedule.time(to);
    }

    private void font(float size, boolean bold) {
        p.setTextSize(size);
        p.setTypeface(Typeface.create(bold ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
    }

    /** Мінімальний розмір шрифту (на полотні, тож з великим системним шрифтом реально більше): нижче він нечитний, тому довгий рядок скорочуємо, а не дрібнимо. */
    static final float MIN_TEXT = 10;

    /** Зменшує шрифт, доки рядок не влізе, але не нижче min. Повертає обраний розмір. */
    private float fit(String s, float size, float max, boolean bold) {
        return fit(s, size, max, bold, Math.min(size, MIN_TEXT));
    }

    private float fit(String s, float size, float max, boolean bold, float min) {
        font(size, bold);
        while (size > min && p.measureText(s) > max) {
            size -= 0.5f;
            p.setTextSize(size);
        }
        return size;
    }

    /** Рядок, що влізає в max на шрифті не дрібнішому за MIN_TEXT: решту замінює «…». Шрифт лишається в p. */
    private String fitText(String s, float size, float max, boolean bold) {
        fit(s, size, max, bold);
        if (p.measureText(s) <= max) return s;
        int n = s.length();
        while (n > 1 && p.measureText(s.substring(0, n) + "…") > max) n--;
        return s.substring(0, n).trim() + "…";
    }

    private void text(String s, float x, float y, float size, int color, boolean bold, Paint.Align align) {
        font(size, bold);
        p.setColor(color);
        p.setTextAlign(align);
        cv.drawText(s, x, y, p);
        p.setTextAlign(Paint.Align.LEFT);
    }
}
