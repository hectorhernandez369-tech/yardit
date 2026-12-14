package app.yardit.vendorpilot;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;

/** Times are absolute only when a clock time is selected. Durations start at confirmation. */
final class StopPlan {
    static final long HOUR = 3600000L;
    final int hours;
    final long fixedEnd;
    StopPlan(int hours, long fixedEnd) {
        this.hours = hours >= 1 && hours <= 4 ? hours : 2;
        this.fixedEnd = fixedEnd;
    }
    boolean timed() { return fixedEnd != 0; }
    long closes(long now) { return timed() ? fixedEnd : now + hours * HOUR; }
    boolean valid(long now) { return closes(now) > now && closes(now) <= now + 4 * HOUR; }
    String query() { return timed() ? "endAt=" + fixedEnd : "hours=" + hours; }

    static long nextClock(long timestamp, int hour, int minute, ZoneId zone) {
        ZonedDateTime now = Instant.ofEpochMilli(timestamp).atZone(zone);
        ZonedDateTime end = now.withHour(hour).withMinute(minute).withSecond(0).withNano(0);
        if (!end.isAfter(now)) {
            ZonedDateTime second = end.withLaterOffsetAtOverlap();
            end = second.isAfter(now) ? second : end.plusDays(1);
        }
        if (end.getHour() != hour || end.getMinute() != minute) return -1;
        return end.toInstant().toEpochMilli();
    }
}
