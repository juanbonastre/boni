package io.github.juanbonastre.boni

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.View

/**
 * Draws one chart as a picture: the app's own page (`?picture=<chart id>`) in a WebView that is never shown, sized to
 * the widget. The page draws the card from the device's last copy and then the server's, and says when it is ready
 * (`pictureReady`) and when its numbers are from; at the time limit, longer than a request's, there is no picture.
 * Main thread only.
 */
class WidgetRenderer(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())

    fun render(chartId: String, width: Int, height: Int, done: (Bitmap?, Long?) -> Unit) {
        var finished = false
        var page: UnseenPage? = null
        val end = { picture: Bitmap?, of: Long? ->
            finished = true
            page?.close()
            done(picture, of)
        }
        val finish = { of: Long? ->
            if (!finished) {
                val bmp = if (of == null) null else try {
                    Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also { page?.web?.draw(Canvas(it)) }
                } catch (e: Exception) {
                    null
                } catch (e: OutOfMemoryError) {
                    null
                }
                end(bmp, of)
            }
        }
        val id = java.net.URLEncoder.encode(chartId, "UTF-8")
        page = UnseenPage.open(
            context,
            "picture=$id&still",
            { web -> AndroidBridge(context, web, Shell.get(context), null, onPicture = { of -> main.postDelayed({ finish(of) }, 150) }) },
            // With its process gone there is no picture.
            gone = { if (!finished) end(null, null) },
        ) { web ->
            web.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
            web.setBackgroundColor(Color.TRANSPARENT)
            web.measure(
                View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY),
            )
            web.layout(0, 0, width, height)
        }
        // The phone is updating its WebView.
        if (page == null) return end(null, null)
        main.postDelayed({ finish(null) }, TIME_LIMIT_MS)
    }

    companion object {
        const val TIME_LIMIT_MS = 60_000L
    }
}
