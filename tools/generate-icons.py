"""Generate the PNG PWA icons and the favicon without third-party dependencies.

Run:  python tools/generate-icons.py
"""

import math
import struct
import zlib
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parents[1] / "icons"

BACKGROUND = (16, 19, 26)
TOP = (243, 221, 196)
BOTTOM = (87, 52, 40)
RING = (250, 248, 244)


def lerp(a, b, t):
    return a + (b - a) * t


def rounded_rect_alpha(x, y, size, radius):
    dx = max(abs(x - size / 2) - (size / 2 - radius), 0)
    dy = max(abs(y - size / 2) - (size / 2 - radius), 0)
    distance = math.hypot(dx, dy)
    return int(max(0, min(1, radius + 0.5 - distance)) * 255)


def chunk(tag, data):
    return (
        struct.pack(">I", len(data))
        + tag
        + data
        + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


def render_png(size):
    center = size / 2
    disc_radius = size * (150 / 512)
    ring_outer = size * (86 / 512)
    ring_inner = size * (70 / 512)
    dot_radius = size * (11 / 512)
    corner_radius = size * (112 / 512)

    scanlines = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            alpha = rounded_rect_alpha(x, y, size, corner_radius)
            r, g, b = BACKGROUND

            distance = math.hypot(x - center, y - center)
            if distance <= disc_radius:
                t = max(0, min(1, (y - (center - disc_radius)) / (2 * disc_radius)))
                r, g, b = (int(lerp(TOP[i], BOTTOM[i], t)) for i in range(3))
                shade = 1 - 0.12 * (distance / disc_radius)
                r, g, b = (int(c * shade) for c in (r, g, b))

            if ring_inner <= distance <= ring_outer or distance <= dot_radius:
                r, g, b = RING

            row.extend((r, g, b, alpha))
        scanlines.append(bytes(row))

    raw = b"".join(b"\x00" + line for line in scanlines)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    return png


def render_ico(sizes):
    """Build a multi-resolution ICO with PNG-compressed images."""
    images = [(size, render_png(size)) for size in sizes]
    offset = 6 + 16 * len(images)
    entries = bytearray()
    payload = bytearray()

    for size, png in images:
        entries.extend(struct.pack(
            "<BBBBHHII", size, size, 0, 0, 1, 32, len(png), offset,
        ))
        payload.extend(png)
        offset += len(png)

    return struct.pack("<HHH", 0, 1, len(images)) + bytes(entries) + bytes(payload)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    (OUT_DIR / "icon-192.png").write_bytes(render_png(192))
    (OUT_DIR / "icon-512.png").write_bytes(render_png(512))
    print("wrote icons/icon-192.png and icons/icon-512.png")

    favicon = OUT_DIR.parent / "favicon.ico"
    favicon.write_bytes(render_ico([16, 32, 48]))
    print(f"wrote {favicon} (16, 32, 48)")


if __name__ == "__main__":
    main()
