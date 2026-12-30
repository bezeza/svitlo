package io.github.bezeza.svitlo;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.util.Arrays;
import java.util.List;

public class ScheduleTest {
    private static final LocalDate DAY = LocalDate.of(2026, 12, 10);
    private static final int ON = Schedule.ON, OFF = Schedule.OFF, MAYBE = Schedule.MAYBE, NONE = Schedule.NONE;

    /** Доба черги 6.2: усі години «yes», крім перелічених пар «година, код». Година 1 — це 00:00–01:00. */
    private static Schedule day(LocalDate date, Object... changes) throws Exception {
        JSONObject hours = new JSONObject();
        for (int h = 1; h <= 24; h++) hours.put(String.valueOf(h), "yes");
        for (int i = 0; i < changes.length; i += 2) hours.put(String.valueOf(changes[i]), changes[i + 1]);
        String ts = String.valueOf(date.atStartOfDay(Schedule.KYIV).toEpochSecond());
        JSONObject data = new JSONObject().put(ts, new JSONObject().put("GPV6.2", hours));
        return Schedule.of(new JSONObject().put("fact", new JSONObject().put("data", data)), "6.2", DAY);
    }

    private static ZonedDateTime at(int hour, int minute) {
        return DAY.atTime(hour, minute).atZone(Schedule.KYIV);
    }

    @Test
    public void everyCodeGivesTwoHalfHours() throws Exception {
        Schedule s = day(DAY, 1, "no", 2, "first", 3, "second", 4, "mfirst", 5, "msecond",
            6, "mfirst_no", 7, "yes_msecond", 8, "maybe", 9, "something new");
        int[] want = {OFF, OFF, OFF, ON, ON, OFF, MAYBE, ON, OFF, MAYBE, MAYBE, OFF, ON, MAYBE, MAYBE, MAYBE, NONE, NONE};
        assertArrayEquals(want, Arrays.copyOf(s.slots, want.length));
    }

    @Test
    public void halfHourOutageHasExactTimes() throws Exception {
        List<Schedule.Outage> list = day(DAY, 1, "second").outages(0);
        assertEquals(1, list.size());
        assertEquals("00:30", Schedule.time(list.get(0).offFrom));
        assertEquals("01:00", Schedule.time(list.get(0).offTo));
        assertEquals("30 хв", Schedule.length(list.get(0).offTo - list.get(0).offFrom));
    }

    @Test
    public void maybeAroundOutageStaysInOneRow() throws Exception {
        Schedule.Outage o = day(DAY, 10, "second", 11, "no", 12, "mfirst").outages(0).get(0);
        assertEquals("09:30", Schedule.time(o.offFrom));
        assertEquals("11:00", Schedule.time(o.offTo));
        assertEquals("11:30", Schedule.time(o.to));
        assertTrue(o.sure());
    }

    @Test
    public void onlyMaybeIsNotSure() throws Exception {
        assertFalse(day(DAY, 5, "maybe").outages(0).get(0).sure());
    }

    @Test
    public void outageUntilMidnightEndsAt24() throws Exception {
        assertEquals("24:00", Schedule.time(day(DAY, 24, "no").outages(0).get(0).offTo));
    }

    @Test
    public void fullDayWithoutOutagesIsKnown() throws Exception {
        Schedule s = day(DAY);
        assertTrue(s.known(0));
        assertTrue(s.outages(0).isEmpty());
    }

    @Test
    public void missingDayIsUnknownNotFreeOfOutages() throws Exception {
        Schedule s = day(DAY.minusDays(1));
        assertFalse(s.known(0));
        assertTrue(s.outages(0).isEmpty());
        assertEquals("На сьогодні даних ще нема", s.next(at(12, 0)));
    }

    @Test
    public void tomorrowIsSeparate() throws Exception {
        Schedule s = day(DAY.plusDays(1), 3, "no");
        assertFalse(s.known(0));
        assertTrue(s.known(48));
        assertEquals("02:00", Schedule.time(s.outages(48).get(0).offFrom));
    }

    @Test
    public void saysWhenLightGoesOff() throws Exception {
        Schedule s = day(DAY, 16, "no");
        assertEquals("Вимкнуть о 15:00", s.next(at(12, 50)));
        assertEquals("до 15:00", s.shortNext(at(12, 50)));
    }

