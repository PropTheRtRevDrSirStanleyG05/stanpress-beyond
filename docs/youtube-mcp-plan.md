# YouTube Media and local MCP

## YouTube Media: browse uploads and embed them

The Media screen adds a Google-connected YouTube uploads browser. On desktop, the user connects a Google account, browses and searches their uploads, pages through results, and inserts a privacy-enhanced embed into the site without manually copying a URL. The integration reads existing YouTube videos; it does not upload or alter them. Internet Archive remains the path for uploading media and keeping a reliability copy.

### Desktop sign-in setup

The desktop flow uses Google's native-app OAuth pattern with PKCE (S256), a random state value, and a loopback callback bound to `127.0.0.1`. It requests the read-only YouTube scope. Refresh tokens are kept in the device secret store under `youtube_refresh_token`; they are not included in settings exports. No Google OAuth client ID is bundled, so the site owner must provide a Desktop app OAuth client ID and enable YouTube Data API v3 in the associated Google Cloud project.

The redirect is a temporary local callback, not a public web server. The listener stops when sign-in returns, the waiting request is cancelled, or its five-minute window expires. Google errors and state mismatches are handled by the OAuth flow rather than accepting an arbitrary callback.

### Android uses a different authorization path

Android cannot simply reuse the desktop loopback callback. The app implements Google's Android `AuthorizationClient`, requesting only `https://www.googleapis.com/auth/youtube.readonly`; a Tauri plugin routes Google's consent resolution through Android's Activity Result API and returns the short-lived access token to the UI in memory. It does not persist a refresh token. The plugin, Kotlin activity, manifest, and dependencies compiled in the Android SDK build, which produced an unsigned APK and AAB. Interactive consent, Play Services availability, activity return, and real YouTube API calls still need testing on a physical Android device.

To run that device test, configure an Android OAuth client for package `com.stanbeyond.stanpressbeyond` and the signing-certificate SHA-1 of the installed build, enable YouTube Data API v3, and ensure the test account is allowed by the OAuth consent screen. Install a signed build whose certificate matches that SHA-1. Google identity sign-in alone does not grant access to YouTube Data API resources. See [Android authorization](https://developer.android.com/identity/authorization).

### Uploads and embed behavior

The app finds the signed-in channel's uploads playlist with `channels.list(part=contentDetails,mine=true)`, then retrieves videos from that playlist with `playlistItems.list`, up to 50 items per page using `nextPageToken`. Search filters the retrieved upload list locally. Inserted embeds use `youtube-nocookie.com` to reduce tracking before playback.

## MCP and BYOK for website building

StanPress Beyond's BYOK settings select local or hosted AI provider endpoints. Separately, the editor's MCP client connects outward to HTTP/SSE MCP servers, while external harnesses use the local `scripts/mcp-site-server.mjs` stdio server—or its loopback-only HTTP adapter—on the same computer as the site. MCP is not a remote-access or hosting feature: the editor and local site files are not exposed as an internet service.

The `scripts/mcp-site-server.mjs` is a dependency-free stdio MCP server for external harnesses running on the same computer as the website files. Set the process working directory (`cwd`) to the selected site root. It exposes scoped text-file listing, reading, and writing; checks paths and symlinks against the site root; blocks secret-like paths and credential material; caps file sizes; uses SHA-256 optimistic checks for writes; and has no publish or delete tool. MCP settings exports omit arguments and bearer tokens and remove URL credentials and secret-like query values.

Example configuration for a local external harness:

```json
{
  "mcpServers": {
    "stanpress-site": {
      "command": "node",
      "args": ["/absolute/path/to/stanpress-beyond/scripts/mcp-site-server.mjs"],
      "cwd": "/absolute/path/to/your/site"
    }
  }
}
```

Stdio is the default local transport. The server also has an explicit `--transport loopback-http` adapter for a local harness running on the same computer. It starts only when `STANPRESS_MCP_ENABLE_LOOPBACK_HTTP=1` and a 32–256 character URL-safe `STANPRESS_MCP_BEARER_TOKEN` are supplied. It binds to `127.0.0.1` only, defaults to an OS-assigned port, accepts only single-request JSON POSTs at `/mcp` (no SSE), requires bearer authentication, rejects browser-origin and non-loopback-host requests, disables CORS, and retains the same fixed list/read/write tools and file protections. Each HTTP request must also carry a fresh `X-StanPress-Timestamp` (Unix milliseconds) and unique 32–128 character hexadecimal `X-StanPress-Nonce`; timestamps older than 60 seconds, over 30 seconds in the future, and repeated nonces are rejected. The in-memory nonce cache is bounded and cleared when the process stops. Its bearer expires after one hour by default; `STANPRESS_MCP_BEARER_TTL_SECONDS` can set a lifetime from 60 seconds to 24 hours, after which the listener shuts down. Stop the process to revoke access immediately; changing the token requires restarting it. The selected site root remains the server process working directory. The adapter is not enabled in normal stdio use and provides no remote-access path.

For a local HTTP harness, start the process from the selected site root with a random token supplied through a local secret manager or environment (never commit it or include it in exported settings):

```sh
STANPRESS_MCP_ENABLE_LOOPBACK_HTTP=1 \
STANPRESS_MCP_BEARER_TOKEN="<random 64-character hex token>" \
STANPRESS_MCP_BEARER_TTL_SECONDS=3600 \
node /absolute/path/to/stanpress-beyond/scripts/mcp-site-server.mjs --transport loopback-http
```

The process reports its loopback URL, including the selected port, on stderr. Configure the local harness with that URL and `Authorization: Bearer <same token>`; its HTTP client must generate fresh timestamp and nonce headers on every request. Keep the bind address at `127.0.0.1`; do not forward the endpoint or expose it on any network interface.

External harness access to site files remains local through MCP stdio or the loopback-only HTTP adapter. AI providers are selected through BYOK; this does not require exposing the editor, the site, or an MCP server as an internet service. No remote ingress or cloud relay is part of this workflow.

## Official references

- [Google OAuth for native applications](https://developers.google.com/identity/protocols/oauth2/native-app)
- [Android authorization API](https://developer.android.com/identity/authorization)
- [YouTube Data API Android quickstart](https://developers.google.com/youtube/v3/quickstart/android)
- [YouTube `playlistItems.list`](https://developers.google.com/youtube/v3/docs/playlistItems/list)
