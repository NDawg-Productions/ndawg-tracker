#!/usr/bin/env python3
"""Generate simple PNG icons for Ndawg Tracker. No third-party image libraries."""

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "icons"


def chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_png(path: Path, size: int, rgba: bytes) -> None:
    raw = b"".join(b"\x00" + rgba[y * size * 4 : (y + 1) * size * 4] for y in range(size))
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def lerp(a, b, t):
    return a + (b - a) * t


def draw(size: int) -> bytes:
    px = bytearray(size * size * 4)
    cx = cy = (size - 1) / 2
    radius = size * 0.46

    def setp(x, y, r, g, b, a=255):
        if 0 <= x < size and 0 <= y < size:
            i = (y * size + x) * 4
            px[i : i + 4] = bytes((r, g, b, a))

    for y in range(size):
        for x in range(size):
            dx = x - cx
            dy = y - cy
            dist = math.hypot(dx, dy)
            # rounded square mask
            edge = size * 0.08
            qx = abs(dx) - (size * 0.42)
            qy = abs(dy) - (size * 0.42)
            outside = math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - edge
            if outside > 1.2:
                setp(x, y, 0, 0, 0, 0)
                continue
            alpha = 255 if outside < -0.4 else int(255 * (1.2 - outside) / 1.6)
            # deep charcoal with a warm vignette
            t = min(1.0, dist / (size * 0.55))
            r = int(lerp(22, 11, t))
            g = int(lerp(26, 13, t))
            b = int(lerp(32, 16, t))
            setp(x, y, r, g, b, alpha)

    # gold ring
    ring_r = size * 0.30
    ring_w = max(2.0, size * 0.035)
    for y in range(size):
        for x in range(size):
            d = abs(math.hypot(x - cx, y - cy) - ring_r)
            if d < ring_w:
                fade = 1 - d / ring_w
                i = (y * size + x) * 4
                if px[i + 3] == 0:
                    continue
                px[i] = int(lerp(px[i], 212, fade))
                px[i + 1] = int(lerp(px[i + 1], 176, fade))
                px[i + 2] = int(lerp(px[i + 2], 106, fade))

    # stylized N
    stroke = max(2, int(size * 0.055))
    left = int(size * 0.36)
    right = int(size * 0.64)
    top = int(size * 0.34)
    bot = int(size * 0.66)

    def stamp(x, y):
        for oy in range(-stroke // 2, stroke // 2 + 1):
            for ox in range(-stroke // 2, stroke // 2 + 1):
                if ox * ox + oy * oy <= (stroke / 2) ** 2:
                    setp(x + ox, y + oy, 243, 239, 230, 255)

    for y in range(top, bot + 1):
        stamp(left, y)
        stamp(right, y)
    steps = bot - top
    for i in range(steps + 1):
        x = int(left + (right - left) * (i / steps))
        y = top + i
        stamp(x, y)

    return bytes(px)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, size in (
        ("icon-192.png", 192),
        ("icon-512.png", 512),
        ("apple-touch-icon.png", 180),
        ("favicon-32.png", 32),
    ):
        write_png(OUT / name, size, draw(size))
        print(f"wrote {name}")


if __name__ == "__main__":
    main()
