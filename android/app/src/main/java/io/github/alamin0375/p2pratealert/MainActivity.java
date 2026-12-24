package io.github.alamin0375.p2pratealert;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebView;
import android.widget.LinearLayout;
import android.window.OnBackInvokedDispatcher;

/** The app as people see it: one page, android/web/page.html, that fills the screen. */
public final class MainActivity extends Activity {
    private static final String TAB = "tab";
    /** Something the pages need that old versions of Android's web component do not have. */
    private static final String MODERN = "CSS.supports('width', '1cqi') && CSS.supports('height', '1dvh')";

    /** The app, while it is on the screen. */
    @SuppressLint("StaticFieldLeak") // let go in onPause
    static MainActivity visible;

    private LinearLayout root;
    private View top; // behind the clock and the camera
    private View bottom; // behind the navigation bar or the keyboard
    private WebView page;

    static Intent intent(Context context, String tab) {
        return new Intent(context, MainActivity.class).putExtra(TAB, tab).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true); // only in test builds
        top = new View(this);
        bottom = new View(this);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.addView(top, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0));
        root.addView(bottom, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0));
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets space = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(space.left, 0, space.right, 0);
                height(top, space.top);
                height(bottom, space.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        look((getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES);
        Engine.of(this); // gets ready while the page loads
        show(getIntent().getStringExtra(TAB));
    }

    private static void height(View view, int height) {
        view.getLayoutParams().height = height;
        view.requestLayout();
    }

    private void show(String tab) {
        if (page != null) {
            root.removeView(page);
            page.destroy();
        }
        page = Pages.create(this, () -> show(null));
        page.setBackgroundColor(getColor(R.color.panel));
        page.addJavascriptInterface(new Phone(getApplicationContext(), page, this), "phone");
        page.loadUrl(Pages.FOLDER + "page.html#" + (tab == null ? "home" : tab));
        root.addView(page, 1, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        page.evaluateJavascript(MODERN, (yes) -> {
            if ("false".equals(yes)) new AlertDialog.Builder(this).setMessage(R.string.old_webview).setPositiveButton(R.string.update, (dialog, which) -> Phone.open(this, "https://play.google.com/store/apps/details?id=com.google.android.webview")).show();
        });
    }

    void run(String script) {
        page.evaluateJavascript(script, null);
    }

    /** Colours around the page follow its brightness. */
    @SuppressWarnings("deprecation") // the bars only need a colour before Android 15; newer versions show what is behind them
    void look(boolean dark) {
        int panel = getColor(dark ? R.color.panel_dark : R.color.panel_light);
        int menu = getColor(dark ? R.color.menu_dark : R.color.menu_light);
        root.setBackgroundColor(panel);
        top.setBackgroundColor(panel);
        bottom.setBackgroundColor(menu);
        if (page != null) page.setBackgroundColor(panel);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(panel);
            getWindow().setNavigationBarColor(menu);
        }
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false); // or Android puts a grey veil on it
        if (Build.VERSION.SDK_INT >= 30) {
            int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : lightBars, lightBars);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    /** Asks once in a small window. After a no, Android only lets people change it in the settings. */
    void askForNotifications() {
        boolean canAsk = Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            && (!getPreferences(MODE_PRIVATE).getBoolean("asked", false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS));
        if (canAsk) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("asked", true).apply();
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else {
            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        Notices.showRate(this); // it could not be shown before
        run("window.resumed?.()");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String tab = intent.getStringExtra(TAB);
        if (tab != null) run("window.goTo?.('" + tab.replaceAll("\\W", "") + "')");
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = this;
        page.onResume();
        run("window.resumed?.()");
    }

    @Override
    protected void onPause() {
        visible = null;
        page.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        page.destroy();
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation") // only used before Android 13, see onCreate
    public void onBackPressed() {
        goBack();
    }

    /** The page may have something to go back to. If not, the app makes room, and goes on watching. */
    private void goBack() {
        page.evaluateJavascript("window.goBack?.()", (handled) -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }
}
