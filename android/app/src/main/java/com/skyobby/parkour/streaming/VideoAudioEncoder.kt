package com.skyobby.parkour.streaming

import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.Surface
import java.nio.ByteBuffer
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Hardware-accelerated H.264 (video/avc) Surface encoder + AAC-LC audio encoder
 * sending synchronized, 1.0x realtime-paced FLV frames directly to the RTMP publisher.
 */
class VideoAudioEncoder(
    private val options: StreamOptions,
    private val rtmpClient: RtmpClient,
    private val onError: (String) -> Unit
) {
    private val running = AtomicBoolean(false)
    private val droppedFrames = AtomicLong(0L)
    private val headerLock = Any()

    private var streamStartNs = 0L
    private var videoCodec: MediaCodec? = null
    private var audioCodec: MediaCodec? = null
    private var inputSurface: Surface? = null

    private var videoDrainThread: Thread? = null
    private var audioFeedThread: Thread? = null
    private var audioDrainThread: Thread? = null

    private val pcmQueue = LinkedBlockingQueue<ByteArray>(12)
    @Volatile private var sps: ByteArray? = null
    @Volatile private var pps: ByteArray? = null
    @Volatile private var avcHeaderSent = false
    @Volatile private var aacHeaderSent = false

    fun getInputSurface(): Surface? = inputSurface

    fun getDroppedFrames(): Long = droppedFrames.get()

    private fun currentStreamMs(): Long =
        ((SystemClock.elapsedRealtimeNanos() - streamStartNs) / 1_000_000L).coerceAtLeast(0L)

    private fun configureVideoEncoder(): MediaCodec {
        val attempts = listOf(
            Triple(MediaCodecInfo.CodecProfileLevel.AVCProfileMain, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR, true),
            Triple(MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR, true),
            Triple(MediaCodecInfo.CodecProfileLevel.AVCProfileMain, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_VBR, true),
            Triple(0, 0, false)
        )
        var lastError: Exception? = null
        val repeatUs = (1_000_000L / options.fps.coerceIn(15, 60)).toInt()
        for ((profile, bitrateMode, includeHints) in attempts) {
            var codec: MediaCodec? = null
            try {
                val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, options.width, options.height).apply {
                    setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                    setInteger(MediaFormat.KEY_BIT_RATE, options.bitrateKbps * 1000)
                    setInteger(MediaFormat.KEY_FRAME_RATE, options.fps)
                    setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
                    setInteger(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, repeatUs)
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0)
                    }
                    if (includeHints) {
                        setInteger(MediaFormat.KEY_PROFILE, profile)
                        setInteger(MediaFormat.KEY_BITRATE_MODE, bitrateMode)
                    }
                }
                codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
                codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
                return codec
            } catch (e: Exception) {
                lastError = e
                try { codec?.release() } catch (_: Exception) {}
            }
        }
        throw lastError ?: IllegalStateException("No supported H.264 hardware encoder found.")
    }

    fun prepareAndStart() {
        stop()
        synchronized(headerLock) {
            avcHeaderSent = false
            aacHeaderSent = false
            sps = null
            pps = null
        }
        droppedFrames.set(0L)

        // 1. Video H.264 Surface encoder (9:16 portrait, 2s keyframe interval for YouTube)
        val vCodec = configureVideoEncoder()
        inputSurface = vCodec.createInputSurface()
        vCodec.start()
        videoCodec = vCodec

        // 2. Audio AAC-LC encoder fed by silent native PCM frames from the hidden game WebView
        val aFormat = MediaFormat.createAudioFormat(
            MediaFormat.MIMETYPE_AUDIO_AAC,
            options.audioSampleRate,
            2
        ).apply {
            setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
            setInteger(MediaFormat.KEY_BIT_RATE, options.audioBitrateKbps * 1000)
            setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 32_768)
        }
        val aCodec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        aCodec.configure(aFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        aCodec.start()
        audioCodec = aCodec

        streamStartNs = SystemClock.elapsedRealtimeNanos()
        running.set(true)
        rtmpClient.sendMetadata(
            width = options.width,
            height = options.height,
            fps = options.fps,
            videoBitrateKbps = options.bitrateKbps,
            audioBitrateKbps = options.audioBitrateKbps,
            audioSampleRate = options.audioSampleRate
        )

        videoDrainThread = Thread(::drainVideoLoop, "StreamVideoDrain").apply { start() }
        audioFeedThread = Thread(::feedAudioLoop, "StreamAudioFeed").apply { start() }
        audioDrainThread = Thread(::drainAudioLoop, "StreamAudioDrain").apply { start() }
    }

    fun updateBitrateKbps(bitrateKbps: Int) {
        val codec = videoCodec ?: return
        try {
            val bundle = Bundle().apply {
                putInt(MediaCodec.PARAMETER_KEY_VIDEO_BITRATE, bitrateKbps * 1000)
            }
            codec.setParameters(bundle)
        } catch (_: Exception) {
            // Device encoder rejected live bitrate adjustment
        }
    }

    fun enqueuePcmFrame(pcmBytes: ByteArray, sourceSampleRate: Int = options.audioSampleRate) {
        if (!running.get() || pcmBytes.size < 4) return
        val normalized = if (sourceSampleRate == options.audioSampleRate) {
            pcmBytes
        } else {
            resampleStereoPcm16(pcmBytes, sourceSampleRate, options.audioSampleRate)
        }
        if (!pcmQueue.offer(normalized)) {
            pcmQueue.poll()
            pcmQueue.offer(normalized)
        }
    }

    private fun resampleStereoPcm16(input: ByteArray, srcRate: Int, dstRate: Int): ByteArray {
        val inFrames = input.size / 4
        if (inFrames <= 1 || srcRate <= 0 || dstRate <= 0) return input
        val outFrames = ((inFrames.toLong() * dstRate) / srcRate).toInt().coerceAtLeast(1)
        val out = ByteArray(outFrames * 4)
        val ratio = srcRate.toDouble() / dstRate.toDouble()
        for (i in 0 until outFrames) {
            val pos = i * ratio
            val idx0 = pos.toInt().coerceIn(0, inFrames - 1)
            val idx1 = (idx0 + 1).coerceIn(0, inFrames - 1)
            val frac = pos - idx0

            val o0 = idx0 * 4
            val o1 = idx1 * 4
            val l0 = ((input[o0].toInt() and 0xFF) or (input[o0 + 1].toInt() shl 8)).toShort()
            val r0 = ((input[o0 + 2].toInt() and 0xFF) or (input[o0 + 3].toInt() shl 8)).toShort()
            val l1 = ((input[o1].toInt() and 0xFF) or (input[o1 + 1].toInt() shl 8)).toShort()
            val r1 = ((input[o1 + 2].toInt() and 0xFF) or (input[o1 + 3].toInt() shl 8)).toShort()

            val l = (l0 + (l1 - l0) * frac).toInt().coerceIn(-32768, 32767)
            val r = (r0 + (r1 - r0) * frac).toInt().coerceIn(-32768, 32767)
            val oo = i * 4
            out[oo] = (l and 0xFF).toByte()
            out[oo + 1] = ((l shr 8) and 0xFF).toByte()
            out[oo + 2] = (r and 0xFF).toByte()
            out[oo + 3] = ((r shr 8) and 0xFF).toByte()
        }
        return out
    }

    private fun drainVideoLoop() {
        val codec = videoCodec ?: return
        val bufferInfo = MediaCodec.BufferInfo()
        var lastPtsMs = -1L
        while (running.get()) {
            try {
                val idx = codec.dequeueOutputBuffer(bufferInfo, 15_000L)
                when {
                    idx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val format = codec.outputFormat
                        extractCsd(format.getByteBuffer("csd-0"), isSps = true)
                        extractCsd(format.getByteBuffer("csd-1"), isSps = false)
                        maybeSendAvcHeader(0L)
                    }
                    idx >= 0 -> {
                        val buf = codec.getOutputBuffer(idx)
                        if (buf != null && bufferInfo.size > 0) {
                            val bytes = ByteArray(bufferInfo.size)
                            buf.position(bufferInfo.offset)
                            buf.limit(bufferInfo.offset + bufferInfo.size)
                            buf.get(bytes)

                            val isConfig = (bufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
                            val isKeyFrame = (bufferInfo.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0

                            val allNals = parseAnnexBNals(bytes)
                            val videoNals = ArrayList<ByteArray>(allNals.size)
                            for (nal in allNals) {
                                val nalType = nal.firstOrNull()?.toInt()?.and(0x1F) ?: 0
                                when (nalType) {
                                    7 -> sps = nal
                                    8 -> pps = nal
                                    9 -> { /* skip Access Unit Delimiter */ }
                                    else -> if (!isConfig) videoNals.add(nal)
                                }
                            }

                            if (!avcHeaderSent) {
                                maybeSendAvcHeader(0L)
                            }
                            if (!isConfig && videoNals.isNotEmpty() && avcHeaderSent && running.get()) {
                                var wallMs = currentStreamMs()
                                val ptsMs = if (lastPtsMs < 0L) wallMs else maxOf(wallMs, lastPtsMs + 1L)
                                if (ptsMs > wallMs) {
                                    val waitMs = (ptsMs - wallMs).coerceAtMost(40L)
                                    try { Thread.sleep(waitMs) } catch (_: InterruptedException) { break }
                                    wallMs = currentStreamMs()
                                }
                                lastPtsMs = ptsMs.coerceAtMost(wallMs.coerceAtLeast(ptsMs))
                                rtmpClient.sendAvcFrame(videoNals, isKeyFrame, ptsMs)
                            }
                        }
                        codec.releaseOutputBuffer(idx, false)
                    }
                }
            } catch (e: Exception) {
                if (running.get()) {
                    droppedFrames.incrementAndGet()
                    onError("Video encoder error: ${e.message ?: "unknown"}")
                }
                break
            }
        }
    }

    private fun feedAudioLoop() {
        val codec = audioCodec ?: return
        val sampleRate = options.audioSampleRate.coerceAtLeast(16000)
        var sampleCounter = 0L
        // 1024 stereo 16-bit samples (~21.3ms at 48kHz) keeps audio cadence tightly synced with wall clock
        val silenceFrame = ByteArray(1024 * 4)
        while (running.get()) {
            try {
                val audioTimeMs = (sampleCounter * 1000L) / sampleRate
                val wallMs = currentStreamMs()
                // Strict 1.0x realtime rate limit: never feed audio faster than wall clock elapses
                if (audioTimeMs > wallMs + 15L) {
                    val sleepMs = (audioTimeMs - wallMs - 10L).coerceIn(1L, 40L)
                    Thread.sleep(sleepMs)
                    continue
                }

                val polled = if (wallMs - audioTimeMs > 45L) {
                    // Behind wall clock (e.g. muted or loading): catch up smoothly one chunk at a time
                    pcmQueue.poll() ?: silenceFrame
                } else {
                    pcmQueue.poll(21L, TimeUnit.MILLISECONDS) ?: silenceFrame
                }

                if (!running.get()) break

                var offset = 0
                while (offset < polled.size && running.get()) {
                    val nowAudioMs = (sampleCounter * 1000L) / sampleRate
                    val nowWallMs = currentStreamMs()
                    if (nowAudioMs > nowWallMs + 20L) {
                        Thread.sleep((nowAudioMs - nowWallMs - 10L).coerceIn(1L, 40L))
                    }
                    val inIdx = codec.dequeueInputBuffer(15_000L)
                    if (inIdx < 0) continue
                    val inBuf = codec.getInputBuffer(inIdx)
                    if (inBuf == null) {
                        codec.queueInputBuffer(inIdx, 0, 0, 0L, 0)
                        break
                    }
                    inBuf.clear()
                    val copyLen = minOf(polled.size - offset, inBuf.remaining())
                    if (copyLen <= 0) {
                        codec.queueInputBuffer(inIdx, 0, 0, 0L, 0)
                        break
                    }
                    inBuf.put(polled, offset, copyLen)
                    val ptsUs = (sampleCounter * 1_000_000L) / sampleRate
                    sampleCounter += copyLen / 4L // stereo 16-bit = 4 bytes/sample
                    codec.queueInputBuffer(inIdx, 0, copyLen, ptsUs, 0)
                    offset += copyLen
                }
            } catch (_: InterruptedException) {
                break
            } catch (_: Exception) {
                if (!running.get()) break
            }
        }
    }

    private fun drainAudioLoop() {
        val codec = audioCodec ?: return
        val bufferInfo = MediaCodec.BufferInfo()
        var lastPtsMs = -1L
        while (running.get()) {
            try {
                val idx = codec.dequeueOutputBuffer(bufferInfo, 15_000L)
                when {
                    idx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val csd0 = codec.outputFormat.getByteBuffer("csd-0")
                        if (csd0 != null) {
                            val asc = ByteArray(csd0.remaining())
                            csd0.get(asc)
                            synchronized(headerLock) {
                                if (!aacHeaderSent) {
                                    rtmpClient.sendAacSequenceHeader(asc, 0L)
                                    aacHeaderSent = true
                                }
                            }
                        }
                    }
                    idx >= 0 -> {
                        val buf = codec.getOutputBuffer(idx)
                        if (buf != null && bufferInfo.size > 0) {
                            val bytes = ByteArray(bufferInfo.size)
                            buf.position(bufferInfo.offset)
                            buf.limit(bufferInfo.offset + bufferInfo.size)
                            buf.get(bytes)

                            if ((bufferInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                                synchronized(headerLock) {
                                    if (!aacHeaderSent) {
                                        rtmpClient.sendAacSequenceHeader(bytes, 0L)
                                        aacHeaderSent = true
                                    }
                                }
                            } else if (aacHeaderSent && running.get()) {
                                val encodedMs = (bufferInfo.presentationTimeUs / 1000L).coerceAtLeast(0L)
                                val ptsMs = if (lastPtsMs < 0L) encodedMs else maxOf(encodedMs, lastPtsMs + 1L)
                                val wallMs = currentStreamMs()
                                if (ptsMs > wallMs + 25L) {
                                    try {
                                        Thread.sleep((ptsMs - wallMs - 10L).coerceIn(1L, 40L))
                                    } catch (_: InterruptedException) {
                                        codec.releaseOutputBuffer(idx, false)
                                        break
                                    }
                                }
                                lastPtsMs = ptsMs
                                rtmpClient.sendAacFrame(bytes, ptsMs)
                            }
                        }
                        codec.releaseOutputBuffer(idx, false)
                    }
                }
            } catch (e: Exception) {
                if (running.get()) {
                    onError("Audio encoder error: ${e.message ?: "unknown"}")
                }
                break
            }
        }
    }

    private fun extractCsd(buffer: ByteBuffer?, isSps: Boolean) {
        if (buffer == null) return
        val copy = ByteArray(buffer.remaining())
        buffer.get(copy)
        val nals = parseAnnexBNals(copy)
        if (nals.isEmpty()) {
            if (isSps) sps = copy else pps = copy
            return
        }
        for (nal in nals) {
            val nalType = nal.firstOrNull()?.toInt()?.and(0x1F) ?: 0
            when (nalType) {
                7 -> sps = nal
                8 -> pps = nal
                else -> if (isSps && sps == null) sps = nal else if (!isSps && pps == null) pps = nal
            }
        }
    }

    private fun maybeSendAvcHeader(ptsMs: Long) {
        synchronized(headerLock) {
            val s = sps ?: return
            val p = pps ?: return
            if (!avcHeaderSent) {
                rtmpClient.sendAvcSequenceHeader(s, p, ptsMs)
                avcHeaderSent = true
            }
        }
    }

    private fun parseAnnexBNals(data: ByteArray): List<ByteArray> {
        val result = ArrayList<ByteArray>()
        var i = 0
        var nalStart = -1
        while (i < data.size - 3) {
            val is4 = data[i].toInt() == 0 && data[i + 1].toInt() == 0 && data[i + 2].toInt() == 0 && data[i + 3].toInt() == 1
            val is3 = data[i].toInt() == 0 && data[i + 1].toInt() == 0 && data[i + 2].toInt() == 1
            if (is4 || is3) {
                if (nalStart >= 0 && i > nalStart) {
                    result.add(data.copyOfRange(nalStart, i))
                }
                i += if (is4) 4 else 3
                nalStart = i
            } else {
                i++
            }
        }
        if (nalStart >= 0 && nalStart < data.size) {
            result.add(data.copyOfRange(nalStart, data.size))
        }
        return result
    }

    fun stop() {
        running.set(false)
        pcmQueue.clear()
        try { videoDrainThread?.interrupt() } catch (_: Exception) {}
        try { audioFeedThread?.interrupt() } catch (_: Exception) {}
        try { audioDrainThread?.interrupt() } catch (_: Exception) {}
        try { videoDrainThread?.join(500) } catch (_: Exception) {}
        try { audioFeedThread?.join(500) } catch (_: Exception) {}
        try { audioDrainThread?.join(500) } catch (_: Exception) {}
        videoDrainThread = null
        audioFeedThread = null
        audioDrainThread = null

        try { videoCodec?.stop() } catch (_: Exception) {}
        try { videoCodec?.release() } catch (_: Exception) {}
        videoCodec = null

        try { audioCodec?.stop() } catch (_: Exception) {}
        try { audioCodec?.release() } catch (_: Exception) {}
        audioCodec = null

        try { inputSurface?.release() } catch (_: Exception) {}
        inputSurface = null
    }
}
