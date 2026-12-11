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
            LocalDate date = dateOf(ts);
            // зіпсований ключ доби пропускаємо, а не ховаємо весь графік
            if (date == null) continue;
            int base = date.equals(today) ? 0 : date.equals(today.plusDays(1)) ? 48 : -1;
            JSONObject day = data.optJSONObject(ts);
            JSONObject group = day == null ? null : day.optJSONObject("GPV" + queue);
            if (base < 0 || group == null) continue;
            for (int h = 0; h < 24; h++) {
                int[] pair = pair(group.optString(String.valueOf(h + 1)));
                s.slots[base + h * 2] = pair[0];
                s.slots[base + h * 2 + 1] = pair[1];
            }
        }
        return s;
    }

    /** Доба за ключем-секундами або null, якщо ключ не число. */
    private static LocalDate dateOf(String ts) {
        try {
            return Instant.ofEpochSecond(Long.parseLong(ts)).atZone(KYIV).toLocalDate();
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** Чи є у файлі хоч якась черга на цю добу. Джерело без сьогоднішньої доби гірше за те, де вона є. */
    static boolean hasDay(JSONObject json, LocalDate day) {
        JSONObject data = json == null ? null : json.optJSONObject("fact");
        data = data == null ? null : data.optJSONObject("data");
        if (data == null) return false;
        for (Iterator<String> it = data.keys(); it.hasNext(); ) {
            String ts = it.next();
            if (day.equals(dateOf(ts)) && data.optJSONObject(ts) != null && data.optJSONObject(ts).length() > 0) return true;
        }
        return false;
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

    /** Одне відключення разом із «можливо» навколо нього. Час у півгодинах доби. */
    static final class Outage {
        final int from, to;       // увесь проміжок, коли світла може не бути
        final int offFrom, offTo; // коли його точно нема; однакові, якщо весь проміжок лише «можливо»

        Outage(int from, int to, int offFrom, int offTo) {
            this.from = from;
            this.to = to;
            this.offFrom = offFrom;
            this.offTo = offTo;
        }

        boolean sure() {
            return offTo > offFrom;
        }

        /** Підпис праворуч у рядку: де ще «можливо», а коли такого нема — скільки триває. */
        String note() {
            if (!sure()) return "можуть вимкнути";
            boolean before = from < offFrom, after = to > offTo;
            if (before && after) return "можливо " + time(from) + "–" + time(to);
            if (after) return "можливо до " + time(to);
            if (before) return "можливо з " + time(from);
            return length(offTo - offFrom);
        }
    }

    /** Відключення в добі, що починається з start (0 — сьогодні, 48 — завтра). */
    List<Outage> outages(int start) {
        List<Outage> out = new ArrayList<>();
        int i = 0;
        while (i < 48) {
            if (!dark(slots[start + i])) {
                i++;
                continue;
            }
            int j = i, offFrom = -1, offTo = -1;
            while (j < 48 && dark(slots[start + j])) {
                if (slots[start + j] == OFF) {
                    if (offFrom < 0) offFrom = j;
                    offTo = j + 1;
                }
                j++;
            }
            out.add(new Outage(i, j, offFrom < 0 ? i : offFrom, offFrom < 0 ? i : offTo));
            i = j;
        }
        return out;
    }

    /** Чи відомий графік на всю добу. Без цього не можна казати, що відключень нема. */
    boolean known(int start) {
        for (int i = start; i < start + 48; i++) {
            if (slots[i] == NONE) return false;
        }
        return true;
    }

    /** Які відключення показати рядками, а які лише перелічити одним рядком нижче. */
    static final class Shown {
        final List<Outage> rows, later;

        Shown(List<Outage> rows, List<Outage> later) {
            this.rows = rows;
            this.later = later;
        }
    }

    /**
     * Вкладає список у max рядків (не менше двох): спершу ховає ті, що вже минули,
     * потім найдальші згортає в останній рядок. now — поточна півгодина або -1.
     */
    static Shown fitRows(List<Outage> all, int max, int now) {
        max = Math.max(2, max);
        int start = 0;
        while (all.size() - start > max && now >= 0 && all.get(start).to <= now) start++;
        List<Outage> rest = all.subList(start, all.size());
        if (rest.size() <= max) return new Shown(rest, new ArrayList<>());
        return new Shown(rest.subList(0, max - 1), rest.subList(max - 1, rest.size()));
    }

    static String nothing(boolean known) {
        return known ? "Відключень не заплановано" : "Графіка ще нема";
    }

    /** Проміжки одним рядком. Знак «?» — світло лише можуть вимкнути. */
    static String join(List<Outage> list, String between) {
        StringBuilder b = new StringBuilder();
        for (Outage o : list) {
            if (b.length() > 0) b.append(between);
            if (o.sure()) b.append(time(o.offFrom)).append("–").append(time(o.offTo));
            else b.append(time(o.from)).append("–").append(time(o.to)).append("?");
        }
        return b.toString();
    }

    /** Відключення сьогодні одним рядком, для вузької смужки. Якщо їх понад три, минулі не показуємо. */
    String summary(int now) {
        List<Outage> list = new ArrayList<>(outages(0));
        if (list.isEmpty()) return nothing(known(0));
        while (list.size() > 3 && list.get(0).to <= now) list.remove(0);
        boolean anySure = false;
        for (Outage o : list) anySure |= o.sure();
        String more = list.size() > 3 ? "  +" + (list.size() - 3) : "";
        String line = join(list.subList(0, Math.min(3, list.size())), "   ") + more;
        // «за графіком»: віджет знає лише графік, аварійних відключень він не бачить
        return anySure ? "За графіком нема: " + line : "За графіком можливо: " + line.replace("?", "");
    }

    private static boolean dark(int state) {
        return state == OFF || state == MAYBE;
    }

    /** «3 год 30 хв» для кількості півгодин. */
    static String length(int slots) {
        return duration(slots * 30);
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
        return "до " + when(i);
    }

    /** Мить зміни словами: «13:00», «опівночі» або «завтра 13:00». */
    private static String when(int slot) {
        if (slot == 48) return "опівночі";
        return (slot > 48 ? "завтра " : "") + clock(slot);
    }

    private int change(int cur) {
        int i = cur + 1;
        while (i < slots.length && slots[i] == slots[cur]) i++;
        return i;
    }

    private static String clock(int slot) {
        return String.format("%02d:%02d", (slot % 48) / 2, (slot % 2) * 30);
    }

    /**
     * Що буде далі, наприклад «Вимкнуть о 15:00». Без «через 2 год»: віджет перемальовується
     * раз на пів години, і такий відлік брехав би.
     */
    String next(ZonedDateTime now) {
        int cur = slotOf(now);
        if (slots[cur] == NONE) return "На сьогодні даних ще нема";
        int i = change(cur);
        if (i == slots.length || slots[i] == NONE) {
            return i <= 48 ? "До кінця доби без змін" : "До кінця завтра без змін";
        }
        // під час «можливо» світло, може, й не вимикали: «увімкнуть» тут брехало б
        if (slots[cur] == MAYBE && slots[i] == ON) return "Світло точно буде з " + when(i);
        String verb = slots[i] == ON ? "Увімкнуть" : slots[i] == OFF ? "Вимкнуть"
            : slots[cur] == OFF ? "Можуть увімкнути" : "Можуть вимкнути";
        return verb + " " + (i == 48 ? "опівночі" : (i > 48 ? "завтра о " : "о ") + clock(i));
    }

    private static String duration(int mins) {
        int h = mins / 60, m = mins % 60;
        if (h > 0 && m > 0) return h + " год " + m + " хв";
        return h > 0 ? h + " год" : m + " хв";
    }
}
