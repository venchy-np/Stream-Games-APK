package com.skyobby.parkour;

import android.app.Activity;
import android.content.Intent;
import android.content.IntentSender;
import android.os.Bundle;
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
    public interface AuthorizationResultCallback {
        void onResult(int resultCode, Intent data);
    }

    private AuthorizationResultCallback pendingAuthCallback;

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

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(StreamEnginePlugin.class);
        super.onCreate(savedInstanceState);
        // Do NOT force FLAG_KEEP_SCREEN_ON so the user can turn off the physical screen
        // while StreamingForegroundService continues hidden rendering and broadcasting.
        applySystemBars();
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

    private void applySystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
    }
}
