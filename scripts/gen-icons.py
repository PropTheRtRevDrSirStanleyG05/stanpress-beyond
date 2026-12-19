#!/usr/bin/env python3
"""Generate the StanPress Beyond app icons deterministically.

Mark: the StanPress "S" badge (assets/logo.svg) — a navy disc with a
white ring, an amber arc segment breaking the ring at upper right
("beyond"), and a centred white serif-slabbed "S". The composition
evokes the familiar circular WordPress badge with an S instead of a W;
the artwork is original (authored arcs/segments, no copied paths).
Rendered from signed-distance fields with analytic anti-aliasing, so
every size is crisp and byte-for-byte reproducible. Geometry matches
assets/logo.svg (divide its 0-100 viewBox by 100) — keep them in sync.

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
FG = (245, 247, 252)       # #F5F7FC near-white ring + S
ACCENT = (255, 176, 32)    # #FFB020 amber ring arc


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


def _serif_arc_dist(x, y, cx, cy, radius, half_width, start_deg, sweep_deg,
                    serif_half_len, serif_half_width):
    """Thick arc with a flat (butt) terminal + serif slab at start_deg.

    The slab is a radial bar centred on the terminal, longer than the
    stroke is wide, so it protrudes either side like a printed serif.
    Only the start terminal gets one (the S's two outer terminals);
    the inner ends of the bowls disappear into the S spine.
    """
    dx, dy = x - cx, y - cy
    d_center = math.hypot(dx, dy)
    ang = math.degrees(math.atan2(dy, dx))
    if sweep_deg >= 0:
        inside = (ang - start_deg) % 360.0 <= sweep_deg
    else:
        inside = (start_deg - ang) % 360.0 <= -sweep_deg
    if inside:
        d = abs(d_center - radius) - half_width
    else:
        # Butt cap: distance to the radial face segment at the nearer
        # terminal (no round-cap bulge past the terminal angle).
        d = None
        for a_deg in (start_deg, start_deg + sweep_deg):
            a = math.radians(a_deg)
            ux, uy = math.cos(a), math.sin(a)
            d_face = _segment_dist(
                x, y,
                cx + (radius - half_width) * ux,
                cy + (radius - half_width) * uy,
                cx + (radius + half_width) * ux,
                cy + (radius + half_width) * uy,
                0.0)
            if d is None or d_face < d:
                d = d_face
    # Serif slab at the start terminal (union, wherever the point is).
    a = math.radians(start_deg)
    ux, uy = math.cos(a), math.sin(a)
    d_slab = _segment_dist(
        x, y,
        cx + (radius - serif_half_len) * ux,
        cy + (radius - serif_half_len) * uy,
        cx + (radius + serif_half_len) * ux,
        cy + (radius + serif_half_len) * uy,
        serif_half_width)
    return min(d, d_slab)


def _s_dist(x, y):
    """Serif-slabbed S: two thick arcs meeting at the centre.

    Upper bowl centre (0.5, 0.355), lower bowl centre (0.5, 0.645),
    bowl radius 0.145, stroke 0.105. Each arc sweeps 245 degrees so
    the terminals tuck in like a printed S; the bowls overlap at the
    middle, forming the S spine. The upper arc's start terminal is the
    S's top terminal; the lower arc is drawn from its bottom terminal
    (125 degrees) sweeping the other way, so both outer terminals get
    serif slabs. (180-degree rotational symmetry between the bowls.)
    """
    half_w = 0.0525
    serif_len = 0.065        # slab half-length (protrudes past stroke)
    serif_half_w = 0.0175    # slab half-thickness
    upper = _serif_arc_dist(x, y, 0.5, 0.355, 0.145, half_w,
                            -55.0, -245.0, serif_len, serif_half_w)
    lower = _serif_arc_dist(x, y, 0.5, 0.645, 0.145, half_w,
                            125.0, -245.0, serif_len, serif_half_w)
    return min(upper, lower)


def _ring_dist(x, y):
    """White badge ring: centre (0.5, 0.5), radius 0.415, stroke 0.045."""
    return abs(math.hypot(x - 0.5, y - 0.5) - 0.415) - 0.0225


def _accent_dist(x, y):
    """Amber arc segment over the ring, upper right (-38 to +22 deg)."""
    return _arc_dist(x, y, 0.5, 0.5, 0.415, 0.0225, -38.0, 60.0)


def render_rgba(size):
    """Render the icon at `size`x`size`, returning raw RGBA scanlines."""
    pixel = 1.0 / size
    rows = []
    for j in range(size):
        y = (j + 0.5) / size
        row = bytearray()
        for i in range(size):
            x = (i + 0.5) / size
            # Navy disc (transparent outside it).
            disc = _coverage(math.hypot(x - 0.5, y - 0.5) - 0.49, pixel)
            if disc <= 0.0:
                row += b"\x00\x00\x00\x00"
                continue
            # Diagonal navy gradient.
            t = _clamp01((x + y) * 0.5)
            r = BG_TOP[0] + (BG_BOTTOM[0] - BG_TOP[0]) * t
            g = BG_TOP[1] + (BG_BOTTOM[1] - BG_TOP[1]) * t
            b = BG_TOP[2] + (BG_BOTTOM[2] - BG_TOP[2]) * t
            # White ring + S, then the amber arc over the ring.
            cov = _coverage(min(_ring_dist(x, y), _s_dist(x, y)), pixel)
            if cov > 0.0:
                r += (FG[0] - r) * cov
                g += (FG[1] - g) * cov
                b += (FG[2] - b) * cov
            cov = _coverage(_accent_dist(x, y), pixel)
            if cov > 0.0:
                r += (ACCENT[0] - r) * cov
                g += (ACCENT[1] - g) * cov
                b += (ACCENT[2] - b) * cov
            row += bytes((int(r + 0.5), int(g + 0.5), int(b + 0.5),
                          int(disc * 255 + 0.5)))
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
