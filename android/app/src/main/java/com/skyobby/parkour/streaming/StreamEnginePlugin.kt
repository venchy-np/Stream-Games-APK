package com.skyobby.parkour.streaming

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaCodecList
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope
import com.skyobby.parkour.MainActivity

@CapacitorPlugin(
    name = "StreamEngine",
    permissions = [
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class StreamEnginePlugin : Plugin(), StreamingForegroundService.ServiceListener {

    override fun load() {
        super.load()
        StreamingForegroundService.listener = this
    }

    override fun handleOnDestroy() {
        if (StreamingForegroundService.listener === this) {
            StreamingForegroundService.listener = null
        }
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getCapabilities(call: PluginCall) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val batteryIgnored = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pm.isIgnoringBatteryOptimizations(context.packageName)
        } else {
            true
        }
        val notifGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }

        val codecList = MediaCodecList(MediaCodecList.REGULAR_CODECS)
        val videoEncoders = JSArray()
        val audioEncoders = JSArray()
        for (info in codecList.codecInfos) {
            if (!info.isEncoder) continue
            for (type in info.supportedTypes) {
                if (type.equals(MediaFormat.MIMETYPE_VIDEO_AVC, ignoreCase = true)) {
                    videoEncoders.put(info.name)
                }
                if (type.equals(MediaFormat.MIMETYPE_AUDIO_AAC, ignoreCase = true)) {
                    audioEncoders.put(info.name)
                }
            }
        }

        val result = JSObject().apply {
            put("platform", "android")
            put("isNative", true)
            put("androidSdk", Build.VERSION.SDK_INT)
            put("supportsVirtualDisplay", true)
            put("supportsHardwareEncoder", videoEncoders.length() > 0)
            put("supportsSilentAudioBridge", true)
            put("supportsBackgroundService", true)
            put("batteryOptimizationIgnored", batteryIgnored)
            put("notificationPermissionGranted", notifGranted)
            put("videoEncoders", videoEncoders)
            put("audioEncoders", audioEncoders)
        }
        call.resolve(result)
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        call.resolve(metricsToJson(StreamingForegroundService.currentMetrics))
    }

    @PluginMethod
    fun startStream(call: PluginCall) {
        val rtmpUrl = call.getString("rtmpUrl") ?: ""
        if (rtmpUrl.isBlank()) {
            call.resolve(JSObject().apply {
                put("started", false)
                put("error", "Missing YouTube RTMP stream address.")
            })
            return
        }

        val intent = Intent(context, StreamingForegroundService::class.java).apply {
            action = StreamingForegroundService.ACTION_START
            putExtra(StreamingForegroundService.EXTRA_GAME_ID, call.getString("gameId") ?: "sky-obby-parkour")
            putExtra(StreamingForegroundService.EXTRA_GAME_URL, call.getString("gameUrl") ?: "https://localhost/?mode=output")
            putExtra(StreamingForegroundService.EXTRA_RTMP_URL, rtmpUrl)
            putExtra(StreamingForegroundService.EXTRA_TITLE, call.getString("title") ?: "Stream Live Games")
            putExtra(StreamingForegroundService.EXTRA_WIDTH, call.getInt("width") ?: 1080)
            putExtra(StreamingForegroundService.EXTRA_HEIGHT, call.getInt("height") ?: 1920)
            putExtra(StreamingForegroundService.EXTRA_FPS, call.getInt("fps") ?: 30)
            putExtra(StreamingForegroundService.EXTRA_BITRATE_KBPS, call.getInt("bitrateKbps") ?: 4500)
            putExtra(StreamingForegroundService.EXTRA_AUDIO_SAMPLE_RATE, call.getInt("audioSampleRate") ?: 48000)
            putExtra(StreamingForegroundService.EXTRA_AUDIO_BITRATE_KBPS, call.getInt("audioBitrateKbps") ?: 128)
            putExtra(StreamingForegroundService.EXTRA_MUTE_LOCAL, call.getBoolean("muteLocalSpeakers") ?: true)
            putExtra(StreamingForegroundService.EXTRA_KEEP_HIDDEN, call.getBoolean("keepGameHidden") ?: true)
            putExtra(StreamingForegroundService.EXTRA_AUTO_RECONNECT, call.getBoolean("autoReconnect") ?: true)
            putExtra(StreamingForegroundService.EXTRA_AUTO_RECOVER_GAME, call.getBoolean("autoRecoverGame") ?: true)
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
            call.resolve(JSObject().apply { put("started", true) })
        } catch (e: Exception) {
            call.resolve(JSObject().apply {
                put("started", false)
                put("error", e.message ?: "Failed to start foreground streaming service.")
            })
        }
    }

    @PluginMethod
    fun authorizeYouTube(call: PluginCall) {
        val act = activity as? MainActivity
        if (act == null) {
            call.resolve(JSObject().apply {
                put("ok", false)
                put("errorCode", "unavailable")
                put("error", "Android activity is not available for Google authorization.")
            })
            return
        }

        // Request only the YouTube scope needed for broadcasts, live chat, and channel info
        val scopes = listOf(
            Scope("https://www.googleapis.com/auth/youtube")
        )
        val request = AuthorizationRequest.builder()
            .setRequestedScopes(scopes)
            .build()

        val client = Identity.getAuthorizationClient(act)
        client.authorize(request)
            .addOnSuccessListener { result ->
                if (result.hasResolution()) {
                    val pendingIntent = result.pendingIntent
                    if (pendingIntent == null) {
                        call.resolve(JSObject().apply {
                            put("ok", false)
                            put("errorCode", "no_resolution")
                            put("error", "Google authorization did not provide a sign-in dialog.")
                        })
                        return@addOnSuccessListener
                    }
                    act.launchGoogleAuthorization(pendingIntent.intentSender) { resultCode, data ->
                        // Always inspect data when non-null because Google Play Services may return
                        // RESULT_CANCELED together with an Intent carrying the real ApiException code.
                        if (data != null) {
                            try {
                                val resolved = client.getAuthorizationResultFromIntent(data)
                                val token = resolved.accessToken
                                if (!token.isNullOrBlank()) {
                                    call.resolve(JSObject().apply {
                                        put("ok", true)
                                        put("accessToken", token)
                                    })
                                    return@launchGoogleAuthorization
                                }
                                if (resultCode == Activity.RESULT_OK) {
                                    call.resolve(JSObject().apply {
                                        put("ok", false)
                                        put("errorCode", "missing_token")
                                        put("error", "Signed in, but YouTube permission token was not returned.")
                                    })
                                    return@launchGoogleAuthorization
                                }
                            } catch (e: Exception) {
                                call.resolve(formatNativeAuthError(e))
                                return@launchGoogleAuthorization
                            }
                        }

                        if (resultCode != Activity.RESULT_OK) {
                            call.resolve(JSObject().apply {
                                put("ok", false)
                                put("errorCode", "popup_closed")
                                put(
                                    "error",
                                    "Google sign-in closed before returning a token (resultCode=$resultCode). Check that the Android OAuth client SHA-1 in Google Cloud matches this APK and that your Gmail is listed under Test users."
                                )
                            })
                        } else {
                            call.resolve(JSObject().apply {
                                put("ok", false)
                                put("errorCode", "missing_token")
                                put("error", "Google sign-in returned no authorization data.")
                            })
                        }
                    }
                } else {
                    val token = result.accessToken
                    if (token.isNullOrBlank()) {
                        call.resolve(JSObject().apply {
                            put("ok", false)
                            put("errorCode", "missing_token")
                            put("error", "Signed in, but YouTube permission token was not returned.")
                        })
                    } else {
                        call.resolve(JSObject().apply {
                            put("ok", true)
                            put("accessToken", token)
                        })
                    }
                }
            }
            .addOnFailureListener { e ->
                call.resolve(formatNativeAuthError(e))
            }
    }

    private fun formatNativeAuthError(e: Exception): JSObject {
        val statusCode = (e as? ApiException)?.statusCode
        val raw = e.message ?: "Google authorization failed."
        val (code, message) = when (statusCode) {
            CommonStatusCodes.DEVELOPER_ERROR -> "developer_error" to
                "Google rejected this APK configuration (DEVELOPER_ERROR / code 10). Confirm package com.venchy.ytlivestudio and the exact SHA-1 from the GitHub Actions summary are saved in Google Cloud / Firebase Console, and that YouTube Data API v3 is enabled."
            CommonStatusCodes.NETWORK_ERROR -> "network_error" to
                "Network error while contacting Google Play Services (code 7). Check your internet connection."
            CommonStatusCodes.SIGN_IN_REQUIRED -> "sign_in_required" to
                "No signed-in Google account available on this device (code 4)."
            CommonStatusCodes.CANCELED -> "popup_closed" to
                "Google sign-in was canceled (code 16)."
            12500 -> "oauth_consent_error" to
                "Google OAuth consent failed (code 12500). Ensure the OAuth consent screen has an app name, support email, YouTube Data API v3 enabled, and your Gmail added under Test users."
            12501 -> "popup_closed" to
                "Google sign-in was canceled (code 12501)."
            else -> if (raw.contains("access_denied", ignoreCase = true)) {
                "access_denied" to
                    "Google blocked this account (403: access_denied). Add your Gmail under Google Cloud Console → Google Auth Platform → Audience → Test users."
            } else {
                val suffix = if (statusCode != null) " (code $statusCode)" else ""
                "android_auth_${statusCode ?: "error"}" to "$raw$suffix"
            }
        }
        return JSObject().apply {
            put("ok", false)
            put("errorCode", code)
            put("error", message)
        }
    }

    @PluginMethod
    fun stopStream(call: PluginCall) {
        val intent = Intent(context, StreamingForegroundService::class.java).apply {
            action = StreamingForegroundService.ACTION_STOP
        }
        try {
            context.startService(intent)
        } catch (_: Exception) {
            // Service may already be stopped
        }
        call.resolve(JSObject().apply { put("stopped", true) })
    }

    @PluginMethod
    fun updateStreamConfig(call: PluginCall) {
        val bitrate = call.getInt("bitrateKbps")
        if (bitrate != null) {
            val intent = Intent(context, StreamingForegroundService::class.java).apply {
                action = StreamingForegroundService.ACTION_UPDATE_BITRATE
                putExtra(StreamingForegroundService.EXTRA_BITRATE_KBPS, bitrate)
            }
            try {
                context.startService(intent)
                call.resolve(JSObject().apply { put("updated", true) })
            } catch (_: Exception) {
                call.resolve(JSObject().apply { put("updated", false) })
            }
        } else {
            call.resolve(JSObject().apply { put("updated", false) })
        }
    }

    @PluginMethod
    fun sendChatCommand(call: PluginCall) {
        val kind = call.getString("command")?.trim() ?: ""
        if (kind.isEmpty()) {
            call.resolve(JSObject().apply { put("sent", false) })
            return
        }
        val username = (call.getString("username") ?: "Viewer").take(60)
        val avatarUrl = call.getString("avatarUrl")
        val intent = Intent(context, StreamingForegroundService::class.java).apply {
            action = StreamingForegroundService.ACTION_SEND_COMMAND
            putExtra(StreamingForegroundService.EXTRA_COMMAND_KIND, kind)
            putExtra(StreamingForegroundService.EXTRA_COMMAND_USER, username)
            if (!avatarUrl.isNullOrBlank()) {
                putExtra(StreamingForegroundService.EXTRA_COMMAND_AVATAR, avatarUrl)
            }
        }
        try {
            context.startService(intent)
            call.resolve(JSObject().apply { put("sent", true) })
        } catch (_: Exception) {
            call.resolve(JSObject().apply { put("sent", false) })
        }
    }

    @SuppressLint("BatteryLife")
    @PluginMethod
    fun requestBatteryOptimizationExemption(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            call.resolve(JSObject().apply {
                put("requested", false)
                put("alreadyIgnored", true)
            })
            return
        }
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (pm.isIgnoringBatteryOptimizations(context.packageName)) {
            call.resolve(JSObject().apply {
                put("requested", false)
                put("alreadyIgnored", true)
            })
            return
        }
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            call.resolve(JSObject().apply {
                put("requested", true)
                put("alreadyIgnored", false)
            })
        } catch (_: Exception) {
            call.resolve(JSObject().apply {
                put("requested", false)
                put("alreadyIgnored", false)
            })
        }
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            call.resolve(JSObject().apply { put("granted", true) })
            return
        }
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            call.resolve(JSObject().apply { put("granted", true) })
        } else {
            requestPermissionForAlias("notifications", call, "notificationsCallback")
        }
    }

    @PermissionCallback
    private fun notificationsCallback(call: PluginCall) {
        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        call.resolve(JSObject().apply { put("granted", granted) })
    }

    override fun onMetrics(metrics: StreamMetricsSnapshot) {
        notifyListeners("statusChange", metricsToJson(metrics))
    }

    override fun onRecoveryEvent(event: RecoveryEventPayload) {
        val obj = JSObject().apply {
            put("timestamp", event.timestamp)
            put("severity", event.severity)
            put("source", event.source)
            put("message", event.message)
        }
        notifyListeners("recoveryEvent", obj)
    }

    override fun onError(message: String, recoverable: Boolean) {
        val obj = JSObject().apply {
            put("message", message)
            put("recoverable", recoverable)
        }
        notifyListeners("streamError", obj)
    }

    private fun metricsToJson(m: StreamMetricsSnapshot): JSObject = JSObject().apply {
        put("status", m.status)
        put("activeGameId", m.activeGameId)
        put("uptimeSeconds", m.uptimeSeconds)
        put("width", m.width)
        put("height", m.height)
        put("fps", m.fps)
        put("bitrateKbps", m.bitrateKbps)
        put("networkState", m.networkState)
        put("droppedFrames", m.droppedFrames)
        put("reconnectCount", m.reconnectCount)
        put("gameCrashRecoveries", m.gameCrashRecoveries)
        put("audioMutedLocally", m.audioMutedLocally)
        put("virtualDisplayActive", m.virtualDisplayActive)
        put("screenOffActive", m.screenOffActive)
        put("lastError", m.lastError)
    }
}
