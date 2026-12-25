package io.github.juanbonastre.boni

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat

/**
 * Draws one chart as a picture: the app's own page (`?picture=<chart id>`) in a WebView that is never shown, sized to
 * the widget. The page draws the card from the device's last copy and then the server's, and says when it is ready
 * (`pictureReady`) and when its numbers are from; at the time limit, longer than a request's, there is no picture.
 * Main thread only.
 */
class WidgetRenderer(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())

    @SuppressLint("SetJavaScriptEnabled")
    fun render(chartId: String, width: Int, height: Int, done: (Bitmap?, Long?) -> Unit) {
        val web = try {
            WebView(context)
        } catch (e: Exception) {
            // The phone is updating its WebView.
            return done(null, null)
        }
        var finished = false
        lateinit var bridge: AndroidBridge
        val end = { picture: Bitmap?, of: Long? ->
            finished = true
            web.destroy()
            bridge.close()
            done(picture, of)
        }
        val finish = { of: Long? ->
            if (!finished) {
                val bmp = if (of == null) null else try {
                    Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also { web.draw(Canvas(it)) }
                } catch (e: Exception) {
                    null
                } catch (e: OutOfMemoryError) {
                    null
                }
                end(bmp, of)
            }
        }
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
            .build()
        web.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
        web.setBackgroundColor(Color.TRANSPARENT)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }
        web.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                assets.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

            // Every page of the app is drawn by one process: with it gone there is no picture, and the app goes on.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (!finished) end(null, null)
                return true
            }
        }
        bridge = AndroidBridge(context, web, Shell.get(context), null) { of -> main.postDelayed({ finish(of) }, 150) }
        web.addJavascriptInterface(bridge, "boniAndroid")
        web.measure(
            View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY),
        )
        web.layout(0, 0, width, height)
        val id = java.net.URLEncoder.encode(chartId, "UTF-8")
        web.loadUrl("https://appassets.androidplatform.net/assets/web/index.html?picture=$id&still")
        main.postDelayed({ finish(null) }, TIME_LIMIT_MS)
    }

    companion object {
        const val TIME_LIMIT_MS = 60_000L
    }
}
