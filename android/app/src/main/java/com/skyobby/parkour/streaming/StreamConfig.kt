package com.skyobby.parkour.streaming

data class StreamOptions(
    val gameId: String,
    val gameUrl: String,
    val rtmpUrl: String,
    val title: String,
    val width: Int = 1080,
    val height: Int = 1920,
    val fps: Int = 30,
    val bitrateKbps: Int = 4500,
    val audioSampleRate: Int = 48000,
    val audioBitrateKbps: Int = 128,
    val muteLocalSpeakers: Boolean = true,
    val keepGameHidden: Boolean = true,
    val autoReconnect: Boolean = true,
    val autoRecoverGame: Boolean = true,
    val sleepTimerSeconds: Int = 0
)

data class StreamMetricsSnapshot(
    val status: String = "offline",
    val activeGameId: String? = null,
    val uptimeSeconds: Long = 0L,
    val width: Int = 1080,
    val height: Int = 1920,
    val fps: Int = 30,
    val bitrateKbps: Int = 4500,
    val networkState: String = "unknown",
    val droppedFrames: Long = 0L,
    val reconnectCount: Int = 0,
    val gameCrashRecoveries: Int = 0,
    val audioMutedLocally: Boolean = true,
    val virtualDisplayActive: Boolean = false,
    val screenOffActive: Boolean = false,
    val lastError: String? = null
)

data class RecoveryEventPayload(
    val timestamp: String,
    val severity: String,
    val source: String,
    val message: String
)
