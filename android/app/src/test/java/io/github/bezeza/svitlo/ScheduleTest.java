package io.github.bezeza.svitlo;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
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
        assertEquals("Вимкнуть о 15:00 · через 2 год 10 хв", s.next(at(12, 50)));
        assertEquals("до 15:00", s.shortNext(at(12, 50)));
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
}
