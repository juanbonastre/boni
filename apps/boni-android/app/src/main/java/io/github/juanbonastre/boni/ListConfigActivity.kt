package io.github.juanbonastre.boni

/**
 * Which view a new widget of a list shows (ListWidget; also when one that is placed is changed): those he saved, by their
 * collections, asked of the server at that moment.
 */
class ListConfigActivity : PickActivity(R.string.list_pick_title) {
    override fun load() {
        val shell = Shell.get(this)
        val account = shell.inAccount() ?: return say(R.string.list_enter)
        say(R.string.widget_loading)
        Thread({
            val answer = shell.types()
            runOnUiThread { if (!isDestroyed) show(answer, account) }
        }, "boni-views").start()
    }

    private fun show(answer: HttpAnswer?, account: String) {
        // Its session ended meanwhile.
        if (Shell.get(this).inAccount() != account) return say(R.string.list_enter)
        if (answer?.status != 200) {
            say(
                when (ListRules.missed(answer)) {
                    ListRules.Missed.OFFLINE -> R.string.list_unreached
                    ListRules.Missed.CLOSED -> R.string.list_closed
                    else -> R.string.today_failed
                },
            )
            return offer(getString(R.string.list_again), null) { load() }
        }
        val views = ListRules.offered(answer.body)
        if (views.isEmpty()) return say(R.string.list_no_views)
        clear()
        for ((view, name) in views) offer(name, null) { pick(view) }
    }

    private fun pick(v: ListRules.View) {
        ListWidget.choose(this, listOf(widgetId), v)
        ListWidget.draw(this)
        ListWorker.schedulePeriodic(this)
        ListWorker.refresh(this, 0)
        picked()
    }
}
