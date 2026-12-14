package app.yardit.vendorpilot;

import android.app.Activity;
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
        // Yardit handles identity, GPS, confirmation and account-specific controls in the browser.
        String path;
        if ("check".equals(op)) path = "/VendorQuickCheckIn?" + plan.query();
        else if ("manage".equals(op)) path = "/VendorQuickCheckIn?action=manage";
        else if ("map".equals(op)) path = "/";
        else { done(); return; }
        Uri destination = Uri.parse(getString(R.string.yardit) + path);
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, destination).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException unavailable) {
            explain("A browser is required to open Yardit.");
        }
        done();
    }
}
