package app.yardit.vendorpilot;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.text.format.DateFormat;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Date;

public final class VendorWidget extends AppWidgetProvider {
    static final String PREFS = "vendor-widget";
    static final String PRACTICE = "practice", HOURS = "hours", FIXED = "fixed", END = "end", PAUSED = "paused";
    static final String EXPIRY = "app.yardit.vendorpilot.refresh";
    static final int[] PRESETS = { R.id.h1, R.id.h2, R.id.h3, R.id.h4, R.id.until };
    static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static boolean practice(Context c) { return prefs(c).getBoolean(PRACTICE, true); }
    static boolean current(Context c) { return practice(c) && prefs(c).getLong(END, 0) > System.currentTimeMillis(); }
    static StopPlan plan(Context c) { return new StopPlan(prefs(c).getInt(HOURS, 2), prefs(c).getLong(FIXED, 0)); }
    static String clock(Context c, long time) { return DateFormat.getTimeFormat(c).format(new Date(time)); }
    static PendingIntent action(Context c, String name) {
        return PendingIntent.getActivity(c, 0, new Intent(c, WidgetAction.class).setAction(name), FLAGS);
    }

    // Widgets on the same phone share one preference and one local practice stop.
    static RemoteViews render(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.vendor_widget);
        SharedPreferences p = prefs(c);
        boolean live = current(c), paused = live && p.getBoolean(PAUSED, false);
        StopPlan plan = plan(c);
        long now = System.currentTimeMillis();
        String summary = plan.timed() ? (plan.valid(now) ? "Now until " + clock(c, plan.fixedEnd) : "Choose a new closing time")
            : "Start now  ·  " + plan.hours + (plan.hours == 1 ? " hour" : " hours");
        if (live) summary = (paused ? "Paused" : "Practice stop") + "  ·  Until " + clock(c, p.getLong(END, 0));
        v.setTextViewText(R.id.summary, summary);
        v.setTextViewText(R.id.badge, practice(c) ? "PRACTICE" : "VENDOR TEST");
        v.setContentDescription(R.id.header, "Yardit widget settings");
        v.setOnClickPendingIntent(R.id.header, PendingIntent.getActivity(c, 1, new Intent(c, SetupActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP), FLAGS));
        v.setViewVisibility(R.id.choices, live ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.practice_info, live ? View.VISIBLE : View.GONE);
        for (int i = 0; i < PRESETS.length; i++) {
            boolean selected = plan.timed() ? i == 4 : i + 1 == plan.hours;
            int view = PRESETS[i];
            v.setInt(view, "setBackgroundResource", selected ? R.drawable.picked : R.drawable.chip);
            v.setTextColor(view, Color.parseColor(selected ? "#123F3C" : "#FFFFFF"));
            v.setContentDescription(view, (i == 4 ? "Choose closing time" : (i + 1) + (i == 0 ? " hour" : " hours"))
                + (selected ? ", selected" : ""));
            PendingIntent intent = i == 4 ? action(c, "clock") : PendingIntent.getBroadcast(c, i + 10,
                new Intent(c, VendorWidget.class).setAction("duration").putExtra(HOURS, i + 1), FLAGS);
            v.setOnClickPendingIntent(view, intent);
        }
        v.setTextViewText(R.id.primary, live ? (paused ? "Resume" : "Pause") : "Check in");
        v.setTextViewText(R.id.secondary, live ? "End stop" : "My stop");
        v.setOnClickPendingIntent(R.id.primary, action(c, live ? (paused ? "resume" : "pause") : "check"));
        v.setOnClickPendingIntent(R.id.secondary, action(c, live ? "end" : "manage"));
        return v;
    }

    static void refresh(Context c) {
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, VendorWidget.class), render(c));
        PendingIntent alarm = PendingIntent.getBroadcast(c, 5, new Intent(c, VendorWidget.class).setAction(EXPIRY), FLAGS);
        AlarmManager manager = c.getSystemService(AlarmManager.class);
        manager.cancel(alarm);
        long next = current(c) ? prefs(c).getLong(END, 0) : plan(c).fixedEnd;
        if (next > System.currentTimeMillis()) manager.setAndAllowWhileIdle(AlarmManager.RTC, next, alarm);
    }
    @Override public void onUpdate(Context c, AppWidgetManager manager, int[] ids) { refresh(c); }
    @Override public void onReceive(Context c, Intent intent) {
        if ("duration".equals(intent.getAction())) {
            int choice = intent.getIntExtra(HOURS, -1);
            if (choice >= 1 && choice <= 4 && !current(c))
                prefs(c).edit().putInt(HOURS, choice).remove(FIXED).apply();
            refresh(c);
        } else if (EXPIRY.equals(intent.getAction())) refresh(c);
        else super.onReceive(c, intent);
    }
}
