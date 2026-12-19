#!/usr/bin/env python3
"""Patch the Tauri-generated Android project to sign release builds.

Tauri's Android signing docs require manually adding a signingConfigs
block to the generated app/build.gradle.kts that reads
keystore.properties (written by CI from repository secrets). The
generated project (src-tauri/gen/android) is gitignored, so CI runs
this after `tauri android init` when signing secrets are present.

Kotlin DSL note (run #8 failure): do NOT write java.util.Properties()
or java.io.FileInputStream(...) in the injected block. Inside a Gradle
Kotlin DSL script `java` resolves to the JavaPluginExtension accessor
(project.java), shadowing the java.* packages, so compilation fails
with "unresolved reference 'util'/'io'". Use an explicit
`import java.util.Properties` (the Tauri template already has one) and
File.inputStream(), mirroring the template's own tauriProperties code.

Idempotent and self-repairing: re-running on an already-patched file
(including one patched with the old broken fully-qualified snippet)
leaves exactly one correct signing block.
"""
import pathlib
import re
import sys

GRADLE = pathlib.Path("src-tauri/gen/android/app/build.gradle.kts")
MARKER = "stanpress-signing"
IMPORT = "import java.util.Properties"

SIGNING_BLOCK = """
// stanpress-signing: release signing from keystore.properties (CI secrets)
val keystoreProperties = Properties().apply {
    val propFile = rootProject.file("keystore.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}
android {
    signingConfigs {
        create("release") {
            keyAlias = keystoreProperties["keyAlias"] as String
            keyPassword = keystoreProperties["keyPassword"] as String
            storeFile = file(keystoreProperties["storeFile"] as String)
            storePassword = keystoreProperties["password"] as String
        }
    }
    buildTypes {
        getByName("release") {
            signingConfig = signingConfigs.getByName("release")
        }
    }
}
"""


def ensure_import(text: str) -> str:
    if re.search(r"(?m)^import java\.util\.Properties\s*$", text):
        return text
    # Imports must precede the plugins block in Kotlin DSL; insert after
    # any existing import lines, else at the very top of the file.
    imports = list(re.finditer(r"(?m)^import .*$", text))
    if imports:
        pos = imports[-1].end()
        return text[:pos] + "\n" + IMPORT + text[pos:]
    return IMPORT + "\n\n" + text


def strip_existing_block(text: str) -> str:
    """Remove a previously injected signing block (old or new form)."""
    idx = text.find("// " + MARKER)
    if idx == -1:
        return text
    # The block is always appended at end of file; drop from its comment
    # line to EOF. Guard: only if nothing but the block follows.
    tail = text[idx:]
    if "signingConfigs" in tail and "keystoreProperties" in tail:
        return text[:idx].rstrip() + "\n"
    return text


def main() -> int:
    if not GRADLE.exists():
        print(f"error: {GRADLE} not found — run `tauri android init` first", file=sys.stderr)
        return 1
    original = GRADLE.read_text()
    text = ensure_import(strip_existing_block(original))
    text = text.rstrip() + "\n" + SIGNING_BLOCK
    if text == original:
        print("already patched")
        return 0
    GRADLE.write_text(text)
    print(f"patched {GRADLE} with release signing config")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
