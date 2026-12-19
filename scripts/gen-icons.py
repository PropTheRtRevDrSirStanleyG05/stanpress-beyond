#!/usr/bin/env python3
"""Generate the StanPress Beyond app icons deterministically.

Mark: a bold geometric "S" (StanPress) in white with an amber
"beyond" chevron, on a dark navy rounded square (STANBEYOND-ish).
Rendered from signed-distance fields with analytic anti-aliasing, so
every size is crisp and byte-for-byte reproducible.

Pure standard library only (struct/zlib/math): CI runs this with a
bare `python3 scripts/gen-icons.py` and no Pillow install step, so it
must never grow third-party dependencies.

Outputs (src-tauri/icons/, matching tauri.conf.json bundle.icon):
    32x32.png, 128x128.png, 128x128@2x.png (256), icon.png (512),
    icon.ico (multi-size PNG-compressed ICO: 16/32/48/64/128/256)
"""
import math
import pathlib
import struct
import zlib

# ---------------------------------------------------------------- palette
BG_TOP = (27, 42, 94)      # #1B2A5E deep navy, top-left
BG_BOTTOM = (8, 13, 34)    # #080D22 near-black navy, bottom-right
FG = (245, 247, 252)       # near-white S
ACCENT = (255, 176, 32)    # #FFB020 amber chevron


def _clamp01(v):
    return 0.0 if v < 0.0 else 1.0 if v > 1.0 else v


def _coverage(dist, pixel):
    """Analytic AA: signed distance (in unit space) -> coverage 0..1."""
    return _clamp01(0.5 - dist / pixel)


def _arc_dist(x, y, cx, cy, radius, half_width, start_deg, sweep_deg):
    """Signed distance to a thick circular arc (round caps).

    Angles in degrees, y-down screen space (atan2(dy, dx)); the arc runs
    from start_deg by sweep_deg (negative sweeps run the other way).
    """
    dx, dy = x - cx, y - cy
    d_center = math.hypot(dx, dy)
    ang = math.degrees(math.atan2(dy, dx))
    if sweep_deg >= 0:
        inside = (ang - start_deg) % 360.0 <= sweep_deg
    else:
        inside = (start_deg - ang) % 360.0 <= -sweep_deg
    if inside:
        return abs(d_center - radius) - half_width
    # Outside the sweep: distance to the nearer round cap (arc endpoint).
    best = None
    for a_deg in (start_deg, start_deg + sweep_deg):
        a = math.radians(a_deg)
        ex, ey = cx + radius * math.cos(a), cy + radius * math.sin(a)
        d = math.hypot(x - ex, y - ey) - half_width
        if best is None or d < best:
            best = d
    return best


def _segment_dist(x, y, ax, ay, bx, by, half_width):
    vx, vy = bx - ax, by - ay
    t = ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)
    t = 0.0 if t < 0.0 else 1.0 if t > 1.0 else t
    return math.hypot(x - (ax + t * vx), y - (ay + t * vy)) - half_width


def _rounded_square_dist(x, y, half, radius):
    qx = abs(x - 0.5) - (half - radius)
    qy = abs(y - 0.5) - (half - radius)
    outside = math.hypot(max(qx, 0.0), max(qy, 0.0))
    inside = min(max(qx, qy), 0.0)
    return outside + inside - radius


def _s_dist(x, y):
    """Bold geometric S: two thick arcs meeting at the centre.

    Upper bowl centre (0.435, 0.355), lower bowl centre (0.435, 0.645),
    bowl radius 0.145, stroke 0.105. Each arc sweeps 245 degrees so
    the terminals tuck in like a printed S; the bowls overlap at the
    middle, forming the S spine. Shifted left to leave room for the
    chevron. (180-degree rotational symmetry between the two bowls.)
    """
    half_w = 0.0525
    upper = _arc_dist(x, y, 0.435, 0.355, 0.145, half_w, -55.0, -245.0)
    lower = _arc_dist(x, y, 0.435, 0.645, 0.145, half_w, -120.0, 245.0)
    return min(upper, lower)


def _chevron_dist(x, y):
    """Amber 'beyond' chevron (>) right of the S, round caps/joins."""
    half_w = 0.037
    d1 = _segment_dist(x, y, 0.685, 0.615, 0.82, 0.50, half_w)
    d2 = _segment_dist(x, y, 0.82, 0.50, 0.685, 0.385, half_w)
    return min(d1, d2)


def render_rgba(size):
    """Render the icon at `size`x`size`, returning raw RGBA scanlines."""
    pixel = 1.0 / size
    rows = []
    for j in range(size):
        y = (j + 0.5) / size
        row = bytearray()
        for i in range(size):
            x = (i + 0.5) / size
            # Tile (transparent outside the rounded square).
            tile = _coverage(_rounded_square_dist(x, y, 0.5, 0.22), pixel)
            if tile <= 0.0:
                row += b"\x00\x00\x00\x00"
                continue
            # Diagonal navy gradient.
            t = _clamp01((x + y) * 0.5)
            r = BG_TOP[0] + (BG_BOTTOM[0] - BG_TOP[0]) * t
            g = BG_TOP[1] + (BG_BOTTOM[1] - BG_TOP[1]) * t
            b = BG_TOP[2] + (BG_BOTTOM[2] - BG_TOP[2]) * t
            # Amber chevron, then white S on top.
            cov = _coverage(_chevron_dist(x, y), pixel)
            if cov > 0.0:
                r += (ACCENT[0] - r) * cov
                g += (ACCENT[1] - g) * cov
                b += (ACCENT[2] - b) * cov
            cov = _coverage(_s_dist(x, y), pixel)
            if cov > 0.0:
                r += (FG[0] - r) * cov
                g += (FG[1] - g) * cov
                b += (FG[2] - b) * cov
            row += bytes((int(r + 0.5), int(g + 0.5), int(b + 0.5),
                          int(tile * 255 + 0.5)))
        rows.append(b"\x00" + bytes(row))
    return b"".join(rows)


def png_bytes(size):
    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data
                + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)  # RGBA
    idat = zlib.compress(render_rgba(size), 9)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", idat) + chunk(b"IEND", b""))


def ico_bytes(sizes=(16, 32, 48, 64, 128, 256)):
    """Multi-size ICO with PNG-compressed entries (Vista+ / Tauri)."""
    images = [(s, png_bytes(s)) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = len(header) + 16 * len(images)
    entries = b""
    for size, img in images:
        dim = 0 if size >= 256 else size  # 0 means 256 in ICO entries
        entries += struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32,
                               len(img), offset)
        offset += len(img)
    return header + entries + b"".join(img for _, img in images)


def main():
    out = pathlib.Path(__file__).resolve().parent.parent / "src-tauri" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    for name, size in [("32x32.png", 32), ("128x128.png", 128),
                       ("128x128@2x.png", 256), ("icon.png", 512)]:
        (out / name).write_bytes(png_bytes(size))
        print(f"wrote {name} ({size}x{size})")
    (out / "icon.ico").write_bytes(ico_bytes())
    print("wrote icon.ico (16/32/48/64/128/256)")
    print("icons written to", out)


if __name__ == "__main__":
    main()
