package io.github.juanbonastre.boni

import android.app.Activity
import android.app.KeyguardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Boni as the phone's assistant, chosen by its owner in Android's settings: the only way an app may listen for a phrase
 * with its window closed (docs/conversacion.md §3.7, D-124). The system keeps it alive after the first unlock; it
 * never asks to run before that. It asks for nothing of what other apps have on the screen.
 */
class BoniAssistant : VoiceInteractionService() {
    override fun onReady() {
        super.onReady()
        ready = this
        // Neither the text nor the picture of the app in front comes with its sessions.
        setDisabledShowContext(VoiceInteractionSession.SHOW_WITH_ASSIST or VoiceInteractionSession.SHOW_WITH_SCREENSHOT)
        WakeService.follow(this)
    }

    override fun onShutdown() {
        ready = null
        // Another assistant was chosen: nothing listens any more.
        stopService(Intent(this, WakeService::class.java))
        super.onShutdown()
    }

    companion object {
        @Volatile private var ready: BoniAssistant? = null

        /** The phrase was heard just now: said in here, never by what a session brings, which another app may write. */
        private val heard = AtomicBoolean()

        /** The phrase was heard: a session, which may open Boni from behind. */
        fun open() {
            heard.set(true)
            Handler(Looper.getMainLooper()).post { ready?.showSession(Bundle(), 0) }
        }

        /** Whether the session that opens now is the phrase's, once. */
        internal fun byPhrase() = heard.getAndSet(false)

        fun chosen(context: Context): Boolean =
            isActiveService(context, ComponentName(context, BoniAssistant::class.java))

        /** Where the phone's assistant is chosen. */
        fun choose() = Intent(Settings.ACTION_VOICE_INPUT_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}

class BoniAssistantSessions : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = Session(this)

    /** It shows nothing of its own: it opens Boni's conversation, over the lock only to ask for it to be opened. */
    private class Session(private val service: Context) : VoiceInteractionSession(service) {
        override fun onCreate() {
            super.onCreate()
            setUiEnabled(false)
        }

        override fun onShow(args: Bundle?, showFlags: Int) {
            super.onShow(args, showFlags)
            if (ofAnother(showFlags)) return hide()
            // The phone's own way to its assistant (a corner, a button) is to talk with it too.
            if (!BoniAssistant.byPhrase()) Wake.get(service).asked()
            startAssistantActivity(UnlockActivity.intent(service))
            hide()
        }
    }
}

/**
 * Opens Boni's conversation, once the phone is unlocked: over the lock it is an empty window that asks for whatever the
 * phone is locked with, and nothing of Boni's is seen or done before. What was said while it was locked is not kept:
 * whoever said it need not be who unlocks it.
 */
class UnlockActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val lock = getSystemService(KeyguardManager::class.java)
        if (!lock.isKeyguardLocked) return done()
        Wake.get(this).drop()
        lock.requestDismissKeyguard(
            this,
            object : KeyguardManager.KeyguardDismissCallback() {
                override fun onDismissSucceeded() {
                    Wake.get(this@UnlockActivity).asked()
                    done()
                }
                override fun onDismissCancelled() = left()
                override fun onDismissError() = left()
            },
        )
    }

    private fun done() {
        startActivity(
            Intent(this, MainActivity::class.java)
                .putExtra(Launcher.EXTRA_TARGET, Launcher.CHAT)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        finish()
    }

    /** Not unlocked: nobody talks with it. */
    private fun left() {
        Wake.get(this).drop()
        finish()
    }

    companion object {
        fun intent(context: Context) = Intent(context, UnlockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}

/**
 * Android asks an assistant for a recogniser too. Boni's is for Boni's own page alone (Voice.kt): another app that asks
 * here is told no, and hears nothing.
 */
class NoRecognition : RecognitionService() {
    override fun onStartListening(intent: Intent?, listener: Callback?) {
        listener?.error(SpeechRecognizer.ERROR_CLIENT)
    }

    override fun onCancel(listener: Callback?) = Unit
    override fun onStopListening(listener: Callback?) = Unit
}

/** Another app may ask for the phone's assistant too (`Activity.showAssist`, a notice): Boni does not come for it. */
private const val OTHERS = VoiceInteractionSession.SHOW_SOURCE_APPLICATION or
    VoiceInteractionSession.SHOW_SOURCE_ACTIVITY or VoiceInteractionSession.SHOW_SOURCE_NOTIFICATION

internal fun ofAnother(showFlags: Int) = showFlags and OTHERS != 0
