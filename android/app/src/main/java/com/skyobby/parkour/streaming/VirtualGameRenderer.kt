package com.skyobby.parkour.streaming

import android.annotation.SuppressLint
import android.app.Presentation
import android.content.Context
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.graphics.Bitmap
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.Display
import android.view.Surface
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Hosts the selected game inside an off-screen VirtualDisplay + Presentation
 * rendering directly to MediaCodec's H.264 input Surface.
 *
 * Serves bundled Capacitor assets (assets/public/) directly through
 * shouldInterceptRequest so https://localhost/ works in this standalone WebView
 * without hitting the loopback TCP stack.
 */
class VirtualGameRenderer(
    private val context: Context,
    private val onPcmFrame: (ByteArray, Int) -> Unit,
    private val onGameCrash: (String) -> Unit
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile private var virtualDisplay: VirtualDisplay? = null
    @Volatile private var presentation: OffscreenGamePresentation? = null
    private var keepAliveRunnable: Runnable? = null
    private var activeSurface: Surface? = null
    private var activeOptions: StreamOptions? = null

    fun isActive(): Boolean = virtualDisplay != null && presentation != null

    fun start(options: StreamOptions, outputSurface: Surface) {
        activeOptions = options
        activeSurface = outputSurface
        mainHandler.post {
            createDisplayAndPresentation(options, outputSurface)
        }
    }

    fun reloadGame() {
        val opts = activeOptions ?: return
        val surface = activeSurface ?: return
        mainHandler.post {
            destroyPresentationOnly()
            createDisplayAndPresentation(opts, surface)
        }
    }

    fun dispatchCommand(kind: String, username: String, avatarUrl: String?) {
        mainHandler.post {
            presentation?.dispatchLiveCommand(kind, username, avatarUrl)
        }
    }

    fun dispatchChatMessage(
        id: String,
        authorId: String,
        authorName: String,
        text: String,
        timestampMs: Long
    ) {
        mainHandler.post {
            presentation?.dispatchLiveChatMessage(id, authorId, authorName, text, timestampMs)
        }
    }

    fun stop() {
        mainHandler.post {
            tearDownOnMain()
        }
    }

    fun stopSync(timeoutMs: Long = 1500L) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            tearDownOnMain()
            return
        }
        val latch = CountDownLatch(1)
        mainHandler.post {
            try {
                tearDownOnMain()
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

    private fun tearDownOnMain() {
        stopKeepAlive()
        destroyPresentationOnly()
        try {
            virtualDisplay?.release()
        } catch (_: Exception) {}
        virtualDisplay = null
        activeSurface = null
        activeOptions = null
    }

    private fun createDisplayAndPresentation(options: StreamOptions, outputSurface: Surface) {
        if (virtualDisplay == null) {
            val dm = context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
            val flags = DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or
                DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION
            virtualDisplay = dm.createVirtualDisplay(
                "StreamLiveGamesVirtualDisplay",
                options.width,
                options.height,
                320,
                outputSurface,
                flags
            )
        }

        val display = virtualDisplay?.display ?: return
        val offscreen = OffscreenGamePresentation(
            outerContext = context,
            display = display,
            gameUrl = options.gameUrl,
            muteLocalSpeakers = options.muteLocalSpeakers,
            onPcmFrame = onPcmFrame,
            onCrash = { reason ->
                if (options.autoRecoverGame) {
                    onGameCrash(reason)
                }
            }
        )
        presentation = offscreen
        offscreen.show()
        startKeepAlive(options.fps)
    }

    private fun startKeepAlive(fps: Int) {
        stopKeepAlive()
        val intervalMs = (1000L / fps.coerceIn(15, 60)).coerceAtLeast(16L)
        val task = object : Runnable {
            override fun run() {
                presentation?.pokeRenderTick()
                mainHandler.postDelayed(this, intervalMs)
            }
        }
        keepAliveRunnable = task
        mainHandler.postDelayed(task, intervalMs)
    }

    private fun stopKeepAlive() {
        keepAliveRunnable?.let { mainHandler.removeCallbacks(it) }
        keepAliveRunnable = null
    }

    private fun destroyPresentationOnly() {
        try {
            presentation?.disposeWebView()
            presentation?.dismiss()
        } catch (_: Exception) {}
        presentation = null
    }

    private class OffscreenGamePresentation(
        private val outerContext: Context,
        display: Display,
        private val gameUrl: String,
        private val muteLocalSpeakers: Boolean,
        private val onPcmFrame: (ByteArray, Int) -> Unit,
        private val onCrash: (String) -> Unit
    ) : Presentation(outerContext, display) {

        private var webView: WebView? = null

        @SuppressLint("SetJavaScriptEnabled")
        override fun onCreate(savedInstanceState: Bundle?) {
            super.onCreate(savedInstanceState)
            val root = FrameLayout(context)
            root.layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )

            val wv = WebView(context).apply {
                layoutParams = FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null)
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.mediaPlaybackRequiresUserGesture = false
                settings.useWideViewPort = true
                settings.loadWithOverviewMode = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.setSupportMultipleWindows(false)
                settings.cacheMode = WebSettings.LOAD_DEFAULT
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
                }

                addJavascriptInterface(
                    AudioBridgeInterface(onPcmFrame),
                    "StreamAudioBridge"
                )

                webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(
                        view: WebView?,
                        request: WebResourceRequest?
                    ): WebResourceResponse? {
                        val uri = request?.url ?: return null
                        if (!uri.scheme.equals("https", ignoreCase = true) ||
                            !uri.host.equals("localhost", ignoreCase = true)
                        ) {
                            return null
                        }
                        return serveLocalAsset(outerContext, uri.path ?: "/")
                    }

                    override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                        super.onPageStarted(view, url, favicon)
                        if (muteLocalSpeakers) {
                            view?.evaluateJavascript("window.__STREAM_SILENT_CAPTURE__ = true;", null)
                        }
                    }

                    override fun onPageFinished(view: WebView?, url: String?) {
                        super.onPageFinished(view, url)
                        if (muteLocalSpeakers) {
                            view?.evaluateJavascript(
                                "window.__STREAM_SILENT_CAPTURE__ = true; window.dispatchEvent(new Event('resize'));",
                                null
                            )
                        } else {
                            view?.evaluateJavascript("window.dispatchEvent(new Event('resize'));", null)
                        }
                    }

                    override fun onReceivedError(
                        view: WebView?,
                        request: WebResourceRequest?,
                        error: WebResourceError?
                    ) {
                        if (request?.isForMainFrame == true) {
                            onCrash("Game failed to load: ${error?.description ?: "load error"}")
                        }
                    }

                    override fun onRenderProcessGone(
                        view: WebView?,
                        detail: RenderProcessGoneDetail?
                    ): Boolean {
                        onCrash("WebView render process exited (didCrash=${detail?.didCrash() == true})")
                        return true
                    }
                }
            }

            root.addView(wv)
            setContentView(root)
            webView = wv
            wv.loadUrl(gameUrl)
        }

        private fun serveLocalAsset(ctx: Context, rawPath: String): WebResourceResponse {
            val cleaned = rawPath
                .trimStart('/')
                .replace("..", "")
                .ifEmpty { "index.html" }

            val assetManager = ctx.assets
            val resolvedPath = try {
                assetManager.open("public/$cleaned").close()
                "public/$cleaned"
            } catch (_: Exception) {
                if (!cleaned.contains('.')) {
                    "public/index.html"
                } else {
                    return WebResourceResponse(
                        "text/plain",
                        "UTF-8",
                        404,
                        "Not Found",
                        mapOf("Cache-Control" to "no-store"),
                        ByteArrayInputStream(ByteArray(0))
                    )
                }
            }

            return try {
                val stream = assetManager.open(resolvedPath)
                val mime = guessMimeType(resolvedPath)
                val encoding = if (isTextMime(mime)) "UTF-8" else null
                WebResourceResponse(
                    mime,
                    encoding,
                    200,
                    "OK",
                    mapOf("Access-Control-Allow-Origin" to "https://localhost"),
                    stream
                )
            } catch (_: Exception) {
                WebResourceResponse(
                    "text/plain",
                    "UTF-8",
                    404,
                    "Not Found",
                    emptyMap(),
                    ByteArrayInputStream(ByteArray(0))
                )
            }
        }

        private fun guessMimeType(path: String): String {
            val ext = path.substringAfterLast('.', "").lowercase(Locale.US)
            return when (ext) {
                "html", "htm" -> "text/html"
                "js", "mjs" -> "application/javascript"
                "css" -> "text/css"
                "json" -> "application/json"
                "svg" -> "image/svg+xml"
                "png" -> "image/png"
                "jpg", "jpeg" -> "image/jpeg"
                "webp" -> "image/webp"
                "gif" -> "image/gif"
                "ico" -> "image/x-icon"
                "mp3" -> "audio/mpeg"
                "wav" -> "audio/wav"
                "ogg" -> "audio/ogg"
                "woff" -> "font/woff"
                "woff2" -> "font/woff2"
                "ttf" -> "font/ttf"
                "wasm" -> "application/wasm"
                else -> "application/octet-stream"
            }
        }

        private fun isTextMime(mime: String): Boolean =
            mime.startsWith("text/") ||
                mime == "application/javascript" ||
                mime == "application/json" ||
                mime == "image/svg+xml"

        fun pokeRenderTick() {
            webView?.invalidate()
        }

        fun dispatchLiveCommand(kind: String, username: String, avatarUrl: String?) {
            val payload = JSONObject().apply {
                put("type", "STREAM_LIVE_COMMAND")
                put("kind", kind)
                put("username", username.take(60))
                if (!avatarUrl.isNullOrBlank() && avatarUrl.startsWith("https://")) {
                    put("avatarUrl", avatarUrl)
                }
            }.toString()
            webView?.evaluateJavascript(
                "window.postMessage($payload, window.location.origin);",
                null
            )
        }

        fun dispatchLiveChatMessage(
            id: String,
            authorId: String,
            authorName: String,
            text: String,
            timestampMs: Long
        ) {
            val payload = JSONObject().apply {
                put("type", "STREAM_LIVE_CHAT")
                put("id", id.take(128))
                put("authorId", authorId.take(128))
                put("authorName", authorName.take(60))
                put("text", text.take(500))
                put("timestampMs", timestampMs)
            }.toString()
            webView?.evaluateJavascript(
                "window.postMessage($payload, window.location.origin);",
                null
            )
        }

        fun disposeWebView() {
            webView?.let { wv ->
                try {
                    wv.stopLoading()
                    wv.onPause()
                    wv.loadUrl("about:blank")
                    wv.removeJavascriptInterface("StreamAudioBridge")
                    wv.destroy()
                } catch (_: Exception) {}
            }
            webView = null
        }
    }

    private class AudioBridgeInterface(
        private val onPcmFrame: (ByteArray, Int) -> Unit
    ) {
        @JavascriptInterface
        fun onPcmFrame(base64Pcm: String, sampleRate: Int, channels: Int) {
            if (base64Pcm.isEmpty()) return
            try {
                val decoded = Base64.decode(base64Pcm, Base64.DEFAULT)
                onPcmFrame(decoded, if (sampleRate in 8000..192000) sampleRate else 48000)
            } catch (_: Exception) {
                // Ignore malformed frame
            }
        }
    }
}
