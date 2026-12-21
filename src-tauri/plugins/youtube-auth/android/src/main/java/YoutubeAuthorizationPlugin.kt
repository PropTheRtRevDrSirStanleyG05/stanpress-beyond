package com.stanbeyond.stanpress.youtubeauth

import android.app.Activity
import android.content.Intent
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope

private const val YOUTUBE_READ_ONLY_SCOPE = "https://www.googleapis.com/auth/youtube.readonly"

@TauriPlugin
class YoutubeAuthorizationPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun authorize(invoke: Invoke) {
        val request = AuthorizationRequest.builder()
            .setRequestedScopes(listOf(Scope(YOUTUBE_READ_ONLY_SCOPE)))
            .build()

        Identity.getAuthorizationClient(activity)
            .authorize(request)
            .addOnSuccessListener { authorizationResult ->
                if (authorizationResult.hasResolution()) {
                    val pendingIntent = authorizationResult.pendingIntent
                    if (pendingIntent == null) {
                        invoke.reject("Google requires authorization, but did not provide a consent prompt.")
                        return@addOnSuccessListener
                    }
                    val resolution = Intent(activity, AuthorizationResolutionActivity::class.java)
                        .putExtra(AuthorizationResolutionActivity.EXTRA_PENDING_INTENT, pendingIntent)
                    startActivityForResult(invoke, resolution, "authorizationResult")
                } else {
                    resolveAccessToken(invoke, authorizationResult.accessToken)
                }
            }
            .addOnFailureListener { error ->
                invoke.reject("Google YouTube authorization failed: ${error.message ?: "request rejected"}")
            }
    }

    @ActivityCallback
    fun authorizationResult(invoke: Invoke, result: ActivityResult) {
        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            invoke.reject("Google YouTube authorization was cancelled or not completed.")
            return
        }
        try {
            val authorizationResult = Identity.getAuthorizationClient(activity)
                .getAuthorizationResultFromIntent(result.data)
            resolveAccessToken(invoke, authorizationResult.accessToken)
        } catch (error: Exception) {
            invoke.reject("Could not read Google's YouTube authorization result: ${error.message ?: "invalid result"}")
        }
    }

    private fun resolveAccessToken(invoke: Invoke, accessToken: String?) {
        if (accessToken.isNullOrBlank()) {
            invoke.reject("Google did not return a YouTube access token. Please authorize again.")
            return
        }
        // Access token is returned to the in-memory UI only; no refresh token
        // or credential is written to app storage by this plugin.
        invoke.resolve(JSObject().put("accessToken", accessToken))
    }
}
