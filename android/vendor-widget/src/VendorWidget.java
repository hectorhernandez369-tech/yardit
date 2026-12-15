package app.yardit.vendorpilot;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.net.Uri;
import android.os.SystemClock;
import android.text.format.DateFormat;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Date;
import org.json.*;

public final class VendorWidget extends AppWidgetProvider {
    static final String PREFS="vendor-widget", HOURS="hours", FIXED="fixed", EXPIRY="app.yardit.vendorpilot.refresh";
    static final int FLAGS=PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT;
    private static final int[] PRESETS={R.id.h1,R.id.h2,R.id.h3,R.id.h4,R.id.until};
    private static final int[] ROWS={R.id.business_row_0,R.id.business_row_1,R.id.business_row_2};
    private static final int[] STEPS={-15,-1,1,15};
    private static Location fix;
    private static String reviewId;
    private static long reviewAt;

    static SharedPreferences prefs(Context c){return c.getSharedPreferences(PREFS,Context.MODE_PRIVATE);}
    static StopPlan plan(Context c){return new StopPlan(prefs(c).getInt(HOURS,2),prefs(c).getLong(FIXED,0));}
    static String clock(Context c,long time){return DateFormat.getTimeFormat(c).format(new Date(time));}
    static boolean precise(Context c){return c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED;}
    static boolean active(SharedPreferences p){return p.contains("stop") && p.getLong("stopEnd",0)>System.currentTimeMillis();}
    static String panel(SharedPreferences p){return p.getString("panel","home");}
    static boolean idle(SharedPreferences p){return "home".equals(panel(p))&&!p.getBoolean("verify",false);}
    static JSONArray businesses(SharedPreferences p){
        try{return new JSONArray(p.getString("businesses","[]"));}catch(JSONException invalid){return new JSONArray();}
    }
    static void clearFix(){fix=null;reviewId=null;}
    static void message(Context c,String text){
        clearFix();
        prefs(c).edit().remove("panel").remove("until").putString("message",text).apply();
        refresh(c);
    }
    static void review(Context c,Location point,String nonce){
        fix=new Location(point);reviewId=nonce;reviewAt=SystemClock.elapsedRealtime();
        prefs(c).edit().putString("panel","review").putLong("until",System.currentTimeMillis()+90000).apply();
        refresh(c);
    }
    private static boolean fresh(){
        return fix!=null && SystemClock.elapsedRealtime()-reviewAt<90000 &&
            SystemClock.elapsedRealtimeNanos()-fix.getElapsedRealtimeNanos()<120000000000L;
    }
    static PendingIntent event(Context c,String op){return event(c,op,"");}
    static PendingIntent event(Context c,String op,String value){
        // Each displayed business and stop keeps its own identity even if the list changes.
        Intent i=new Intent(c,VendorWidget.class).setAction(op)
            .setData(Uri.parse("yardit-widget://control/"+op+"/"+Uri.encode(value))).putExtra("value",value);
        return PendingIntent.getBroadcast(c,0,i,FLAGS);
    }
    static PendingIntent system(Context c,String op){
        return PendingIntent.getActivity(c,0,new Intent(c,WidgetAction.class).setAction(op),FLAGS);
    }
    private static void label(RemoteViews v,int id,String text,PendingIntent tap){
        v.setTextViewText(id,text);v.setContentDescription(id,text);v.setOnClickPendingIntent(id,tap);
    }
    private static void visible(RemoteViews v,int id,boolean show){v.setViewVisibility(id,show?View.VISIBLE:View.GONE);}
    private static void actions(RemoteViews v,String first,PendingIntent a,String second,PendingIntent b){
        label(v,R.id.primary,first,a);label(v,R.id.secondary,second,b);
        v.setBoolean(R.id.primary,"setEnabled",a!=null);
        v.setBoolean(R.id.secondary,"setEnabled",b!=null);
        visible(v,R.id.secondary,b!=null);
    }
    private static void info(RemoteViews v,String summary,String detail){
        v.setTextViewText(R.id.summary,summary);
        v.setOnClickPendingIntent(R.id.detail,null);
        visible(v,R.id.detail,detail!=null);
        if(detail!=null)v.setTextViewText(R.id.detail,detail);
    }
    static RemoteViews render(Context c){
        SharedPreferences p=prefs(c);
        RemoteViews v=new RemoteViews(c.getPackageName(),R.layout.vendor_widget);
        boolean logged=p.contains("device"),live=active(p);
        String mode=panel(p);
        boolean choose="choose".equals(mode)&&!live&&logged;
        boolean time="time".equals(mode)&&!live&&logged;
        boolean locked=live||(!idle(p)&&!choose);
        String title=live?p.getString("stopName","Private stop"):p.getString("name","Choose business");
        v.setTextViewText(R.id.business,title+(locked?"":choose?"  ▴":"  ▾"));
        v.setContentDescription(R.id.header,title+(locked?"":", change business"));
        v.setOnClickPendingIntent(R.id.header,!logged?system(c,"login"):locked?event(c,"none"):event(c,"toggle"));
        v.setOnClickPendingIntent(R.id.badge,PendingIntent.getActivity(c,1,new Intent(c,SetupActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP),FLAGS));
        visible(v,R.id.business_list,choose);
        visible(v,R.id.summary,!choose);visible(v,R.id.actions,!choose);
        visible(v,R.id.detail,false);visible(v,R.id.choices,false);
        if(choose){
            JSONArray list=businesses(p);
            int page=p.getInt("page",0);
            if(page*3>=list.length())page=0;
            for(int i=0;i<ROWS.length;i++){
                JSONObject item=list.optJSONObject(page*3+i);
                visible(v,ROWS[i],item!=null);
                if(item==null)continue;
                boolean selected=item.optString("id").equals(p.getString("business",""));
                label(v,ROWS[i],(selected?"✓  ":"")+item.optString("name"),event(c,"select",item.optString("id")));
                v.setInt(ROWS[i],"setBackgroundResource",selected?R.drawable.picked:R.drawable.chip);
                v.setTextColor(ROWS[i],selected?Color.parseColor("#123F3C"):Color.WHITE);
            }
            visible(v,R.id.business_next,list.length()>3);
            label(v,R.id.business_next,((page+1)*3>=list.length()?"First":"More")+" businesses  ·  "+(page+1)+"/"+((list.length()+2)/3),event(c,"next"));
            return v;
        }
        PendingIntent back=event(c,"back"),sync=event(c,"sync");
        long now=System.currentTimeMillis();
        StopPlan plan=plan(c);
        if(!logged){
            info(v,"Sign in to load your businesses","Private Yardit test");
            actions(v,"Use Yardit login",system(c,"login"),"",null);
        }else if("busy".equals(mode)){
            info(v,"Checking with Yardit…","Waiting for confirmation");
            actions(v,"Please wait",null,"",null);
        }else if(p.getBoolean("verify",false)){
            info(v,p.getString("message","Sync to check your stop"),"Waiting for Yardit to confirm");
            actions(v,"Sync",sync,"",null);
        }else if("gps".equals(mode)){
            info(v,"Finding your location…","One GPS reading  ·  Private test");
            actions(v,"Cancel",back,"",null);
        }else if("review".equals(mode)&&fresh()){
            info(v,"Until "+clock(c,plan.closes(now))+"  ·  GPS ±"+Math.round(fix.getAccuracy())+" m","Use this location for your private pin?");
            actions(v,"Confirm pin",event(c,"confirm",reviewId),"Cancel",back);
        }else if("ending".equals(mode)&&live){
            info(v,"End this stop?","Your private pin will be removed.");
            actions(v,"Yes, end",event(c,"end",p.getString("stop","")),"Cancel",back);
        }else if(live){
            boolean paused=p.getBoolean("isPaused",false);
            String id=p.getString("stop","");
            info(v,(paused?"Paused":"Checked in")+"  ·  Until "+clock(c,p.getLong("stopEnd",0)),
                paused?"Pin hidden  ·  Tap to sync":"Private pin  ·  Tap to sync");
            v.setOnClickPendingIntent(R.id.detail,sync);
            actions(v,paused?"Resume":"Pause",event(c,paused?"resume":"pause",id),"End stop",event(c,"ask-end",id));
        }else {
            visible(v,R.id.choices,true);
            for(int i=0;i<PRESETS.length;i++){
                int id=PRESETS[i];
                visible(v,id,!time||i<4);
                if(time&&i==4)continue;
                boolean selected=!time&&(plan.timed()?i==4:i+1==plan.hours);
                String name=time?(STEPS[i]>0?"+":"")+STEPS[i]+"m":i==4?"Until…":(i+1)+"h";
                PendingIntent tap=time?event(c,"step",String.valueOf(STEPS[i])):i==4?event(c,"clock"):event(c,"duration",String.valueOf(i+1));
                label(v,id,name,tap);
                v.setInt(id,"setBackgroundResource",selected?R.drawable.picked:R.drawable.chip);
                v.setTextColor(id,selected?Color.parseColor("#123F3C"):Color.WHITE);
                v.setContentDescription(id,name+(selected?", selected":""));
            }
            if(time){
                info(v,"Close at "+clock(c,p.getLong("draft",now)),null);
                actions(v,"Set time",event(c,"set"),"Cancel",back);
            }else{
                String summary=plan.timed()?(plan.valid(now)?"Now until "+clock(c,plan.fixedEnd):"Choose a new closing time")
                    :"Start now  ·  "+plan.hours+(plan.hours==1?" hour":" hours");
                info(v,p.getString("message",summary),null);
                boolean blocked=!precise(c)&&p.getBoolean("denied",false);
                PendingIntent check=!p.contains("business")?event(c,"toggle"):!plan.valid(now)?event(c,"clock"):
                    !precise(c)?system(c,blocked?"settings":"permission-check"):
                    PendingIntent.getForegroundService(c,41,LocateService.intent(c),FLAGS);
                actions(v,!p.contains("business")?"Choose business":!plan.valid(now)?"Set time":blocked?"GPS settings":"Check in",check,"Sync",sync);
            }
        }
        return v;
    }

