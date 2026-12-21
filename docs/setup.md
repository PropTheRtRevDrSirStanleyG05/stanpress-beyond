# StanPress Beyond — Setup Guide

Step-by-step setup for GitHub sign-in (Device Flow or PAT), Internet
Archive, BYOK AI endpoints, and MCP servers. Nothing here requires
sharing a secret with anyone: the app only ever talks to the services
you configure, from your own device.

---

## 1. GitHub sign-in

StanPress Beyond needs access to the repositories holding your static
sites. There are two ways in; Device Flow is the normal one.

### Option A — OAuth Device Flow (recommended)

Device Flow is built for apps that can't keep a client secret (desktop
and mobile apps): you approve sign-in in your browser with a short
code, and no secret ever ships inside the app.

**Already registered — no setup needed.** The official **StanPress
Beyond** GitHub OAuth App is registered with Device Flow enabled, and
its public Client ID (`Ov23liNmhEnKEPlZhkzi`) is built into the app as
the default. A client ID is a public identifier, not a secret, and
Device Flow uses no client secret — so there is nothing to configure
and no secret shipped in the app. Just sign in (below).

**Advanced / self-hosters — use your own OAuth App instead:** if you
fork or self-host StanPress Beyond and want sign-ins to run under your
own app (your name on the GitHub authorization screen, your own
revocation/rate-limit surface), register one and paste its Client ID
over the built-in default in the GitHub screen's **OAuth App client
ID** field (clearing the field restores the built-in default):

1. Go to <https://github.com/settings/developers>.
2. Click **OAuth Apps → New OAuth App**.
3. Fill in:
   - **Application name:** e.g. `StanPress Beyond (your fork)`
   - **Homepage URL:** your repository URL
   - **Authorization callback URL:** not used by Device Flow; enter the
     homepage URL again (GitHub requires a value).
4. Click **Register application**.
5. On the app's settings page, tick **Enable Device Flow** and save.
6. Copy the **Client ID** into the app field above.
7. **Do not** generate or ship a client secret. Device Flow doesn't use
   one, and a secret embedded in a distributed app is not secret.

**Signing in (every user):**

1. In StanPress Beyond, choose **Sign in with GitHub**.
2. The app shows a short user code and opens
   <https://github.com/login/device> (or shows the URL to open).
3. Enter the code, review the requested scopes, and click
   **Authorize**.
4. The app polls GitHub, receives your access token, and stores it in
   the OS secure storage. You're signed in.

Requested scopes are kept minimal: repository access for the static
sites you edit (plus identity/read basics). Revoke access any time at
<https://github.com/settings/applications>.

### Option B — Fine-grained Personal Access Token (PAT)

Use this if Device Flow is unavailable or you want to scope access to
specific repositories.

1. Go to <https://github.com/settings/personal-access-tokens/new>
   (Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token).
2. Name it e.g. `StanPress Beyond`, set an expiration you're
   comfortable with.
3. **Repository access:** select **Only select repositories** and pick
   your static-site repo(s).
4. **Permissions → Repository permissions:** set
   **Contents: Read and write** (needed to pull and atomically push).
   Leave everything else at **No access** unless a feature asks for it.
5. Generate the token and copy it immediately — GitHub shows it once.
6. In StanPress Beyond, choose **Use a personal access token** and
   paste it. It is stored in OS secure storage, never in the repo.

A classic PAT with the `repo` scope also works, but fine-grained is
strongly preferred: it can be limited to exactly your site repos.

> Never commit a token to git. `.gitignore` blocks common secret files,
> but a token pasted into a committed file is compromised — revoke it
> and make a new one.

---

## 2. Internet Archive (media upload + hotlink)

Media uploaded through the app goes to **your own** Internet Archive
item and is hotlinked into your pages, keeping large binaries out of
git.

1. Create a free account at <https://archive.org/account/signup> if you
   don't have one, and verify your email.
2. While signed in to archive.org, manually create/view your S3 keys at
   <https://archive.org/account/s3.php>.