    @Test
    public void maybeOnBothSidesIsNotLost() throws Exception {
        Schedule.Outage o = day(DAY, 10, "second", 11, "msecond", 12, "mfirst").outages(0).get(0);
        assertEquals("можуть вимкнути", day(DAY, 5, "maybe").outages(0).get(0).note());
        assertEquals("можливо до 11:30", o.note());
        Schedule.Outage both = day(DAY, 10, "yes_msecond", 11, "no", 12, "mfirst").outages(0).get(0);
        assertEquals("можливо 09:30–11:30", both.note());
    }

    /** Шість відключень: о 0, 4, 8, 12, 16 і 20 годині. */
    private static List<Schedule.Outage> six() throws Exception {
        return day(DAY, 1, "no", 5, "no", 9, "no", 13, "no", 17, "no", 21, "no").outages(0);
    }

    @Test
    public void everythingShownWhenItFits() throws Exception {
        Schedule.Shown shown = Schedule.fitRows(six(), 6, 26);
        assertEquals(6, shown.rows.size());
        assertTrue(shown.later.isEmpty());
    }

    @Test
    public void pastOutagesAreHiddenFirst() throws Exception {
        Schedule.Shown shown = Schedule.fitRows(six(), 3, 26); // 13:00, три вже минули або тривають
        assertEquals("12:00", Schedule.time(shown.rows.get(0).from));
        assertEquals(3, shown.rows.size());
        assertTrue(shown.later.isEmpty());
    }

    @Test
    public void farOutagesCollapseIntoOneLine() throws Exception {
        Schedule.Shown shown = Schedule.fitRows(six(), 3, -1);
        assertEquals(2, shown.rows.size());
        assertEquals(4, shown.later.size());
    }

    @Test
    public void onlyMaybeIsNeverCalledNoOutages() throws Exception {
        assertEquals("Можливо: 04:00–05:00", day(DAY, 5, "maybe").summary(0));
    }

    @Test
    public void maybeIsMarkedNextToSureOutage() throws Exception {
        assertEquals("Нема: 01:00–02:00   04:00–05:00?", day(DAY, 2, "no", 5, "maybe").summary(0));
    }

    @Test
    public void summaryTellsWhenThereAreNoOutagesOrNoData() throws Exception {
        assertEquals("Відключень не заплановано", day(DAY).summary(0));
        assertEquals("Графіка ще нема", day(DAY.minusDays(1)).summary(0));
    }

    @Test
    public void spokenDescriptionHasStatusAndEveryOutage() throws Exception {
        String text = day(DAY, 10, "second", 11, "no", 12, "mfirst", 20, "no").describe(at(8, 15));
        assertTrue(text, text.startsWith("Світло є. Вимкнуть о 09:30."));
        assertTrue(text, text.contains("Сьогодні: без світла з 09:30 до 11:00; без світла з 19:00 до 20:00."));
        assertFalse(text, text.contains("Завтра"));
        assertFalse(text, text.contains("💡"));
    }

    @Test
    public void responseOverTheLimitIsRejected() throws Exception {
        byte[] ok = new byte[100];
        assertEquals(100, Store.read(new java.io.ByteArrayInputStream(ok), 100).length());
        try {
            Store.read(new java.io.ByteArrayInputStream(new byte[101]), 100);
            org.junit.Assert.fail("мало б відхилити");
        } catch (java.io.IOException expected) {
            // так і має бути
        }
    }

    @Test
    public void fontScaleStaysBetweenOneAndOneAndHalf() {
        assertEquals(1f, Store.textScale(0.85f), 0f);
        assertEquals(1.3f, Store.textScale(1.3f), 0f);
        assertEquals(1.5f, Store.textScale(2f), 0f);
    }

    @Test
    public void olderDataNeverReplacesNewer() {
        long now = 100 * 3600_000L;
        assertFalse(Store.replaces(now - 12 * 3600_000L, now - 60_000L, now));
        assertTrue(Store.replaces(now, now - 60_000L, now));
        assertTrue(Store.replaces(now, now, now));
        assertTrue(Store.replaces(1, 0, now));
        assertTrue(Store.replaces(now, now + 24 * 3600_000L, now));
    }

