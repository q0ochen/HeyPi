package eu.e_ip.heypi;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * Die HeyPi-Konsole im Vollbild – sonst nichts. Steuerkreuz und OK gehen an die Seite (Pfeiltasten und Enter), Zurück
 * reicht die App als Taste „GoBack“ weiter, statt sich zu beenden; die Haus-Taste verlässt die App.
 */
public final class KonsoleActivity extends Activity {
    private static final long RETRY_MS = 30_000;
    private static final int BACKGROUND = 0xFF0B0D10;
    private static final int FOREGROUND = 0xFFD6DAE2;
    /** Die Seite hört auf keydown am document (packages/web/src/konsole). */
    private static final String BACK_TO_PAGE =
            "document.dispatchEvent(new KeyboardEvent('keydown',{key:'GoBack',code:'GoBack',bubbles:true}))";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable retry = this::loadStart;
    private WebView web;
    private TextView hint;
    private String start = Adresse.START;
    private boolean failed;
    /** Die Seite ist da: Dann gehört Zurück ihr; sonst beendet Zurück die App. */
    private boolean pageShown;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Sonst kommt nach ein paar Minuten der Bildschirmschoner des Chromecast.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        start = Adresse.startAdresse(getIntent().getDataString());

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);
        web = new WebView(this);
        configure(web);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        hint = new TextView(this);
        hint.setTextColor(FOREGROUND);
        hint.setBackgroundColor(BACKGROUND);
        hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        hint.setGravity(Gravity.CENTER);
        hint.setLineSpacing(0, 1.2f);
        int padding = (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 48, getResources().getDisplayMetrics());
        hint.setPadding(padding, padding, padding, padding);
        hint.setVisibility(View.GONE);
        root.addView(hint, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        web.requestFocus();
        loadStart();
    }

    private void configure(WebView view) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // Die Seite rechnet ihre Schriftgröße selbst; eine größere Systemschrift würde die Spalten sprengen.
        settings.setTextZoom(100);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        view.setBackgroundColor(BACKGROUND);
        view.setVerticalScrollBarEnabled(false);
        view.setHorizontalScrollBarEnabled(false);
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);
        view.setFocusable(true);
        view.setFocusableInTouchMode(true);
        // Langes OK gehört der Seite (Kalender aus- und einblenden), nicht dem Menü der WebView.
        view.setLongClickable(false);
        view.setOnLongClickListener(ignored -> true);
        view.setHapticFeedbackEnabled(false);
        view.setWebViewClient(new Client());
    }

    private void loadStart() {
        handler.removeCallbacks(retry);
        failed = false;
        web.loadUrl(start);
    }

    private void fail(String message) {
        failed = true;
        pageShown = false;
        web.setVisibility(View.INVISIBLE);
        hint.setText(message + "\n\n" + getString(R.string.neuer_versuch));
        hint.setVisibility(View.VISIBLE);
        handler.removeCallbacks(retry);
        handler.postDelayed(retry, RETRY_MS);
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // true heißt: nicht laden. Nur die Konsole selbst darf neu laden (nach einem Update auf dem Pi).
            return !Adresse.erlaubt(request.getUrl().toString());
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            failed = false;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) fail(getString(R.string.nicht_erreichbar));
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (!request.isForMainFrame()) return;
            int status = response.getStatusCode();
            fail(status == 404 ? getString(R.string.zu_alt) : getString(R.string.antwortet_nicht, status));
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (failed) return;
            pageShown = true;
            // Den Schlüssel hat sich die Seite gemerkt; ein neuer Versuch braucht den Link nicht mehr.
            start = Adresse.START;
            hint.setVisibility(View.GONE);
            web.setVisibility(View.VISIBLE);
            web.requestFocus();
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Die Seite ist abgestürzt (etwa zu wenig Speicher): neu aufbauen, statt die App zu beenden.
            recreate();
            return true;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK && pageShown) {
            if (event.getAction() == KeyEvent.ACTION_UP && !event.isCanceled()) web.evaluateJavascript(BACK_TO_PAGE, null);
            return true;
        }
        if (!web.hasFocus()) web.requestFocus();
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // Neuer Link per adb (etwa nach einem neuen Monitor-Schlüssel); aus der Google-TV-Oberfläche kommt keiner.
        if (intent.getDataString() != null) {
            start = Adresse.startAdresse(intent.getDataString());
            loadStart();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.resumeTimers();
        web.onResume();
        web.requestFocus();
    }

    @Override
    protected void onPause() {
        // Im Hintergrund (Haus-Taste, Fernseher aus) keine Abfragen; beim Zurückkommen holt die Seite alles neu.
        web.onPause();
        web.pauseTimers();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        web.destroy();
        super.onDestroy();
    }
}