3. In StanPress Beyond, open **Settings → Internet Archive**, choose
   **Enter keys manually**, and enter the access key and secret key.
   The app stores them using the platform's secure credential store,
   never in a project file. Desktop uses the OS credential store;
   Android uses an Android Keystore-backed keyring. There is no
   insecure file fallback. If an older installation has legacy file
   credentials, migration occurs only after secure storage is verified
   by saving and reading the credentials; the old file is then removed.
4. Uploads use the IA S3 HTTPS API with
   `Authorization: LOW <access>:<secret>`.
5. Uploads create/update an item under your account; the app inserts
   the item's `https://archive.org/download/<item>/<file>` URL into
   your content.

Treat the secret key like a password: anyone with it can upload as you.
Revoke/rotate it from the same archive.org page if it leaks. IA's
official guides: [get IA credentials](https://archive.org/developers/tutorial-get-ia-credentials.html)
and [IA-S3 API](https://archive.org/developers/ias3.html).

Note: items on the Internet Archive are public by default, and IA's
terms apply to what you upload. Don't upload anything you don't have
the rights to publish.

---

## 3. BYOK AI endpoints

Bring your own key: the app sends requests directly from your device
to the endpoint you configure. No key is bundled, proxied, or shared.

In **Settings → AI**, pick a provider (or "OpenAI-compatible" for
anything else) and fill in base URL + API key + model.

| Provider | Base URL | API key | Example models |
| --- | --- | --- | --- |
| LM Studio (local) | `http://localhost:1234/v1` | any non-empty string (e.g. `lm-studio`) | whatever model you loaded |
| Ollama (local) | `http://localhost:11434/v1` | any non-empty string (e.g. `ollama`) | e.g. `llama3.1` |
| OpenRouter | `https://openrouter.ai/api/v1` | your OpenRouter key (`sk-or-…`) | any model slug from openrouter.ai/models |
| Gemini | Google AI Studio / Gemini API endpoint | your Gemini API key | e.g. a current `gemini-…` model |

Notes:

- **Local endpoints (LM Studio/Ollama)** work on desktop where the
  server runs on the same machine. On Android, `localhost` is the
  phone — point the base URL at your computer's LAN address instead,
  and make sure the server is listening on the network (LM Studio:
  enable "Serve on Local Network"; Ollama: `OLLAMA_HOST=0.0.0.0`).
  Only do this on a network you trust.
- Cloud keys are billed to **your** account with that provider. Check
  their pricing/terms; the app can't spend beyond what your key allows.
- Keys are stored in OS secure storage and only sent to the endpoint
  you configured.

---

## 4. MCP servers

StanPress Beyond can call tools from Model Context Protocol (MCP)
servers you configure.

### HTTP / SSE (all platforms, including Android)

For a remote or locally-hosted MCP server exposing HTTP/SSE:

```json
{
  "mcpServers": {
    "my-server": {
      "type": "sse",
      "url": "https://example.com/mcp/sse",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

(Streamable-HTTP servers use `"type": "http"` with their endpoint URL
instead.) Add entries like this in **Settings → MCP**, one per server.
Only connect to servers you trust — their tools run with the access
you grant in the app.

### stdio (desktop only: Windows/Linux)

Stdio MCP servers are local processes the app spawns, so they are
**desktop-only** — Android cannot spawn them.

```json
{
  "mcpServers": {
    "filesystem": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/allowed/folder"]
    }
  }
}
```

The command must be installed on your machine (`npx`, `uvx`, a local
binary, …). A stdio server runs as your user with your permissions —
only configure servers whose code you trust, and scope filesystem-style
servers to the narrowest folder that works.

---

## 5. Android release signing (maintainers / CI)

CI builds an unsigned or debug-signed APK until signing secrets exist.
To produce a distributable, upgradeable APK:

1. Create a keystore (keep it backed up and **never commit it** —
   losing it means users can't upgrade in place):

   ```bash
   keytool -genkeypair -v -keystore stanpress-beyond.jks \
     -alias stanpress-beyond -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Add these GitHub repository secrets
   (Settings → Secrets and variables → Actions):
   - `ANDROID_KEYSTORE_BASE64` — `base64 -w0 stanpress-beyond.jks`
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS` (e.g. `stanpress-beyond`)
   - `ANDROID_KEY_PASSWORD`
3. Re-run the Release workflow; it writes `keystore.properties` from
   the secrets (gitignored) and signs the APK.
