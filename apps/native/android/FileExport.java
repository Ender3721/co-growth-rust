package cn.cogrowth.local;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * A single purpose, origin-bound channel for binary downloads. The document
 * provider is chosen by the user, never by a script. Transfer one chunk at a
 * time on a worker thread. No absolute filenames or account tokens are used.
 */
final class FileExport {
    static final int SAVE = 21;
    private final Activity activity;
    private final WebMessagePort port;
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private boolean choosing, busy, disposed;
    private int remaining;
    // Worker only.
    private OutputStream file;

    FileExport(Activity owner, WebView view, String authority) {
        activity = owner;
        WebMessagePort[] pair = view.createWebMessageChannel();
        port = pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort via, WebMessage message) {
                if (!disposed) receive(message.getData());
            }
        });
        view.postWebMessage(new WebMessage("cg-export-v1", new WebMessagePort[]{pair[1]}),
                Uri.parse("http://" + authority));
    }

    private void receive(String text) {
        if (busy || choosing || text == null) return;
        if (text.startsWith("begin:") && remaining == 0 && text.length() <= 512) {
            String[] parts = text.split(":", 3);
            try {
                int size = Integer.parseInt(parts[1]);
                String name = parts[2].trim();
                if (size < 0 || size > 64 * 1024 * 1024 || name.isEmpty() || name.startsWith(".")
                        || name.matches(".*[\\\\/:\\p{Cntrl}].*")) {
                    finish("error");
                    return;
                }
                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("application/octet-stream")
                        .putExtra(Intent.EXTRA_TITLE, name);
                choosing = true;
                remaining = size;
                activity.startActivityForResult(save, SAVE);
            } catch (RuntimeException invalid) { finish("error"); }
            return;
        }
        if (text.startsWith("data:") && text.length() <= 65541 && remaining > 0) {
            busy = true;
            final int left = remaining;
            writer.execute(() -> {
                try {
                    byte[] data = Base64.decode(text.substring(5), Base64.NO_WRAP);
                    if (file == null || data.length == 0 || data.length > left) throw new IOException();
                    file.write(data);
                    advance(left - data.length);
                } catch (IOException | RuntimeException failed) { abort(); }
            });
            return;
        }
        busy = true;
        writer.execute(this::abort);
    }

    void selected(Uri target) {
        if (disposed || !choosing) return;
        choosing = false;
        if (target == null) { finish("cancel"); return; }
        if (!"content".equals(target.getScheme())) { finish("error"); return; }
        busy = true;
        final int size = remaining;
        writer.execute(() -> {
            try {
                file = activity.getContentResolver().openOutputStream(target, "wt");
                if (file == null) throw new IOException();
                advance(size);
            } catch (IOException | RuntimeException failed) { abort(); }
        });
    }

    private void advance(int left) throws IOException {
        if (left == 0) {
            file.close();
            file = null;
        }
        activity.runOnUiThread(() -> {
            remaining = left;
            finish(left == 0 ? "saved" : "more");
        });
    }

    private void abort() {
        release();
        activity.runOnUiThread(() -> finish("error"));
    }

    private void release() {
        try { if (file != null) file.close(); }
        catch (IOException | RuntimeException ignored) { }
        file = null;
    }

    private void finish(String status) {
        busy = choosing = false;
        if (!"more".equals(status)) remaining = 0;
        if (!disposed) port.postMessage(new WebMessage(status));
    }

    void dispose() {
        disposed = true;
        port.close();
        writer.execute(this::release);
        writer.shutdown();
    }
}
