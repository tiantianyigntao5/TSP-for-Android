package com.dsh.trainparty;

import android.app.Activity;
import android.content.res.Resources;
import android.content.res.loader.ResourcesLoader;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;


public class MainActivity extends Activity {
    private static final String TAG = "TrainParty";
    private static final String REDIRECT_FAILURE = "failed to redirect ResourcesImpl";
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attrs = window.getAttributes();
            attrs.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attrs);
        }
        WebView.setWebContentsDebuggingEnabled(false);
        webView = createWebViewSafely();
        webView.setBackgroundColor(Color.rgb(91, 80, 232));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setGeolocationEnabled(false);
        settings.setSaveFormData(false);
        webView.setWebViewClient(new WebViewClient());
        webView.loadUrl("file:///android_asset/index.html");
        setContentView(webView);
        // Keep any View / WindowInsets access after setContentView(): on Android 15/16
        // PhoneWindow.getInsetsController() dereferences the DecorView, which does not exist yet
        // before content is installed, causing an immediate NullPointerException.
        hideSystemBars(window);
    }

    /**
     * Android 16 base releases can throw "failed to redirect ResourcesImpl" while loading the
     * WebView provider for the first time in a process. Refresh the two Resources objects and
     * retry once for that specific failure. (AOSP fixed this in later QPR builds.)
     */
    private WebView createWebViewSafely() {
        try {
            return new WebView(this);
        } catch (RuntimeException failure) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !isRedirectFailure(failure)) {
                throw failure;
            }
            Log.w(TAG, "Retrying the first WebView after ResourcesImpl redirect failure", failure);
            refreshResources(getApplicationContext().getResources());
            refreshResources(getResources());
            try {
                return new WebView(this);
            } catch (RuntimeException secondFailure) {
                secondFailure.addSuppressed(failure);
                throw secondFailure;
            }
        }
    }

    private static boolean isRedirectFailure(Throwable throwable) {
        for (Throwable t = throwable; t != null; t = t.getCause()) {
            if (t instanceof Resources.NotFoundException
                    && t.getMessage() != null
                    && t.getMessage().contains(REDIRECT_FAILURE)) {
                return true;
            }
        }
        return false;
    }

    private static void refreshResources(Resources resources) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        try {
            ResourceRefresher.refresh(resources);
        } catch (RuntimeException e) {
            Log.w(TAG, "Could not refresh resources", e);
        }
    }

    /** Isolated so devices below API 30 never have to resolve ResourcesLoader. */
    private static final class ResourceRefresher {
        static void refresh(Resources resources) {
            ResourcesLoader loader = new ResourcesLoader();
            resources.addLoaders(loader);
            resources.removeLoaders(loader);
        }
    }

    private void hideSystemBars(Window window) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (window.peekDecorView() == null) return;
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            View decor = window.getDecorView();
            decor.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars(getWindow());
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.evaluateJavascript("window.__TP_PAUSE__ && window.__TP_PAUSE__();", null);
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            hideSystemBars(getWindow());
            webView.evaluateJavascript("window.__TP_RESUME__ && window.__TP_RESUME__();", null);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(typeof window.__TP_BACK__ === 'function') ? window.__TP_BACK__() : false",
                value -> {
                    boolean handled = value != null && !"false".equals(value) && !"null".equals(value);
                    if (!handled) finish();
                });
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
