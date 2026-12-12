package io.github.bezeza.svitlo;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;

import java.time.ZonedDateTime;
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

    private String updated = "";
    private boolean stale;
    private String newVersion;

    /** s == null, коли даних немає взагалі. stale — дані давно не оновлювались. */
    static Bitmap draw(int widthDp, int heightDp, float density, float fontScale, Theme theme, Schedule s,
                       ZonedDateTime now, String queue, String updated, boolean stale, String newVersion) {
        float scale = Math.min(density, 3f);
        // Великий системний шрифт: малюємо на меншому «полотні» й збільшуємо, усе росте разом з текстом
        float k = Store.textScale(fontScale);
        float lw = widthDp / k, lh = heightDp / k;
        Bitmap bmp = Bitmap.createBitmap(Math.round(widthDp * scale), Math.round(heightDp * scale), Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(bmp);
        cv.scale(scale * k, scale * k);
        Painter painter = new Painter(cv, theme, lw, lh);
        painter.updated = updated;
        painter.stale = stale;
        painter.newVersion = newVersion;
        painter.background();
        if (queue == null) painter.message("Оберіть чергу", "натисніть тут");
        else if (s == null) painter.message("Немає даних", "Черга " + queue + " · натисніть тут");
        else if (lw < 230) painter.small(s, now, queue);
        else if (lh < 140) painter.strip(s, now, queue);
        else painter.full(s, now, queue);
        return bmp;
    }

    private void background() {
        RectF r = new RectF(0.75f, 0.75f, w - 0.75f, h - 0.75f);
        p.setShader(new LinearGradient(0, 0, w * 0.4f, h, t.top, t.bottom, Shader.TileMode.CLAMP));
        cv.drawRoundRect(r, 24, 24, p);
        p.setShader(null);
        if (t.motif) Motif.japan(cv, p, w, h);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1);
        p.setColor(t.edge);
        cv.drawRoundRect(r, 24, 24, p);
        p.setStyle(Paint.Style.FILL);
    }

    private void message(String title, String hint) {
        fit(title, 17, w - 16, true);
        text(title, w / 2, h / 2 - 2, p.getTextSize(), t.text, true, Paint.Align.CENTER);
        fit(hint, 12, w - 16, false);
        text(hint, w / 2, h / 2 + 18, p.getTextSize(), t.soft, false, Paint.Align.CENTER);
    }

    private void small(Schedule s, ZonedDateTime now, String queue) {
        int state = s.slots[Schedule.slotOf(now)];
        float mid = h / 2;
        boolean tall = h >= 90;
        String word = state == Schedule.ON ? "Світло є" : state == Schedule.OFF ? "Нема світла"
            : state == Schedule.MAYBE ? "Можливо" : "Немає даних";
        float size = fit(word, 18, w - 44, true);
        float width = p.measureText(word);
        float x = (w - width - 16) / 2;
        float y = tall ? mid - 6 : mid - 3;
        dot(x + 5, y - size * 0.34f, state);
        text(word, x + 16, y, size, t.text, true, Paint.Align.LEFT);
        boolean third = tall && h >= 100;
        if (stale && !third) {
            text("⚠️ дані застаріли", w / 2, y + 22, 13, t.maybe, true, Paint.Align.CENTER);
            return;
        }
        // коли третього рядка нема, черга стоїть поруч із часом
        String till = third ? s.shortNext(now) : queue + " · " + s.shortNext(now);
        fit(till, 15, w - 16, true);
        text(till, w / 2, y + 22, p.getTextSize(), t.accent, true, Paint.Align.CENTER);
        if (third) {
            String last = stale ? "⚠️ дані застаріли" : "Черга " + queue + " · за графіком";
            if (!stale && w < 150) last = "Черга " + queue;
            text(last, w / 2, y + 40, 11, stale ? t.maybe : t.faint, stale, Paint.Align.CENTER);
        }
    }

    private void strip(Schedule s, ZonedDateTime now, String queue) {
        float pad = 16;
        float top = Math.max(8, (h - 80) / 2);
        int state = s.slots[Schedule.slotOf(now)];
        dot(pad + 5, top + 10, state);
        text(word(state), pad + 18, top + 16, 16, t.text, true, Paint.Align.LEFT);
        float used = p.measureText(word(state));
        String till = stale ? "⚠️ дані застаріли" : "черга " + queue + " · " + s.shortNext(now);
        fit(till, 14, w - pad * 2 - used - 28, true);
        text(till, w - pad, top + 16, p.getTextSize(), stale ? t.maybe : t.accent, true, Paint.Align.RIGHT);
        bar(s, 0, now, pad, top + 28, w - pad * 2, 16);
        String times = s.summary(Schedule.slotOf(now));
        fit(times, 13, w - pad * 2, true);
        text(times, w / 2, top + 76, p.getTextSize(), t.soft, true, Paint.Align.CENTER);
    }

    private void full(Schedule s, ZonedDateTime now, String queue) {
        float pad = 18, inner = w - pad * 2;
        List<Schedule.Outage> today = s.outages(0), tomorrow = s.outages(48);
        boolean known = s.slots[48] != Schedule.NONE;
        boolean allTomorrow = s.known(48);
        boolean big = h >= 260;

        float head = 48;
        // попередження про старі дані важливіше за оновлення
        boolean notice = !stale && newVersion != null;
        float foot = notice ? 28 : 16;
        float room = h - 20;
        boolean tomorrowRows = big && known;
        // скільки рядків влізає майже без зменшення шрифту
        float fixed = head + 40 + foot + (big ? 26 : 0) + (tomorrowRows ? 40 : 4);
        int max = (int) ((room / 0.9f - fixed) / (ROW_H + ROW_GAP));
        int forTomorrow = tomorrowRows ? Math.max(2, Math.min(tomorrow.size(), max / 2)) : 0;
        int nowSlot = Schedule.slotOf(now);
        Schedule.Shown first = Schedule.fitRows(today, max - forTomorrow, nowSlot);
        Schedule.Shown second = Schedule.fitRows(tomorrow, forTomorrow, -1);

        float day = 38 + rowsHeight(first);
        float next = big ? 26 + (known ? 38 + rowsHeight(second) : 4) : 0;
        float total = head + day + next + foot;
        // якщо все одно не вміщується, зменшуємо все разом, а не обрізаємо години
        cv.save();
        if (total > room) {
            float k = room / total;
            cv.translate(w * (1 - k) / 2, 10);
            cv.scale(k, k);
        } else {
            cv.translate(0, (h - total) / 2);
        }

        int state = s.slots[Schedule.slotOf(now)];
        dot(pad + 6, 12, state);
        String pill = "Черга " + queue;
        font(11, true);
        float pillW = p.measureText(pill) + 18;
        p.setColor(t.chip);
        cv.drawRoundRect(new RectF(w - pad - pillW, 2, w - pad, 23), 11, 11, p);
        text(pill, w - pad - pillW / 2, 16.5f, 11, t.accent, true, Paint.Align.CENTER);
        String status = word(state);
        fit(status, 20, inner - pillW - 28, true);
        text(status, pad + 21, 19, p.getTextSize(), t.text, true, Paint.Align.LEFT);
        String what = s.next(now);
        fit(what, 13, inner, false);
        text(what, pad, 39, p.getTextSize(), t.soft, false, Paint.Align.LEFT);

        float y = head;
        bar(s, 0, now, pad, y, inner, 18);
        rows(first, s.known(0), pad, y + 37, inner, nowSlot);
        y += day;
        if (big) {
            text(known ? "Завтра" : "Завтра: графіка ще нема", pad, y + 17, 13, t.accent, true, Paint.Align.LEFT);
            if (known) {
                bar(s, 48, null, pad, y + 24, inner, 18);
                rows(second, allTomorrow, pad, y + 61, inner, -1);
            }
            y += next;
        }
        if (stale) text(updated, w / 2, y + 12, 11, t.maybe, true, Paint.Align.CENTER);
        else if (notice) updatePill(y + 3, pad, inner);
        else text("за графіком · " + updated, w / 2, y + 12, 10, t.faint, false, Paint.Align.CENTER);
        cv.restore();
    }

    /** Яскрава плашка про оновлення: її видно одразу, а натискання веде до кнопки оновлення. */
    private void updatePill(float top, float x, float width) {
        p.setColor(t.accent);
        cv.drawRoundRect(new RectF(x, top, x + width, top + 22), 11, 11, p);
        String line = "🎉 Ух ти, оновлення є! Ану, друже, оновись";
        fit(line, 12, width - 16, true);
        text(line, x + width / 2, top + 15.5f, p.getTextSize(), t.bottom | 0xFF000000, true, Paint.Align.CENTER);
    }

    /** Стан словами без емодзі: кольорову крапку малюємо самі. */
    private static String word(int state) {
        return Schedule.plain(state);
    }

    private void dot(float x, float y, int state) {
        int color = state == Schedule.ON ? (t.on == 0xFFD5D9E0 ? t.accent : 0xFFFFFFFF)
            : state == Schedule.OFF ? t.off : state == Schedule.MAYBE ? t.maybe : t.unknown;
        p.setColor(color & 0x00FFFFFF | 0x38000000);
        cv.drawCircle(x, y, 9.5f, p);
        p.setColor(color);
        cv.drawCircle(x, y, 5.5f, p);
    }

    /** Смужка доби висотою height і підписи годин під нею. */
    private void bar(Schedule s, int from, ZonedDateTime now, float x, float y, float width, float height) {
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
        // непарні години без цифр позначаємо рискою
        p.setColor(t.faint);
        for (int hour = 1; hour < 24; hour += 2) {
            cv.drawRect(x + hour * 2 * cell - 0.5f, y + height + 3, x + hour * 2 * cell + 0.5f, y + height + 8, p);
        }

        if (now != null) {
            float at = x + (now.getHour() * 60 + now.getMinute()) / 1440f * width;
            p.setColor(t.bottom | 0xFF000000);
            cv.drawRoundRect(new RectF(at - 3, y - 4, at + 3, y + height + 4), 3, 3, p);
            p.setColor(t.accent);
            cv.drawRoundRect(new RectF(at - 1.5f, y - 3, at + 1.5f, y + height + 3), 1.5f, 1.5f, p);
        }
        // на вузькому полотні (великий шрифт) підписуємо кожні 4 години, щоб цифри не злипались
        for (int hour = 0; hour <= 24; hour += width < 220 ? 4 : 2) {
            Paint.Align align = hour == 0 ? Paint.Align.LEFT : hour == 24 ? Paint.Align.RIGHT : Paint.Align.CENTER;
            text(String.valueOf(hour), x + hour * 2 * cell, y + height + 13, 10, t.soft, false, align);
        }
    }

    private static final float ROW_H = 23, ROW_GAP = 4;

    private static float rowsHeight(Schedule.Shown shown) {
        int count = shown.rows.size() + (shown.later.isEmpty() ? 0 : 1);
        return Math.max(1, count) * (ROW_H + ROW_GAP) + 2;
    }

    /** Кожне відключення окремим рядком: з котрої до котрої і скільки триває. now — поточна півгодина або -1. */
    private void rows(Schedule.Shown shown, boolean known, float x, float y, float width, int now) {
        List<Schedule.Outage> list = shown.rows;
        if (list.isEmpty()) {
            text(Schedule.nothing(known), x + width / 2, y + 17, 13, t.soft, true, Paint.Align.CENTER);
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
            cv.drawRoundRect(new RectF(x + 7, top + 6, x + 11, top + ROW_H - 6), 2, 2, p);

            String range = o.sure() ? range(o.offFrom, o.offTo) : range(o.from, o.to);
            text(range, x + 19, top + 16.5f, 14.5f, past ? t.faint : t.text, true, Paint.Align.LEFT);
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
                text(note, x + width - 9, top + 16, p.getTextSize(), past ? t.faint : t.soft, false, Paint.Align.RIGHT);
            }
        }
        if (!shown.later.isEmpty()) {
            float top = y + list.size() * (ROW_H + ROW_GAP);
            p.setColor(t.chip);
            cv.drawRoundRect(new RectF(x, top, x + width, top + ROW_H), 8, 8, p);
            String more = "ще: " + Schedule.join(shown.later, ",  ");
            fit(more, 13.5f, width - 18, true);
            text(more, x + width / 2, top + 16, p.getTextSize(), t.soft, true, Paint.Align.CENTER);
        }
    }

    private static String range(int from, int to) {
        return "з " + Schedule.time(from) + " до " + Schedule.time(to);
    }

    private void font(float size, boolean bold) {
        p.setTextSize(size);
        p.setTypeface(Typeface.create(bold ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
    }

    /** Зменшує шрифт, доки рядок не влізе. Повертає обраний розмір. */
    private float fit(String s, float size, float max, boolean bold) {
        font(size, bold);
        while (size > 8 && p.measureText(s) > max) {
            size -= 0.5f;
            p.setTextSize(size);
        }
        return size;
    }

    private void text(String s, float x, float y, float size, int color, boolean bold, Paint.Align align) {
        font(size, bold);
        p.setColor(color);
        p.setTextAlign(align);
        cv.drawText(s, x, y, p);
        p.setTextAlign(Paint.Align.LEFT);
    }
}
