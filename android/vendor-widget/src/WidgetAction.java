package app.yardit.vendorpilot;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import static app.yardit.vendorpilot.VendorWidget.*;

/** Translucent gateway for actions that require the system UI. No check-in screen. */
public final class WidgetAction extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if(state!=null)return;
        String action=getIntent().getAction();
        if("login".equals(action)){
            Device.connect(this);
        } else if("permission".equals(action) || "permission-check".equals(action)){
            if(precise(this)){ granted();return; }
            requestPermissions(new String[]{android.Manifest.permission.ACCESS_FINE_LOCATION,
                android.Manifest.permission.ACCESS_COARSE_LOCATION},1);
            return;
        } else if("settings".equals(action)){
            try {startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:"+getPackageName())));}
            catch(Exception ignored){message(this,"Enable GPS in Android settings");}
        }
        finish();
    }
    private void granted(){
        prefs(this).edit().remove("denied").remove("message").apply();
        if("permission-check".equals(getIntent().getAction())){
            try {startForegroundService(LocateService.intent(this));}
            catch(RuntimeException e){message(this,"Tap Check in to retry GPS");}
        }
        refresh(this);
        finish();
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if(precise(this)){granted();return;}
        prefs(this).edit().putBoolean("denied",!shouldShowRequestPermissionRationale(
            android.Manifest.permission.ACCESS_FINE_LOCATION)).apply();
        message(this,"Allow precise location to check in");
        finish();
    }
}
