package io.github.alamin0375.p2pratealert;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The phone was restarted, or the app was updated: go on watching. */
public final class WakeUp extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        CheckService.resume(context);
    }
}
