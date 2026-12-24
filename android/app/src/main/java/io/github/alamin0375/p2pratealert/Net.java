package io.github.alamin0375.p2pratealert;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/** Sends the requests the pages ask for. Encrypted connections only, and never with cookies. */
final class Net {
    private static final int LIMIT = 4 * 1024 * 1024;
    private static final int PATIENCE = 15_000;
    static final ExecutorService BACKGROUND = Executors.newFixedThreadPool(4);

    interface Answer {
        void with(int status, String text);
    }

    /** Status 0 means that nothing came back. */
    static void send(String address, String method, String headers, String body, Answer answer) {
        BACKGROUND.execute(() -> {
            HttpURLConnection connection = null;
            try {
                URL url = new URL(address);
                if (!"https".equals(url.getProtocol())) throw new IOException("not encrypted");
                connection = (HttpURLConnection) url.openConnection();
                connection.setRequestMethod(method);
                connection.setConnectTimeout(PATIENCE);
                connection.setReadTimeout(PATIENCE);
                connection.setRequestProperty("User-Agent", "p2p-rate-alert"); // without it, Android would tell the phone's model
                JSONObject wanted = new JSONObject(headers);
                for (Iterator<String> names = wanted.keys(); names.hasNext(); ) {
                    String name = names.next();
                    connection.setRequestProperty(name, wanted.getString(name));
                }
                if (body != null) {
                    connection.setDoOutput(true);
                    connection.getOutputStream().write(body.getBytes(StandardCharsets.UTF_8));
                }
                int status = connection.getResponseCode();
                InputStream in = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                answer.with(status, in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8));
            } catch (IOException | JSONException e) {
                answer.with(0, "");
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] part = new byte[16 * 1024];
        for (int n = in.read(part); n >= 0; n = in.read(part)) {
            out.write(part, 0, n);
            if (out.size() > LIMIT) throw new IOException("too big");
        }
        return out.toByteArray();
    }

    private Net() {}
}
