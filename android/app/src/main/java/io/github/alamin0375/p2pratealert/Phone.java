package io.github.alamin0375.p2pratealert;

import android.annotation.SuppressLint;
import android.app.NotificationManager;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What the pages can ask the phone to do. They know it as window.phone, see android/web/phone.js.
 * The pages call from a thread of their own, so everything about pages moves to the main thread first.
 */
@SuppressWarnings("unused") // called from the pages
final class Phone {
    private final Context context;
    private final WebView page;
    private final MainActivity screen; // only the visible page has one
    private final Handler main = new Handler(Looper.getMainLooper());

    Phone(Context context, WebView page, MainActivity screen) {
        this.context = context;
        this.page = page;
        this.screen = screen;
    }

    // ------------------------------------------------------------ For both pages

    @JavascriptInterface
    public String load(String key) {
        return Store.of(context).load(key);
    }

    @JavascriptInterface
    public void save(String key, String value) {
        Store.of(context).save(key, value);
        tellOthers(key, value);
    }

    @JavascriptInterface
    public void remove(String key) {
        Store.of(context).remove(key);
        tellOthers(key, null);
    }

    private void tellOthers(String key, String value) {
        if (key.startsWith("rates ")) return; // big, and nobody listens for it
        main.post(() -> {
            if (screen != null) Engine.of(context).changed(key, value);
            else if (MainActivity.visible != null) MainActivity.visible.run(changed(key, value));
        });
    }

    static String changed(String key, String value) {
        return "window.changed?.(" + JSONObject.quote(key) + "," + value + ")";
    }

    private void answer(int id, String json) {
        main.post(() -> page.evaluateJavascript("window.answered(" + id + "," + json + ")", null));
    }

    @JavascriptInterface
    public void request(int id, String url, String method, String headers, String body) {
        Net.send(url, method, headers, body, (status, text) -> {
            try {
                answer(id, new JSONObject().put("status", status).put("text", text).toString());
            } catch (JSONException e) {
                answer(id, "{\"status\":0}");
            }
        });
    }

    @JavascriptInterface
    public void open(String url) {
        main.post(() -> open(screen != null ? screen : context, url));
    }

    static void open(Context context, String url) {
        if (!url.startsWith("https://")) return;
        try {
            context.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            // a phone without any browser
        }
    }

    // ------------------------------------------------------------ For the engine

    @JavascriptInterface
    public void ready() {
        main.post(() -> Engine.of(context).ready());
    }

    @JavascriptInterface
    public void finished(int number, String json) {
        main.post(() -> Engine.of(context).finished(number, json));
    }

    @JavascriptInterface
    public void every(int seconds) {
        main.post(() -> CheckService.plan(context, seconds));
    }

    @JavascriptInterface
    public void channels(String json) {
        Notices.channels(context, json);
    }

    @JavascriptInterface
    public void show(String json) {
        Notices.show(context, json);
    }

    @JavascriptInterface
    public void showRate(String json) {
        Store.of(context).save("shown", json);
        Notices.showRate(context);
        RateWidget.draw(context);
    }

    @JavascriptInterface
    public void openApp(String tab) {
        main.post(() -> context.startActivity(MainActivity.intent(context, tab)));
    }

    // ------------------------------------------------------------ For the screens

    /** Passes a request on to the engine. */
    @JavascriptInterface
    public void send(int id, String json) {
        main.post(() -> {
            try {
                Engine.of(context).run("api", new JSONObject(json), (result) -> answer(id, JSONObject.quote(result)));
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    @JavascriptInterface
    public void look(boolean dark) {
        main.post(() -> screen.look(dark));
    }

    @JavascriptInterface
    public void share(String text) {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
        main.post(() -> screen.startActivity(Intent.createChooser(send, null)));
    }

    @JavascriptInterface
    public String state() {
        boolean notifications = context.getSystemService(NotificationManager.class).areNotificationsEnabled();
        boolean battery = context.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(context.getPackageName());
        return "{\"notifications\":" + notifications + ",\"battery\":" + battery + "}";
    }

    /** Opens the place where the person can allow what is missing. */
    @SuppressLint("BatteryLife") // this app has to work while the phone sleeps, that is what it is for
    @JavascriptInterface
    public void fix(String what) {
        main.post(() -> {
            if (what.equals("battery")) screen.startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + context.getPackageName())));
            else screen.askForNotifications();
        });
    }

    @JavascriptInterface
    public void addWidget() {
        Bundle look = new Bundle();
        look.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, RateWidget.view(context));
        AppWidgetManager.getInstance(context).requestPinAppWidget(new ComponentName(context, RateWidget.class), look, null);
    }
}
