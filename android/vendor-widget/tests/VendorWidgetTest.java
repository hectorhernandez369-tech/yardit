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
import org.robolectric.shadows.ShadowAlertDialog;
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
        prefs(c).edit().clear().commit();
    }
    private View display() { return render(c).apply(c, new FrameLayout(c)); }
    private String label(View view, int id) { return ((TextView)view.findViewById(id)).getText().toString(); }
    private WidgetAction run(String action) {
        return Robolectric.buildActivity(WidgetAction.class, new Intent(c, WidgetAction.class).setAction(action)).setup().get();
    }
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
    @Test public void draw() throws Exception {
        View v = display();
        assertEquals("Check in",label(v,R.id.primary));
        assertEquals("My stop",label(v,R.id.secondary));
        assertTrue(v.findViewById(R.id.h1).isClickable());
        capture(v, "widget-small.png",256,166);
        capture(display(), "widget.png",340,188);
        assertEquals("VENDOR",label(v,R.id.badge));
    }
    @Test public void upgradeCannotPublishOrResumeOldPractice() {
        prefs(c).edit().putBoolean("practice",true).putLong("end",System.currentTimeMillis()+StopPlan.HOUR)
            .putLong(FIXED,System.currentTimeMillis()+StopPlan.HOUR).putInt(HOURS,3).commit();
        new VendorWidget().onReceive(c,new Intent(Intent.ACTION_MY_PACKAGE_REPLACED));
        assertFalse(prefs(c).contains("end"));
        assertEquals(0,plan(c).fixedEnd);
        assertEquals(3,plan(c).hours);
        assertNull(shadowOf((android.app.Application)c).getNextStartedActivity());
        assertEquals("Check in",label(display(),R.id.primary));
    }
    @Test public void everyPresetUsesTheYarditRoute() {
        for(int n=1;n<=4;n++) {
            new VendorWidget().onReceive(c,new Intent("duration").putExtra(HOURS,n));
            assertEquals("https://yardit.app/VendorQuickCheckIn?hours="+n,shadowOf(run("check")).getNextStartedActivity().getDataString());
        }
        assertEquals("https://yardit.app/",shadowOf(run("map")).getNextStartedActivity().getDataString());
    }
    @Test public void opensOnlyYardit() {
        prefs(c).edit().putInt(HOURS,4).apply();
        WidgetAction action = run("check");
        Intent launched = shadowOf(action).getNextStartedActivity();
        assertEquals("https",launched.getData().getScheme());
        assertEquals("yardit.app",launched.getData().getHost());
        assertEquals("/VendorQuickCheckIn",launched.getData().getPath());
        assertEquals("hours=4",launched.getData().getQuery());
        assertEquals("action=manage",shadowOf(run("manage")).getNextStartedActivity().getData().getQuery());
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
    @Test public void actionDestinationsAndCustomTime() {
        View v = display();
        v.findViewById(R.id.primary).performClick();
        assertEquals("check",shadowOf((android.app.Application)c).getNextStartedActivity().getAction());
        v.findViewById(R.id.until).performClick();
        assertEquals("clock",shadowOf((android.app.Application)c).getNextStartedActivity().getAction());
        v.findViewById(R.id.h1).performClick();
        java.util.List<Intent> broadcasts = shadowOf((android.app.Application)c).getBroadcastIntents();
        assertTrue(broadcasts.stream().anyMatch(i -> "duration".equals(i.getAction()) && i.getIntExtra(HOURS,0)==1));
        run("clock");
        assertTrue(ShadowAlertDialog.getLatestAlertDialog() instanceof android.app.TimePickerDialog);
        long end = System.currentTimeMillis() + StopPlan.HOUR;
        prefs(c).edit().putLong(FIXED,end).apply();
        assertEquals("endAt=" + end, shadowOf(run("check")).getNextStartedActivity().getData().getQuery());
    }
    @Test public void launcher() throws Exception {
        SetupActivity activity = Robolectric.buildActivity(SetupActivity.class).setup().get();
        View content = activity.findViewById(android.R.id.content);
        assertNotNull(content.findViewById(R.id.primary));
        capture(content,"setup.png",390,844);
    }
}
