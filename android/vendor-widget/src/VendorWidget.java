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
import android.widget.RemoteViews;
import java.util.Date;

public final class VendorWidget extends AppWidgetProvider {
    static final String PREFS = "vendor-widget";
    static final String HOURS = "hours", FIXED = "fixed";
    static final String EXPIRY = "app.yardit.vendorpilot.refresh";
    static final int[] PRESETS = { R.id.h1, R.id.h2, R.id.h3, R.id.h4, R.id.until };
    static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static StopPlan plan(Context c) { return new StopPlan(prefs(c).getInt(HOURS, 2), prefs(c).getLong(FIXED, 0)); }
    static String clock(Context c, long time) { return DateFormat.getTimeFormat(c).format(new Date(time)); }
    static PendingIntent action(Context c, String name) {
        return PendingIntent.getActivity(c, 0, new Intent(c, WidgetAction.class).setAction(name), FLAGS);
    }

    // Widgets on the same phone share one time preference. Yardit is the source of truth for stop status.
    static RemoteViews render(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.vendor_widget);
        StopPlan plan = plan(c);
        long now = System.currentTimeMillis();
        String summary = plan.timed() ? (plan.valid(now) ? "Now until " + clock(c, plan.fixedEnd) : "Choose a new closing time")
            : "Start now  ·  " + plan.hours + (plan.hours == 1 ? " hour" : " hours");
        v.setTextViewText(R.id.summary, summary);
        String business = prefs(c).getString("name","Choose business");
        v.setTextViewText(R.id.business,business+" ▾");
        v.setContentDescription(R.id.header, business + ", change business");
        v.setOnClickPendingIntent(R.id.header, action(c,"choose"));
        v.setOnClickPendingIntent(R.id.badge, PendingIntent.getActivity(c, 1, new Intent(c, SetupActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP), FLAGS));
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
        v.setOnClickPendingIntent(R.id.primary, action(c, "check"));
        v.setOnClickPendingIntent(R.id.secondary, action(c, "manage"));
        return v;
    }

    static void refresh(Context c) {
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c, VendorWidget.class), render(c));
        PendingIntent alarm = PendingIntent.getBroadcast(c, 5, new Intent(c, VendorWidget.class).setAction(EXPIRY), FLAGS);
        AlarmManager manager = c.getSystemService(AlarmManager.class);
        manager.cancel(alarm);
        long next = plan(c).fixedEnd;
        if (next > System.currentTimeMillis()) manager.setAndAllowWhileIdle(AlarmManager.RTC, next, alarm);
    }
    @Override public void onUpdate(Context c, AppWidgetManager manager, int[] ids) { refresh(c); }
    @Override public void onReceive(Context c, Intent intent) {
        if ("duration".equals(intent.getAction())) {
            int choice = intent.getIntExtra(HOURS, -1);
            if (choice >= 1 && choice <= 4)
                prefs(c).edit().putInt(HOURS, choice).remove(FIXED).apply();
            refresh(c);
        } else if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            prefs(c).edit().remove("practice").remove("end").remove("paused").remove(FIXED).apply();
            refresh(c);
        } else if (EXPIRY.equals(intent.getAction())) refresh(c);
        else super.onReceive(c, intent);
    }
}
