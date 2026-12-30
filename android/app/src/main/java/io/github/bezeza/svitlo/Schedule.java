package io.github.bezeza.svitlo;

import java.util.Locale;
import java.time.format.DateTimeFormatter;
import org.json.JSONArray;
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

        /** Заголовок сповіщення: коли саме чекати темряви. */
        String headline() {
            boolean exact = sure() && from == offFrom;
            return "О " + clock(from) + (exact ? " вимкнуть світло" : " можуть вимкнути світло");
        }

        /** Другий рядок сповіщення. */
        String details() {
            if (!sure()) return "Можливо без світла " + clock(from) + "–" + end(to);
            return "Без світла " + clock(offFrom) + "–" + end(offTo) + (to > offTo ? ", можливо до " + end(to) : "");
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

    /** Перше відключення, що почнеться пізніше за півгодину after, сьогодні чи завтра; або null. */
    Outage upcoming(int after) {
        for (int i = Math.max(0, after + 1); i < slots.length; i++) {
            if (!dark(slots[i]) || (i > 0 && dark(slots[i - 1]))) continue;
            int j = i, offFrom = -1, offTo = -1;
            for (; j < slots.length && dark(slots[j]); j++) {
                if (slots[j] != OFF) continue;
                if (offFrom < 0) offFrom = j;
                offTo = j + 1;
            }
            return new Outage(i, j, offFrom < 0 ? i : offFrom, offFrom < 0 ? i : offTo);
        }
        return null;
    }

    /** Мить півгодини slot, рахуючи від початку доби today. */
    static long millis(LocalDate today, int slot) {
        return today.plusDays(slot / 48).atTime(slot % 48 / 2, slot % 2 * 30).atZone(KYIV).toInstant().toEpochMilli();
    }

    /** Кінець проміжку: північ пишемо як «24:00», а не «00:00». */
    private static String end(int slot) {
        return time((slot - 1) % 48 + 1);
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
        return anySure ? "Нема: " + line : "Можливо: " + line.replace("?", "");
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

    /** Стан словами без емодзі: його кольорову крапку малює Painter, а голосовий помічник емодзі читає вголос. */
    static String plain(int state) {
        switch (state) {
            case ON: return "Світло є";
            case OFF: return "Світла нема";
            case MAYBE: return "Можливо без світла";
            default: return "Немає графіка";
        }
    }

    /** Ті самі слова для тісного місця: коротким буває лише «Можливо». */
    static String brief(int state) {
        return state == MAYBE ? "Можливо" : plain(state);
    }

    /** Повний опис для голосового помічника: стан, що далі і всі відключення сьогодні та завтра. */
    String describe(ZonedDateTime now) {
        StringBuilder b = new StringBuilder(plain(slots[slotOf(now)])).append(". ").append(next(now)).append(".");
        describeDay(b, "Сьогодні", 0);
        if (slots[48] != NONE) describeDay(b, "Завтра", 48);
        return b.toString();
    }

    private void describeDay(StringBuilder b, String day, int start) {
        List<Outage> list = outages(start);
        b.append(' ').append(day).append(": ");
        if (list.isEmpty()) {
            b.append(nothing(known(start))).append('.');
            return;
        }
        for (int i = 0; i < list.size(); i++) {
            Outage o = list.get(i);
            if (i > 0) b.append("; ");
            b.append(o.sure() ? "без світла з " + time(o.offFrom) + " до " + time(o.offTo)
                : "можливо без світла з " + time(o.from) + " до " + time(o.to));
        }
        b.append('.');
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

    /** Чи є у файлі хоч якась черга на цю добу. Джерело без сьогоднішньої доби гірше за те, де вона є. */
    static boolean hasDay(JSONObject json, LocalDate day) {
        JSONObject data = json == null ? null : json.optJSONObject("fact");
        data = data == null ? null : data.optJSONObject("data");
        if (data == null) return false;
        for (Iterator<String> it = data.keys(); it.hasNext(); ) {
            String ts = it.next();
            JSONObject groups = data.optJSONObject(ts);
            if (groups == null || groups.length() == 0) continue;
            try {
                if (day.equals(Instant.ofEpochSecond(Long.parseLong(ts)).atZone(KYIV).toLocalDate())) return true;
            } catch (NumberFormatException ignored) {
                // зіпсований ключ доби не рахуємо
            }
        }
        return false;
    }

    /** Півгодина, коли поточний стан зміниться (для відліку в шторці); -1, якщо це невідомо. */
    /**
     * З котрої години сьогодні оголошені аварійні відключення (1 — ГАВ, 2 — СГАВ), «08:30», або null.
     * list — відповідь poe.pl.ua як є: там різні доби й обмеження для підприємств (тип 5).
     */
    static String emergency(JSONArray list, ZonedDateTime now) {
        String today = now.toLocalDate().format(DateTimeFormatter.ofPattern("dd-MM-yyyy"));
        int minute = now.getHour() * 60 + now.getMinute(), from = -1;
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject x = list.optJSONObject(i);
            if (x == null) continue;
            int type = x.optInt("unloadingtypeid");
            if ((type != 1 && type != 2) || !today.equals(x.optString("unloaddata"))
                || minute >= x.optInt("endhour") * 60 + x.optInt("endminute")) continue;
            int begin = x.optInt("beginhour") * 60 + x.optInt("beginminute");
            if (from < 0 || begin < from) from = begin;
        }
        return from < 0 ? null : String.format(Locale.ROOT, "%02d:%02d", from / 60, from % 60);
    }

    int changeAt(int cur) {
        if (slots[cur] == NONE) return -1;
        int i = change(cur);
        return i == slots.length || slots[i] == NONE ? -1 : i;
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
        return verb(slots[cur], slots[i]) + (i == 48 ? " опівночі" : (i > 48 ? " завтра о " : " о ") + clock(i));
    }

    /**
     * Що станеться на межі станів. Точно кажемо «увімкнуть» і «вимкнуть» лише там, де обидва боки певні:
     * з «можливо» або в «можливо» світло лише можуть увімкнути чи вимкнути.
     */
    static String verb(int from, int to) {
        if (from == MAYBE) return to == ON ? "Можуть увімкнути" : "Можуть вимкнути";
        if (to == ON) return "Увімкнуть";
        if (to == OFF) return "Вимкнуть";
        return from == OFF ? "Можуть увімкнути" : "Можуть вимкнути";
    }

    private static String duration(int mins) {
        int h = mins / 60, m = mins % 60;
        if (h > 0 && m > 0) return h + " год " + m + " хв";
        return h > 0 ? h + " год" : m + " хв";
    }
}
