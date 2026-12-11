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
        assertEquals("За графіком можливо: 04:00–05:00", day(DAY, 5, "maybe").summary(0));
    }

    @Test
    public void maybeIsMarkedNextToSureOutage() throws Exception {
        assertEquals("За графіком нема: 01:00–02:00   04:00–05:00?", day(DAY, 2, "no", 5, "maybe").summary(0));
    }

    @Test
    public void summaryTellsWhenThereAreNoOutagesOrNoData() throws Exception {
        assertEquals("Відключень не заплановано", day(DAY).summary(0));
        assertEquals("Графіка ще нема", day(DAY.minusDays(1)).summary(0));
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
    public void maybeThenLightIsNotCalledTurningOn() throws Exception {
        // 6.2 на 11.12.2026: о 19:00 «можливо», з 19:30 світло є
        Schedule s = day(DAY, 20, "mfirst");
        assertEquals("Світло точно буде з 19:30", s.next(at(19, 10)));
        assertEquals("Увімкнуть о 20:00", day(DAY, 20, "no").next(at(19, 10)));
    }

    @Test
    public void midnightIsSaidInWords() throws Exception {
        Schedule s = new Schedule();
        Arrays.fill(s.slots, ON);
        s.slots[46] = OFF;
        s.slots[47] = OFF;
        assertEquals("Увімкнуть опівночі", s.next(at(23, 10)));
        assertEquals("до опівночі", s.shortNext(at(23, 10)));
    }

    @Test
    public void brokenDayKeyDoesNotHideTheRest() throws Exception {
        JSONObject hours = new JSONObject();
        for (int h = 1; h <= 24; h++) hours.put(String.valueOf(h), h == 16 ? "no" : "yes");
        String ts = String.valueOf(DAY.atStartOfDay(Schedule.KYIV).toEpochSecond());
        JSONObject data = new JSONObject()
            .put("not-a-number", new JSONObject().put("GPV6.2", hours))
            .put("123", "not an object")
            .put(ts, new JSONObject().put("GPV6.2", hours));
        JSONObject json = new JSONObject().put("fact", new JSONObject().put("data", data));
        assertEquals("Вимкнуть о 15:00", Schedule.of(json, "6.2", DAY).next(at(12, 0)));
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
}
