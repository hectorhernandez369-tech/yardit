package app.yardit.vendorpilot;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.io.FileOutputStream;
import java.time.Instant;
import java.time.ZoneId;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import android.app.Application;
import android.location.Location;
import android.os.SystemClock;
import org.json.JSONArray;
import org.json.JSONObject;
import static org.robolectric.Shadows.shadowOf;
import static org.junit.Assert.*;
import static app.yardit.vendorpilot.VendorWidget.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=35, qualifiers="en-rUS-w390dp-h844dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class VendorWidgetTest {
    Context c;
    @Before public void reset() {
        c = RuntimeEnvironment.getApplication();
        clearFix();
        prefs(c).edit().clear().commit();
    }
    private View display() { return render(c).apply(c, new FrameLayout(c)); }
    private String label(View view, int id) { return ((TextView)view.findViewById(id)).getText().toString(); }
    private void capture(View v, String file, int w, int h) throws Exception {
        float d = c.getResources().getDisplayMetrics().density;
        int width = Math.round(w*d), height = Math.round(h*d);
        v.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                  View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
        v.layout(0,0,width,height);
        Bitmap bitmap = Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888);
        v.draw(new Canvas(bitmap));
        try (FileOutputStream out = new FileOutputStream(file)) {
            assertTrue(bitmap.compress(Bitmap.CompressFormat.PNG,100,out));
        }
    }
    Application app(){return (Application)c;}
    void choose() {
        prefs(c).edit().putString("device","sim").putString("business","1").putString("name","Cedar Coffee").apply();
    }
    void receive(String op,String value){
        new VendorWidget().onReceive(c,new Intent(op).putExtra("value",value));
    }
    void tap(int id) {
        View button=display().findViewById(id);
        assertTrue(button.isClickable());
        button.performClick();
        shadowOf(android.os.Looper.getMainLooper()).idle();
        assertNull(shadowOf(app()).getNextStartedActivity());
    }
    Location point(){
        Location l=new Location("gps");l.setLatitude(36.2);l.setLongitude(-119.1);
        l.setAccuracy(7);l.setElapsedRealtimeNanos(SystemClock.elapsedRealtimeNanos());return l;
    }
    @Test public void draw() throws Exception {
        View v=display();
        assertEquals("Use Yardit login",label(v,R.id.primary));
        choose();
        assertEquals("Check in",label(display(),R.id.primary));
        capture(display(),"widget-small.png",256,166);
        capture(display(),"widget.png",340,188);
    }
    @Test public void upgradeKeepsLoginAndBusiness(){
        choose();prefs(c).edit().putLong(FIXED,System.currentTimeMillis()+100000).putString("panel","gps").apply();
        receive(Intent.ACTION_MY_PACKAGE_REPLACED,"");
        assertTrue(idle(prefs(c)));
        assertEquals("1",prefs(c).getString("business",""));
        assertTrue(prefs(c).contains("device"));
        assertTrue(plan(c).timed());
    }
    @Test public void signedOutNeedsLoginOnlyOnce(){
        display().findViewById(R.id.primary).performClick();
        assertEquals("login",shadowOf(app()).getNextStartedActivity().getAction());
    }
    @Test public void fiveBusinessesSelectInline() throws Exception {
        choose();
        JSONArray list=new JSONArray();
        for(int i=1;i<=5;i++)list.put(new JSONObject().put("id",String.valueOf(i)).put("name","Test Business "+i));
        prefs(c).edit().putString("businesses",list.toString()).apply();
        tap(R.id.header);
        assertEquals("choose",panel(prefs(c)));
        capture(display(),"picker.png",256,166);
        tap(R.id.business_next);
        assertEquals("Test Business 4",label(display(),R.id.business_row_0));
        tap(R.id.business_row_0);
        assertEquals("4",prefs(c).getString("business",""));
        assertTrue(idle(prefs(c)));
    }
    @Test public void hourButtonsAndTimeEditorStayInline() throws Exception {
        choose();
        int[] ids={R.id.h1,R.id.h2,R.id.h3,R.id.h4};
        for(int i=0;i<ids.length;i++){tap(ids[i]);assertEquals(i+1,plan(c).hours);}
        tap(R.id.until);
        assertEquals("time",panel(prefs(c)));
        long end=prefs(c).getLong("draft",0);
        tap(R.id.h1);
        tap(R.id.h3);
        capture(display(),"time.png",340,188);
        tap(R.id.primary);
        assertEquals(end-14*60000,plan(c).fixedEnd);
        tap(R.id.until);tap(R.id.h1);tap(R.id.secondary);
        assertEquals(end-14*60000,plan(c).fixedEnd);
    }
    @Test public void permissionBeforeGps(){
        choose();
        shadowOf(app()).denyPermissions(android.Manifest.permission.ACCESS_FINE_LOCATION);
        display().findViewById(R.id.primary).performClick();
        assertEquals("permission-check",shadowOf(app()).getNextStartedActivity().getAction());
        assertNull(shadowOf(app()).getNextStartedService());
    }
    @Test public void checkInStartsServiceOnly(){
        choose();
        shadowOf(app()).grantPermissions(android.Manifest.permission.ACCESS_FINE_LOCATION);
        tap(R.id.primary);
        assertEquals(LocateService.class.getName(),shadowOf(app()).getNextStartedService().getComponent().getClassName());
    }
    @Test public void staleAndInaccurateFixesAreRejected(){
        Location l=point();
        long now=SystemClock.elapsedRealtimeNanos();
        assertTrue(LocateService.usable(l,now,0));
        assertFalse(LocateService.usable(l,now,now+1));
        assertFalse(LocateService.usable(l,now+31000000000L,0));
        l.setAccuracy(120);assertFalse(LocateService.usable(l,now,0));
    }
    @Test public void noUploadUntilExplicitConfirmation() throws Exception {
        choose();review(c,point(),"review-one");
        assertEquals("Confirm pin",label(display(),R.id.primary));
        capture(display(),"confirm.png",340,188);
        tap(R.id.secondary);assertTrue(idle(prefs(c)));
        assertFalse(prefs(c).contains("stop"));
        assertFalse(prefs(c).getAll().toString().contains("-119.1"));
    }
    @Test public void pausedStopAndRemovalAreInline() throws Exception {
        choose();
        JSONObject stop=new JSONObject().put("id","abc").put("status","paused")
            .put("end",System.currentTimeMillis()+3600000).put("businessName","Cedar Coffee");
        WidgetSync.apply(c,new JSONObject().put("stop",stop),false);
        assertEquals("Resume",label(display(),R.id.primary));
        stop.put("status","live");
        WidgetSync.apply(c,new JSONObject().put("stop",stop),false);
        assertEquals("Pause",label(display(),R.id.primary));
        capture(display(),"active.png",340,188);
        tap(R.id.secondary);
        assertEquals("Yes, end",label(display(),R.id.primary));
        tap(R.id.secondary);
        assertTrue(active(prefs(c)));
        WidgetSync.apply(c,new JSONObject(),false);assertFalse(active(prefs(c)));
    }
    @Test public void expiredStopClears(){
        choose();prefs(c).edit().putString("stop","x").putLong("stopEnd",1).apply();
        refresh(c);assertFalse(prefs(c).contains("stop"));
    }
    @Test public void expiredConfirmationDoesNotSend(){
        choose();review(c,point(),"nonce");
        prefs(c).edit().putLong("until",1).apply();
        receive("confirm","nonce");
        assertTrue(idle(prefs(c)));
        assertFalse(prefs(c).contains("pendingRequest"));
    }
    @Test public void staleButtonCannotEndNewerStop(){
        choose();prefs(c).edit().putString("stop","new").putLong("stopEnd",System.currentTimeMillis()+3600000).apply();
        receive("ask-end","old");assertTrue(idle(prefs(c)));
        receive("end","new");assertTrue(idle(prefs(c)));
    }
    @Test public void exactTimeDoesNotRollOverOrExceedLimit() {
        long t = Instant.parse("2026-12-19T07:15:00Z").toEpochMilli();
        long end = StopPlan.nextClock(t,1,15,ZoneId.of("America/Los_Angeles"));
        assertEquals(t+2*StopPlan.HOUR,end);
        assertTrue(new StopPlan(2,end).valid(t));
        assertFalse(new StopPlan(2,end).valid(end));
        assertFalse(new StopPlan(2,t+4*StopPlan.HOUR+1).valid(t));
        assertEquals(2,new StopPlan(20,0).hours);
    }
    @Test public void launcher() throws Exception {
        SetupActivity activity = Robolectric.buildActivity(SetupActivity.class).setup().get();
        View content = activity.findViewById(android.R.id.content);
        assertNotNull(content.findViewById(R.id.primary));
        capture(content,"setup.png",390,844);
    }
    void allowLocation() {
        shadowOf(app()).grantPermissions(android.Manifest.permission.ACCESS_FINE_LOCATION,
            android.Manifest.permission.ACCESS_COARSE_LOCATION);
    }
    void waitForServer() throws Exception {
        for(int i=0;i<100 && "busy".equals(panel(prefs(c)));i++){
            Thread.sleep(10);
            shadowOf(android.os.Looper.getMainLooper()).idle();
        }
        assertNotEquals("busy",panel(prefs(c)));
        assertNull(shadowOf(app()).getNextStartedActivity());
    }
    @Test public void locationStopsAtReviewWithoutLaunchingActivity(){
        choose();allowLocation();
        android.location.LocationManager manager=c.getSystemService(android.location.LocationManager.class);
        shadowOf(manager).setProviderEnabled("gps",true);
        LocateService service=Robolectric.buildService(LocateService.class).create().get();
        service.onStartCommand(LocateService.intent(c),0,1);
        assertEquals("gps",panel(prefs(c)));
        Location poor=point();poor.setAccuracy(180);
        service.onLocationChanged(poor);
        assertEquals("gps",panel(prefs(c)));
        service.onLocationChanged(point());
        assertEquals("review",panel(prefs(c)));
        assertTrue(shadowOf(service).isStoppedBySelf());
        assertNull(shadowOf(app()).getNextStartedActivity());
        assertFalse(prefs(c).contains("pendingRequest"));
        tap(R.id.secondary);
        assertTrue(idle(prefs(c)));
    }
    @Test public void permissionDenialDoesNotStartGps(){
        choose();
        shadowOf(app()).denyPermissions(android.Manifest.permission.ACCESS_FINE_LOCATION);
        WidgetAction action=Robolectric.buildActivity(WidgetAction.class,
            new Intent(c,WidgetAction.class).setAction("permission-check")).setup().get();
        action.onRequestPermissionsResult(1,new String[]{android.Manifest.permission.ACCESS_FINE_LOCATION},
            new int[]{android.content.pm.PackageManager.PERMISSION_DENIED});
        assertTrue(action.isFinishing());
        assertNull(shadowOf(app()).getNextStartedService());
        assertFalse(prefs(c).contains("pendingRequest"));
        assertTrue(label(display(),R.id.summary).contains("precise"));
    }
    @Test public void privateStopFromConfirmationToEndUsesNoActivities() throws Exception {
        choose();allowLocation();
        WidgetSync.Client client=WidgetSync.client;
        java.util.List<JSONObject> requests=new java.util.concurrent.CopyOnWriteArrayList<>();
        try {
            WidgetSync.client=(credential,body)->{
                requests.add(body);
                String op=body.getString("action");
                JSONObject saved=new JSONObject().put("id","active1").put("businessName","Cedar Coffee")
                    .put("status","pause".equals(op)?"paused":"live").put("end",System.currentTimeMillis()+7200000);
                return new JSONObject().put("ok",true).put("stop","end".equals(op)?JSONObject.NULL:saved);
            };
            review(c,point(),"start1");
            assertTrue(requests.isEmpty());
            tap(R.id.primary);waitForServer();
            JSONObject start=requests.get(0);
            assertEquals("start",start.getString("action"));
            assertEquals("1",start.getString("businessId"));
            assertTrue(start.getBoolean("confirmed"));
            assertEquals(36.2,start.getDouble("lat"),0.001);
            assertEquals(-119.1,start.getDouble("lng"),0.001);
            assertEquals(2,start.getInt("hours"));
            assertTrue(active(prefs(c)));
            tap(R.id.primary);waitForServer();
            assertEquals("Resume",label(display(),R.id.primary));
            tap(R.id.primary);waitForServer();
            assertEquals("Pause",label(display(),R.id.primary));
            tap(R.id.secondary);
            assertEquals(3,requests.size());
            tap(R.id.primary);waitForServer();
            assertFalse(active(prefs(c)));
            assertEquals(4,requests.size());
            String[] expected={"start","pause","resume","end"};
            for(int i=1;i<4;i++){
                JSONObject body=requests.get(i);
                assertEquals(expected[i],body.getString("action"));
                assertEquals("active1",body.getString("id"));
                assertFalse(body.has("lat")||body.has("lng"));
            }
        }finally{WidgetSync.client=client;}
    }
    @Test public void timeoutRequiresSyncBeforeAnotherCheckIn() throws Exception {
        choose();allowLocation();
        WidgetSync.Client client=WidgetSync.client;
        try {
            WidgetSync.client=(credential,body)->{throw new java.net.SocketTimeoutException();};
            review(c,point(),"start2");
            tap(R.id.primary);waitForServer();
            assertFalse(active(prefs(c)));
            assertFalse(idle(prefs(c)));
            assertEquals("Sync",label(display(),R.id.primary));
            WidgetSync.client=(credential,body)->new JSONObject().put("ok","options".equals(body.getString("action")))
                 .put("stop",JSONObject.NULL);
            tap(R.id.primary);waitForServer();
            assertTrue(idle(prefs(c)));
            assertEquals("Check in",label(display(),R.id.primary));
        }finally{WidgetSync.client=client;}
    }
}
