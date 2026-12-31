package com.skyobby.parkour.streaming

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URI
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

/**
 * Self-contained RTMP / RTMPS publisher client for YouTube Live ingestion.
 * Supports TLS SNI for RTMPS, C0/C1/C2 handshake, AMF0 connect/createStream/publish,
 * FLV-wrapped H.264 (AVC) and AAC-LC streaming, and a background reader responding to
 * server PingRequest and SetChunkSize messages to prevent idle disconnects.
 */
class RtmpClient(
    private val connectTimeoutMs: Int = 12_000,
    private val readTimeoutMs: Int = 15_000,
    private val onDisconnect: ((String) -> Unit)? = null
) {
    private val connected = AtomicBoolean(false)
    private val closing = AtomicBoolean(false)
    private val writeLock = Any()
    private val transactionId = AtomicInteger(1)

    @Volatile private var socket: Socket? = null
    @Volatile private var input: DataInputStream? = null
    @Volatile private var output: BufferedOutputStream? = null
    private var readerThread: Thread? = null

    private var streamId: Int = 1
    private var chunkSizeOut: Int = 4096
    @Volatile private var chunkSizeIn: Int = 128
    @Volatile private var lastStreamKey: String = ""

    fun isConnected(): Boolean = connected.get()

    @Throws(IOException::class)
    fun connect(fullRtmpUrl: String) {
        close()
        closing.set(false)
        chunkSizeIn = 128
        val parsed = parseRtmpUrl(fullRtmpUrl)

        val plainSocket = Socket()
        plainSocket.tcpNoDelay = true
        plainSocket.soTimeout = readTimeoutMs
        plainSocket.connect(InetSocketAddress(parsed.host, parsed.port), connectTimeoutMs)

        val finalSocket: Socket = if (parsed.useTls) {
            val sslFactory = SSLSocketFactory.getDefault() as SSLSocketFactory
            val sslSocket = sslFactory.createSocket(plainSocket, parsed.host, parsed.port, true) as SSLSocket
            sslSocket.soTimeout = readTimeoutMs
            sslSocket.startHandshake()
            sslSocket
        } else {
            plainSocket
        }

        socket = finalSocket
        input = DataInputStream(BufferedInputStream(finalSocket.getInputStream(), 65_536))
        output = BufferedOutputStream(finalSocket.getOutputStream(), 65_536)

        performHandshake(input!!, output!!)
        sendSetChunkSize(chunkSizeOut)

        val isDefaultPort = (parsed.useTls && parsed.port == 443) || (!parsed.useTls && parsed.port == 1935)
        val portPart = if (isDefaultPort) "" else ":${parsed.port}"
        val tcUrl = "${if (parsed.useTls) "rtmps" else "rtmp"}://${parsed.host}$portPart/${parsed.app}"
        sendConnect(parsed.app, tcUrl)
        waitForNetConnectionSuccess()

        val createTxn = transactionId.incrementAndGet()
        sendCreateStream(createTxn)
        streamId = waitForCreateStreamResult(createTxn)

        lastStreamKey = parsed.streamKey
        sendPublish(parsed.streamKey)
        waitForPublishStart()

        connected.set(true)
        startControlReader()
    }

    private fun startControlReader() {
        readerThread = Thread({
            val buffers = HashMap<Int, ByteArrayOutputStream>()
            val lengths = HashMap<Int, Int>()
            val types = HashMap<Int, Int>()
            val hasExtTs = HashMap<Int, Boolean>()

            while (connected.get() && !closing.get()) {
                val inStream = input ?: break
                try {
                    val msg = readNextMessage(inStream, buffers, lengths, types, hasExtTs)
                    val (typeId, data) = msg
                    when (typeId) {
                        1 -> if (data.size >= 4) {
                            chunkSizeIn = ByteBuffer.wrap(data).int.coerceIn(1, 65_536)
                        }
                        4 -> if (data.size >= 6) {
                            val eventType = ((data[0].toInt() and 0xFF) shl 8) or (data[1].toInt() and 0xFF)
                            if (eventType == 6) {
                                // PingRequest -> reply with PingResponse echoing server payload
                                val echo = data.copyOfRange(2, data.size)
                                sendPingResponse(echo)
                            }
                        }
                    }
                } catch (_: SocketTimeoutException) {
                    // Normal idle timeout while publishing
                } catch (e: Exception) {
                    if (connected.getAndSet(false) && !closing.get()) {
                        onDisconnect?.invoke(e.message ?: "RTMP connection closed by server")
                    }
                    break
                }
            }
        }, "RtmpControlReader").apply {
            isDaemon = true
            start()
        }
    }

    private fun sendPingResponse(echoPayload: ByteArray) {
        if (!connected.get()) return
        val payload = ByteArray(2 + echoPayload.size)
        payload[0] = 0x00
        payload[1] = 0x07 // PingResponse
        System.arraycopy(echoPayload, 0, payload, 2, echoPayload.size)
        safeSendFlvMessage(csid = 2, typeId = 4, streamId = 0, timestampMs = 0L, payload = payload)
    }

    fun sendAvcSequenceHeader(sps: ByteArray, pps: ByteArray, timestampMs: Long) {
        if (!connected.get() || sps.isEmpty() || pps.isEmpty()) return
        val avcc = ByteArrayOutputStream()
        avcc.write(0x17) // keyframe + AVC
        avcc.write(0x00) // AVC sequence header
        avcc.write(0x00); avcc.write(0x00); avcc.write(0x00) // CTS = 0

        // AVCDecoderConfigurationRecord
        avcc.write(0x01) // configurationVersion
        avcc.write(if (sps.size > 1) sps[1].toInt() and 0xFF else 0x64) // AVCProfileIndication
        avcc.write(if (sps.size > 2) sps[2].toInt() and 0xFF else 0x00) // profile_compatibility
        avcc.write(if (sps.size > 3) sps[3].toInt() and 0xFF else 0x28) // AVCLevelIndication
        avcc.write(0xFF) // 4-byte NAL length minus 1
        avcc.write(0xE1) // numOfSequenceParameterSets = 1
        avcc.write((sps.size shr 8) and 0xFF)
        avcc.write(sps.size and 0xFF)
        avcc.write(sps)
        avcc.write(0x01) // numOfPictureParameterSets = 1
        avcc.write((pps.size shr 8) and 0xFF)
        avcc.write(pps.size and 0xFF)
        avcc.write(pps)

        safeSendFlvMessage(csid = 6, typeId = 9, streamId = streamId, timestampMs = timestampMs, payload = avcc.toByteArray())
    }

    fun sendAvcFrame(nalUnits: List<ByteArray>, isKeyFrame: Boolean, timestampMs: Long) {
        if (!connected.get() || nalUnits.isEmpty()) return
        val out = ByteArrayOutputStream()
        out.write(if (isKeyFrame) 0x17 else 0x27)
        out.write(0x01) // AVC NALU
        out.write(0x00); out.write(0x00); out.write(0x00) // CTS = 0

        var wroteAny = false
        for (nal in nalUnits) {
            if (nal.isEmpty()) continue
            val len = nal.size
            out.write((len shr 24) and 0xFF)
            out.write((len shr 16) and 0xFF)
            out.write((len shr 8) and 0xFF)
            out.write(len and 0xFF)
            out.write(nal)
            wroteAny = true
        }
        if (!wroteAny) return
        safeSendFlvMessage(csid = 6, typeId = 9, streamId = streamId, timestampMs = timestampMs, payload = out.toByteArray())
    }

    fun sendAacSequenceHeader(audioSpecificConfig: ByteArray, timestampMs: Long) {
        if (!connected.get() || audioSpecificConfig.isEmpty()) return
        val payload = ByteArray(2 + audioSpecificConfig.size)
        payload[0] = 0xAF.toByte() // AAC, 44kHz+, 16-bit, stereo
        payload[1] = 0x00 // sequence header
        System.arraycopy(audioSpecificConfig, 0, payload, 2, audioSpecificConfig.size)
        safeSendFlvMessage(csid = 4, typeId = 8, streamId = streamId, timestampMs = timestampMs, payload = payload)
    }

    fun sendAacFrame(rawAac: ByteArray, timestampMs: Long) {
        if (!connected.get() || rawAac.isEmpty()) return
        val payload = ByteArray(2 + rawAac.size)
        payload[0] = 0xAF.toByte()
        payload[1] = 0x01 // raw AAC
        System.arraycopy(rawAac, 0, payload, 2, rawAac.size)
        safeSendFlvMessage(csid = 4, typeId = 8, streamId = streamId, timestampMs = timestampMs, payload = payload)
    }

    fun sendMetadata(
        width: Int,
        height: Int,
        fps: Int,
        videoBitrateKbps: Int,
        audioBitrateKbps: Int,
        audioSampleRate: Int
    ) {
        if (!connected.get()) return
        val amf = ByteArrayOutputStream()
        writeAmfString(amf, "@setDataFrame")
        writeAmfString(amf, "onMetaData")
        amf.write(0x08) // ECMA Array
        writeInt32(amf, 10)
        writeAmfPropertyNumber(amf, "width", width.toDouble())
        writeAmfPropertyNumber(amf, "height", height.toDouble())
        writeAmfPropertyNumber(amf, "framerate", fps.toDouble())
        writeAmfPropertyNumber(amf, "videocodecid", 7.0) // AVC
        writeAmfPropertyNumber(amf, "videodatarate", videoBitrateKbps.toDouble())
        writeAmfPropertyNumber(amf, "audiocodecid", 10.0) // AAC
        writeAmfPropertyNumber(amf, "audiodatarate", audioBitrateKbps.toDouble())
        writeAmfPropertyNumber(amf, "audiosamplerate", audioSampleRate.toDouble())
        writeAmfPropertyNumber(amf, "audiosamplesize", 16.0)
        writeAmfPropertyBoolean(amf, "stereo", true)
        amf.write(0x00); amf.write(0x00); amf.write(0x09) // object end

        safeSendFlvMessage(csid = 5, typeId = 18, streamId = streamId, timestampMs = 0L, payload = amf.toByteArray())
    }

    private fun safeSendFlvMessage(csid: Int, typeId: Int, streamId: Int, timestampMs: Long, payload: ByteArray) {
        try {
            sendFlvMessage(csid, typeId, streamId, timestampMs, payload)
        } catch (e: IOException) {
            if (connected.getAndSet(false) && !closing.get()) {
                onDisconnect?.invoke(e.message ?: "RTMP write failed")
            }
        }
    }

    fun close() {
        closing.set(true)
        val wasConnected = connected.getAndSet(false)
        synchronized(writeLock) {
            if (wasConnected && output != null) {
                try {
                    socket?.soTimeout = 600
                    if (lastStreamKey.isNotEmpty()) {
                        sendFcUnpublish(lastStreamKey)
                    }
                    sendDeleteStream(streamId)
                    output?.flush()
                } catch (_: Exception) {
                    // Best effort unpublish before socket close
                }
            }
            try { output?.close() } catch (_: Exception) {}
            try { input?.close() } catch (_: Exception) {}
            try { socket?.close() } catch (_: Exception) {}
            output = null
            input = null
            socket = null
            lastStreamKey = ""
        }
        try { readerThread?.interrupt() } catch (_: Exception) {}
        readerThread = null
    }

    @Throws(IOException::class)
    private fun performHandshake(inStream: DataInputStream, outStream: BufferedOutputStream) {
        val c1 = ByteArray(1536)
        val nowSec = (System.currentTimeMillis() / 1000L).toInt()
        ByteBuffer.wrap(c1).putInt(0, nowSec)
        for (i in 8 until c1.size) {
            c1[i] = ((i * 31 + nowSec) and 0xFF).toByte()
        }

        outStream.write(0x03) // C0
        outStream.write(c1)   // C1
        outStream.flush()

        val s0 = inStream.readUnsignedByte()
        if (s0 != 0x03) {
            throw IOException("Unsupported RTMP handshake version: $s0")
        }
        val s1 = ByteArray(1536)
        inStream.readFully(s1)
        val s2 = ByteArray(1536)
        inStream.readFully(s2)

        // Echo S1 as C2
        outStream.write(s1)
        outStream.flush()
    }

    private fun sendSetChunkSize(size: Int) {
        val payload = ByteBuffer.allocate(4).putInt(size).array()
        sendFlvMessage(csid = 2, typeId = 1, streamId = 0, timestampMs = 0L, payload = payload)
    }

    private fun sendConnect(app: String, tcUrl: String) {
        val amf = ByteArrayOutputStream()
        writeAmfString(amf, "connect")
        writeAmfNumber(amf, 1.0)
        amf.write(0x03) // Object start
        writeAmfPropertyString(amf, "app", app)
        writeAmfPropertyString(amf, "type", "nonprivate")
        writeAmfPropertyString(amf, "flashVer", "FMLE/3.0 (compatible; StreamLiveGames)")
        writeAmfPropertyString(amf, "tcUrl", tcUrl)
        writeAmfPropertyBoolean(amf, "fpad", false)
        writeAmfPropertyNumber(amf, "audioCodecs", 0x0400.toDouble()) // AAC
        writeAmfPropertyNumber(amf, "videoCodecs", 0x0080.toDouble()) // AVC
        writeAmfPropertyNumber(amf, "videoFunction", 1.0)
        amf.write(0x00); amf.write(0x00); amf.write(0x09) // Object end

        sendFlvMessage(csid = 3, typeId = 20, streamId = 0, timestampMs = 0L, payload = amf.toByteArray())
    }

    private fun sendCreateStream(txnId: Int) {
        val amf = ByteArrayOutputStream()
        writeAmfString(amf, "createStream")
        writeAmfNumber(amf, txnId.toDouble())
        amf.write(0x05) // null
        sendFlvMessage(csid = 3, typeId = 20, streamId = 0, timestampMs = 0L, payload = amf.toByteArray())
    }

    private fun sendPublish(streamKey: String) {
        val amf = ByteArrayOutputStream()
        writeAmfString(amf, "publish")
        writeAmfNumber(amf, 0.0)
        amf.write(0x05) // null
        writeAmfString(amf, streamKey)
        writeAmfString(amf, "live")
        sendFlvMessage(csid = 8, typeId = 20, streamId = streamId, timestampMs = 0L, payload = amf.toByteArray())
    }

    private fun sendFcUnpublish(streamKey: String) {
        val amf = ByteArrayOutputStream()
        writeAmfString(amf, "FCUnpublish")
        writeAmfNumber(amf, 0.0)
        amf.write(0x05) // null
        writeAmfString(amf, streamKey)
        sendFlvMessage(csid = 3, typeId = 20, streamId = 0, timestampMs = 0L, payload = amf.toByteArray())
    }

    private fun sendDeleteStream(id: Int) {
        val amf = ByteArrayOutputStream()
        writeAmfString(amf, "deleteStream")
        writeAmfNumber(amf, 0.0)
        amf.write(0x05) // null
        writeAmfNumber(amf, id.toDouble())
        sendFlvMessage(csid = 3, typeId = 20, streamId = 0, timestampMs = 0L, payload = amf.toByteArray())
    }

    @Throws(IOException::class)
    private fun sendFlvMessage(csid: Int, typeId: Int, streamId: Int, timestampMs: Long, payload: ByteArray) {
        val tsLong = timestampMs.coerceAtLeast(0L) and 0xFFFFFFFFL
        val extTs = tsLong >= 0xFFFFFFL
        val headerTs = if (extTs) 0xFFFFFF else tsLong.toInt()
        val ts = tsLong.toInt()

        synchronized(writeLock) {
            val out = output ?: throw IOException("RTMP output stream is closed")
            var offset = 0
            var firstChunk = true
            while (offset < payload.size || firstChunk) {
                val count = minOf(chunkSizeOut, payload.size - offset)
                if (firstChunk) {
                    out.write(csid and 0x3F) // fmt = 0
                    out.write((headerTs shr 16) and 0xFF)
                    out.write((headerTs shr 8) and 0xFF)
                    out.write(headerTs and 0xFF)
                    out.write((payload.size shr 16) and 0xFF)
                    out.write((payload.size shr 8) and 0xFF)
                    out.write(payload.size and 0xFF)
                    out.write(typeId and 0xFF)
                    // Little-endian stream ID
                    out.write(streamId and 0xFF)
                    out.write((streamId shr 8) and 0xFF)
                    out.write((streamId shr 16) and 0xFF)
                    out.write((streamId shr 24) and 0xFF)
                    if (extTs) {
                        out.write((ts shr 24) and 0xFF)
                        out.write((ts shr 16) and 0xFF)
                        out.write((ts shr 8) and 0xFF)
                        out.write(ts and 0xFF)
                    }
                    firstChunk = false
                } else {
                    out.write(0xC0 or (csid and 0x3F)) // fmt = 3
                    if (extTs) {
                        out.write((ts shr 24) and 0xFF)
                        out.write((ts shr 16) and 0xFF)
                        out.write((ts shr 8) and 0xFF)
                        out.write(ts and 0xFF)
                    }
                }
                if (count > 0) {
                    out.write(payload, offset, count)
                    offset += count
                }
                if (payload.isEmpty()) break
            }
            out.flush()
        }
    }

    private fun readNextMessage(
        inStream: DataInputStream,
        buffers: HashMap<Int, ByteArrayOutputStream>,
        lengths: HashMap<Int, Int>,
        types: HashMap<Int, Int>,
        hasExtTs: HashMap<Int, Boolean>
    ): Pair<Int, ByteArray> {
        while (true) {
            val basic = inStream.readUnsignedByte()
            val fmt = (basic shr 6) and 0x03
            val rawCsid = basic and 0x3F
            val csid = when (rawCsid) {
                0 -> 64 + inStream.readUnsignedByte()
                1 -> 64 + inStream.readUnsignedByte() + (inStream.readUnsignedByte() shl 8)
                else -> rawCsid
            }

            when (fmt) {
                0 -> {
                    val ts = (inStream.readUnsignedByte() shl 16) or
                        (inStream.readUnsignedByte() shl 8) or
                        inStream.readUnsignedByte()
                    val len = (inStream.readUnsignedByte() shl 16) or
                        (inStream.readUnsignedByte() shl 8) or
                        inStream.readUnsignedByte()
                    val type = inStream.readUnsignedByte()
                    inStream.skipBytes(4) // msgStreamId
                    val ext = ts == 0xFFFFFF
                    if (ext) inStream.skipBytes(4)
                    lengths[csid] = len
                    types[csid] = type
                    hasExtTs[csid] = ext
                    buffers[csid] = ByteArrayOutputStream()
                }
                1 -> {
                    val ts = (inStream.readUnsignedByte() shl 16) or
                        (inStream.readUnsignedByte() shl 8) or
                        inStream.readUnsignedByte()
                    val len = (inStream.readUnsignedByte() shl 16) or
                        (inStream.readUnsignedByte() shl 8) or
                        inStream.readUnsignedByte()
                    val type = inStream.readUnsignedByte()
                    val ext = ts == 0xFFFFFF
                    if (ext) inStream.skipBytes(4)
                    lengths[csid] = len
                    types[csid] = type
                    hasExtTs[csid] = ext
                    buffers[csid] = ByteArrayOutputStream()
                }
                2 -> {
                    val ts = (inStream.readUnsignedByte() shl 16) or
                        (inStream.readUnsignedByte() shl 8) or
                        inStream.readUnsignedByte()
                    val ext = ts == 0xFFFFFF
                    if (ext) inStream.skipBytes(4)
                    hasExtTs[csid] = ext
                    buffers[csid] = ByteArrayOutputStream()
                }
                3 -> {
                    if (hasExtTs[csid] == true) {
                        inStream.skipBytes(4)
                    }
                    if (!buffers.containsKey(csid)) {
                        buffers[csid] = ByteArrayOutputStream()
                    }
                }
            }

            val totalLen = lengths[csid] ?: 0
            val buf = buffers[csid] ?: ByteArrayOutputStream()
            val remaining = totalLen - buf.size()
            if (remaining > 0) {
                val toRead = minOf(chunkSizeIn, remaining)
                val chunk = ByteArray(toRead)
                inStream.readFully(chunk)
                buf.write(chunk)
            }

            if (buf.size() >= totalLen) {
                val typeId = types[csid] ?: 0
                val data = buf.toByteArray()
                buffers.remove(csid)
                return Pair(typeId, data)
            }
        }
    }

    private fun readCommandMessage(): Pair<Int, ByteArray> {
        val inStream = input ?: throw IOException("RTMP input stream is closed")
        val buffers = HashMap<Int, ByteArrayOutputStream>()
        val lengths = HashMap<Int, Int>()
        val types = HashMap<Int, Int>()
        val hasExtTs = HashMap<Int, Boolean>()

        while (true) {
            val (typeId, data) = readNextMessage(inStream, buffers, lengths, types, hasExtTs)
            if (typeId == 1 && data.size >= 4) {
                chunkSizeIn = ByteBuffer.wrap(data).int.coerceIn(1, 65_536)
                continue
            }
            if (typeId == 20 || typeId == 17) {
                return Pair(typeId, data)
            }
        }
    }

    private fun waitForNetConnectionSuccess() {
        val deadline = System.currentTimeMillis() + connectTimeoutMs
        while (System.currentTimeMillis() < deadline) {
            val (_, data) = readCommandMessage()
            val text = String(data, Charsets.ISO_8859_1)
            if (text.contains("NetConnection.Connect.Success")) return
            if (text.contains("NetConnection.Connect.Rejected") || text.contains("_error")) {
                throw IOException("RTMP connect rejected by YouTube server")
            }
        }
        throw IOException("Timed out waiting for RTMP NetConnection.Connect.Success")
    }

    private fun waitForCreateStreamResult(expectedTxn: Int): Int {
        val deadline = System.currentTimeMillis() + connectTimeoutMs
        while (System.currentTimeMillis() < deadline) {
            val (_, data) = readCommandMessage()
            val text = String(data, Charsets.ISO_8859_1)
            if (text.contains("_result")) {
                val parsedId = extractLastAmfNumber(data, expectedTxn.toDouble())
                return if (parsedId >= 1.0) parsedId.toInt() else 1
            }
            if (text.contains("_error")) {
                throw IOException("RTMP createStream failed")
            }
        }
        throw IOException("Timed out waiting for RTMP createStream result")
    }

    private fun waitForPublishStart() {
        val deadline = System.currentTimeMillis() + connectTimeoutMs
        while (System.currentTimeMillis() < deadline) {
            val (_, data) = readCommandMessage()
            val text = String(data, Charsets.ISO_8859_1)
            if (text.contains("NetStream.Publish.Start")) return
            if (text.contains("NetStream.Publish.BadName") || text.contains("_error")) {
                throw IOException("RTMP publish rejected (invalid stream key or broadcast not ready)")
            }
        }
        throw IOException("Timed out waiting for RTMP NetStream.Publish.Start")
    }

    private fun extractLastAmfNumber(data: ByteArray, fallback: Double): Double {
        var idx = 0
        var lastNum = fallback
        while (idx < data.size) {
            when (data[idx].toInt() and 0xFF) {
                0x00 -> {
                    if (idx + 9 <= data.size) {
                        lastNum = ByteBuffer.wrap(data, idx + 1, 8).double
                        idx += 9
                    } else {
                        break
                    }
                }
                0x02 -> {
                    if (idx + 3 <= data.size) {
                        val len = ((data[idx + 1].toInt() and 0xFF) shl 8) or (data[idx + 2].toInt() and 0xFF)
                        idx += 3 + len
                    } else {
                        break
                    }
                }
                else -> idx++
            }
        }
        return lastNum
    }

    private fun writeAmfString(out: ByteArrayOutputStream, value: String) {
        val bytes = value.toByteArray(Charsets.UTF_8)
        out.write(0x02)
        out.write((bytes.size shr 8) and 0xFF)
        out.write(bytes.size and 0xFF)
        out.write(bytes)
    }

    private fun writeAmfNumber(out: ByteArrayOutputStream, value: Double) {
        out.write(0x00)
        out.write(ByteBuffer.allocate(8).putDouble(value).array())
    }

    private fun writeAmfPropertyString(out: ByteArrayOutputStream, key: String, value: String) {
        val keyBytes = key.toByteArray(Charsets.UTF_8)
        out.write((keyBytes.size shr 8) and 0xFF)
        out.write(keyBytes.size and 0xFF)
        out.write(keyBytes)
        writeAmfString(out, value)
    }

    private fun writeAmfPropertyNumber(out: ByteArrayOutputStream, key: String, value: Double) {
        val keyBytes = key.toByteArray(Charsets.UTF_8)
        out.write((keyBytes.size shr 8) and 0xFF)
        out.write(keyBytes.size and 0xFF)
        out.write(keyBytes)
        writeAmfNumber(out, value)
    }

    private fun writeAmfPropertyBoolean(out: ByteArrayOutputStream, key: String, value: Boolean) {
        val keyBytes = key.toByteArray(Charsets.UTF_8)
        out.write((keyBytes.size shr 8) and 0xFF)
        out.write(keyBytes.size and 0xFF)
        out.write(keyBytes)
        out.write(0x01)
        out.write(if (value) 1 else 0)
    }

    private fun writeInt32(out: ByteArrayOutputStream, value: Int) {
        out.write((value shr 24) and 0xFF)
        out.write((value shr 16) and 0xFF)
        out.write((value shr 8) and 0xFF)
        out.write(value and 0xFF)
    }

    private data class ParsedRtmpUrl(
        val useTls: Boolean,
        val host: String,
        val port: Int,
        val app: String,
        val streamKey: String
    )

    private fun parseRtmpUrl(raw: String): ParsedRtmpUrl {
        val uri = try {
            URI(raw.trim())
        } catch (_: Exception) {
            throw IOException("Invalid RTMP URL")
        }
        val scheme = uri.scheme?.lowercase() ?: throw IOException("Missing RTMP scheme")
        val useTls = scheme == "rtmps"
        if (scheme != "rtmp" && scheme != "rtmps") {
            throw IOException("Unsupported scheme: $scheme")
        }
        val host = uri.host ?: throw IOException("Missing RTMP host")
        val port = if (uri.port > 0) uri.port else if (useTls) 443 else 1935
        val path = (uri.path ?: "").trimStart('/')
        val slashIdx = path.indexOf('/')
        if (slashIdx <= 0 || slashIdx >= path.length - 1) {
            throw IOException("RTMP URL must include app name and stream key")
        }
        val app = path.substring(0, slashIdx)
        val streamKey = path.substring(slashIdx + 1)
        return ParsedRtmpUrl(useTls, host, port, app, streamKey)
    }
}
