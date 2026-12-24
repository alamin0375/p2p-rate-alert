package io.github.alamin0375.p2pratealert;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONObject;

/** The rate on the home screen. */
public final class RateWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        draw(context);
    }

    static void draw(Context context) {
        AppWidgetManager.getInstance(context).updateAppWidget(new ComponentName(context, RateWidget.class), view(context));
    }

    static RemoteViews view(Context context) {
        JSONObject shown = Notices.shown(context);
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.widget);
        view.setTextViewText(R.id.name, shown.optString("name", context.getString(R.string.app_name)));
        view.setTextViewText(R.id.rate, shown.optString("rate", "–"));
        view.setTextViewText(R.id.fiat, shown.optString("fiat"));
        view.setTextViewText(R.id.range, shown.optString("range"));
        String note = shown.optString("note");
        view.setTextViewText(R.id.note, note);
        view.setViewVisibility(R.id.note, note.isEmpty() ? View.GONE : View.VISIBLE);
        view.setOnClickPendingIntent(android.R.id.background, Notices.openApp(context, "home"));
        return view;
    }
}
