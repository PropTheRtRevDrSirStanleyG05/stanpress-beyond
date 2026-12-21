package com.stanbeyond.stanpress.youtubeauth

import android.app.PendingIntent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.IntentSenderRequest

/**
 * Launches Google's AuthorizationClient resolution through the Activity Result
 * API and returns its result to the Tauri plugin's activity callback.
 */
class AuthorizationResolutionActivity : ComponentActivity() {
    private val resolutionLauncher = registerForActivityResult(
        ActivityResultContracts.StartIntentSenderForResult(),
    ) { result ->
        setResult(result.resultCode, result.data)
        finish()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) return

        val pendingIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(EXTRA_PENDING_INTENT, PendingIntent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(EXTRA_PENDING_INTENT)
        }
        if (pendingIntent == null) {
            setResult(RESULT_CANCELED)
            finish()
            return
        }
        resolutionLauncher.launch(
            IntentSenderRequest.Builder(pendingIntent.intentSender).build(),
        )
    }

    companion object {
        const val EXTRA_PENDING_INTENT = "authorizationPendingIntent"
    }
}
