package com.skyobby.parkour.streaming

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaCodecList
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Base64
import androidx.browser.customtabs.CustomTabsIntent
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
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Locale
import java.util.concurrent.Executors

@CapacitorPlugin(
    name = "StreamEngine",
    permissions = [
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class StreamEnginePlugin : Plugin(), StreamingForegroundService.ServiceListener, MainActivity.OAuthRedirectListener {

    companion object {
        private const val ANDROID_OAUTH_CLIENT_ID =
            "135919745341-eeeukksu4sipjsn8njdd26u05eskqrga.apps.googleusercontent.com"
        private const val ANDROID_OAUTH_REDIRECT_URI =
            "com.googleusercontent.apps.135919745341-eeeukksu4sipjsn8njdd26u05eskqrga:/oauth2redirect"
        private const val PKCE_PREFS = "stream_oauth_pkce"
        private const val PREF_VERIFIER = "code_verifier"
        private const val PREF_STATE = "oauth_state"
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val oauthExecutor = Executors.newSingleThreadExecutor()
    private var pendingBrowserCall: PluginCall? = null
    private var pendingCancelCheck: Runnable? = null

    override fun load() {
        super.load()
        StreamingForegroundService.listener = this
        (activity as? MainActivity)?.setOAuthRedirectListener(this)
    }

    override fun handleOnResume() {
        super.handleOnResume()
        val call = pendingBrowserCall ?: return
        pendingCancelCheck?.let { mainHandler.removeCallbacks(it) }
        val task = Runnable {
            if (pendingBrowserCall === call) {
                pendingBrowserCall = null
                clearPkcePrefs()
                call.resolve(JSObject().apply {
                    put("ok", false)
                    put("errorCode", "popup_closed")
                    put("error", "Browser sign-in closed before returning to Stream Live Games.")
                })
            }
        }
        pendingCancelCheck = task
        mainHandler.postDelayed(task, 600L)
    }

    override fun handleOnDestroy() {
        pendingCancelCheck?.let { mainHandler.removeCallbacks(it) }
        pendingCancelCheck = null
        pendingBrowserCall = null
        (activity as? MainActivity)?.setOAuthRedirectListener(null)
        if (StreamingForegroundService.listener === this) {
            StreamingForegroundService.listener = null
        }
        oauthExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    @Suppress("DEPRECATION")
    private fun getApkSigningSha1(): String? {
        return try {
            val pm = context.packageManager
            val certBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val info = pm.getPackageInfo(
                    context.packageName,
                    PackageManager.GET_SIGNING_CERTIFICATES
                )
                val signers = info.signingInfo?.apkContentsSigners
                    ?: info.signingInfo?.signingCertificateHistory
                signers?.firstOrNull()?.toByteArray()
            } else {
                val info = pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES)
                info.signatures?.firstOrNull()?.toByteArray()
            } ?: return null

            val digest = MessageDigest.getInstance("SHA-1").digest(certBytes)
            digest.joinToString(":") { b -> String.format(Locale.US, "%02X", b) }
        } catch (_: Exception) {
            null
        }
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
            put("apkSha1", getApkSigningSha1() ?: "")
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
            putExtra(StreamingForegroundService.EXTRA_SLEEP_TIMER_SECONDS, call.getInt("sleepTimerSeconds") ?: 0)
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
                                    "Google sign-in closed before returning a token (resultCode=$resultCode). Try Browser Sign-In below or verify your Test users list."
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

    @PluginMethod
    fun authorizeYouTubeBrowser(call: PluginCall) {
        val act = activity as? MainActivity
        if (act == null) {
            call.resolve(JSObject().apply {
                put("ok", false)
                put("errorCode", "unavailable")
                put("error", "Android activity is not available for browser authorization.")
            })
            return
        }

        act.setOAuthRedirectListener(this)
        pendingCancelCheck?.let { mainHandler.removeCallbacks(it) }
        pendingCancelCheck = null
        pendingBrowserCall = call

        val random = SecureRandom()
        val verifierBytes = ByteArray(32)
        random.nextBytes(verifierBytes)
        val codeVerifier = Base64.encodeToString(
            verifierBytes,
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )

        val stateBytes = ByteArray(16)
        random.nextBytes(stateBytes)
        val state = Base64.encodeToString(
            stateBytes,
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )

        val challengeDigest = MessageDigest.getInstance("SHA-256")
            .digest(codeVerifier.toByteArray(Charsets.US_ASCII))
        val codeChallenge = Base64.encodeToString(
            challengeDigest,
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )

        context.getSharedPreferences(PKCE_PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(PREF_VERIFIER, codeVerifier)
            .putString(PREF_STATE, state)
            .apply()

        val authUri = Uri.parse("https://accounts.google.com/o/oauth2/v2/auth").buildUpon()
            .appendQueryParameter("client_id", ANDROID_OAUTH_CLIENT_ID)
            .appendQueryParameter("redirect_uri", ANDROID_OAUTH_REDIRECT_URI)
            .appendQueryParameter("response_type", "code")
            .appendQueryParameter(
                "scope",
                "https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile"
            )
            .appendQueryParameter("code_challenge", codeChallenge)
            .appendQueryParameter("code_challenge_method", "S256")
            .appendQueryParameter("state", state)
            .appendQueryParameter("prompt", "select_account")
            .build()

        try {
            val customTabs = CustomTabsIntent.Builder().setShowTitle(true).build()
            customTabs.launchUrl(act, authUri)
        } catch (_: ActivityNotFoundException) {
            try {
                act.startActivity(Intent(Intent.ACTION_VIEW, authUri))
            } catch (e: Exception) {
                pendingBrowserCall = null
                clearPkcePrefs()
                call.resolve(JSObject().apply {
                    put("ok", false)
                    put("errorCode", "no_browser")
                    put("error", e.message ?: "No browser app available to open Google Sign-In.")
                })
            }
        }
    }

    override fun onOAuthRedirect(uri: Uri) {
        pendingCancelCheck?.let { mainHandler.removeCallbacks(it) }
        pendingCancelCheck = null
        val call = pendingBrowserCall
        pendingBrowserCall = null

        val prefs = context.getSharedPreferences(PKCE_PREFS, Context.MODE_PRIVATE)
        val expectedState = prefs.getString(PREF_STATE, null)
        val codeVerifier = prefs.getString(PREF_VERIFIER, null)
        clearPkcePrefs()

        if (call == null) return

        val oauthError = uri.getQueryParameter("error")
        if (!oauthError.isNullOrBlank()) {
            val mappedCode = if (oauthError == "access_denied") "access_denied" else "oauth_error"
            call.resolve(JSObject().apply {
                put("ok", false)
                put("errorCode", mappedCode)
                put(
                    "error",
                    if (oauthError == "access_denied") {
                        "Google blocked this account (403: access_denied). Add your Gmail under Google Auth Platform → Audience → Test users."
                    } else {
                        "Google OAuth returned error: $oauthError"
                    }
                )
            })
            return
        }

        val returnedState = uri.getQueryParameter("state")
        if (expectedState.isNullOrBlank() || returnedState != expectedState) {
            call.resolve(JSObject().apply {
                put("ok", false)
                put("errorCode", "state_mismatch")
                put("error", "OAuth security state mismatch. Please try signing in again.")
            })
            return
        }

        val code = uri.getQueryParameter("code")
        if (code.isNullOrBlank() || codeVerifier.isNullOrBlank()) {
            call.resolve(JSObject().apply {
                put("ok", false)
                put("errorCode", "missing_code")
                put("error", "Google sign-in did not return an authorization code.")
            })
            return
        }

        oauthExecutor.execute {
            try {
                val form = listOf(
                    "code" to code,
                    "client_id" to ANDROID_OAUTH_CLIENT_ID,
                    "redirect_uri" to ANDROID_OAUTH_REDIRECT_URI,
                    "code_verifier" to codeVerifier,
                    "grant_type" to "authorization_code"
                ).joinToString("&") { (k, v) ->
                    "${URLEncoder.encode(k, "UTF-8")}=${URLEncoder.encode(v, "UTF-8")}"
                }

                val conn = (URL("https://oauth2.googleapis.com/token").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 15_000
                    readTimeout = 15_000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                }

                conn.outputStream.use { it.write(form.toByteArray(Charsets.UTF_8)) }
                val status = conn.responseCode
                val stream = if (status in 200..299) conn.inputStream else conn.errorStream
                val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: "{}"
                val json = JSONObject(body)

                if (status in 200..299) {
                    val token = json.optString("access_token", "")
                    if (token.isNotBlank()) {
                        call.resolve(JSObject().apply {
                            put("ok", true)
                            put("accessToken", token)
                        })
                    } else {
                        call.resolve(JSObject().apply {
                            put("ok", false)
                            put("errorCode", "missing_token")
                            put("error", "Token endpoint succeeded without returning an access token.")
                        })
                    }
                } else {
                    val errDesc = json.optString("error_description", json.optString("error", "Token exchange failed ($status)"))
                    call.resolve(JSObject().apply {
                        put("ok", false)
                        put("errorCode", "token_exchange_error")
                        put("error", errDesc)
                    })
                }
            } catch (e: Exception) {
                call.resolve(JSObject().apply {
                    put("ok", false)
                    put("errorCode", "network_error")
                    put("error", e.message ?: "Failed to exchange Google OAuth code for token.")
                })
            }
        }
    }

    private fun clearPkcePrefs() {
        context.getSharedPreferences(PKCE_PREFS, Context.MODE_PRIVATE)
            .edit()
            .remove(PREF_VERIFIER)
            .remove(PREF_STATE)
            .apply()
    }

    private fun formatNativeAuthError(e: Exception): JSObject {
        val statusCode = (e as? ApiException)?.statusCode
        val raw = e.message ?: "Google authorization failed."
        val apkSha1 = getApkSigningSha1() ?: "unknown"
        val (code, message) = when (statusCode) {
            CommonStatusCodes.DEVELOPER_ERROR -> "developer_error" to
                "Google Play Services rejected this APK configuration (DEVELOPER_ERROR / code 10, APK SHA-1: $apkSha1). Use Browser Sign-In below or verify Firebase Console → com.venchy.ytlivestudio."
            CommonStatusCodes.NETWORK_ERROR -> "network_error" to
                "Network error while contacting Google Play Services (code 7). Check your internet connection."
            CommonStatusCodes.SIGN_IN_REQUIRED -> "sign_in_required" to
                "No signed-in Google account available on this device (code 4)."
            CommonStatusCodes.CANCELED -> "popup_closed" to
                "Google sign-in was canceled (code 16)."
            12500 -> "oauth_consent_error" to
                "Google OAuth consent failed (code 12500). Ensure Test users and YouTube Data API v3 are configured, or try Browser Sign-In below."
            12501 -> "popup_closed" to
                "Google sign-in was canceled (code 12501)."
            else -> if (raw.contains("UNREGISTERED_ON_API_CONSOLE", ignoreCase = true)) {
                "unregistered_app" to
                    "Google Play Services returned UNREGISTERED_ON_API_CONSOLE (APK SHA-1: $apkSha1, package: ${context.packageName}). Clear Google Play Services cache or tap Sign in via Browser below to bypass Play Services."
            } else if (raw.contains("access_denied", ignoreCase = true)) {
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
            put("apkSha1", apkSha1)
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
        val sleepSec = call.getInt("sleepTimerSeconds")
        var didSend = false

        if (bitrate != null) {
            val intent = Intent(context, StreamingForegroundService::class.java).apply {
                action = StreamingForegroundService.ACTION_UPDATE_BITRATE
                putExtra(StreamingForegroundService.EXTRA_BITRATE_KBPS, bitrate)
            }
            try {
                context.startService(intent)
                didSend = true
            } catch (_: Exception) {
            }
        }

        if (sleepSec != null) {
            val intent = Intent(context, StreamingForegroundService::class.java).apply {
                action = StreamingForegroundService.ACTION_UPDATE_SLEEP_TIMER
                putExtra(StreamingForegroundService.EXTRA_SLEEP_TIMER_SECONDS, sleepSec)
            }
            try {
                context.startService(intent)
                didSend = true
            } catch (_: Exception) {
            }
        }

        call.resolve(JSObject().apply { put("updated", didSend) })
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

    @PluginMethod
    fun sendChatMessage(call: PluginCall) {
        val text = call.getString("text")?.trim() ?: ""
        if (text.isEmpty()) {
            call.resolve(JSObject().apply { put("sent", false) })
            return
        }
        val id = (call.getString("id") ?: "msg_${System.currentTimeMillis()}").take(128)
        val authorId = (call.getString("authorId") ?: "viewer").take(128)
        val authorName = (call.getString("authorName") ?: "Viewer").take(60)
        val timestampMs = call.getDouble("timestampMs")?.toLong() ?: System.currentTimeMillis()
        val intent = Intent(context, StreamingForegroundService::class.java).apply {
            action = StreamingForegroundService.ACTION_SEND_CHAT_MESSAGE
            putExtra(StreamingForegroundService.EXTRA_CHAT_ID, id)
            putExtra(StreamingForegroundService.EXTRA_CHAT_AUTHOR_ID, authorId)
            putExtra(StreamingForegroundService.EXTRA_CHAT_AUTHOR_NAME, authorName)
            putExtra(StreamingForegroundService.EXTRA_CHAT_TEXT, text.take(500))
            putExtra(StreamingForegroundService.EXTRA_CHAT_TIMESTAMP_MS, timestampMs)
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
