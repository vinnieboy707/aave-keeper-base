#!/usr/bin/env python3
"""Render listing/assets/logo.png (512x512) with no third-party packages.

The mark is a navy rounded square, a health gauge ring (teal arc on a dark
track), and a white pulse line. Run: python3 scripts/make-logo.py
"""
import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "listing" / "assets" / "logo.png"

SIZE = 512
SS = 2  # supersampling factor
N = SIZE * SS

NAVY = (11, 31, 51)
TRACK = (30, 58, 82)
TEAL = (45, 212, 167)
WHITE = (255, 255, 255)

PULSE = [
    ((120.0, 256.0), (190.0, 256.0)),
    ((190.0, 256.0), (224.0, 196.0)),
    ((224.0, 196.0), (262.0, 326.0)),
    ((262.0, 326.0), (296.0, 256.0)),
    ((296.0, 256.0), (392.0, 256.0)),
]


def seg_dist(px, py, a, b):
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    t = ((px - ax) * dx + (py - ay) * dy) / l2
    t = 0.0 if t < 0.0 else 1.0 if t > 1.0 else t
    qx, qy = ax + t * dx, ay + t * dy
    return math.hypot(px - qx, py - qy)


def sample(x, y):
    # x, y are 0..SIZE in output coordinates.
    r = 96.0
    cx = min(max(x, r), SIZE - r)
    cy = min(max(y, r), SIZE - r)
    inside = (x - cx) ** 2 + (y - cy) ** 2 <= r * r
    if not inside:
        return (0, 0, 0, 0)
    color = NAVY
    # Gauge ring.
    dx, dy = x - 256.0, y - 256.0
    d = math.hypot(dx, dy)
    if abs(d - 150.0) <= 18.0:
        ang = math.degrees(math.atan2(dx, -dy)) % 360.0
        color = TEAL if ang <= 300.0 else TRACK
    # Pulse line on top.
    if min(seg_dist(x, y, a, b) for a, b in PULSE) <= 13.0:
        color = WHITE
    return (color[0], color[1], color[2], 255)


rows = []
for oy in range(SIZE):
    row = bytearray([0])  # filter type 0
    for ox in range(SIZE):
        acc = [0, 0, 0, 0]
        for sy in range(SS):
            for sx in range(SS):
                px = ox + (sx + 0.5) / SS
                py = oy + (sy + 0.5) / SS
                c = sample(px, py)
                acc[0] += c[0] * c[3]
                acc[1] += c[1] * c[3]
                acc[2] += c[2] * c[3]
                acc[3] += c[3]
        a = acc[3] / (SS * SS)
        if acc[3] == 0:
            row.extend((0, 0, 0, 0))
        else:
            row.extend(
                (
                    round(acc[0] / acc[3]),
                    round(acc[1] / acc[3]),
                    round(acc[2] / acc[3]),
                    round(a),
                )
            )
    rows.append(bytes(row))

raw = b"".join(rows)


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


png = b"\x89PNG\r\n\x1a\n"
png += chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0))
png += chunk(b"IDAT", zlib.compress(raw, 9))
png += chunk(b"IEND", b"")
OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_bytes(png)
print(f"wrote {OUT} ({len(png)} bytes)")
