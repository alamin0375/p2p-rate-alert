package io.github.alamin0375.p2pratealert;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/**
 * The page that does the work, also while the app is closed: android/web/engine.js. It checks the rates
 * and applies the same rules as the browser extension. Only for the main thread.
 */
final class Engine {
    private static final long PATIENCE = 90_000;
    @SuppressLint("StaticFieldLeak") // only holds on to the app as a whole
    private static Engine instance;

    interface Done {
        void with(String json);
    }

    private final Context context;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<Integer, Done> open = new HashMap<>();
    private final List<String> early = new ArrayList<>(); // asked before the page was ready
    private WebView page;
    private boolean ready;
    private int last;

    static Engine of(Context context) {
        if (instance == null) instance = new Engine(context.getApplicationContext());
        return instance;
    }

    private Engine(Context context) {
        this.context = context;
        start();
    }

    private void start() {
        ready = false;
        page = Pages.create(context, this::restart);
        page.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); // nobody sees it, but it matters
        page.addJavascriptInterface(new Phone(context, page, null), "phone");
        page.loadUrl(Pages.FOLDER + "engine.html");
    }

    private void restart() {
        page.destroy();
        early.clear();
        List<Done> lost = new ArrayList<>(open.values());
        open.clear();
        start();
        for (Done done : lost) done.with("null");
    }

    void ready() {
        ready = true;
        for (String call : early) page.evaluateJavascript(call, null);
        early.clear();
    }

    /** `args` is JSON, and so is what `done` gets. */
    void run(String task, JSONObject args, Done done) {
        int number = ++last;
        open.put(number, done);
        String call = "window.task(" + number + "," + JSONObject.quote(task) + "," + args + ")";
        if (ready) page.evaluateJavascript(call, null);
        else early.add(call);
        main.postDelayed(() -> {
            if (open.containsKey(number)) restart(); // it hangs
        }, PATIENCE);
    }

    void finished(int number, String json) {
        Done done = open.remove(number);
        if (done != null) done.with(json);
    }

    /** Something was saved somewhere else in the app. */
    void changed(String key, String value) {
        page.evaluateJavascript(Phone.changed(key, value), null);
    }
}