    @Test
    public void tellsOnlyAboutNewerVersion() {
        assertEquals("1.8", Store.newer("{\"code\": 10, \"name\": \"1.8\"}", 9));
        assertNull(Store.newer("{\"code\": 9, \"name\": \"1.7\"}", 9));
        assertNull(Store.newer("404: Not Found", 9));
        assertNull(Store.newer("", 9));
    }

    @Test
    public void ownSourceWinsWhileFresh() {
        long now = 100 * 3600_000L, hour = 3600_000L;
        assertEquals(0, Store.pick(new long[]{now - 2 * hour, now}, now));
        assertEquals(1, Store.pick(new long[]{now - 7 * hour, now - hour}, now));
        assertEquals(1, Store.pick(new long[]{0, now - 20 * hour}, now));
        assertEquals(0, Store.pick(new long[]{now - 7 * hour, 0}, now));
        assertEquals(-1, Store.pick(new long[]{0, 0}, now));
    }

    @Test
    public void nextFromOnIsDefinite() throws Exception {
        assertEquals("Вимкнуть о 15:00", day(DAY, 16, "no").next(at(12, 50)));
        // з «є» у «можливо»: лише можуть вимкнути
        assertEquals("Можуть вимкнути о 12:00", day(DAY, 13, "maybe").next(at(11, 10)));
    }

    @Test
    public void nextFromOffIsDefiniteOnlyWhenLightComesBack() throws Exception {
        assertEquals("Увімкнуть о 13:00", day(DAY, 13, "no").next(at(12, 10)));
        assertEquals("Можуть увімкнути о 13:00", day(DAY, 13, "no", 14, "maybe").next(at(12, 10)));
    }

    @Test
    public void nextFromMaybeNeverPromises() throws Exception {
        assertEquals("Можуть увімкнути о 13:00", day(DAY, 13, "maybe").next(at(12, 10)));
        assertEquals("Можуть вимкнути о 13:00", day(DAY, 13, "maybe", 14, "no").next(at(12, 10)));
    }

    @Test
    public void nextWithoutDataSaysSo() throws Exception {
        assertEquals("На сьогодні даних ще нема", day(DAY.minusDays(1)).next(at(12, 0)));
        // графік закінчується: далі невідомо, обіцянок нема
        assertEquals("До кінця доби без змін", day(DAY).next(at(12, 0)));
    }

    @Test
    public void statusWordsAreTheSameEverywhere() {
        assertEquals("Світло є", Schedule.plain(ON));
        assertEquals("Світла нема", Schedule.plain(OFF));
        assertEquals("Можливо без світла", Schedule.plain(MAYBE));
        assertEquals("Немає графіка", Schedule.plain(NONE));
        // коротким буває лише «Можливо»
        assertEquals("Можливо", Schedule.brief(MAYBE));
        assertEquals("Світла нема", Schedule.brief(OFF));
    }

    @Test
    public void widgetModeFollowsCanvasSize() {
        assertEquals(Painter.Mode.SMALL, Painter.modeFor(110, 40));
        assertEquals(Painter.Mode.STRIP, Painter.modeFor(250, 40));
        // 4×2 на 110 dp — повний вигляд, а не смужка
        assertEquals(Painter.Mode.FULL, Painter.modeFor(250, 110));
        assertEquals(Painter.Mode.FULL, Painter.modeFor(250, 180));
        // великий шрифт 1.5 на ширшому віджеті: полотно 73 dp заввишки, це смужка
        assertEquals(Painter.Mode.STRIP, Painter.modeFor(360 / 1.5f, 110 / 1.5f));
    }

    @Test
    public void fullAt110dpKeepsTimelineAndTwoRows() {
        Painter.Plan pl = Painter.plan(110, 4, 1, false, false);
        assertEquals(2, pl.todayRows);
        assertTrue(pl.used <= 110);
    }

    @Test
    public void fullFoldsRowsInsteadOfShrinking() {
        // стара дата і оновлення разом: місця менше, зникають рядки, а не все стискається
        Painter.Plan tight = Painter.plan(110, 5, 2, true, true);
        assertTrue(tight.used <= 110);
        Painter.Plan roomy = Painter.plan(200, 5, 2, false, false);
        assertTrue(roomy.tomorrow);
        assertTrue(roomy.todayRows >= 2);
        assertTrue(roomy.used <= 200);
        for (int h = 104; h <= 300; h += 4) assertTrue("h=" + h, Painter.plan(h, 6, 6, true, true).used <= h);
    }

