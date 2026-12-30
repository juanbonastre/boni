package io.github.juanbonastre.boni

import org.json.JSONObject

/** Which chart a new widget shows (also when a placed widget is reconfigured): the charts the app keeps on the phone, with their colour. */
class WidgetConfigActivity : PickActivity(R.string.widget_pick_title) {
    override fun load() {
        // With nobody in, none of the account that was.
        val charts = if (Shell.get(this).inAccount() == null) emptyList() else charts()
        if (charts.isEmpty()) say(R.string.widget_no_charts)
        for ((id, title, color) in charts) offer(title, color ?: "#7B8CFF") { pick(id) }
    }

    private fun pick(chartId: String) {
        ChartWidget.setChart(this, widgetId, chartId)
        ChartWidget.showText(this, widgetId, chartId, R.string.widget_loading)
        WidgetWorker.schedulePeriodic(this)
        WidgetWorker.refresh(this, 0)
        picked()
    }

    /** (id, title, colour) of the charts the page keeps (`charts.json` in the app's store). */
    private fun charts(): List<Triple<String, String, String?>> = try {
        val json = Shell.get(this).storeRead("charts.json") ?: return emptyList()
        val arr = JSONObject(json).getJSONArray("charts")
        (0 until arr.length()).map { i ->
            val c = arr.getJSONObject(i)
            Triple(
                c.getString("id"),
                c.optString("title", c.getString("id")),
                c.optString("color").takeIf { !c.isNull("color") && it.startsWith("#") },
            )
        }
    } catch (e: Exception) {
        emptyList()
    }
}
