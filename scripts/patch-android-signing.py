#!/usr/bin/env python3
"""Patch the Tauri-generated Android project to sign release builds.

Tauri's Android signing docs require manually adding a signingConfigs
block to the generated app/build.gradle.kts that reads
keystore.properties (written by CI from repository secrets). The
generated project (src-tauri/gen/android) is gitignored, so CI runs
this after `tauri android init` when signing secrets are present.
Idempotent: exits cleanly if already patched.
"""
import pathlib
import sys

GRADLE = pathlib.Path("src-tauri/gen/android/app/build.gradle.kts")
MARKER = "stanpress-signing"

SIGNING_BLOCK = """
// stanpress-signing: release signing from keystore.properties (CI secrets)
val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = java.util.Properties()
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(java.io.FileInputStream(keystorePropertiesFile))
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


def main() -> int:
    if not GRADLE.exists():
        print(f"error: {GRADLE} not found — run `tauri android init` first", file=sys.stderr)
        return 1
    text = GRADLE.read_text()
    if MARKER in text:
        print("already patched")
        return 0
    GRADLE.write_text(text.rstrip() + "\n" + SIGNING_BLOCK)
    print(f"patched {GRADLE} with release signing config")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
