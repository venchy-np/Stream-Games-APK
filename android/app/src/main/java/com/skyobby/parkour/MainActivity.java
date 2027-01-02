package com.skyobby.parkour;

import android.app.Activity;
import android.content.Intent;
import android.content.IntentSender;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebSettings;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.skyobby.parkour.streaming.StreamEnginePlugin;

public class MainActivity extends BridgeActivity {
    private static final String OAUTH_REDIRECT_SCHEME =
        "com.googleusercontent.apps.135919745341-eeeukksu4sipjsn8njdd26u05eskqrga";

    public interface AuthorizationResultCallback {
        void onResult(int resultCode, Intent data);
    }

    public interface OAuthRedirectListener {
        void onOAuthRedirect(Uri uri);
    }

    private AuthorizationResultCallback pendingAuthCallback;
    private OAuthRedirectListener oAuthRedirectListener;
    private Uri pendingOAuthRedirectUri;

    private final ActivityResultLauncher<IntentSenderRequest> authorizationLauncher =
        registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                AuthorizationResultCallback cb = pendingAuthCallback;
                pendingAuthCallback = null;
                if (cb != null) {
                    cb.onResult(result.getResultCode(), result.getData());
                }
            }
        );

    public void launchGoogleAuthorization(
        IntentSender intentSender,
        AuthorizationResultCallback callback
    ) {
        pendingAuthCallback = callback;
        try {
            IntentSenderRequest request = new IntentSenderRequest.Builder(intentSender).build();
            authorizationLauncher.launch(request);
        } catch (Exception e) {
            pendingAuthCallback = null;
            if (callback != null) {
                callback.onResult(Activity.RESULT_CANCELED, null);
            }
        }
    }

    public void setOAuthRedirectListener(OAuthRedirectListener listener) {
        this.oAuthRedirectListener = listener;
        if (listener != null && pendingOAuthRedirectUri != null) {
            Uri uri = pendingOAuthRedirectUri;
            pendingOAuthRedirectUri = null;
            listener.onOAuthRedirect(uri);
        }
    }

    private void handleOAuthIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        if (!OAUTH_REDIRECT_SCHEME.equalsIgnoreCase(data.getScheme())) return;

        if (oAuthRedirectListener != null) {
            oAuthRedirectListener.onOAuthRedirect(data);
        } else {
            pendingOAuthRedirectUri = data;
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(StreamEnginePlugin.class);
        super.onCreate(savedInstanceState);
        // Do NOT force FLAG_KEEP_SCREEN_ON so the user can turn off the physical screen
        // while StreamingForegroundService continues hidden rendering and broadcasting.
        applySystemBars();
        handleOAuthIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOAuthIntent(intent);
    }

    @Override
    public void onStart() {
        super.onStart();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebSettings settings = this.bridge.getWebView().getSettings();
            settings.setDomStorageEnabled(true);
            settings.setMediaPlaybackRequiresUserGesture(false);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        applySystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applySystemBars();
        }
    }

    private void applySystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }
}
