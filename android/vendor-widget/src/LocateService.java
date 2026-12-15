package app.yardit.vendorpilot;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.location.*;
import android.os.*;
import java.util.UUID;
import static app.yardit.vendorpilot.VendorWidget.*;

/** Started only from a user tap. Never locates on a timer or during a refresh. */
public final class LocateService extends Service implements LocationListener {
    private static final String CHANNEL="check_in_location";
    private final Handler timer=new Handler(Looper.getMainLooper());
    private LocationManager manager;
    private boolean running;
    private String account;
    private long started;
    static Intent intent(Context c){ return new Intent(c,LocateService.class).setAction("locate"); }
    @Override public IBinder onBind(Intent i){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int id){
        if(running)return START_NOT_STICKY;
        try{
            NotificationManager notifications=getSystemService(NotificationManager.class);
            notifications.createNotificationChannel(new NotificationChannel(CHANNEL,"Check-in location",NotificationManager.IMPORTANCE_LOW));
            Notification.Builder builder=new Notification.Builder(this,CHANNEL)
                .setContentTitle("Yardit · Finding your location")
                .setContentText("One GPS reading for your private check-in")
                .setSmallIcon(R.drawable.yardit_mark).setOnlyAlertOnce(true).setOngoing(true);
            if(Build.VERSION.SDK_INT>=31)builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
            if(Build.VERSION.SDK_INT>=29)startForeground(41,builder.build(),ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(41,builder.build());
            SharedPreferences p=prefs(this);
            account=p.getString("business",null);
            if(!precise(this)){fail("Allow precise location");return START_NOT_STICKY;}
            if(!p.contains("device")||account==null||active(p)||!idle(p)||!plan(this).valid(System.currentTimeMillis())){
                stop();refresh(this);return START_NOT_STICKY;
            }
            started=SystemClock.elapsedRealtimeNanos();
            running=true;
            p.edit().putString("panel","gps").putLong("until",System.currentTimeMillis()+30000).remove("message").apply();
            refresh(this);
            manager=getSystemService(LocationManager.class);
            boolean enabled=false;
            for(String provider:new String[]{"gps","fused","network"}){
                try{
                    if(manager.isProviderEnabled(provider)){
                        manager.requestLocationUpdates(provider,1000,0,this,Looper.getMainLooper());
                        enabled=true;
                    }
                }catch(IllegalArgumentException ignored){}
            }
            if(!enabled)fail("Turn on phone location, then retry");
            else timer.postDelayed(()->fail("GPS timed out · Try outdoors"),25000);
        }catch(RuntimeException e){fail("GPS unavailable · Check permissions");}
        return START_NOT_STICKY;
    }
    private void stop(){
        running=false;
        timer.removeCallbacksAndMessages(null);
        if(manager!=null)try{manager.removeUpdates(this);}catch(RuntimeException ignored){}
        manager=null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }
    private void fail(String text){
        stop();message(this,text);
    }
    static boolean usable(Location l,long now,long request){
        return l!=null && l.hasAccuracy() && l.getAccuracy()>=0 && l.getAccuracy()<=100 &&
            l.getElapsedRealtimeNanos()>=request && l.getElapsedRealtimeNanos()<=now &&
            now-l.getElapsedRealtimeNanos()<30000000000L &&
            Math.abs(l.getLatitude())<=90 && Math.abs(l.getLongitude())<=180;
    }
    @Override public void onLocationChanged(Location l){
        if(!running||!usable(l,SystemClock.elapsedRealtimeNanos(),started))return;
        SharedPreferences p=prefs(this);
        stop();
        if(!"gps".equals(p.getString("panel",""))||!account.equals(p.getString("business","")))return;
        if(!plan(this).valid(System.currentTimeMillis())){message(this,"Choose a new closing time");return;}
        // The location stays in memory only until the inline confirmation or cancellation.
        review(this,l,UUID.randomUUID().toString());
    }
    @Override public void onDestroy(){
        if(running){
            stop();
            if("gps".equals(prefs(this).getString("panel","")))message(this,"GPS stopped · Tap to retry");
        }
        super.onDestroy();
    }
    @Override public void onStatusChanged(String provider,int status,Bundle extras){}
    @Override public void onProviderDisabled(String provider){}
    @Override public void onProviderEnabled(String provider){}
}
