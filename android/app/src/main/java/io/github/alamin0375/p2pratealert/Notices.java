package io.github.alamin0375.p2pratealert;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Everything in the notification bar: alerts, quiet notes, and the rate itself. */
final class Notices {
    static final int RATE = 1;
    private static final int ALERT = 2;
    private static final int GREEN = 0xff02403d;

    private static final String CHANNEL_RATE = "rate";
    private static final String CHANNEL_QUIET = "quiet";
    private static final String CHANNEL_CALL = "call";
    private static final String LOUD = "loud_"; // plus the name of the sound, because Android ties a sound to its channel

    /** `json` has the names in the person's language, and the sound they chose: { rate, quiet, loud, call, sound }. */
    static void channels(Context context, String json) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        try {
            JSONObject names = new JSONObject(json);
            String loud = LOUD + names.getString("sound");
            for (NotificationChannel old : manager.getNotificationChannels()) {
                if (old.getId().startsWith(LOUD) && !old.getId().equals(loud)) manager.deleteNotificationChannel(old.getId());
            }
            create(context, CHANNEL_RATE, names.getString("rate"), NotificationManager.IMPORTANCE_LOW, null, 0);
            create(context, CHANNEL_QUIET, names.getString("quiet"), NotificationManager.IMPORTANCE_LOW, null, 0);
            create(context, loud, names.getString("loud"), NotificationManager.IMPORTANCE_HIGH, names.getString("sound"), AudioAttributes.USAGE_NOTIFICATION);
            create(context, CHANNEL_CALL, names.getString("call"), NotificationManager.IMPORTANCE_HIGH, "alarm", AudioAttributes.USAGE_ALARM);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The sounds of app/sounds.js, see scripts/sounds.mjs. 0 stands for no sound. */
    private static int file(String sound) {
        if (sound == null) return 0;
        switch (sound) {
            case "bell": return R.raw.bell;
            case "coin": return R.raw.coin;
            case "rise": return R.raw.rise;
            case "knock": return R.raw.knock;
            case "alarm": return R.raw.alarm;
            default: return 0;
        }
    }

    private static void create(Context context, String id, String name, int importance, String sound, int usage) {
        NotificationChannel channel = new NotificationChannel(id, name, importance);
        int file = file(sound);
        if (file == 0) channel.setSound(null, null);
        else channel.setSound(Uri.parse("android.resource://" + context.getPackageName() + "/" + file), new AudioAttributes.Builder().setUsage(usage).build());
        channel.enableVibration(sound != null);
        channel.setShowBadge(!id.equals(CHANNEL_RATE));
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    /**
     * What kind of notification it is. Android 16 mutes everything for two minutes after the phone was
     * started or left airplane mode, except for a few kinds like reminders and alarms.
     */
    private static String category(String channel) {
        if (channel.equals(CHANNEL_CALL)) return Notification.CATEGORY_ALARM;
        return channel.equals(CHANNEL_QUIET) ? Notification.CATEGORY_STATUS : Notification.CATEGORY_REMINDER;
    }

    /** Shows one alert or note, see notify() in android/web/engine.js. */
    static void show(Context context, String json) {
        try {
            JSONObject notice = new JSONObject(json);
            String place = notice.getString("place");
            String channel = notice.getString("channel");
            Notification.Builder builder = new Notification.Builder(context, channel)
                .setSmallIcon(R.drawable.notice)
                .setCategory(category(channel))
                .setColor(GREEN)
                .setContentTitle(notice.getString("title"))
                .setContentText(notice.getString("text"))
                .setStyle(new Notification.BigTextStyle().bigText(notice.getString("text")))
                .setAutoCancel(true)
                .setContentIntent(notice.isNull("url") ? openApp(context, place.endsWith("|update") ? "settings" : "updates") : openUrl(context, notice.getString("url")));
            JSONArray buttons = notice.getJSONArray("buttons");
            for (int i = 0; i < buttons.length(); i++) {
                JSONObject button = buttons.getJSONObject(i);
                PendingIntent action = button.isNull("url") ? CheckService.press(context, notice.getString("id"), place, button.getString("key")) : openUrl(context, button.getString("url"));
                builder.addAction(new Notification.Action.Builder(null, button.getString("title"), action).build());
            }
            Notification notification = builder.build();
            if (channel.equals(CHANNEL_CALL)) notification.flags |= Notification.FLAG_INSISTENT; // rings until someone looks
            context.getSystemService(NotificationManager.class).notify(place, ALERT, notification);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    static void remove(Context context, String place) {
        context.getSystemService(NotificationManager.class).cancel(place, ALERT);
    }

    /** The rate that stays in the notification bar while the app watches. */
    static Notification rate(Context context) {
        JSONObject shown = shown(context);
        String rate = (shown.optString("rate", "–") + " " + shown.optString("fiat")).trim();
        String note = shown.optString("note");
        String range = shown.optString("range");
        return new Notification.Builder(context, CHANNEL_RATE)
            .setSmallIcon(R.drawable.notice)
            .setColor(GREEN)
            .setContentTitle(rate + " · " + shown.optString("name", context.getString(R.string.app_name)))
            .setContentText(note.isEmpty() || range.isEmpty() ? note + range : range + " · " + note)
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_STATUS)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setContentIntent(openApp(context, "home"))
            .build();
    }

    static void showRate(Context context) {
        if (CheckService.running) context.getSystemService(NotificationManager.class).notify(RATE, rate(context));
    }

    /** What the engine last wanted to be shown: { name, rate, fiat, range, note }. */
    static JSONObject shown(Context context) {
        try {
            String json = Store.of(context).load("shown");
            return json == null ? new JSONObject() : new JSONObject(json);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** The first channels, before the engine has told their names in the right language. */
    static void prepare(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager.getNotificationChannel(CHANNEL_RATE) == null) create(context, CHANNEL_RATE, context.getString(R.string.app_name), NotificationManager.IMPORTANCE_LOW, null, 0);
    }

    static PendingIntent openApp(Context context, String tab) {
        return PendingIntent.getActivity(context, 0, MainActivity.intent(context, tab), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent openUrl(Context context, String url) {
        return PendingIntent.getActivity(context, 0, new Intent(Intent.ACTION_VIEW, Uri.parse(url)), PendingIntent.FLAG_IMMUTABLE);
    }

    private Notices() {}
}
