package app.yardit.vendorpilot;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import java.net.*;
import java.io.*;
import java.util.*;
import org.json.*;
import static app.yardit.vendorpilot.VendorWidget.*;

final class Device {
    static void connect(Activity a) { connect(a,"choose"); }
    static void connect(Activity a,String op) {
        try {
            String pending=UUID.randomUUID().toString()+UUID.randomUUID();
            StringBuilder hash=new StringBuilder();
            for(byte b:java.security.MessageDigest.getInstance("SHA-256").digest(pending.getBytes("UTF-8")))
                hash.append(String.format(Locale.ROOT,"%02x",b & 255));
            prefs(a).edit().putString("pending",pending).putString("challenge",hash.toString())
                .putLong("deadline",System.currentTimeMillis()+900000).putString("pendingOp",op).commit();
            Uri uri=Uri.parse("https://yardit.app/VendorWidget?widgetLogin="+hash);
            Intent launch=new Intent(Intent.ACTION_VIEW,uri).setPackage("com.android.chrome");
            try {a.startActivity(launch);}
            catch(ActivityNotFoundException e){ a.startActivity(Intent.createChooser(launch.setPackage(null),"Open in browser")); }
        } catch(Exception e){android.widget.Toast.makeText(a,"Open Chrome to sign in to Yardit.",1).show();}
    }
    static JSONObject sendWith(String credential,JSONObject body) throws Exception {
        return request(credential,body,3000,5500);
    }
    static JSONObject loadLogin(String credential) throws Exception {
        return request(credential,new JSONObject().put("action","options"),10000,18000);
    }
    private static JSONObject request(String credential,JSONObject body,int connectTimeout,int readTimeout) throws Exception {
        HttpURLConnection conn=(HttpURLConnection)new URL("https://yardit.app/api/apps/690f554506edf795e5d84121/functions/vendorWidget").openConnection();
        try {
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(connectTimeout);conn.setReadTimeout(readTimeout);
            conn.setRequestMethod("POST");conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type","application/json");
            conn.setRequestProperty("X-Widget-Device",credential);
            try(OutputStream out=conn.getOutputStream()){out.write(body.toString().getBytes("UTF-8"));}
            int code=conn.getResponseCode();
            try(InputStream in=code>=400?conn.getErrorStream():conn.getInputStream()){
                if(in==null)throw new IOException();
                ByteArrayOutputStream data=new ByteArrayOutputStream();
                byte[] buf=new byte[4096];int n;
                while((n=in.read(buf))!=-1)data.write(buf,0,n);
                return new JSONObject(data.toString("UTF-8"));
            }
        } finally {conn.disconnect();}
    }
}
