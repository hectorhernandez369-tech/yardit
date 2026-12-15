package app.yardit.vendorpilot;

import android.app.Activity;
import android.app.AlertDialog;
import android.location.*;
import android.os.Handler;
import org.json.*;
import java.util.function.Consumer;
import android.app.TimePickerDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.format.DateFormat;
import android.widget.Toast;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;

import static app.yardit.vendorpilot.VendorWidget.*;

public final class WidgetAction extends Activity {
    private void done() {
        refresh(this);
        finish();
    }
    private void explain(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }
    private void pickTime(StopPlan plan) {
        long now = System.currentTimeMillis();
        ZoneId zone = ZoneId.systemDefault();
        ZonedDateTime initial = Instant.ofEpochMilli(plan.valid(now) ? plan.closes(now) : now + 2 * StopPlan.HOUR).atZone(zone);
        TimePickerDialog d = new TimePickerDialog(this, (picker, hour, minute) -> {
            long time = System.currentTimeMillis();
            long end = StopPlan.nextClock(time, hour, minute, zone);
            if (new StopPlan(2, end).valid(time)) {
                prefs(this).edit().putLong(FIXED, end).apply();
                explain("Closes at " + clock(this, end) + ". Tap Check in to review.");
            } else explain("Choose a closing time within the next four hours. Your previous choice is unchanged.");
            done();
        }, initial.getHour(), initial.getMinute(), DateFormat.is24HourFormat(this));
        d.setTitle("Close within 4 hours");
        d.setOnCancelListener(dialog -> done());
        d.show();
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        String op = getIntent().getAction();
        long now = System.currentTimeMillis();
        StopPlan plan = plan(this);
        if ("clock".equals(op)) { pickTime(plan); return; }
        if ("check".equals(op) && !plan.valid(now)) {
            explain("Choose a new closing time.");
            pickTime(plan);
            return;
        }
        if ("map".equals(op)) {
            try {startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://yardit.app/?widgetTest=1")));}
            catch(ActivityNotFoundException e){ explain("Open Yardit to see the pin."); }
            done();return;
        }
        if (!"check".equals(op) && !"choose".equals(op) && !"manage".equals(op)){done();return;}
        if(!prefs(this).contains("device")){
            Device.connect(this,op);done();return;
        }
        request("options",new JSONObject(),data -> options(data,op));
    }
    private AlertDialog dialog;
    private final Handler timer=new Handler(android.os.Looper.getMainLooper());
    private LocationListener listener;
    private String business,name;
    private void show(AlertDialog.Builder builder) {
        if(isFinishing()||isDestroyed())return;
        if(dialog!=null)dialog.dismiss();
        dialog=builder.setOnCancelListener(d->done()).show();
    }
    private AlertDialog.Builder box(String title){return new AlertDialog.Builder(this).setTitle(title);}
    private void error(String message){
        show(box("Yardit Vendor").setMessage(message).setPositiveButton("Close",(d,i)->done()));
    }
    private void request(String action,JSONObject payload,Consumer<JSONObject> result){
        show(box("Yardit Vendor").setMessage("options".equals(action)?"Loading businesses…":"Updating stop…"));
        new Thread(()->{
            try {
                payload.put("action",action);
                JSONObject data=Device.send(this,payload);
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed())return;
                    if(data.optBoolean("ok"))result.accept(data);
                    else if(data.optBoolean("connect")){
                        if(getIntent().getBooleanExtra("returned",false)){
                            error("Yardit could not verify this login. Try Use Yardit login in Setup.");return;
                        }
                        prefs(this).edit().remove("business").remove("name").apply();
                        Device.connect(this,getIntent().getAction());done();
                    }
                    else error(data.optString("error","Could not confirm this change. Check My stop."));
                });
            }catch(Exception e){runOnUiThread(()->error("Couldn’t reach Yardit. Check your connection and My stop before retrying."));}
        }).start();
    }
    private void options(JSONObject data,String op) {
        JSONObject stop=data.optJSONObject("stop");
        if(!"choose".equals(op)&&stop!=null){manage(stop);return;}
        if("manage".equals(op)){error("No active private stop.");return;}
        JSONArray list=data.optJSONArray("businesses");
        if(list==null||list.length()==0){error("No vendor businesses found for this admin.");return;}
        String[] names=new String[list.length()];
        int selected=-1;
        for(int i=0;i<names.length;i++){
            JSONObject item=list.optJSONObject(i);
            names[i]=item.optString("name");
            if(item.optString("id").equals(prefs(this).getString("business","")))selected=i;
        }
        if(!"choose".equals(op)&&(selected>=0||names.length==1)){
            select(list.optJSONObject(Math.max(selected,0)),op);return;
        }
        show(box("Choose business").setSingleChoiceItems(names,selected,(d,i)->{
            d.dismiss();select(list.optJSONObject(i),op);
        }).setNegativeButton("Cancel",(d,i)->done()));
    }
    private void select(JSONObject item,String op){
        business=item.optString("id"); name=item.optString("name");
        prefs(this).edit().putString("business",business).putString("name",name).apply();
        refresh(this);
        if("choose".equals(op)){done();return;}
        if(checkSelfPermission("android.permission.ACCESS_FINE_LOCATION")!=0){
            requestPermissions(new String[]{"android.permission.ACCESS_FINE_LOCATION","android.permission.ACCESS_COARSE_LOCATION"},1);
        }else locate();
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(checkSelfPermission("android.permission.ACCESS_FINE_LOCATION")==0)locate();
        else error("Allow precise location while using Yardit Vendor to place your test pin.");
    }
    private void clearGps(){
        timer.removeCallbacksAndMessages(null);
        if(listener!=null)getSystemService(LocationManager.class).removeUpdates(listener);
        listener=null;
    }
    @Override protected void onDestroy(){
        clearGps();if(dialog!=null)dialog.dismiss();super.onDestroy();
    }
    private void locate(){
        show(box(name).setMessage("Finding your location…").setNegativeButton("Cancel",(d,i)->done()));
        LocationManager mgr=getSystemService(LocationManager.class);
        listener=new LocationListener(){
            public void onLocationChanged(Location loc){
                if(listener==null||isFinishing()||!loc.hasAccuracy()||loc.getAccuracy()>100||
                   android.os.SystemClock.elapsedRealtimeNanos()-loc.getElapsedRealtimeNanos()>30000000000L)return;
                clearGps();confirm(loc);
            }
            public void onStatusChanged(String p,int s,Bundle b){}
            public void onProviderEnabled(String p){}
            public void onProviderDisabled(String p){}
        };
        try {
            boolean found=false;
            for(String provider:new String[]{"gps","network","fused"})if(mgr.isProviderEnabled(provider)){
                mgr.requestLocationUpdates(provider,1000,0,listener);found=true;
            }
            if(!found){clearGps();error("Turn on phone location and try again.");return;}
            timer.postDelayed(()->{clearGps();error("No precise location yet. Try again outdoors.");},25000);
        }catch(Exception e){clearGps();error("Check your phone’s location settings.");}
    }
    private void confirm(Location loc){
        StopPlan p=plan(this);
        long now=System.currentTimeMillis();
        if(!p.valid(now)){error("Pick a new closing time.");return;}
        String time=p.timed()?"Until "+clock(this,p.fixedEnd):"For "+p.hours+(p.hours==1?" hour":" hours");
        show(box(name).setMessage(time+"\nCurrent location · ±"+Math.round(loc.getAccuracy())+" m\nOnly you can see this test pin.")
            .setNegativeButton("Cancel",(d,i)->done()).setPositiveButton("Check in",(d,i)->{
                if(android.os.SystemClock.elapsedRealtimeNanos()-loc.getElapsedRealtimeNanos()>120000000000L){error("Location expired. Please try again.");return;}
                try{
                    JSONObject input=new JSONObject().put("businessId",business).put("confirmed",true)
                        .put("lat",loc.getLatitude()).put("lng",loc.getLongitude()).put(p.timed()?"endAt":"hours",p.timed()?p.fixedEnd:p.hours);
                    request("start",input,data->{explain(name+" · Checked in until "+clock(this,data.optJSONObject("stop").optLong("end")));done();});
                }catch(JSONException e){error("Invalid location.");}
            }));
    }
    private void manage(JSONObject stop){
        boolean paused="paused".equals(stop.optString("status"));
        show(box(stop.optString("businessName","Private stop")).setMessage((paused?"Paused":"Checked in")+" · Until "+clock(this,stop.optLong("end")))
            .setPositiveButton(paused?"Resume":"Pause",(d,i)->update(stop,paused?"resume":"pause"))
            .setNeutralButton("Close",(d,i)->done())
            .setNegativeButton("End stop",(d,i)->show(box("Remove this test pin?").setNegativeButton("Cancel",(x,y)->done())
                .setPositiveButton("End stop",(x,y)->update(stop,"end")))));
    }
    private void update(JSONObject stop,String action){
        try{request(action,new JSONObject().put("id",stop.getString("id")),data->{
            explain("end".equals(action)?"Stop ended":"pause".equals(action)?"Paused":"Resumed");done();
        });}catch(JSONException e){error("Refresh My stop.");}
    }
}
