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

    static String queue(Context c) {
        return prefs(c).getString("queue", "6.2");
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

    /** Бере найсвіжіше з усіх джерел. Викликати не з головного потоку. */
    static boolean refresh(Context c) {
        JSONObject best = null;
        String bestText = null;
        for (String url : URLS) {
            try {
                String text = get(url + "?t=" + System.currentTimeMillis());
                JSONObject json = new JSONObject(text);
                json.getJSONObject("fact").getJSONObject("data");
                if (best == null || stamp(json) > stamp(best)) {
                    best = json;
                    bestText = text;
                }
            } catch (Exception ignored) {
                // пробуємо наступне джерело
            }
        }
        if (best == null) return false;
        prefs(c).edit().putString("json", bestText).apply();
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
