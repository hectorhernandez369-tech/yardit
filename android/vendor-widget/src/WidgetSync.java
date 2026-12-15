package app.yardit.vendorpilot;

import android.content.*;
import android.os.*;
import org.json.*;
import java.util.UUID;
import static app.yardit.vendorpilot.VendorWidget.*;

/** Only the server can confirm check-in, pause, resume and end. */
final class WidgetSync {
    interface Client { JSONObject send(String credential, JSONObject request) throws Exception; }
    static Client client = Device::sendWith;
    static void apply(Context c,JSONObject response,boolean openList){
        SharedPreferences p=prefs(c);
        SharedPreferences.Editor e=p.edit().remove("message").remove("pendingRequest")
            .remove("until").remove("panel").remove("verify");
        JSONArray items=response.optJSONArray("businesses");
        if(items!=null){
            e.putString("businesses",items.toString()).putInt("page",0);
            String current=p.getString("business","");
            JSONObject selected=null;
            for(int i=0;i<items.length();i++){
                JSONObject item=items.optJSONObject(i);
                if(item!=null && (items.length()==1||current.equals(item.optString("id"))))selected=item;
            }
            if(selected==null)e.remove("business").remove("name");
            else e.putString("business",selected.optString("id")).putString("name",selected.optString("name"));
        }
        JSONObject stop=response.optJSONObject("stop");
        if(stop!=null && stop.optLong("end")>System.currentTimeMillis() && !stop.optString("id").isEmpty()){
            e.putString("stop",stop.optString("id")).putLong("stopEnd",stop.optLong("end"))
              .putString("stopName",stop.optString("businessName","Private stop"))
              .putBoolean("isPaused","paused".equals(stop.optString("status")));
        } else {
            e.remove("stop").remove("stopName").remove("stopEnd").remove("isPaused");
            if(openList && items!=null && items.length()>1)e.putString("panel","choose");
            if(items!=null && items.length()==0)e.putString("message","No businesses available");
            else if(!openList && p.contains("stop"))e.putString("message","Stop ended");
        }
        e.apply();
    }
    static void send(Context c,String action,JSONObject body,boolean openList,Runnable done){
        SharedPreferences p=prefs(c);
        String key=p.getString("device",null);
        if(key==null || "busy".equals(panel(p))){done.run();return;}
        String token=UUID.randomUUID().toString();
        p.edit().putString("pendingRequest",token).putString("panel","busy")
            .putLong("until",System.currentTimeMillis()+10000).remove("message").apply();
        refresh(c);
        Handler handler=new Handler(Looper.getMainLooper());
        Runnable timeout=()->{
            if(token.equals(p.getString("pendingRequest",null))){
                p.edit().remove("pendingRequest").putBoolean("verify",true).apply();
                message(c,"Check connection · Tap Sync");
            }
            done.run();
        };
        handler.postDelayed(timeout,8900);
        new Thread(()->{
            try{
                JSONObject response=client.send(key,body.put("action",action));
                handler.post(()->{
                    if(!token.equals(p.getString("pendingRequest",null)))return;
                    handler.removeCallbacks(timeout);
                    try{
                        if(!key.equals(p.getString("device",null)))return;
                        if(response.optBoolean("ok")){
                            apply(c,response,openList);
                            if("start".equals(action))p.edit().remove(FIXED).apply();
                        }else if(response.optBoolean("connect")){
                            p.edit().clear().putString("message","Sign in to Yardit again").apply();
                        }else{
                            p.edit().remove("pendingRequest").putBoolean("verify",true).apply();
                            message(c,"Stop changed · Sync to check");
                        }
                        refresh(c);
                    }finally{done.run();}
                });
            }catch(Exception e){
                handler.post(()->{
                    if(token.equals(p.getString("pendingRequest",null))){
                        handler.removeCallbacks(timeout);
                        timeout.run();
                    }
                });
            }
        },"YarditWidgetSync").start();
    }
}
