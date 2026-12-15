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
import android.view.View;
import org.json.*;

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
    static final int[] ROWS={R.id.business_row_0,R.id.business_row_1,R.id.business_row_2,R.id.business_row_3,R.id.business_row_4};
    static PendingIntent event(Context c,String op,int n) {
        return PendingIntent.getBroadcast(c,100+n,new Intent(c,VendorWidget.class).setAction(op).putExtra("index",n),FLAGS);
    }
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
        v.setOnClickPendingIntent(R.id.header, prefs(c).contains("device") ? event(c,"toggle",10) : action(c,"choose"));
        JSONArray list;
        try { list=new JSONArray(prefs(c).getString("businesses","[]")); } catch(Exception e){list=new JSONArray();}
        boolean expanded=prefs(c).getBoolean("expanded",false);
        int page=prefs(c).getInt("page",0);
        if(page*3>=list.length()) page=0;
        v.setViewVisibility(R.id.business_list,expanded?View.VISIBLE:View.GONE);
        v.setViewVisibility(R.id.summary,expanded?View.GONE:View.VISIBLE);
        v.setViewVisibility(R.id.choices,expanded?View.GONE:View.VISIBLE);
        v.setViewVisibility(R.id.actions,expanded?View.GONE:View.VISIBLE);
        for(int i=0;i<ROWS.length;i++){
            int index=page*3+i;
            JSONObject item=i<3 ? list.optJSONObject(index) : null;
            v.setViewVisibility(ROWS[i],item==null?View.GONE:View.VISIBLE);
            if(item!=null){
                v.setTextViewText(ROWS[i],(item.optString("id").equals(prefs(c).getString("business",""))?"✓ ":"")+item.optString("name"));
                v.setOnClickPendingIntent(ROWS[i],event(c,"select",index+200));
            }
        }
        v.setViewVisibility(R.id.business_next,list.length()>3?View.VISIBLE:View.GONE);
        v.setOnClickPendingIntent(R.id.business_next,event(c,"next",11));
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
        String op=intent.getAction();
        if ("toggle".equals(op) || "next".equals(op) || "select".equals(op)) {
            SharedPreferences p=prefs(c);
            if("select".equals(op)){
                try{
                    JSONArray list=new JSONArray(p.getString("businesses","[]"));
                    JSONObject item=list.getJSONObject(intent.getIntExtra("index",200)-200);
                    p.edit().putString("business",item.getString("id")).putString("name",item.getString("name")).putBoolean("expanded",false).apply();
                }catch(Exception ignored){}
            }else if("next".equals(op)){
                try{
                    int count=new JSONArray(p.getString("businesses","[]")).length();
                    p.edit().putInt("page",(p.getInt("page",0)+1)%Math.max(1,(count+2)/3)).apply();
                }catch(Exception ignored){}
            } else {
                boolean open=!p.getBoolean("expanded",false);
                if(open && !p.contains("device")){
                    // A tap on the header before login uses the existing Yardit login flow.
                    c.startActivity(new Intent(c,WidgetAction.class).setAction("choose").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    return;
                }
                p.edit().putBoolean("expanded",open).putInt("page",0).apply();
                if(open){
                    PendingResult result=goAsync();
                    new Thread(()->{
                        try{
                            JSONObject response=Device.send(c,new JSONObject().put("action","options"));
                            JSONArray list=response.optJSONArray("businesses");
                            if(response.optBoolean("ok") && list!=null) p.edit().putString("businesses",list.toString()).apply();
                            else p.edit().remove("device").remove("businesses").remove("name").remove("business").putBoolean("expanded",false).apply();
                        }catch(Exception ignored){} finally{refresh(c);result.finish();}
                    }).start();
                }
            }
            refresh(c);return;
        }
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