    @Test
    public void fullAt180dpShowsTomorrowAndLegend() {
        Painter.Plan pl = Painter.plan(180, 3, 2, false, false);
        assertTrue(pl.tomorrow);
        assertTrue(pl.legend);
        assertTrue(pl.used <= 180);
        // 4×2 легенду не отримує
        assertFalse(Painter.plan(110, 3, 2, false, false).legend);
    }

    @Test
    public void staleWarningComesWithUpdatePillAndNeverInsteadOfIt() {
        Painter.Plan pl = Painter.plan(180, 3, 2, true, true);
        assertTrue(pl.footer);
        assertTrue(pl.pill);
        assertTrue(pl.used <= 180);
        // на тісному місці ідуть обидва, а рядки відключень згортаються
        Painter.Plan tight = Painter.plan(110, 3, 2, true, true);
        assertTrue(tight.footer);
        assertTrue(tight.pill);
        assertTrue(tight.used <= 110);
    }

    @Test
    public void midnightIsSaidInWords() {
        Schedule s = new Schedule();
        Arrays.fill(s.slots, ON);
        s.slots[46] = OFF;
        s.slots[47] = OFF;
        assertEquals("Увімкнуть опівночі", s.next(at(23, 10)));
        assertEquals("до опівночі", s.shortNext(at(23, 10)));
    }

    @Test
    public void hasDayIgnoresBrokenKeysAndEmptyDays() throws Exception {
        JSONObject hours = new JSONObject().put("1", "yes");
        String ts = String.valueOf(DAY.atStartOfDay(Schedule.KYIV).toEpochSecond());
        JSONObject data = new JSONObject()
            .put("not-a-number", new JSONObject().put("GPV6.2", hours))
            .put("123", "not an object")
            .put(ts, new JSONObject().put("GPV6.2", hours));
        JSONObject json = new JSONObject().put("fact", new JSONObject().put("data", data));
        assertTrue(Schedule.hasDay(json, DAY));
        assertFalse(Schedule.hasDay(json, DAY.plusDays(1)));
        assertFalse(Schedule.hasDay(null, DAY));
    }

    @Test
    public void timeFromTheFutureIsNotTrusted() {
        long now = 100 * 3600_000L, minute = 60_000L;
        assertEquals(0, Store.sane(now + 30 * minute, now));
        assertEquals(now + 5 * minute, Store.sane(now + 5 * minute, now));
        assertFalse(Store.fresh(now + 30 * minute, now));
        assertTrue(Store.fresh(now - 2 * 60 * minute, now));
        assertFalse(Store.fresh(now - 4 * 60 * minute, now));
    }

    @Test
    public void sourceWithTodayWins() {
        long now = 100 * 3600_000L, hour = 3600_000L;
        // своє джерело свіже, але сьогоднішньої доби в ньому нема: беремо резервне, де вона є
        assertEquals(1, Store.pick(new long[]{now, now - hour}, new boolean[]{false, true}, now));
        assertEquals(0, Store.pick(new long[]{now, now - hour}, new boolean[]{true, true}, now));
        // сьогодні нема ніде: як раніше, за часом
        assertEquals(0, Store.pick(new long[]{now, now - hour}, new boolean[]{false, false}, now));
    }

    @Test
    public void pearlWarningStaysReadable() {
        Theme pearl = Theme.ALL[1];
        assertTrue(contrast(pearl.warn, pearl.bottom | 0xFF000000) >= 4.5);
        assertTrue(contrast(pearl.faint, pearl.bottom | 0xFF000000) >= 4.5);
        assertEquals(Theme.ALL[2].maybe, Theme.ALL[2].warn);
    }

