package io.github.alamin0375.p2pratealert;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Keeps texts under a name, one file each, only readable by this app. The history of the rates changes
 * with every check, so it is written at most every ten minutes, to spare the phone's memory.
 */
final class Store {
    private static final long PAUSE = 10 * 60 * 1000;
    private static Store instance;

    private final File folder;
    private final Map<String, String> known = new HashMap<>();
    private final Set<String> unsaved = new HashSet<>();
    private final Handler later = new Handler(Looper.getMainLooper());

    static synchronized Store of(Context context) {
        if (instance == null) instance = new Store(new File(context.getApplicationContext().getFilesDir(), "store"));
        return instance;
    }

    private Store(File folder) {
        this.folder = folder;
        folder.mkdirs();
    }

    synchronized String load(String key) {
        if (!known.containsKey(key)) known.put(key, read(file(key)));
        return known.get(key);
    }

    synchronized void save(String key, String value) {
        known.put(key, value);
        if (!key.startsWith("rates ")) {
            write(file(key), value);
        } else if (unsaved.add(key) && unsaved.size() == 1) {
            later.postDelayed(this::flush, PAUSE);
        }
    }

    synchronized void remove(String key) {
        known.put(key, null);
        unsaved.remove(key);
        file(key).delete();
    }

    /** Writes what is still waiting. */
    synchronized void flush() {
        for (String key : unsaved) write(file(key), known.get(key));
        unsaved.clear();
    }

    private File file(String key) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8));
            StringBuilder name = new StringBuilder();
            for (int i = 0; i < 12; i++) name.append(String.format("%02x", hash[i]));
            return new File(folder, name + ".json");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String read(File file) {
        try (FileInputStream in = new FileInputStream(file)) {
            return new String(Net.readAll(in), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return null; // nothing saved yet
        }
    }

    /** A new file takes the place of the old one only when it is complete. */
    private static void write(File file, String value) {
        File fresh = new File(file.getPath() + ".new");
        try (FileOutputStream out = new FileOutputStream(fresh)) {
            out.write(value.getBytes(StandardCharsets.UTF_8));
            out.getFD().sync();
        } catch (IOException e) {
            fresh.delete();
            return;
        }
        fresh.renameTo(file);
    }
}
