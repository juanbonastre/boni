package io.github.juanbonastre.boni

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.View

/**
 * Draws one chart, or the cards of a view of his own, as a picture: the app's own page (`?picture=<chart id>`) in a
 * WebView that is never shown, sized to the widget. The page draws the card from the device's last copy and then the
 * server's, and says when it is ready (`pictureReady`), when its numbers are from and, of a view, where each card is; at the time limit, longer than a request's, there is no picture.
 * `theme`: «light» or «dark», of what goes around the picture; without it, the page's own. Main thread only.
 */
class WidgetRenderer(private val context: Context) {
    private val main = Handler(Looper.getMainLooper())

    fun render(chartId: String, width: Int, height: Int, theme: String? = null, done: (Bitmap?, Long?, String?) -> Unit) {
        var finished = false
        var page: UnseenPage? = null
        val end = { picture: Bitmap?, of: Long?, cards: String? ->
            finished = true
            page?.close()
            done(picture, of, cards)
        }
        val finish = { of: Long?, cards: String? ->
            if (!finished) {
                val bmp = if (of == null) null else try {
                    Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also { page?.web?.draw(Canvas(it)) }
                } catch (e: Exception) {
                    null
                } catch (e: OutOfMemoryError) {
                    null
                }
                end(bmp, of, cards)
            }
        }
        val id = java.net.URLEncoder.encode(chartId, "UTF-8")
        page = UnseenPage.open(
            context,
            "picture=$id&still${theme?.let { "&theme=$it" } ?: ""}",
            { web -> AndroidBridge(context, web, Shell.get(context), null, onPicture = { of, cards -> main.postDelayed({ finish(of, cards) }, 150) }) },
            // With its process gone there is no picture.
            gone = { if (!finished) end(null, null, null) },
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
        if (page == null) return end(null, null, null)
        main.postDelayed({ finish(null, null) }, TIME_LIMIT_MS)
    }

    companion object {
        const val TIME_LIMIT_MS = 60_000L
    }
}
