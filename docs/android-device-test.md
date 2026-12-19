# Android real-device test — local folder (SAF) import / save-back

Purpose: prove on a real Android phone that StanPress Beyond can open a
static-site folder with the system folder picker (Storage Access
Framework), edit it, save back to that same folder, and keep access
after the app is force-stopped and reopened (persistable URI
permission). This is the one check CI and headless QA cannot do.

Build under test: Release artifacts run #6,
https://github.com/PropTheRtRevDrSirStanleyG05/stanpress-beyond/actions/runs/50493144165
(commit `4e3ee72`). No tag/release — artifacts only.

## 1. Download and install the APK

1. On the phone, open the run link above in Chrome and sign in to
   GitHub as PropTheRtRevDrSirStanleyG05 (artifacts require sign-in).
2. Scroll to **Artifacts** at the bottom of the run page and tap
   **android-apk** to download it. It arrives as a `.zip`
   (about 370 MB — use Wi-Fi).
3. Open the downloaded zip in the Files app and extract it, then tap
   the `.apk` inside.
4. Android will warn about installing from this source. Allow
   **Install unknown apps** for Chrome/Files when prompted, then tap
   **Install**. Play Protect may ask to scan — let it.
5. This is a **debug-signed** build (release signing still needs the
   keystore secrets). It installs as its own app, not from Play, and
   will not auto-update. If a previous debug build is already
   installed and Android refuses with a signature conflict, uninstall
   the old one first, then install.

Success: StanPress Beyond opens to the Sites screen with the
"Local site — no GitHub needed" card.

## 2. Make a test site folder

1. In the Files app, create a folder named `stanpress-test-site`
   (e.g. in Internal storage / Documents).
2. Put three files in it:
   - `index.html` — any small page with a heading you will recognize,
     e.g. `<h1>SAF test</h1>` plus a link to `style.css`.
   - `style.css` — one rule, e.g. `h1 { color: navy; }`.
   - One image (any `.png`/`.jpg` from the phone).
3. Optional but useful: a fourth file `keep.txt` that you will NOT
   edit — it proves save-back never deletes unrelated files.

## 3. Open the folder in StanPress

1. StanPress Beyond → **Sites** → **Open local folder**.
2. The Android system folder picker opens. Navigate to
   `stanpress-test-site`, tap **Use this folder**, then **Allow**
   when Android asks to give StanPress Beyond access.
3. Back in the app, the site appears labeled **Local — no GitHub**.

Success: the Editor lists `index.html`, `style.css`, and the image;
the image shows the "kept byte-for-byte" notice instead of an
editable text box. Failure looks like: picker never opens, an error
toast, or an empty file list — screenshot it and note the exact text.

## 4. Edit and save back

1. Open `index.html` in the Editor, change the heading text
   (e.g. to `SAF test — edited`), and import/keep the draft.
2. Tap **Save to folder**.
3. A confirmation lists the exact files that will be overwritten.
   Confirm.
4. Switch to the Files app, open `stanpress-test-site/index.html`,
   and verify the new heading is there. Verify `keep.txt` (if added)
   is still present and unchanged.

Success: heading changed on disk, nothing else deleted or renamed.
Failure: error toast, confirmation missing, or the file unchanged in
Files — screenshot the toast/confirmation and report the wording.

## 5. Persistable-permission check (the important one)

1. Force-stop the app: Settings → Apps → StanPress Beyond →
   **Force stop**. (Swiping it away from Recents is not enough.)
2. Reopen StanPress Beyond. The local site should still be listed.
3. Make another small edit and tap **Save to folder** again.

Success: it saves **without** showing the folder picker again — the
persisted permission survived. If the picker reappears, or you get a
"pick the folder again" error, that is a failure of this check:
screenshot it and report exactly what happened.

## 6. Optional: revoke-access check

1. In Files or Settings, revoke the folder access (Settings → Apps →
   StanPress Beyond → Permissions, or delete/rename the folder).
2. Tap **Save to folder** in the app.

Expected: a plain-language "pick the folder again" prompt, not a
crash. Re-picking the folder should restore saving.

## 7. Also worth a tap while you are in there

- **Editor → Full screen** button: Gutenberg fills the screen, and
  the overlay **Exit full screen** button (or the back gesture)
  returns. On Android this may use the maximize-in-window fallback —
  either is fine, just note which you saw.
- Open the Editor with the Gutenberg view and confirm WordPress
  actually boots on the phone (sidebar, S logo in the admin bar).
  This is the first real-device boot check.

## What to report back

- Pass/fail per numbered section above (1–5, plus 6–7 if done).
- Screenshots of: the Sites screen after import, the overwrite
  confirmation, any error toast, and the edited file in Files.
- Phone model + Android version if anything failed.

## Status

Prepared 2026-12-19 for run #6 (commit `4e3ee72`), which completed
SUCCESS on all jobs including Android (APK) 13:41:54–13:49:04 UTC;
`android-apk` artifact 369,490,145 B, expires 2027-01-18. SAF logic
is mock-tested (vitest) and the APK compile is CI-proven; the picker,
persistable permission, and write-back on real hardware are NOT
verified until this test is run.
