package io.github.bezeza.svitlo;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

/** Обрана черга та останні завантажені дані. */
final class Store {
    static final String[] QUEUES = {"1.1", "1.2", "2.1", "2.2", "3.1", "3.2", "4.1", "4.2", "5.1", "5.2", "6.1", "6.2"};
    private static final String[] URLS = {
        "https://raw.githubusercontent.com/bezeza/svitlo/main/data/poe.json",
        "https://raw.githubusercontent.com/yaroslav2901/OE_OUTAGE_DATA/main/data/Poltavaoblenergo.json",
        "https://raw.githubusercontent.com/findme88/poltava-outage-data/main/data/Poltavaoblenergo.json",
    };

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("svitlo", Context.MODE_PRIVATE);
    }

    /** Обрана черга або null, поки людина її не обрала: чужий графік гірший, ніж ніякого. */
    static String queue(Context c) {
        return prefs(c).getString("queue", null);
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

    static final long STALE_AFTER = 6 * 3600_000L;

    static boolean fresh(long stamp, long now) {
        return now - stamp <= STALE_AFTER;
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

    /** Завантажує графік. Викликати не з головного потоку. */
    static boolean refresh(Context c) {
        String[] texts = new String[URLS.length];
        long[] stamps = new long[URLS.length];
        for (int i = 0; i < URLS.length; i++) {
            try {
                String text = get(URLS[i] + "?t=" + System.currentTimeMillis());
                JSONObject json = new JSONObject(text);
                json.getJSONObject("fact").getJSONObject("data");
                texts[i] = text;
                // без позначки часу джерело все одно краще, ніж нічого
                stamps[i] = Math.max(1, stamp(json));
            } catch (Exception ignored) {
                // пробуємо наступне джерело
            }
            if (i == 0 && stamps[0] > 0 && fresh(stamps[0], System.currentTimeMillis())) break;
        }
        int best = pick(stamps, System.currentTimeMillis());
        if (best < 0) return false;
        prefs(c).edit().putString("json", texts[best]).apply();
        return true;
    }

    private static String get(String url) throws IOException {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        con.setConnectTimeout(8000);
        con.setReadTimeout(8000);
        try (InputStream in = con.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            con.disconnect();
        }
    }
}
