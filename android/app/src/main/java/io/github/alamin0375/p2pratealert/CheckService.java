package io.github.alamin0375.p2pratealert;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.widget.Toast;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * Keeps the engine alive while the app is closed, and lets it look at the rate every few minutes.
 * Between two looks the phone can sleep; an alarm wakes it for the next one.
 */
public final class CheckService extends Service {
    private static final String CHECK = "check";
    private static final String PRESS = "press";
    private static final int PLAN = 100;
    static boolean running;

    private static SharedPreferences saved(Context context) {
        return context.getSharedPreferences("plan", MODE_PRIVATE);
    }

    /** Looks at the rate every so many seconds from now on. 0 means only while the app is open. */
    static void plan(Context context, int seconds) {
        int before = saved(context).getInt("seconds", 0);
        saved(context).edit().putInt("seconds", seconds).apply();
        if (seconds == 0) {
            context.getSystemService(AlarmManager.class).cancel(alarm(context));
            context.stopService(new Intent(context, CheckService.class));
        } else if (!running) {
            resume(context);
        } else if (seconds != before) {
            next(context);
        }
    }

    /** Goes on after a restart of the phone or an update of the app. */
    static void resume(Context context) {
        if (saved(context).getInt("seconds", 0) > 0) context.startForegroundService(new Intent(context, CheckService.class).setAction(CHECK));
    }

    private static PendingIntent alarm(Context context) {
        return PendingIntent.getForegroundService(context, PLAN, new Intent(context, CheckService.class).setAction(CHECK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void next(Context context) {
        int seconds = saved(context).getInt("seconds", 0);
        if (seconds == 0) return;
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        long at = SystemClock.elapsedRealtime() + seconds * 1000L;
        if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm(context));
        else alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, alarm(context));
    }

    /** A button on a notification. The address only makes each button different for Android. */
    static PendingIntent press(Context context, String id, String place, String key) {
        Intent intent = new Intent(context, CheckService.class).setAction(PRESS).setData(Uri.fromParts("press", id, key)).putExtra("id", id).putExtra("place", place).putExtra("key", key);
        return PendingIntent.getForegroundService(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean missed; // the last look did not get an answer
    private final ConnectivityManager.NetworkCallback back = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onAvailable(Network network) {
            main.postDelayed(() -> {
                if (missed && running) check(); // back online, so do not wait for the next alarm
            }, 3000);
        }
    };

    @Override
    public void onCreate() {
        running = true;
        getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(back);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notices.prepare(this);
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(Notices.RATE, Notices.rate(this), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(Notices.RATE, Notices.rate(this));
        } catch (IllegalStateException e) {
            // Android restarted this by itself at a moment when it does not allow that. An alarm may.
            next(this);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null && PRESS.equals(intent.getAction())) press(intent);
        else check();
        return START_STICKY;
    }

    private void check() {
        next(this); // first, so nothing can break the chain
        run("check", (result) -> missed = !"true".equals(result), "online", online());
    }

    private void press(Intent intent) {
        Notices.remove(this, intent.getStringExtra("place"));
        run("press", this::say, "id", intent.getStringExtra("id"), "key", intent.getStringExtra("key"));
    }

    /** Lets the engine do something, and keeps the phone awake until it is done. */
    private void run(String task, Engine.Done done, Object... args) {
        PowerManager.WakeLock awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "p2p-rate-alert:" + task);
        awake.acquire(60_000);
        JSONObject json = new JSONObject();
        try {
            for (int i = 0; i < args.length; i += 2) json.put((String) args[i], args[i + 1]);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        Engine.of(this).run(task, json, (result) -> {
            done.with(result);
            if (awake.isHeld()) awake.release();
            if (saved(this).getInt("seconds", 0) == 0) stopSelf(); // it was only about a button
        });
    }

    /** What the engine answers to a button, in words. */
    private void say(String result) {
        try {
            Object text = new JSONTokener(result).nextValue();
            if (text instanceof String) Toast.makeText(this, (String) text, Toast.LENGTH_LONG).show();
        } catch (JSONException e) {
            // nothing to say
        }
    }

    private boolean online() {
        ConnectivityManager networks = getSystemService(ConnectivityManager.class);
        Network network = networks.getActiveNetwork();
        NetworkCapabilities can = network == null ? null : networks.getNetworkCapabilities(network);
        return can != null && can.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
    }

    @Override
    public void onDestroy() {
        running = false;
        getSystemService(ConnectivityManager.class).unregisterNetworkCallback(back);
        Store.of(this).flush();
    }

    @Override
    public void onTrimMemory(int level) {
        Store.of(this).flush();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
