#!/usr/bin/env python3
"""Generate PWA icons with no third-party dependencies.

Draws an open book with a rising cross on a deep navy field, in warm gold and
parchment cream. Outputs the PNG sizes a PWA needs for Android and iOS.
"""
import os
import struct
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "public", "icons")

NAVY = (15, 26, 51)
NAVY_DEEP = (10, 18, 38)
CREAM = (244, 236, 216)
CREAM_SHADE = (214, 203, 178)
GOLD = (212, 166, 75)
GOLD_LIGHT = (233, 196, 120)
SPINE = (120, 96, 52)


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def rounded(x, y, w, h, radius):
    """True if pixel (x, y) is inside a rounded square of side w with corner radius."""
    rx = min(x, w - 1 - x)
    ry = min(y, h - 1 - y)
    if rx >= radius or ry >= radius:
        return True
    dx = radius - rx
    dy = radius - ry
    return dx * dx + dy * dy <= radius * radius


def draw(size, maskable=False):
    px = bytearray()
    s = size
    # When maskable, content must sit inside the safe zone (~80%), so scale down
    # the emblem and fill the whole square background (no rounded corners).
    pad = 0.0 if maskable else 0.06
    radius = 0 if maskable else int(s * 0.22)

    cx = s / 2.0
    for y in range(s):
        for x in range(s):
            # Background: vertical gradient navy
            t = y / (s - 1)
            color = lerp(NAVY, NAVY_DEEP, t)

            nx = x / s
            ny = y / s

            # Cross (drawn first so the book overlaps its base)
            # vertical bar
            v_w = 0.07
            v_top = 0.16 + (0.05 if maskable else 0)
            v_bot = 0.62
            in_vbar = (abs(nx - 0.5) < v_w) and (v_top < ny < v_bot)
            # horizontal bar
            h_h = 0.07
            h_cy = 0.30 + (0.04 if maskable else 0)
            h_half = 0.17
            in_hbar = (abs(ny - h_cy) < h_h) and (abs(nx - 0.5) < h_half)
            if in_vbar or in_hbar:
                # subtle sheen left-to-right
                color = lerp(GOLD, GOLD_LIGHT, max(0.0, min(1.0, (nx - 0.35) / 0.3)))

            # Open book: two pages forming a wide shallow V at the bottom
            by_top = 0.60
            by_bot = 0.82
            if by_top < ny < by_bot:
                span = (ny - by_top) / (by_bot - by_top)  # 0..1 downward
                half = 0.05 + 0.33 * span  # pages fan out toward the bottom
                left = 0.5 - half
                right = 0.5 + half
                if left < nx < right:
                    # spine in the middle
                    if abs(nx - 0.5) < 0.012:
                        color = SPINE
                    else:
                        page_t = (nx - left) / (right - left)
                        # page lines for texture
                        shade = CREAM if (int(ny * s) % max(1, int(s * 0.045))) > int(s * 0.012) else CREAM_SHADE
                        color = shade
                        # darken outer edges slightly for depth
                        edge = min(page_t, 1 - page_t)
                        if edge < 0.06:
                            color = lerp(CREAM_SHADE, color, edge / 0.06)

            if not maskable and not rounded(x, y, s, s, radius):
                # transparent corner
                px += bytes((0, 0, 0, 0))
            else:
                px += bytes((color[0], color[1], color[2], 255))
    return bytes(px)


def write_png(path, size, rgba):
    def chunk(tag, data):
        return (struct.pack(">I", len(data)) + tag + data +
                struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff))

    raw = bytearray()
    stride = size * 4
    for y in range(size):
        raw.append(0)  # filter type 0
        raw += rgba[y * stride:(y + 1) * stride]
    comp = zlib.compress(bytes(raw), 9)
    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    with open(path, "wb") as f:
        f.write(sig)
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", comp))
        f.write(chunk(b"IEND", b""))


def main():
    os.makedirs(OUT, exist_ok=True)
    targets = [
        ("icon-192.png", 192, False),
        ("icon-512.png", 512, False),
        ("icon-maskable-512.png", 512, True),
        ("apple-touch-icon.png", 180, True),
        ("favicon-32.png", 32, False),
    ]
    for name, size, mask in targets:
        write_png(os.path.join(OUT, name), size, draw(size, mask))
        print("wrote", name)


if __name__ == "__main__":
    main()