    static void refresh(Context c){
        SharedPreferences p=prefs(c);
        long now=System.currentTimeMillis();
        if(p.contains("stop")&&!active(p)){
            SharedPreferences.Editor e=p.edit().remove("stop").remove("stopName").remove("stopEnd").remove("isPaused");
            if("ending".equals(panel(p)))e.remove("panel").remove("until");
            e.apply();
        }
        boolean timeout=p.getLong("until",Long.MAX_VALUE)<=now;
        if(timeout || ("review".equals(panel(p))&&!fresh())){
            boolean busy="busy".equals(panel(p));
            clearFix();
            p.edit().remove("panel").remove("until").remove("pendingRequest").putBoolean("verify",busy)
                .putString("message",busy?"Sync to verify your stop":"Expired · Please try again").apply();
        }
        AppWidgetManager.getInstance(c).updateAppWidget(new ComponentName(c,VendorWidget.class),render(c));
        PendingIntent alarm=event(c,EXPIRY);
        AlarmManager manager=c.getSystemService(AlarmManager.class);
        manager.cancel(alarm);
        long next=Math.min(p.getLong("until",Long.MAX_VALUE),p.getLong("stopEnd",Long.MAX_VALUE));
        long end=plan(c).fixedEnd;
        if(end>now)next=Math.min(next,end);
        if(next>now&&next<Long.MAX_VALUE)manager.setAndAllowWhileIdle(AlarmManager.RTC,next,alarm);
    }
    @Override public void onUpdate(Context c,AppWidgetManager manager,int[] ids){refresh(c);}
    private void network(Context c,String action,JSONObject data,boolean choose){
        PendingResult pending=goAsync();
        WidgetSync.send(c,action,data,choose,()->{if(pending!=null)pending.finish();});
    }
    @Override public void onReceive(Context c,Intent intent){
        String op=intent.getAction();
        if(op==null||"none".equals(op))return;
        SharedPreferences p=prefs(c);
        if(Intent.ACTION_MY_PACKAGE_REPLACED.equals(op)){
            clearFix();
            p.edit().remove("practice").remove("end").remove("paused").remove("expanded").remove("until")
                .remove("panel").remove("message").remove("pendingRequest").apply();
            refresh(c);return;
        }
        if(EXPIRY.equals(op)){refresh(c);return;}
        if(op.startsWith("android.")){super.onReceive(c,intent);return;}
        if(!p.contains("device")||"busy".equals(panel(p))){
            refresh(c);return;
        }
        String value=intent.getStringExtra("value");
        long now=System.currentTimeMillis();
        if(p.getLong("until",Long.MAX_VALUE)<=now){refresh(c);return;}
        String mode=panel(p);
        boolean live=active(p);
        SharedPreferences.Editor e=p.edit();
        try{
            if("back".equals(op)){
                if("gps".equals(mode))c.stopService(LocateService.intent(c));
                message(c,null);return;
            }
            if("sync".equals(op)&&"home".equals(mode)){
                network(c,"options",new JSONObject(),false);return;
            }
            if("confirm".equals(op)&&"review".equals(mode)){
                if(!fresh()||!precise(c)||!reviewId.equals(value)||!plan(c).valid(now)||live||!p.contains("business")){
                    message(c,"Please check in again");return;
                }
                StopPlan plan=plan(c);
                JSONObject input=new JSONObject().put("businessId",p.getString("business","")).put("confirmed",true)
                    .put("lat",fix.getLatitude()).put("lng",fix.getLongitude())
                    .put(plan.timed()?"endAt":"hours",plan.timed()?plan.fixedEnd:plan.hours);
                clearFix();
                network(c,"start",input,false);return;
            }
            if(live){
                if(value!=null&&value.equals(p.getString("stop",null))){
                    if("ask-end".equals(op)&&idle(p)){
                        e.putString("panel","ending").putLong("until",now+60000).apply();
                    }else if(("end".equals(op)&&"ending".equals(mode))||
                        (idle(p)&&("pause".equals(op)||"resume".equals(op)))){
                        network(c,op,new JSONObject().put("id",value),false);return;
                    }
                }
            }else if("toggle".equals(op)&&(idle(p)||"choose".equals(mode))){
                if("choose".equals(mode)){message(c,null);return;}
                if(businesses(p).length()==0){network(c,"options",new JSONObject(),true);return;}
                e.putString("panel","choose").putInt("page",0).remove("message").apply();
            }else if("choose".equals(mode)){
                JSONArray list=businesses(p);
                if("next".equals(op))e.putInt("page",(p.getInt("page",0)+1)%Math.max(1,(list.length()+2)/3)).apply();
                if("select".equals(op))for(int i=0;i<list.length();i++){
                    JSONObject item=list.optJSONObject(i);
                    if(item!=null && item.optString("id").equals(value)){
                        e.putString("business",value).putString("name",item.optString("name")).remove("panel").remove("message").apply();
                        break;
                    }
                }
            }else if(idle(p)&&"duration".equals(op)){
                int h=Integer.parseInt(value);
                if(h>=1 && h<=4)e.putInt(HOURS,h).remove(FIXED).remove("message").apply();
            }else if(idle(p)&&"clock".equals(op)){
                long end=plan(c).valid(now)?plan(c).closes(now):now+2*StopPlan.HOUR;
                e.putLong("draft",Math.max(now/60000+1,end/60000)*60000).putString("panel","time").remove("message").apply();
            }else if("time".equals(mode)){
                long end=p.getLong("draft",now);
                if("step".equals(op)){
                    long target=end+Integer.parseInt(value)*60000L;
                    e.putLong("draft",Math.min((now+4*StopPlan.HOUR)/60000*60000,Math.max((now/60000+1)*60000,target))).apply();
                }else if("set".equals(op)){
                    if(end<=now||end>now+4*StopPlan.HOUR){message(c,"Choose a new closing time");return;}
                    e.putLong(FIXED,end).remove("panel").apply();
                }
            }
        }catch(Exception invalid){message(c,"Please sync and try again");return;}
        refresh(c);
    }
}
