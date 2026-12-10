package io.github.bezeza.svitlo;

import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.List;

/** Графік однієї черги: 48 півгодин на сьогодні й 48 на завтра. Коди ті самі, що в scripts/svitlo-text.js. */
final class Schedule {
    static final ZoneId KYIV = ZoneId.of("Europe/Kyiv");
    static final int NONE = 0, ON = 1, OFF = 2, MAYBE = 3;

    final int[] slots = new int[96];

    static Schedule of(JSONObject json, String queue, LocalDate today) throws JSONException {
        Schedule s = new Schedule();
        Arrays.fill(s.slots, NONE);
        JSONObject data = json.getJSONObject("fact").getJSONObject("data");
        for (Iterator<String> it = data.keys(); it.hasNext(); ) {
            String ts = it.next();
            LocalDate date = Instant.ofEpochSecond(Long.parseLong(ts)).atZone(KYIV).toLocalDate();
            int base = date.equals(today) ? 0 : date.equals(today.plusDays(1)) ? 48 : -1;
            JSONObject group = data.getJSONObject(ts).optJSONObject("GPV" + queue);
            if (base < 0 || group == null) continue;
            for (int h = 0; h < 24; h++) {
                int[] pair = pair(group.optString(String.valueOf(h + 1)));
                s.slots[base + h * 2] = pair[0];
                s.slots[base + h * 2 + 1] = pair[1];
            }
        }
        return s;
    }

    private static int[] pair(String code) {
        switch (code) {
            case "yes": return new int[]{ON, ON};
            case "no": return new int[]{OFF, OFF};
            case "first": return new int[]{OFF, ON};
            case "second": return new int[]{ON, OFF};
            case "mfirst": return new int[]{MAYBE, ON};
            case "msecond": return new int[]{OFF, MAYBE};
            case "mfirst_no": return new int[]{MAYBE, OFF};
            case "yes_msecond": return new int[]{ON, MAYBE};
            case "maybe": return new int[]{MAYBE, MAYBE};
            default: return new int[]{NONE, NONE};
        }
    }

    /** Проміжки без світла в добі, що починається з from: {початок, кінець, OFF або MAYBE}, у півгодинах доби. */
    List<int[]> outages(int from) {
        List<int[]> out = new ArrayList<>();
        int i = 0;
        while (i < 48) {
            int state = slots[from + i], j = i + 1;
            while (j < 48 && slots[from + j] == state) j++;
            if (state == OFF || state == MAYBE) out.add(new int[]{i, j, state});
            i = j;
        }
        return out;
    }

    /** Півгодина доби як «09:30»; кінець доби — «24:00». */
    static String time(int slot) {
        return String.format("%02d:%02d", slot / 2, (slot % 2) * 30);
    }

    static int slotOf(ZonedDateTime now) {
        return now.getHour() * 2 + now.getMinute() / 30;
    }

    static String status(int state) {
        switch (state) {
            case ON: return "💡 Світло є";
            case OFF: return "🔴 Світла нема";
            case MAYBE: return "🟡 Можливо без світла";
            default: return "Немає графіка";
        }
    }

    static String shortStatus(int state) {
        switch (state) {
            case ON: return "💡 Є";
            case OFF: return "🔴 Нема";
            case MAYBE: return "🟡 Можливо";
            default: return "—";
        }
    }

    /** До котрої триває поточний стан, наприклад «до 13:00». */
    String shortNext(ZonedDateTime now) {
        int cur = slotOf(now);
        if (slots[cur] == NONE) return "даних ще нема";
        int i = change(cur);
        if (i == slots.length || slots[i] == NONE) return "без змін";
        return "до " + (i >= 48 ? "завтра " : "") + clock(i);
    }

    private int change(int cur) {
        int i = cur + 1;
        while (i < slots.length && slots[i] == slots[cur]) i++;
        return i;
    }

    private static String clock(int slot) {
        return String.format("%02d:%02d", (slot % 48) / 2, (slot % 2) * 30);
    }

    /** Що буде далі, наприклад «Вимкнуть о 15:00 · через 2 год 10 хв». */
    String next(ZonedDateTime now) {
        int cur = slotOf(now);
        if (slots[cur] == NONE) return "На сьогодні даних ще нема";
        int i = change(cur);
        if (i == slots.length || slots[i] == NONE) {
            return i <= 48 ? "До кінця доби без змін" : "До кінця завтра без змін";
        }
        String verb = slots[i] == ON ? "Увімкнуть" : slots[i] == OFF ? "Вимкнуть"
            : slots[cur] == OFF ? "Можуть увімкнути" : "Можуть вимкнути";
        int mins = i * 30 - (now.getHour() * 60 + now.getMinute());
        String when = (i >= 48 ? "завтра " : "") + "о " + clock(i);
        return verb + " " + when + " · через " + duration(mins);
    }

    private static String duration(int mins) {
        int h = mins / 60, m = mins % 60;
        if (h > 0 && m > 0) return h + " год " + m + " хв";
        return h > 0 ? h + " год" : m + " хв";
    }
}
