#!/usr/bin/env python3
"""Allow cleartext HTTP only to loopback in the generated Android project.

The bundled WordPress Playground is served by the app itself on
http://127.0.0.1:5400 (secure context + Service Workers). Release builds
set usesCleartextTraffic=false, which can block that iframe in the
Android WebView. This adds a network security config permitting
cleartext solely for 127.0.0.1/localhost; everything else stays
HTTPS-only. Run after `tauri android init` (gen/android is generated,
not committed). Idempotent.
"""
import pathlib
import sys

root = pathlib.Path("src-tauri/gen/android/app/src/main")
manifest = root / "AndroidManifest.xml"
if not manifest.exists():
    sys.exit(f"missing {manifest} — run tauri android init first")

xml_dir = root / "res" / "xml"
xml_dir.mkdir(parents=True, exist_ok=True)
(xml_dir / "network_security_config.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    "<network-security-config>\n"
    '    <domain-config cleartextTrafficPermitted="true">\n'
    "        <domain includeSubdomains=\"false\">127.0.0.1</domain>\n"
    "        <domain includeSubdomains=\"false\">localhost</domain>\n"
    "    </domain-config>\n"
    '    <base-config cleartextTrafficPermitted="false" />\n'
    "</network-security-config>\n"
)

text = manifest.read_text()
if "networkSecurityConfig" not in text:
    text = text.replace(
        'android:usesCleartextTraffic="${usesCleartextTraffic}">',
        'android:usesCleartextTraffic="${usesCleartextTraffic}"\n'
        '        android:networkSecurityConfig="@xml/network_security_config">',
        1,
    )
    if "networkSecurityConfig" not in text:
        sys.exit("could not patch AndroidManifest.xml (layout changed?)")
    manifest.write_text(text)
print("loopback cleartext config installed")
