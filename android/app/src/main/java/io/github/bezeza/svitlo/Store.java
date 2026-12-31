package io.github.bezeza.svitlo;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.util.function.LongConsumer;

/** Обрана черга та останні завантажені дані. */
final class Store {
    static final String[] QUEUES = {"1.1", "1.2", "2.1", "2.2", "3.1", "3.2", "4.1", "4.2", "5.1", "5.2", "6.1", "6.2"};
    private static final String[] URLS = {
        "https://raw.githubusercontent.com/bezeza/svitlo/main/data/poe.json",
        "https://raw.githubusercontent.com/yaroslav2901/OE_OUTAGE_DATA/main/data/Poltavaoblenergo.json",
        "https://raw.githubusercontent.com/findme88/poltava-outage-data/main/data/Poltavaoblenergo.json",
    };

    private static final String EMERGENCY_URL =
        "https://raw.githubusercontent.com/bezeza/svitlo/main/data/emergency.json";
    private static final String VERSION_URL =
        "https://raw.githubusercontent.com/bezeza/svitlo/main/android/version.json";
    /** Звідки качати нову версію. Адреса зашита в застосунок, а не береться з мережі. */
    static final String DOWNLOAD = "https://github.com/bezeza/svitlo/releases/latest";

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("svitlo", Context.MODE_PRIVATE);
    }

    /** Обрана черга або null, поки людина її не обрала: чужий графік гірший, ніж ніякого. */
    static String queue(Context c) {
        return prefs(c).getString("queue", null);
    }

    /** Чи малювати добу спіраллю у конкретному віджеті: лише за його власним вибором, решта лишається зі смужкою. */
    static boolean spiral(Context c, int widgetId) {
        return prefs(c).getBoolean("spiral_" + widgetId, false);
    }

    static void setSpiral(Context c, int widgetId, boolean on) {
        prefs(c).edit().putBoolean("spiral_" + widgetId, on).apply();
    }

    static void forgetWidget(Context c, int widgetId) {
        prefs(c).edit().remove("spiral_" + widgetId).apply();
    }

    static Theme theme(Context c) {
        int i = prefs(c).getInt("theme", 0);
        return Theme.ALL[i >= 0 && i < Theme.ALL.length ? i : 0];
    }

    static JSONObject cached(Context c) {
        try {
            return new JSONObject(prefs(c).getString("json", ""));
        } catch (Exception e) {
            return null;
        }
    }

    static long stamp(JSONObject json) {
        try {
            return Instant.parse(json.getString("lastUpdated")).toEpochMilli();
        } catch (Exception e) {
            return 0;
        }
    }

    /** Роутер і телефон шлють графік щогодини, тож три години без оновлень — уже привід попередити. */
    static final long STALE_AFTER = 3 * 3600_000L;
    /** Наскільки годинник джерела може поспішати, щоб ми ще вірили його позначці часу. */
    static final long FUTURE_SLACK = 10 * 60_000L;

    /** Свіжі дані: не старші за STALE_AFTER і не з майбутнього. */
    static boolean fresh(long stamp, long now) {
        return stamp <= now + FUTURE_SLACK && now - stamp <= STALE_AFTER;
    }

    /** Позначка часу, якій можна вірити, або 0: час із майбутнього — помилка годинника джерела. */
    static long sane(long stamp, long now) {
        return stamp > now + FUTURE_SLACK ? 0 : stamp;
    }

    /**
     * Яке джерело брати: власне (перше), поки воно свіже, інакше найновіше з усіх.
     * stamps — позначки часу джерел, 0 коли джерело не відповіло. Повертає номер або -1.
     */
    static int pick(long[] stamps, long now) {
        if (stamps[0] > 0 && fresh(stamps[0], now)) return 0;
        int best = -1;
        for (int i = 0; i < stamps.length; i++) {
            if (stamps[i] > 0 && (best < 0 || stamps[i] > stamps[best])) best = i;
        }
        return best;
    }

    /**
     * Те саме, але спершу серед джерел, де є сьогоднішня доба (has[i]). Свіже джерело без сьогодні
     * інакше показало б «Графіка ще нема», хоча в іншому графік є.
     */
    static int pick(long[] stamps, boolean[] has, long now) {
        long[] withToday = new long[stamps.length];
        for (int i = 0; i < stamps.length; i++) withToday[i] = has[i] ? stamps[i] : 0;
        int best = pick(withToday, now);
        return best >= 0 ? best : pick(stamps, now);
    }

    /**
     * Чи можна замінити збережені дані завантаженими: старіші не пишемо поверх новіших.
     * Позначка з майбутнього — помилка джерела, її не бережемо.
     */
    static boolean replaces(long loaded, long saved, long now) {
        return loaded >= saved || saved > now + FUTURE_SLACK;
    }

    /** Коли востаннє вдалося звернутися до джерел (0 — ще ні). */
    static long checked(Context c) {
        return prefs(c).getLong("checked", 0);
    }

    /** Назва новішої версії або null, якщо новішої нема. */
    static String newVersion(Context c) {
        if (BuildConfig.PLAY) return null; // оновлює сам Play
        return newer(prefs(c).getString("latest", ""), BuildConfig.VERSION_CODE);
    }

    /** text — вміст version.json, наприклад {"code": 9, "name": "1.7"}. */
    static String newer(String text, int current) {
        try {
            JSONObject json = new JSONObject(text);
            return json.getInt("code") > current ? json.getString("name") : null;
        } catch (Exception e) {
            return null;
        }
    }

    /** Раз на 6 годин дивиться, чи не вийшла нова версія. */
    private static void checkVersion(Context c) {
        if (BuildConfig.PLAY) return;
        long now = System.currentTimeMillis();
        if (now - prefs(c).getLong("versionChecked", 0) < 6 * 3600_000L) return;
        try {
            String text = get(VERSION_URL + "?t=" + now);
            new JSONObject(text).getInt("code");
            prefs(c).edit().putString("latest", text).putLong("versionChecked", now).apply();
        } catch (Exception ignored) {
            // спробуємо наступного разу
        }
    }

    /** Завантажує графік і заодно дивиться, чи нема нової версії. Не з головного потоку. */
    static boolean refresh(Context c) {
        boolean ok = loadData(c);
        loadEmergency(c);
        // версію після даних: повільна мережа не має затримувати графік
        checkVersion(c);
        return ok;
    }

    /** Оголошення про аварійні відключення. Не відповіло — лишаємо попереднє: воно з датою. */
    private static void loadEmergency(Context c) {
        try {
            String text = get(EMERGENCY_URL + "?t=" + System.currentTimeMillis());
            new JSONArray(text);
            prefs(c).edit().putString("emergency", text).apply();
        } catch (Exception ignored) {
            // спробуємо наступного разу
        }
    }

    /** «08:30», якщо на сьогодні оголошені аварійні відключення, інакше null. */
    static String emergency(Context c, ZonedDateTime now) {
        try {
            return Schedule.emergency(new JSONArray(prefs(c).getString("emergency", "[]")), now);
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean loadData(Context c) {
        String[] texts = new String[URLS.length];
        long[] stamps = new long[URLS.length];
        boolean[] has = new boolean[URLS.length];
        LocalDate today = LocalDate.now(Schedule.KYIV);
        for (int i = 0; i < URLS.length; i++) {
            long now = System.currentTimeMillis();
            try {
                String text = get(URLS[i] + "?t=" + now);
                JSONObject json = new JSONObject(text);
                json.getJSONObject("fact").getJSONObject("data");
                texts[i] = text;
                // без позначки часу (чи з позначкою з майбутнього) джерело все одно краще, ніж нічого
                stamps[i] = Math.max(1, sane(stamp(json), now));
                has[i] = Schedule.hasDay(json, today);
            } catch (Exception ignored) {
                // пробуємо наступне джерело
            }
            if (i == 0 && has[0] && fresh(stamps[0], now)) break;
        }
        int best = pick(stamps, has, System.currentTimeMillis());
        // свого джерела на мить нема, а резервне відстає: лишаємо те, що вже маємо
        if (best < 0) return false;
        SharedPreferences.Editor edit = prefs(c).edit().putLong("checked", System.currentTimeMillis());
        JSONObject saved = cached(c);
        boolean keep = !replaces(stamps[best], stamp(saved), System.currentTimeMillis())
            // збережені дані мають сьогоднішню добу, а нові — ні: не міняємо краще на гірше
            || (!has[best] && Schedule.hasDay(saved, today));
        if (!keep) edit.putString("json", texts[best]);
        edit.apply();
        return true;
    }

    /** Графік займає десяток кілобайтів: усе, що більше, — помилка або підміна джерела. */
    static final int MAX_BYTES = 1_000_000;

    private static String get(String url) throws IOException {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        con.setConnectTimeout(8000);
        con.setReadTimeout(8000);
        try (InputStream in = con.getInputStream()) {
            if (con.getContentLengthLong() > MAX_BYTES) throw new IOException("Відповідь завелика");
            return read(in, MAX_BYTES);
        } finally {
            con.disconnect();
        }
    }

    static String read(InputStream in, int max) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        copy(in, out, max, done -> { });
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    /** Переписує потік, але не більше max байтів: більше — помилка. progress отримує, скільки вже переписано. */
    static long copy(InputStream in, OutputStream out, int max, LongConsumer progress) throws IOException {
        byte[] buf = new byte[8192];
        long total = 0;
        for (int n; (n = in.read(buf)) > 0; ) {
            total += n;
            if (total > max) throw new IOException("Відповідь завелика");
            out.write(buf, 0, n);
            progress.accept(total);
        }
        return total;
    }

    /** У скільки разів збільшити малюнок за системним розміром шрифту: від 1 до 1,5. */
    static float textScale(float fontScale) {
        return Math.max(1f, Math.min(fontScale, 1.5f));
    }
}
