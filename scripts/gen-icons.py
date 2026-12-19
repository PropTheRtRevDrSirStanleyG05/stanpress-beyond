#!/usr/bin/env python3
"""Generate placeholder StanPress Beyond icons (Stanley can replace branding).
Exists so CI can regenerate binary icons if they are absent from a checkout."""
import struct, zlib, pathlib
def png(size, rgb=(24, 60, 120)):
    raw = b"".join(b"\x00" + bytes(rgb) * size for _ in range(size))
    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))
out = pathlib.Path(__file__).resolve().parent.parent / "src-tauri" / "icons"
out.mkdir(parents=True, exist_ok=True)
for name, size in [("32x32.png",32),("128x128.png",128),("128x128@2x.png",256),("icon.png",512)]:
    (out/name).write_bytes(png(size))
img = png(256)
ico = struct.pack("<HHH",0,1,1)+struct.pack("<BBBBHHII",0,0,0,0,1,32,len(img),6+16)+img
(out/"icon.ico").write_bytes(ico)
print("icons written to", out)
