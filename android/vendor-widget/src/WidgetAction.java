package app.yardit.vendorpilot;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.TimePickerDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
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

    private void confirm(String title, String message, String label, Runnable run) {
        new AlertDialog.Builder(this).setTitle(title).setMessage(message)
            .setNegativeButton("Cancel", (dialog, which) -> done())
            .setPositiveButton(label, (dialog, which) -> { run.run(); done(); })
            .setOnCancelListener(dialog -> done()).show();
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        String op = getIntent().getAction();
        SharedPreferences settings = prefs(this);
        long now = System.currentTimeMillis();
        StopPlan plan = plan(this);
        if ("clock".equals(op) && !current(this)) { pickTime(plan); return; }
        if ("check".equals(op) && !current(this) && !plan.valid(now)) {
            explain("Choose a new closing time.");
            pickTime(plan);
            return;
        }
        if (!practice(this)) {
            if ("manage".equals(op) || "check".equals(op)) {
                // Send only time preferences. No identity, location or credentials in the URL.
                String query = "manage".equals(op) ? "action=manage" : plan.query();
                Uri destination = Uri.parse(getString(R.string.preview) + "/VendorQuickCheckIn?" + query);
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, destination).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (ActivityNotFoundException unavailable) {
                    explain("A browser is required to open the private Yardit preview.");
                }
            }
            done();
            return;
        }
        if (current(this)) {
            if ("end".equals(op)) {
                confirm("End this practice stop?", "This only clears the sample stop on your phone.", "End stop",
                    () -> settings.edit().remove(END).remove(PAUSED).apply());
                return;
            }
            if ("pause".equals(op) || "resume".equals(op))
                settings.edit().putBoolean(PAUSED, "pause".equals(op)).apply();
        } else if ("check".equals(op)) {
            confirm("Practice check-in", "Sample food truck  ·  Until " + clock(this, plan.closes(now)) +
                "\n\nThis stays on your phone. No GPS or public map post.", "Check in", () -> {
                    long at = System.currentTimeMillis();
                    if (plan.valid(at) && practice(this) && !current(this))
                        settings.edit().putLong(END, plan.closes(at)).putBoolean(PAUSED, false).remove(FIXED).apply();
                    else explain("Check the time and try again.");
                });
            return;
        } else {
            explain("No active practice stop. Pick your hours and tap Check in.");
        }
        done();
    }
}
