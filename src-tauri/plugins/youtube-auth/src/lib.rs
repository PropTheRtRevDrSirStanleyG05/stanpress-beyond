#[cfg(target_os = "android")]
use tauri::Manager;
use tauri::{plugin::Builder, Runtime};

/// Registers the Google AuthorizationClient bridge on Android. The Android
/// plugin exposes only the read-only YouTube authorization command; desktop
/// OAuth remains implemented by the main Tauri app.
pub fn init<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    Builder::new("stanpress-youtube-auth")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle = api.register_android_plugin(
                    "com.stanbeyond.stanpress.youtubeauth",
                    "YoutubeAuthorizationPlugin",
                )?;
                app.manage(handle);
            }
            #[cfg(not(target_os = "android"))]
            let _ = (app, api);
            Ok(())
        })
        .build()
}
