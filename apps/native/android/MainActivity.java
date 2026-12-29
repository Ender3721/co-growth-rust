package cn.cogrowth.local;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Only the in-process Rust service may provide WebView content. */
public final class MainActivity extends Activity {
    private static final int PICK = 20;
    private static native String startLocal(String dataRoot);
    private static native boolean allowExternal(String url);
    private static native boolean offerFile(byte[] displayName, int descriptor);
    private final ExecutorService imports = Executors.newSingleThreadExecutor();
    private boolean running;
    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> selection;
    private FileExport download;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets area = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(area.left, area.top, area.right, area.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        start();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (running) receiveDocument();
    }

    private void receiveDocument() {
        Intent intent = getIntent();
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        setIntent(new Intent(Intent.ACTION_MAIN));
        Uri uri = intent.getData();
        if (uri == null || !"content".equals(uri.getScheme())
                || (intent.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) == 0) {
            notifyUser(R.string.import_failed);
            return;
        }
        imports.execute(() -> {
            boolean accepted = false;
            try (Cursor rows = getContentResolver().query(uri,
                    new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (rows != null && rows.moveToFirst()) {
                    String name = rows.getString(0);
                    if (name != null && name.length() <= 255
                            && name.matches("(?i)[^/\\\\\\p{Cntrl}]+\\.cgraphx?")) {
                        try (ParcelFileDescriptor file = getContentResolver().openFileDescriptor(uri, "r")) {
                            if (file != null) accepted = offerFile(name.getBytes(StandardCharsets.UTF_8), file.getFd());
                        }
                    }
                }
            } catch (java.io.IOException | RuntimeException ignored) { }
            final boolean ok = accepted;
            runOnUiThread(() -> {
                if (isDestroyed() || isFinishing()) return;
                if (!ok) notifyUser(R.string.import_failed);
                else if (web != null) web.evaluateJavascript(
                        "window.dispatchEvent(new Event('cg-document-open'))", null);
            });
        });
    }

    private void message(int text, boolean retry) {
        root.removeAllViews();
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        int margin = (int)(32 * getResources().getDisplayMetrics().density);
        box.setPadding(margin, margin, margin, margin);
        TextView status = new TextView(this);
        status.setText(text);
        status.setTextSize(16);
        status.setGravity(Gravity.CENTER);
        status.setPadding(0, 0, 0, margin / 2);
        box.addView(status);
        if (retry) {
            Button button = new Button(this);
            button.setText(R.string.retry);
            button.setOnClickListener(v -> start());
            box.addView(button);
        } else {
            box.addView(new ProgressBar(this));
        }
        root.addView(box);
    }

    private void start() {
        message(R.string.starting, false);
        new Thread(() -> {
            String entry = null;
            try {
                System.loadLibrary("cogrowth_local");
                entry = startLocal(getNoBackupFilesDir().getAbsolutePath());
            } catch (LinkageError | RuntimeException unavailable) {
                // No private URL or directory goes to system logs.
            }
            final String url = entry;
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                if (url == null) { fail(); return; }
                running = true;
                receiveDocument();
                try { open(url); } catch (RuntimeException unavailable) { fail(); }
            });
        }, "CoGrowth-Local").start();
    }

    private void fail() {
        disposeWeb();
        message(R.string.unavailable, true);
    }

    private void open(String entry) {
        Uri launch = Uri.parse(entry);
        if (!"http".equals(launch.getScheme()) || !"127.0.0.1".equals(launch.getHost())
                || launch.getPort() <= 0 || launch.getUserInfo() != null) { fail(); return; }
        final String authority = launch.getEncodedAuthority();
        web = new WebView(this);
        web.setSaveEnabled(false);
        WebSettings settings = web.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " CoGrowthLocal/Android");
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            private boolean local(Uri url) {
                return "http".equals(url.getScheme()) && authority.equals(url.getEncodedAuthority());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                final Uri url = request.getUrl();
                if (!request.isForMainFrame()) return true;
                if (local(url)) return !("/".equals(url.getPath()) || "/index.html".equals(url.getPath()));
                if (request.hasGesture() && allowExternal(url.toString())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE)); }
                    catch (ActivityNotFoundException e) { notifyUser(R.string.no_browser); }
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (local(url) || (!request.isForMainFrame()
                        && ("data".equals(url.getScheme()) || "blob".equals(url.getScheme())))) return null;
                return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (view != web || !local(Uri.parse(url))) return;
                if (download != null) download.dispose();
                download = new FileExport(MainActivity.this, view, authority);
                view.clearHistory();
                view.setVisibility(View.VISIBLE);
                if (root.getChildCount() > 1) root.removeViewAt(0);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError error) {
                if (r.isForMainFrame() && v == web) root.post(() -> { if (v == web) fail(); });
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                if (v == web) fail();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (selection != null) selection.onReceiveValue(null);
                selection = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                                params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(pick, PICK); }
                catch (ActivityNotFoundException e) {
                    selection = null;
                    callback.onReceiveValue(null);
                    notifyUser(R.string.no_files);
                }
                return true;
            }
        });
        web.setVisibility(View.INVISIBLE);
        root.addView(web);
        web.loadUrl(entry);
    }

    private void notifyUser(int text) { Toast.makeText(this, text, Toast.LENGTH_SHORT).show(); }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == FileExport.SAVE && download != null) {
            download.selected(result == RESULT_OK && data != null ? data.getData() : null);
            return;
        }
        if (code != PICK || selection == null) return;
        ValueCallback<Uri[]> reply = selection;
        selection = null;
        ArrayList<Uri> files = new ArrayList<>();
        if (result == RESULT_OK && data != null) {
            ClipData many = data.getClipData();
            if (many == null) addFile(files, data.getData());
            else for (int i = 0; i < many.getItemCount(); i++) addFile(files, many.getItemAt(i).getUri());
        }
        reply.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
    }
    private void addFile(ArrayList<Uri> files, Uri file) {
        if (file != null && "content".equals(file.getScheme())) files.add(file);
    }

    private void back() {
        if (web == null) { moveTaskToBack(true); return; }
        web.evaluateJavascript("window.dispatchEvent(new Event('cg-native-back',{cancelable:true}))",
                leave -> { if ("true".equals(leave)) moveTaskToBack(true); });
    }
    @Override public void onBackPressed() { back(); }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('cg-native-resume'))", null);
    }

    @Override protected void onPause() {
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('cg-native-save'))", null);
        super.onPause();
    }
    private void disposeWeb() {
        if (download != null) { download.dispose(); download = null; }
        if (selection != null) { selection.onReceiveValue(null); selection = null; }
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
    }
    @Override protected void onDestroy() {
        imports.shutdownNow();
        disposeWeb();
        super.onDestroy();
    }
}
