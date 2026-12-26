package io.github.juanbonastre.boni

import android.annotation.SuppressLint
import android.content.Context
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat

/**
 * The app's own page in a WebView that is never shown, for what only the page can do with Boni closed: a widget's
 * picture (WidgetRenderer), the copy for working offline (CopyWorker). Main thread only.
 */
class UnseenPage private constructor(val web: WebView, private val bridge: AndroidBridge) {
    fun close() {
        web.destroy()
        bridge.close()
    }

    companion object {
        /**
         * The page with `query`; null when the phone is updating its WebView. `ready`: before it loads. `gone`: every page
         * of the app is drawn by one process, and it has ended; the app goes on.
         */
        @SuppressLint("SetJavaScriptEnabled")
        fun open(
            context: Context,
            query: String,
            bridge: (WebView) -> AndroidBridge,
            gone: () -> Unit,
            ready: (WebView) -> Unit = {},
        ): UnseenPage? {
            val web = try {
                WebView(context)
            } catch (e: Exception) {
                return null
            }
            val assets = WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
                .build()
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

                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    gone()
                    return true
                }
            }
            val its = bridge(web)
            web.addJavascriptInterface(its, "boniAndroid")
            ready(web)
            web.loadUrl("https://appassets.androidplatform.net/assets/web/index.html?$query")
            return UnseenPage(web, its)
        }
    }
}