    private static double contrast(int a, int b) {
        double la = luminance(a), lb = luminance(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }

    private static double luminance(int c) {
        double[] v = {(c >> 16 & 255) / 255.0, (c >> 8 & 255) / 255.0, (c & 255) / 255.0};
        for (int i = 0; i < 3; i++) v[i] = v[i] <= 0.03928 ? v[i] / 12.92 : Math.pow((v[i] + 0.055) / 1.055, 2.4);
        return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    }

    @Test
    public void growthKeepsNormalWidgetsAndCapsBigOnes() {
        assertEquals(1f, Painter.growth(320, 140), 0f);
        assertEquals(1f, Painter.growth(360, 200), 0f);
        float big = Painter.growth(360, 700);
        assertTrue("великий віджет росте: " + big, big > 1.2f);
        assertTrue("але не понад межу: " + big, big <= Painter.GROW_MAX);
        assertEquals(Painter.GROW_MAX, Painter.growth(900, 2000), 0f);
        // логічна ширина не стає вужчою за читабельну
        assertTrue(360 / Painter.growth(360, 2000) >= Painter.GROW_MIN_WIDTH - 0.01f);
    }

    @Test
    public void spiralNeedsATallWidget() {
        assertTrue(Painter.spiralFits(360, 640, 1f));
        assertFalse(Painter.spiralFits(360, 250, 1f));
        assertFalse(Painter.spiralFits(160, 640, 1f)); // вузький віджет 2×1 лишається смужкою
        assertFalse("великий шрифт робить віджет «нижчим»", Painter.spiralFits(360, 400, 1.5f));
    }

    @Test
    public void smallWidgetGrowsWithItsTile() {
        assertEquals(1f, Painter.smallGrowth(110, 110), 0.001f);
        assertEquals(1f, Painter.smallGrowth(110, 60), 0f); // низька плитка не збільшується
        assertEquals(1.45f, Painter.smallGrowth(160, 640), 0.01f); // вузька й висока росте за шириною
        assertEquals(Painter.SMALL_GROW_MAX, Painter.smallGrowth(900, 900), 0f);
        assertTrue(160 / Painter.smallGrowth(160, 640) >= Painter.SMALL_BASE_W - 0.01f);
    }

    @Test
    public void upcomingOutageForNotices() {
        Schedule s = new Schedule();
        java.util.Arrays.fill(s.slots, Schedule.ON);
        s.slots[19] = Schedule.MAYBE;                       // 09:30
        for (int i = 20; i < 24; i++) s.slots[i] = Schedule.OFF;
        for (int i = 46; i < 50; i++) s.slots[i] = Schedule.OFF; // через північ

        Schedule.Outage first = s.upcoming(0);
        assertEquals("О 09:30 можуть вимкнути світло", first.headline());
        assertEquals("Без світла 10:00–12:00", first.details());
        // те, що вже почалося, не «наступне»
        Schedule.Outage night = s.upcoming(19);
        assertEquals(46, night.from);
        assertEquals("О 23:00 вимкнуть світло", night.headline());
        assertEquals("Без світла 23:00–01:00", night.details());
        assertEquals(null, s.upcoming(46));
    }

    @Test
    public void countdownTarget() {
        Schedule s = new Schedule();
        java.util.Arrays.fill(s.slots, Schedule.NONE);
        java.util.Arrays.fill(s.slots, 0, 48, Schedule.ON);
        s.slots[20] = Schedule.OFF;
        assertEquals(20, s.changeAt(0));
        assertEquals(21, s.changeAt(20));
        assertEquals(-1, s.changeAt(21)); // завтрашнього графіка нема
        assertEquals(-1, s.changeAt(50));
    }

    @Test
    public void halfHourToTimeAcrossDays() {
        java.time.LocalDate day = java.time.LocalDate.of(2026, 12, 30);
        assertEquals(java.time.ZonedDateTime.of(2026, 12, 31, 0, 30, 0, 0, Schedule.KYIV).toInstant().toEpochMilli(),
            Schedule.millis(day, 49));
    }

    @Test
    public void emergencyNotice() throws Exception {
        org.json.JSONArray list = new org.json.JSONArray("["
            + "{'unloaddata':'30-12-2026','unloadingtypeid':1,'beginhour':8,'beginminute':30,'endhour':23,'endminute':59},"
            + "{'unloaddata':'30-12-2026','unloadingtypeid':5,'beginhour':0,'beginminute':0,'endhour':23,'endminute':59}]");
        java.time.ZonedDateTime day = java.time.ZonedDateTime.of(2026, 12, 30, 7, 0, 0, 0, Schedule.KYIV);
        assertEquals("08:30", Schedule.emergency(list, day));
        assertEquals(null, Schedule.emergency(list, day.withHour(23).withMinute(59)));
        assertEquals(null, Schedule.emergency(list, day.plusDays(1)));
        assertEquals(null, Schedule.emergency(null, day));
    }
}
