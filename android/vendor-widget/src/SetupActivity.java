package app.yardit.vendorpilot;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import static app.yardit.vendorpilot.VendorWidget.*;

public final class SetupActivity extends Activity implements SharedPreferences.OnSharedPreferenceChangeListener {
    private FrameLayout preview;
    private TextView instructions, toggle;
    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private TextView line(LinearLayout root, String str, int size, boolean bold, int top) {
        TextView t = new TextView(this);
        t.setText(str);
        t.setTextSize(size);
        t.setTextColor(Color.parseColor(bold ? "#123F3C" : "#415C5B"));
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setLineSpacing(dp(2), 1);
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1,-2);
        layout.topMargin = dp(top);
        root.addView(t,layout);
        return t;
    }
    private TextView button(LinearLayout parent, String text, boolean solid, View.OnClickListener listener) {
        TextView b = line(parent, text, 16, true, solid ? 24 : 10);
        b.setTextColor(solid ? Color.WHITE : Color.parseColor("#123F3C"));
        b.setGravity(Gravity.CENTER);
        b.setBackgroundResource(solid ? R.drawable.dark : R.drawable.pale);
        b.setPadding(dp(10), dp(15), dp(10), dp(15));
        b.setOnClickListener(listener);
        return b;
    }
    private void show() {
        boolean demo = practice(this);
        preview.removeAllViews();
        preview.addView(render(this).apply(this, preview), new FrameLayout.LayoutParams(-1, -1));
        instructions.setText(demo ? "Practice on this phone. Choose your hours or tap Until… for a closing time. Start a sample stop, pause it, then end it. No sign-in or GPS."
            : "Open Yardit’s private test site to confirm your pin and hours. My stop shows the current status and controls. Base44 access and a vendor login are required.");
        toggle.setText(demo ? "Use Yardit test data" : "Switch to practice");
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(Color.parseColor("#F7F6F0"));
        scroll.setOnApplyWindowInsetsListener((v,insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(20), dp(24), dp(20), dp(24));
        scroll.addView(root);
        setContentView(scroll);
        line(root,"YARDIT   /   VENDOR TEST",12,true,0).setLetterSpacing(0.08f);
        line(root,"Quick check-in",29,true,7);
        line(root,"Try the widget here or add it to your home screen.",16,false,6);
        preview = new FrameLayout(this);
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1, dp(194));
        layout.topMargin = dp(21);
        root.addView(preview,layout);
        instructions = line(root,"",15,false,18);
        button(root,"Add to home screen",true, v -> {
            AppWidgetManager m = AppWidgetManager.getInstance(this);
            if (!m.isRequestPinAppWidgetSupported() ||
                !m.requestPinAppWidget(new ComponentName(this,VendorWidget.class),null,null)) {
                Toast.makeText(this,"Hold an empty space on your home screen, then choose Widgets and Yardit Widget Test.",Toast.LENGTH_LONG).show();
            }
        });
        toggle = button(root,"", false, v -> {
            if (current(this)) {
                Toast.makeText(this,"End the practice stop before switching modes.",Toast.LENGTH_LONG).show();
                return;
            }
            prefs(this).edit().putBoolean(PRACTICE, !practice(this)).remove(END).remove(PAUSED).remove(FIXED).apply();
            refresh(this);
            show();
        });
        line(root,"For the Yardit test, use a sample business at a public location. Free check-ins run Friday–Sunday, Pacific time. Tap the Yardit heading to return here.",13,false,20);
        show();
    }
    @Override protected void onResume() {
        super.onResume();
        prefs(this).registerOnSharedPreferenceChangeListener(this);
        show();
    }
    @Override protected void onPause() {
        prefs(this).unregisterOnSharedPreferenceChangeListener(this);
        super.onPause();
    }
    @Override public void onSharedPreferenceChanged(SharedPreferences p, String key) {
        preview.post(this::show);
    }
}
