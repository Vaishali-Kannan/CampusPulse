"""Generate branded CampusPulse OS app icons and splash screens for Android and iOS."""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path


def _write_png(path: Path, width: int, height: int, rgb_bytes: bytes) -> None:
    """Write an RGB or RGBA PNG file using only stdlib zlib + struct."""
    path.parent.mkdir(parents=True, exist_ok=True)

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)  # 8-bit RGBA
    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)  # filter type 0
        raw.extend(rgb_bytes[y * stride : (y + 1) * stride])

    compressed = zlib.compress(bytes(raw), level=6)
    png_data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", compressed) + chunk(b"IEND", b"")
    path.write_bytes(png_data)


def _dist_point_to_segment(px: float, py: float, x1: float, y1: float, x2: float, y2: float) -> float:
    dx, dy = x2 - x1, y2 - y1
    if dx == 0 and dy == 0:
        return math.hypot(px - x1, py - y1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))


def _render_icon_rgba(size: int, round_mask: bool = False, transparent_bg: bool = False) -> bytes:
    buf = bytearray(size * size * 4)
    # Pulse polyline normalized in [0, 1]
    pts = [
        (0.18, 0.52),
        (0.32, 0.52),
        (0.40, 0.30),
        (0.50, 0.72),
        (0.60, 0.28),
        (0.68, 0.52),
        (0.82, 0.52),
    ]
    stroke_r = max(1.5, size * 0.048)

    for y in range(size):
        ny = y / max(1, size - 1)
        for x in range(size):
            nx = x / max(1, size - 1)
            idx = (y * size + x) * 4

            if round_mask:
                cx, cy = nx - 0.5, ny - 0.5
                if math.hypot(cx, cy) > 0.48:
                    buf[idx : idx + 4] = b"\x00\x00\x00\x00"
                    continue

            # Indigo (#4f46e5) -> Cyan (#06b6d4) diagonal gradient over deep slate (#020617)
            mix = (nx + ny) * 0.5
            r = int(79 * (1 - mix) + 6 * mix)
            g = int(70 * (1 - mix) + 182 * mix)
            b = int(229 * (1 - mix) + 212 * mix)
            a = 255

            if transparent_bg:
                # Only draw subtle inner badge + pulse for adaptive foreground
                dist_center = math.hypot(nx - 0.5, ny - 0.5)
                if dist_center > 0.34:
                    r, g, b, a = 0, 0, 0, 0

            # Draw crisp white pulse waveform
            min_d = 999.0
            for i in range(len(pts) - 1):
                x1, y1 = pts[i][0] * size, pts[i][1] * size
                x2, y2 = pts[i + 1][0] * size, pts[i + 1][1] * size
                d = _dist_point_to_segment(x, y, x1, y1, x2, y2)
                if d < min_d:
                    min_d = d

            if min_d <= stroke_r:
                r, g, b, a = 255, 255, 255, 255

            buf[idx] = r
            buf[idx + 1] = g
            buf[idx + 2] = b
            buf[idx + 3] = a
    return bytes(buf)


def _render_splash_rgba(width: int, height: int) -> bytes:
    buf = bytearray(width * height * 4)
    # Deep slate #020617 base
    base = bytes([2, 6, 23, 255]) * width
    for y in range(height):
        buf[y * width * 4 : (y + 1) * width * 4] = base

    # Center badge (18% of min dimension)
    badge_size = max(64, int(min(width, height) * 0.22))
    badge_rgba = _render_icon_rgba(badge_size, round_mask=True, transparent_bg=False)
    ox = (width - badge_size) // 2
    oy = (height - badge_size) // 2
    for by in range(badge_size):
        row_start = ((oy + by) * width + ox) * 4
        b_start = by * badge_size * 4
        for bx in range(badge_size):
            a = badge_rgba[b_start + bx * 4 + 3]
            if a > 0:
                buf[row_start + bx * 4 : row_start + bx * 4 + 4] = badge_rgba[b_start + bx * 4 : b_start + bx * 4 + 4]
    return bytes(buf)


def main() -> None:
    root = Path(__file__).resolve().parent.parent

    # Android mipmap icons
    android_res = root / "android" / "app" / "src" / "main" / "res"
    mipmap_sizes = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for folder, sz in mipmap_sizes.items():
        _write_png(android_res / folder / "ic_launcher.png", sz, sz, _render_icon_rgba(sz))
        _write_png(android_res / folder / "ic_launcher_round.png", sz, sz, _render_icon_rgba(sz, round_mask=True))
        _write_png(
            android_res / folder / "ic_launcher_foreground.png",
            sz,
            sz,
            _render_icon_rgba(sz, transparent_bg=True),
        )

    # Android splash drawables (compact high-res centered splash)
    splash_targets = {
        "drawable/splash.png": (480, 480),
        "drawable-port-mdpi/splash.png": (320, 480),
        "drawable-port-hdpi/splash.png": (480, 800),
        "drawable-port-xhdpi/splash.png": (720, 1280),
        "drawable-port-xxhdpi/splash.png": (960, 1600),
        "drawable-port-xxxhdpi/splash.png": (1280, 1920),
        "drawable-land-mdpi/splash.png": (480, 320),
        "drawable-land-hdpi/splash.png": (800, 480),
        "drawable-land-xhdpi/splash.png": (1280, 720),
        "drawable-land-xxhdpi/splash.png": (1600, 960),
        "drawable-land-xxxhdpi/splash.png": (1920, 1280),
    }
    for rel, (w, h) in splash_targets.items():
        target = android_res / rel
        if target.parent.exists():
            _write_png(target, w, h, _render_splash_rgba(w, h))

    # iOS AppIcon (1024x1024) + Splash (1242x1242 / 2732x2732 scaled cleanly)
    ios_assets = root / "ios" / "App" / "App" / "Assets.xcassets"
    _write_png(ios_assets / "AppIcon.appiconset" / "AppIcon-512@2x.png", 1024, 1024, _render_icon_rgba(1024))

    ios_splash_rgba = _render_splash_rgba(1024, 1024)
    for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
        _write_png(ios_assets / "Splash.imageset" / name, 1024, 1024, ios_splash_rgba)

    print("Generated branded CampusPulse OS icons and splash assets for Android and iOS.")


if __name__ == "__main__":
    main()
