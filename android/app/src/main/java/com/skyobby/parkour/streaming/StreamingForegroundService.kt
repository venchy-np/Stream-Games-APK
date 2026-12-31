package com.skyobby.parkour.streaming

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.skyobby.parkour.MainActivity
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.min
import kotlin.math.pow

/**
 * Foreground service that keeps the hidden VirtualDisplay game renderer,
 * silent audio capture, MediaCodec encoders, and RTMP publisher alive
 * even when the dashboard is closed or the physical screen is turned off.
 */
class StreamingForegroundService : Service() {

    companion object {
        const val ACTION_START = "com.skyobby.parkour.action.START_STREAM"
        const val ACTION_STOP = "com.skyobby.parkour.action.STOP_STREAM"
        const val ACTION_UPDATE_BITRATE = "com.skyobby.parkour.action.UPDATE_BITRATE"
        const val ACTION_UPDATE_SLEEP_TIMER = "com.skyobby.parkour.action.UPDATE_SLEEP_TIMER"
        const val ACTION_SEND_COMMAND = "com.skyobby.parkour.action.SEND_COMMAND"
        const val ACTION_SEND_CHAT_MESSAGE = "com.skyobby.parkour.action.SEND_CHAT_MESSAGE"

        const val EXTRA_COMMAND_KIND = "command_kind"
        const val EXTRA_COMMAND_USER = "command_user"
        const val EXTRA_COMMAND_AVATAR = "command_avatar"
        const val EXTRA_CHAT_ID = "chat_id"
        const val EXTRA_CHAT_AUTHOR_ID = "chat_author_id"
        const val EXTRA_CHAT_AUTHOR_NAME = "chat_author_name"
        const val EXTRA_CHAT_TEXT = "chat_text"
        const val EXTRA_CHAT_TIMESTAMP_MS = "chat_timestamp_ms"
        const val EXTRA_GAME_ID = "game_id"
        const val EXTRA_GAME_URL = "game_url"
        const val EXTRA_RTMP_URL = "rtmp_url"
        const val EXTRA_TITLE = "title"
        const val EXTRA_WIDTH = "width"
        const val EXTRA_HEIGHT = "height"
        const val EXTRA_FPS = "fps"
        const val EXTRA_BITRATE_KBPS = "bitrate_kbps"
        const val EXTRA_AUDIO_SAMPLE_RATE = "audio_sample_rate"
        const val EXTRA_AUDIO_BITRATE_KBPS = "audio_bitrate_kbps"
        const val EXTRA_MUTE_LOCAL = "mute_local"
        const val EXTRA_KEEP_HIDDEN = "keep_hidden"
        const val EXTRA_AUTO_RECONNECT = "auto_reconnect"
        const val EXTRA_AUTO_RECOVER_GAME = "auto_recover_game"
        const val EXTRA_SLEEP_TIMER_SECONDS = "sleep_timer_seconds"

        private const val CHANNEL_ID = "stream_live_games_channel"
        private const val NOTIFICATION_ID = 4107

        @Volatile
        var currentMetrics: StreamMetricsSnapshot = StreamMetricsSnapshot()

        @Volatile
        var listener: ServiceListener? = null

        @Volatile
        private var activeInstance: StreamingForegroundService? = null

        fun stopSynchronously(context: Context, timeoutMs: Long = 2500L) {
            val instance = activeInstance
            if (instance != null) {
                instance.requestStopAndAwait(timeoutMs)
            }
            try {
                context.stopService(Intent(context, StreamingForegroundService::class.java))
            } catch (_: Exception) {}
        }
    }

    interface ServiceListener {
        fun onMetrics(metrics: StreamMetricsSnapshot)
        fun onRecoveryEvent(event: RecoveryEventPayload)
        fun onError(message: String, recoverable: Boolean)
    }

    private val worker = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val isStreaming = AtomicBoolean(false)
    private val isStopping = AtomicBoolean(false)
    private val sessionCounter = AtomicLong(0L)
    private val stopLock = Any()

