package io.github.juanbonastre.boni

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * The Android host of Boni: the same web app as the desktop shell (built into `assets/web/`), in a WebView, as Boni
 * Calendar's Android app. The page is served from https://appassets.androidplatform.net, so it opens without
 * network; everything it needs from the phone goes through `window.boniAndroid` (AndroidBridge, Shell).
 */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var shell: Shell
    private val main = Handler(Looper.getMainLooper())
    private var minute = 0

    /** The page waiting for files («Subir un archivo»): the phone's own picker answers it, with none if cancelled. */
    private var choosing: ValueCallback<Array<Uri>>? = null
    private val pickFiles = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        choosing?.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
        choosing = null
    }

    /**
     * «Adjuntar» in the conversation (task 114): the phone's picker, asked by the bridge off the UI thread, which
     * waits for what the owner chose (none if he cancels); what he chose waits in [chosen] for the page to send it.
     */
    val chosen by lazy { Chosen(contentResolver) }
    private var attaching: CompletableFuture<List<Uri>>? = null
    private val attachPicker = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        attaching?.complete(uris)
        attaching = null
    }

    fun chooseFiles(): JSONArray {
        val answer = CompletableFuture<List<Uri>>()
        main.post {
            attaching?.complete(emptyList())
            attaching = answer
            try {
                attachPicker.launch(arrayOf("*/*"))
            } catch (e: Exception) {
                attaching = null
                answer.complete(emptyList())
            }
        }
        val uris = try {
            answer.get(1, TimeUnit.HOURS)
        } catch (e: Exception) {
            emptyList()
        }
        return chosen.add(uris)
    }

    /** The coordinator's minute (the desktop shell's tick): the page sends its offline queue, and reloads every
     *  15 minutes while there is no live connection. */
    private val tick = object : Runnable {
        override fun run() {
            minute++
            send(JSONObject().put("type", "tick").put("minute", minute))
            main.postDelayed(this, 60_000)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        shell = Shell.get(this)
        // The test copy's page can be read by a test on the laptop (apps/boni-android/phone-test); the real app's never.
        if (resources.getBoolean(R.bool.test_copy)) WebView.setWebContentsDebuggingEnabled(true)
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            builtInZoomControls = false
        }
        web.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assets.shouldInterceptRequest(request.url)

            // Links never navigate the app away.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                request.url.host != PAGE_HOST

            // Android ended the page's process: the window is made again, or the whole app would close (Renderer.kt).
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                pageGone(detail.didCrash())
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                Log.i(TAG, message.message())
                return true
            }

            // The page asks for the microphone to dictate (D-124): only that, only Boni's own page, and with the phone's
            // own question the first time. Nothing else a page may ask for is given.
            override fun onPermissionRequest(request: PermissionRequest) {
                val microphone = arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                if (request.origin.host != PAGE_HOST || !request.resources.contentEquals(microphone)) {
                    request.deny()
                    return
                }
                thread {
                    ask(Manifest.permission.RECORD_AUDIO)
                    val allowed =
                        checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                    main.post { if (allowed && !gone) request.grant(microphone) else request.deny() }
                }
            }

            // A file input in the page (the + button's «Subir un archivo»): the system's picker, its files to the page.
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams,
            ): Boolean {
                choosing?.onReceiveValue(null)
                choosing = callback
                val types = params.acceptTypes.filter { it.isNotBlank() }.ifEmpty { listOf("*/*") }
                return try {
                    pickFiles.launch(types.toTypedArray())
                    true
                } catch (e: Exception) {
                    choosing = null
                    false
                }
            }
        }
        web.addJavascriptInterface(AndroidBridge(this, web, shell, this), "boniAndroid")
        // The page stays clear of the status bar, the navigation bar, the camera cut-out and the keyboard: the
        // window draws edge to edge, so a frame around the page takes their space.
        val frame = FrameLayout(this).apply {
            setBackgroundColor(getColor(R.color.bg))
            addView(web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        }
        ViewCompat.setOnApplyWindowInsetsListener(frame) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(frame)
        WindowCompat.getInsetsController(window, frame).isAppearanceLightStatusBars = false
        // Boni open as one of Android's bubbles (its circle on the phone, task 115) opens on the conversation.
        bubbled = inBubble(resources.configuration)
        made = savedInstanceState?.getLongArray(MADE)?.toList().orEmpty()
        val target = if (Launcher.fresh(savedInstanceState != null, intent.flags)) intent.launchTarget()
        else savedInstanceState?.getString(PENDING)
        pendingLaunch = target ?: if (bubbled) Launcher.CHAT else null
        web.loadUrl("https://appassets.androidplatform.net/assets/web/index.html")
        // Boni's notices reach the phone with the app closed (task 62): its address, once per start with a session.
        // Not in the test copy (the debug build, beside the real app): it never asks for the permission nor registers.
        if (shell.configured() && !resources.getBoolean(R.bool.test_copy)) Notices.start(this)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            // Back closes what is open in the page (a sheet, a chart, the charts tab); with nothing open the app
            // goes to the background.
            override fun handleOnBackPressed() {
                if (gone) {
                    moveTaskToBack(true)
                    return
                }
                web.evaluateJavascript("window.__boniBack ? window.__boniBack() : false") { handled ->
                    if (handled != "true") moveTaskToBack(true)
                }
            }
        })
    }

    /** Whether the page's process is gone, and with it the page: nothing is asked of it until the window is made again. */
    private var gone = false
    private var visible = false

    /** When the window was made again in sight because its page's process was gone (it goes with the one made after it). */
    private var made = listOf<Long>()

    /** The page kept ending: the window says so (Stopped.kt) and waits for its button. */
    private var stopped = false

    /** What was typed and not saved is in the page's own store, and comes back with it. */
    private fun pageGone(broke: Boolean) {
        val now = SystemClock.elapsedRealtime()
        val then = Renderer.gone(visible, made, now)
        Log.w(TAG, "the page's process is gone: broke=$broke visible=$visible then=$then")
        gone = true
        asked?.let { pendingLaunch = it }
        // A picker still open answers a page that is no longer there.
        choosing = null
        val frame = web.parent as? ViewGroup
        frame?.removeView(web)
        web.destroy()
        when (then) {
            Renderer.Then.NOW -> {
                made = (made + now).takeLast(Renderer.TRIES)
                recreate()
            }
            Renderer.Then.STOP -> {
                stopped = true
                frame?.addView(
                    Stopped.view(this) {
                        made = emptyList()
                        recreate()
                    },
                )
            }
            Renderer.Then.ON_RETURN -> Unit
        }
    }

    /** What was to be opened goes to the window made after this one; not while the page lives, which may still take it. */
    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (gone) pendingLaunch?.let { outState.putString(PENDING, it) }
        outState.putLongArray(MADE, made.toLongArray())
    }

    /** Android 13 and later ask before an app notifies: once, the first time there may be a notice (Boni Calendar's way). */
    fun askNotificationPermission() {
        val prefs = getSharedPreferences("notices", MODE_PRIVATE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
            !prefs.getBoolean("asked", false)
        ) {
            prefs.edit().putBoolean("asked", true).apply()
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    private var asking: CompletableFuture<Unit>? = null
    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        asking?.complete(Unit)
        asking = null
    }

    /** Asks for `wanted` and waits for the owner's answer; off the UI thread, as `chooseFiles`. */
    fun ask(vararg wanted: String) {
        if (wanted.all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }) return
        val answer = CompletableFuture<Unit>()
        main.post {
            asking?.complete(Unit)
            asking = answer
            permissions.launch(arrayOf(*wanted))
        }
        try {
            answer.get(1, TimeUnit.HOURS)
        } catch (e: Exception) {
            // Asked, and never answered: as if he had said no.
        }
    }

    /**
     * The permission to know where the phone is, also with the app closed, when he turns it on in Privacidad. From
     * Android 11 the second part is a question of its own, which the system asks on its own screen.
     */
    fun askLocation() {
        val place = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            ask(*place, Manifest.permission.ACCESS_BACKGROUND_LOCATION)
            return
        }
        ask(*place)
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
            ask(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
        }
    }

    /** What a home-screen shortcut or a link opened when it started the app, until the page asks for it. */
    @Volatile private var pendingLaunch: String? = null

    fun takeLaunch(): String? = pendingLaunch.also { pendingLaunch = null }

    /** A home-screen shortcut's target, a notice's run, or a link's (Boni Calendar's «Abrir en Boni»: `boni://note?id=`). */
    private fun Intent.launchTarget(): String? =
        getStringExtra(Launcher.EXTRA_TARGET)?.takeIf { Launcher.opens(it) } ?: Links.target(dataString)

    /** What the page was told to open and has not answered: its process may be gone before Android says so. */
    private var asked: String? = null

    /** A home-screen shortcut or a notice tapped, or a link followed, while the app was running: the page opens it. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val target = intent.launchTarget() ?: return
        if (gone) {
            pendingLaunch = target
            return
        }
        // Android had ended the app: it starts the window again and gives the tap at once, before the page listens.
        asked = target
        send(JSONObject().put("type", "navigate").put("screen", target)) { heard ->
            asked = null
            if (!heard) pendingLaunch = target
        }
    }

    /** Whether the window is one of Android's bubbles (Bubble), said in the log with what decided it. */
    private var bubbled = false

    private fun inBubble(config: Configuration): Boolean {
        val launched = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && isLaunchedFromBubble
        val text = config.toString()
        val now = Bubble.isBubble(launched, text)
        val window = Regex("mBounds=Rect\\([^)]*\\)|mMaxBounds=Rect\\([^)]*\\)|mWindowingMode=\\S+|mAlwaysOnTop=\\S+")
            .findAll(text.substringAfter("winConfig=", ""))
            .joinToString(" ") { it.value }
        Log.i(TAG, "window: bubble=$now launchedFromBubble=$launched multiWindow=$isInMultiWindowMode $window")
        return now
    }

    /** Boni turned into a bubble while it was open (its task floated from the launcher): the conversation, once. */
    private fun windowChanged(config: Configuration) {
        val now = inBubble(config)
        if (now && !bubbled) send(JSONObject().put("type", "navigate").put("screen", Launcher.CHAT))
        bubbled = now
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        windowChanged(newConfig)
    }

    override fun onMultiWindowModeChanged(isInMultiWindowMode: Boolean, newConfig: Configuration) {
        super.onMultiWindowModeChanged(isInMultiWindowMode, newConfig)
        windowChanged(newConfig)
    }

    /** One event for the page (`ShellEvent` in host.ts), and whether it was there to hear it. */
    private fun send(event: JSONObject, then: (heard: Boolean) -> Unit = {}) {
        if (gone) return then(false)
        web.evaluateJavascript(
            "window.__boniEvent ? window.__boniEvent(${JSONObject.quote(event.toString())}) === true : false",
        ) { heard -> then(heard == "true") }
    }

    override fun onStart() {
        super.onStart()
        visible = true
        if (gone && !stopped) recreate()
        Shell.foreground = true
        shell.emit = { e -> main.post { send(e) } }
        if (shell.configured()) {
            shell.live.start()
            QueueWorker.warm(this)
            if (shell.inAccount() != null) CopyWorker.schedule(this)
            if (shell.inAccount() != null && !resources.getBoolean(R.bool.test_copy)) Notices.seen(this)
        }
        // Allowed only while Boni is used, this is when it can ask the system.
        Recorder.get(this).listen()
        // As after allowing the microphone in the phone's settings.
        WakeService.changed = { shell.emit?.invoke(JSONObject().put("type", "wake")) }
        WakeService.follow(this)
        main.removeCallbacks(tick)
        main.postDelayed(tick, 60_000)
    }

    override fun onDestroy() {
        // A picker still open answers none: the bridge's thread never waits for a window that is gone.
        attaching?.complete(emptyList())
        attaching = null
        asking?.complete(Unit)
        asking = null
        super.onDestroy()
    }

    override fun onStop() {
        super.onStop()
        visible = false
        Shell.foreground = false
        // The page's microphone closes with it.
        WakeService.taken = false
        WakeService.changed = null
        main.removeCallbacks(tick)
        shell.live.stop()
        shell.emit = null
        // What was just written may not have been told yet, and the home screen is what is seen next.
        WidgetWorker.refresh(this)
        // A job before onStop returns, after which the system may end the app at once: whatever the page left in the
        // queue and what was typed and kept unsent (task 109) go from it, with the network, even if the app is
        // closed. Always, as the page keeps its list just after this (its hide notice) and then only asks for a job
        // behind this one: on a phone, the job asked for then was not there when the app was ended. Expedited, so the
        // system runs it at once (task 121: once, a delayed one had not run three minutes later); the backstop first,
        // so the wait covers both (WorkManager does them in order).
        if (shell.configured()) {
            if (shell.hasUnsent() || QueueLogic.waiting(shell.storeRead(Shell.QUEUE_FILE))) QueueWorker.backstop(this)
            QueueWorker.schedule(this, QueueWorker.HIDDEN_MS, wait = true)
        }
        Log.i(TAG, "stop")
    }

    companion object {
        const val TAG = "Boni"
        private const val PAGE_HOST = "appassets.androidplatform.net"
        private const val PENDING = "pendingLaunch"
        private const val MADE = "made"
    }
}
