package app.yardit.vendorpilot;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;
import org.json.JSONObject;
import static app.yardit.vendorpilot.VendorWidget.*;

public final class LoginReturn extends Activity {
    private void fail(String message){
        Toast.makeText(this,message,Toast.LENGTH_LONG).show();
        finish();
    }
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        Uri uri=getIntent().getData();
        SharedPreferences settings=prefs(this);
        if(uri==null || !"yarditvendor".equals(uri.getScheme()) || !"login".equals(uri.getHost())){ finish();return; }
        String challenge=uri.getQueryParameter("challenge");
        String salt=uri.getQueryParameter("salt");
        String pending=settings.getString("pending",null);
        if(pending==null || challenge==null || !challenge.equals(settings.getString("challenge","")) ||
            salt==null || !salt.matches("[a-f0-9]{64}") || settings.getLong("deadline",0)<System.currentTimeMillis()){
            fail("Start again from Choose business on this phone.");return;
        }
        // Keep the old session until the server verifies the login against this installation.
        String credential=pending+salt;
        new Thread(()->{
            try {
                JSONObject result=Device.sendWith(credential,new JSONObject().put("action","options"));
                runOnUiThread(()->{
                    if(isFinishing()||isDestroyed())return;
                    if(!challenge.equals(settings.getString("challenge",""))){finish();return;}
                    if(!result.optBoolean("ok") || result.optJSONArray("businesses")==null){
                        fail("Yardit could not load your businesses. Retry from the login page.");return;
                    }
                    String op=settings.getString("pendingOp","choose");
                    settings.edit().putString("businesses",result.optJSONArray("businesses").toString()).putBoolean("expanded",true).putString("device",credential).remove("pending").remove("challenge")
                        .remove("deadline").remove("pendingOp").remove("name").remove("business").commit();
                    refresh(this);
                    if(!"choose".equals(op)) startActivity(new Intent(this,WidgetAction.class).setAction(op).putExtra("returned",true));
                    finish();
                });
            }catch(Exception e){runOnUiThread(()->fail("Check your connection, then tap Return to widget again."));}
        }).start();
    }
}
