package io.github.alamin0375.p2pratealert;

import android.annotation.SuppressLint;
import android.content.Context;
import android.net.Uri;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.Map;

/**
 * Shows the app's own pages, and nothing else. They come out of the app itself, under an address that
 * Google keeps free for this, so nothing is loaded from the internet.
 */
final class Pages {
    private static final String HOST = "appassets.androidplatform.net";
    static final String FOLDER = "https://" + HOST + "/android/web/";

    /** `gone` is called if Android had to stop the page, for example to free memory. */
    @SuppressLint("SetJavaScriptEnabled")
    static WebView create(Context context, Runnable gone) {
        WebView page = new WebView(context);
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        page.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return HOST.equals(request.getUrl().getHost()) ? serve(view.getContext(), request.getUrl()) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (HOST.equals(request.getUrl().getHost())) return false;
                Phone.open(view.getContext(), request.getUrl().toString());
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                gone.run();
                return true;
            }
        });
        return page;
    }

    private static WebResourceResponse serve(Context context, Uri address) {
        String path = address.getPath().substring(1);
        String type = type(path.substring(path.lastIndexOf('.') + 1));
        Map<String, String> headers = Collections.singletonMap("Cache-Control", "no-store"); // or an update could show old pages
        try {
            return new WebResourceResponse(type, "utf-8", 200, "OK", headers, context.getAssets().open(path));
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers, new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String type(String ending) {
        switch (ending) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "png": return "image/png";
            case "woff2": return "font/woff2";
            default: return "text/plain";
        }
    }

    private Pages() {}
}