    private var activeOptions: StreamOptions? = null
    private var startedAtMs: Long = 0L
    private var reconnectCount = 0
    private var gameCrashRecoveries = 0
    private var currentBitrateKbps = 4500

    @Volatile
    private var sleepDeadlineSeconds: Int = 0

    private var rtmpClient = createRtmpClient()
    private var encoder: VideoAudioEncoder? = null
    private var virtualRenderer: VirtualGameRenderer? = null

    private fun createRtmpClient(): RtmpClient = RtmpClient(
        onDisconnect = { reason ->
            if (!isStopping.get() && isStreaming.get()) {
                emitRecovery("warning", "network", "YouTube RTMP dropped: $reason")
                if (activeOptions?.autoReconnect == true) {
                    scheduleReconnect(reason)
                } else {
                    emitMetrics("error", reason)
                }
            }
        }
    )

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var connectivityManager: ConnectivityManager? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var thermalListener: Any? = null
    private var tickerRunnable: Runnable? = null
    private var reconnectRunnable: Runnable? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        activeInstance = this
        createNotificationChannel()
        connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        registerNetworkMonitor()
        registerThermalMonitor()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                val options = StreamOptions(
                    gameId = intent.getStringExtra(EXTRA_GAME_ID) ?: "sky-obby-parkour",
                    gameUrl = intent.getStringExtra(EXTRA_GAME_URL) ?: "https://localhost/?mode=output",
                    rtmpUrl = intent.getStringExtra(EXTRA_RTMP_URL) ?: "",
                    title = intent.getStringExtra(EXTRA_TITLE) ?: "Stream Live Games",
                    width = intent.getIntExtra(EXTRA_WIDTH, 1080),
                    height = intent.getIntExtra(EXTRA_HEIGHT, 1920),
                    fps = intent.getIntExtra(EXTRA_FPS, 30),
                    bitrateKbps = intent.getIntExtra(EXTRA_BITRATE_KBPS, 4500),
                    audioSampleRate = intent.getIntExtra(EXTRA_AUDIO_SAMPLE_RATE, 48000),
                    audioBitrateKbps = intent.getIntExtra(EXTRA_AUDIO_BITRATE_KBPS, 128),
                    muteLocalSpeakers = intent.getBooleanExtra(EXTRA_MUTE_LOCAL, true),
                    keepGameHidden = intent.getBooleanExtra(EXTRA_KEEP_HIDDEN, true),
                    autoReconnect = intent.getBooleanExtra(EXTRA_AUTO_RECONNECT, true),
                    autoRecoverGame = intent.getBooleanExtra(EXTRA_AUTO_RECOVER_GAME, true),
                    sleepTimerSeconds = intent.getIntExtra(EXTRA_SLEEP_TIMER_SECONDS, 0).coerceAtLeast(0)
                )
                sleepDeadlineSeconds = options.sleepTimerSeconds
                startForegroundWithNotification("Starting broadcast...")
                startPipeline(options)
            }
            ACTION_UPDATE_BITRATE -> {
                val nextBitrate = intent.getIntExtra(EXTRA_BITRATE_KBPS, currentBitrateKbps)
                currentBitrateKbps = nextBitrate.coerceIn(1500, 9500)
                encoder?.updateBitrateKbps(currentBitrateKbps)
                emitMetrics("live", null)
            }
            ACTION_UPDATE_SLEEP_TIMER -> {
                sleepDeadlineSeconds = intent.getIntExtra(EXTRA_SLEEP_TIMER_SECONDS, 0).coerceAtLeast(0)
                val opts = activeOptions
                if (opts != null && isStreaming.get()) {
                    val baseStatus = "LIVE • ${opts.width}×${opts.height} @ ${opts.fps} fps"
                    val notifText = if (sleepDeadlineSeconds > 0) {
                        val uptime = if (startedAtMs > 0) ((System.currentTimeMillis() - startedAtMs) / 1000L).coerceAtLeast(0L) else 0L
                        val remMins = (((sleepDeadlineSeconds - uptime).coerceAtLeast(0L)) + 59L) / 60L
                        "$baseStatus • Auto-off in ${remMins}m"
                    } else {
                        baseStatus
                    }
                    updateNotification(notifText)
                }
            }
            ACTION_SEND_COMMAND -> {
                val kind = intent.getStringExtra(EXTRA_COMMAND_KIND) ?: ""
                val username = intent.getStringExtra(EXTRA_COMMAND_USER) ?: "Viewer"
                val avatarUrl = intent.getStringExtra(EXTRA_COMMAND_AVATAR)
                if (kind.isNotBlank()) {
                    virtualRenderer?.dispatchCommand(kind, username, avatarUrl)
                }
            }
            ACTION_SEND_CHAT_MESSAGE -> {
                val id = intent.getStringExtra(EXTRA_CHAT_ID) ?: "msg_${System.currentTimeMillis()}"
                val authorId = intent.getStringExtra(EXTRA_CHAT_AUTHOR_ID) ?: "viewer"
                val authorName = intent.getStringExtra(EXTRA_CHAT_AUTHOR_NAME) ?: "Viewer"
                val text = intent.getStringExtra(EXTRA_CHAT_TEXT) ?: ""
                val timestampMs = intent.getLongExtra(EXTRA_CHAT_TIMESTAMP_MS, System.currentTimeMillis())
                if (text.isNotBlank()) {
                    virtualRenderer?.dispatchChatMessage(id, authorId, authorName, text, timestampMs)
                }
            }
            ACTION_STOP -> {
                stopPipeline()
                stopSelf()
                return START_NOT_STICKY
            }
        }
        return START_NOT_STICKY
    }

    fun requestStopAndAwait(timeoutMs: Long = 2500L) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            stopPipeline()
            stopSelf()
            return
        }
        val latch = CountDownLatch(1)
        mainHandler.post {
            try {
                stopPipeline()
                stopSelf()
            } finally {
                latch.countDown()
            }
        }
        try {
            latch.await(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
    }

    private fun startPipeline(options: StreamOptions) {
        if (options.rtmpUrl.isBlank()) {
            emitRecovery("error", "youtube", "Missing RTMP ingestion URL from YouTube.")
            listener?.onError("Missing RTMP ingestion URL.", false)
            stopSelf()
            return
        }

        val mySession = sessionCounter.incrementAndGet()
        cancelReconnect()
        isStopping.set(false)
        activeOptions = options
        currentBitrateKbps = options.bitrateKbps
        reconnectCount = 0
        gameCrashRecoveries = 0
        startedAtMs = System.currentTimeMillis()
        acquireLocks()
        emitMetrics("initializing", null)

        worker.execute {
            if (isStopping.get() || sessionCounter.get() != mySession) return@execute
            try {
                emitMetrics("connecting", null)
                val client = createRtmpClient()
                rtmpClient = client
                client.connect(options.rtmpUrl)

                if (isStopping.get() || sessionCounter.get() != mySession) {
                    client.close()
                    return@execute
                }

                val enc = VideoAudioEncoder(
                    options = options,
                    rtmpClient = client,
                    onError = { err ->
                        if (isStopping.get() || sessionCounter.get() != mySession) return@VideoAudioEncoder
                        emitRecovery("error", "encoder", err)
                        if (options.autoReconnect && !isStopping.get()) {
                            scheduleReconnect(err)
                        } else {
                            emitMetrics("error", err)
                        }
                    }
                )
                enc.prepareAndStart()
                if (isStopping.get() || sessionCounter.get() != mySession) {
                    enc.stop()
                    client.close()
                    return@execute
                }
                encoder = enc

                val surface = enc.getInputSurface()
                    ?: throw IllegalStateException("MediaCodec failed to allocate input Surface")

                val renderer = VirtualGameRenderer(
                    context = applicationContext,
                    onPcmFrame = { pcm, sampleRate -> enc.enqueuePcmFrame(pcm, sampleRate) },
                    onGameCrash = { reason -> handleGameCrash(reason) }
                )
                renderer.start(options, surface)
                if (isStopping.get() || sessionCounter.get() != mySession) {
                    renderer.stopSync(1500L)
                    enc.stop()
                    client.close()
                    return@execute
                }
                virtualRenderer = renderer

                isStreaming.set(true)
                val liveLabel = "LIVE • ${options.width}×${options.height} @ ${options.fps} fps"
                val notifText = if (sleepDeadlineSeconds > 0) {
                    val remMins = (sleepDeadlineSeconds + 59) / 60
                    "$liveLabel • Auto-off in ${remMins}m"
                } else {
                    liveLabel
                }
                updateNotification(notifText)
                emitRecovery("info", "service", "VirtualDisplay and encoder started (screen-off capable).")
                emitMetrics("live", null)
                startTicker()
            } catch (e: Exception) {
                if (isStopping.get() || sessionCounter.get() != mySession) {
                    return@execute
                }
                val msg = e.message ?: "Failed to initialize stream pipeline"
                emitRecovery("error", "service", msg)
                listener?.onError(msg, options.autoReconnect)
                if (options.autoReconnect && !isStopping.get()) {
                    scheduleReconnect(msg)
                } else {
                    emitMetrics("error", msg)
                    stopPipeline()
                }
            }
        }
    }

    private fun handleGameCrash(reason: String) {
        if (isStopping.get()) return
        gameCrashRecoveries += 1
        emitRecovery("warning", "game", "Game renderer interrupted ($reason). Restarting...")
        updateNotification("Recovering game renderer...")
        virtualRenderer?.reloadGame()
        emitMetrics("live", null)
    }

    private fun scheduleReconnect(reason: String) {
        val options = activeOptions ?: return
        if (isStopping.get()) return

        reconnectCount += 1
        val delayMs = min(30_000L, (1000.0 * 2.0.pow(min(reconnectCount, 5))).toLong())
        emitMetrics("reconnecting", reason)
        emitRecovery(
            "warning",
            "network",
            "Connection interrupted. Reconnecting attempt $reconnectCount in ${delayMs / 1000}s."
        )
        updateNotification("Reconnecting stream (attempt $reconnectCount)...")

        cancelReconnect()
        val expectedSession = sessionCounter.get()
        val task = Runnable {
            if (isStopping.get() || sessionCounter.get() != expectedSession) return@Runnable
            worker.execute {
                if (isStopping.get() || sessionCounter.get() != expectedSession) return@execute
                try {
                    virtualRenderer?.stopSync(1500L)
                    virtualRenderer = null
                    encoder?.stop()
                    rtmpClient.close()
                    if (isStopping.get() || sessionCounter.get() != expectedSession) return@execute
                    val client = createRtmpClient()
                    rtmpClient = client
                    client.connect(options.rtmpUrl)
                    if (isStopping.get() || sessionCounter.get() != expectedSession) {
                        client.close()
                        return@execute
                    }

                    val enc = VideoAudioEncoder(
                        options = options.copy(bitrateKbps = currentBitrateKbps),
                        rtmpClient = client,
                        onError = { err ->
                            if (isStopping.get() || sessionCounter.get() != expectedSession) return@VideoAudioEncoder
                            emitRecovery("error", "encoder", err)
                            if (options.autoReconnect && !isStopping.get()) {
                                scheduleReconnect(err)
                            }
                        }
                    )
                    enc.prepareAndStart()
                    if (isStopping.get() || sessionCounter.get() != expectedSession) {
                        enc.stop()
                        client.close()
                        return@execute
                    }
                    encoder = enc

                    val surface = enc.getInputSurface()
                    if (surface != null) {
                        val renderer = VirtualGameRenderer(
                            context = applicationContext,
                            onPcmFrame = { pcm, sampleRate -> enc.enqueuePcmFrame(pcm, sampleRate) },
                            onGameCrash = { crash -> handleGameCrash(crash) }
                        )
                        renderer.start(options, surface)
                        if (isStopping.get() || sessionCounter.get() != expectedSession) {
                            renderer.stopSync(1500L)
                            enc.stop()
                            client.close()
                            return@execute
                        }
                        virtualRenderer = renderer
                    }

                    isStreaming.set(true)
                    emitRecovery("info", "network", "Reconnected successfully to YouTube RTMP.")
                    updateNotification("LIVE • ${options.width}×${options.height} @ ${options.fps} fps")
                    emitMetrics("live", null)
                } catch (e: Exception) {
                    if (isStopping.get() || sessionCounter.get() != expectedSession) return@execute
                    val errMsg = e.message ?: "Reconnect failed"
                    if (reconnectCount < 8 && !isStopping.get()) {
                        scheduleReconnect(errMsg)
                    } else {
                        emitMetrics("error", errMsg)
                        updateNotification("Stream stopped: $errMsg")
                    }
                }
            }
        }
        reconnectRunnable = task
        mainHandler.postDelayed(task, delayMs)
    }

    private fun cancelReconnect() {
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        reconnectRunnable = null
    }

    private fun stopPipeline() {
        synchronized(stopLock) {
            isStopping.set(true)
            sessionCounter.incrementAndGet()
            isStreaming.set(false)
            cancelReconnect()
            stopTicker()
            emitMetrics("stopping", null)
            // Close RTMP socket first to unblock any pending connect/write calls immediately
            rtmpClient.close()
            virtualRenderer?.stopSync(1500L)
            virtualRenderer = null
            encoder?.stop()
            encoder = null
            releaseLocks()
            emitMetrics("offline", null)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                } else {
                    @Suppress("DEPRECATION")
                    stopForeground(true)
                }
            } catch (_: Exception) {}
        }
    }

    private fun startTicker() {
        stopTicker()
        val task = object : Runnable {
            override fun run() {
                if (!isStopping.get() && isStreaming.get()) {
                    val uptimeSec = if (startedAtMs > 0) {
                        ((System.currentTimeMillis() - startedAtMs) / 1000L).coerceAtLeast(0L)
                    } else {
                        0L
                    }
                    val deadline = sleepDeadlineSeconds
                    if (deadline > 0 && uptimeSec >= deadline) {
                        emitRecovery("info", "service", "Sleep timer reached. Stopping stream automatically to protect device.")
                        stopPipeline()
                        stopSelf()
                        return
                    }
                    emitMetrics("live", null)
                    mainHandler.postDelayed(this, 1000L)
                }
            }
        }
        tickerRunnable = task
        mainHandler.postDelayed(task, 1000L)
    }

    private fun stopTicker() {
        tickerRunnable?.let { mainHandler.removeCallbacks(it) }
        tickerRunnable = null
    }

    private fun emitMetrics(status: String, lastError: String?) {
        val opts = activeOptions
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val screenOff = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
            !pm.isInteractive
        } else {
            false
        }
        val uptime = if (startedAtMs > 0 && status != "offline") {
            ((System.currentTimeMillis() - startedAtMs) / 1000L).coerceAtLeast(0L)
        } else {
            0L
        }
        val snapshot = StreamMetricsSnapshot(
            status = status,
            activeGameId = if (status == "offline") null else opts?.gameId,
            uptimeSeconds = uptime,
            width = opts?.width ?: 1080,
            height = opts?.height ?: 1920,
            fps = opts?.fps ?: 30,
            bitrateKbps = currentBitrateKbps,
            networkState = getCurrentNetworkState(),
            droppedFrames = encoder?.getDroppedFrames() ?: 0L,
            reconnectCount = reconnectCount,
            gameCrashRecoveries = gameCrashRecoveries,
            audioMutedLocally = opts?.muteLocalSpeakers ?: true,
            virtualDisplayActive = virtualRenderer?.isActive() == true,
            screenOffActive = screenOff && isStreaming.get(),
            lastError = lastError
        )
        currentMetrics = snapshot
        mainHandler.post { listener?.onMetrics(snapshot) }
    }

    private fun emitRecovery(severity: String, source: String, message: String) {
        val ts = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
        val payload = RecoveryEventPayload(ts, severity, source, message)
        mainHandler.post { listener?.onRecoveryEvent(payload) }
    }

    private fun getCurrentNetworkState(): String {
        val cm = connectivityManager ?: return "unknown"
        val active = cm.activeNetwork ?: return "offline"
        val caps = cm.getNetworkCapabilities(active) ?: return "offline"
        return if (caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
            if (caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) "connected" else "congested"
        } else {
            "offline"
        }
    }

    private fun registerNetworkMonitor() {
        val cm = connectivityManager ?: return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (isStreaming.get() && !rtmpClient.isConnected() && activeOptions?.autoReconnect == true) {
                    scheduleReconnect("Network restored")
                }
            }

            override fun onLost(network: Network) {
                if (isStreaming.get()) {
                    emitRecovery("warning", "network", "Network connection lost. Waiting to reconnect.")
                    emitMetrics("reconnecting", "Network connection lost")
                }
            }
        }
        try {
            cm.registerNetworkCallback(NetworkRequest.Builder().build(), cb)
            networkCallback = cb
        } catch (_: Exception) {}
    }

    private fun registerThermalMonitor() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            val cb = PowerManager.OnThermalStatusChangedListener { status ->
                if (!isStreaming.get()) return@OnThermalStatusChangedListener
                val target = activeOptions?.bitrateKbps ?: 4500
                if (status >= PowerManager.THERMAL_STATUS_SEVERE && currentBitrateKbps > 2400) {
                    currentBitrateKbps = 2400
                    encoder?.updateBitrateKbps(currentBitrateKbps)
                    emitRecovery("warning", "encoder", "Thermal limit reached. Lowered bitrate to 2400 kbps.")
                    emitMetrics("degraded", null)
                } else if (status <= PowerManager.THERMAL_STATUS_MODERATE && currentBitrateKbps < target) {
                    currentBitrateKbps = target
                    encoder?.updateBitrateKbps(currentBitrateKbps)
                    emitRecovery("info", "encoder", "Thermal headroom recovered. Restored target bitrate.")
                    emitMetrics("live", null)
                }
            }
            try {
                pm.addThermalStatusListener(cb)
                thermalListener = cb
            } catch (_: Exception) {}
        }
    }

    private fun acquireLocks() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (wakeLock?.isHeld != true) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "StreamLiveGames::CpuLock").apply {
                setReferenceCounted(false)
                acquire(6 * 60 * 60 * 1000L) // max 6 hours per continuous session
            }
        }
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        if (wifiLock?.isHeld != true) {
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
                @Suppress("DEPRECATION")
                WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wm.createWifiLock(mode, "StreamLiveGames::WifiLock").apply {
                setReferenceCounted(false)
                acquire()
            }
        }
    }

    private fun releaseLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {}
        wakeLock = null

        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Exception) {}
        wifiLock = null
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Stream Live Games Broadcast",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps background game rendering and YouTube streaming active"
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val openPi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = Intent(this, StreamingForegroundService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPi = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.presence_video_online)
            .setContentTitle("Stream Live Games")
            .setContentText(text)
            .setOngoing(true)
            .setContentIntent(openPi)
            .addAction(android.R.drawable.ic_media_pause, "Stop Stream", stopPi)
            .build()
    }

    private fun startForegroundWithNotification(text: String) {
        val notification = buildNotification(text)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK or
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun updateNotification(text: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIFICATION_ID, buildNotification(text))
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        emitRecovery("warning", "service", "Android background streaming time limit reached. Stopping cleanly.")
        stopPipeline()
        stopSelf()
    }

    override fun onDestroy() {
        stopPipeline()
        if (activeInstance === this) {
            activeInstance = null
        }
        networkCallback?.let {
            try { connectivityManager?.unregisterNetworkCallback(it) } catch (_: Exception) {}
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            thermalListener?.let {
                try {
                    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
                    pm.removeThermalStatusListener(it as PowerManager.OnThermalStatusChangedListener)
                } catch (_: Exception) {}
            }
        }
        worker.shutdownNow()
        super.onDestroy()
    }
}
