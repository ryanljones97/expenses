"""Generate the app icons (PNG + SVG) with no dependencies.

Design: a white receipt (torn zigzag bottom, three text lines) on the accent
blue. Everything sits inside the central 60% so the same art works as an
Android "maskable" icon.
Run from the project root:  python3 tools/make_icons.py
"""
import struct
import zlib
from pathlib import Path

BG = (0x24, 0x56, 0xD6)
FG = (0xFF, 0xFF, 0xFF)
# Receipt in a 100x100 design space.
X0, X1, TOP, BOTTOM = 31, 69, 21, 75
TEETH, DEPTH, R = 4, 5, 4
LINES = [(38, 32, 62, 37), (38, 42, 62, 47), (38, 52, 52, 57)]  # x0, y0, x1, y1
SS = 4  # supersampling for smooth edges


def bottom_edge(x):
    """Zigzag: peaks at BOTTOM, valleys DEPTH higher."""
    period = (X1 - X0) / TEETH
    t = ((x - X0) % period) / period
    return BOTTOM - DEPTH * (1 - abs(2 * t - 1))


def in_receipt(x, y):
    if not (X0 <= x <= X1 and TOP <= y <= bottom_edge(x)):
        return False
    if y < TOP + R:  # rounded top corners
        cx = min(max(x, X0 + R), X1 - R)
        return (x - cx) ** 2 + (y - (TOP + R)) ** 2 <= R * R
    return True


def is_fg(x, y):
    return in_receipt(x, y) and not any(a <= x <= c and b <= y <= d for a, b, c, d in LINES)


def render(size):
    rows = []
    step = 100 / (size * SS)
    for py in range(size):
        row = bytearray([0])  # PNG filter: none
        for px in range(size):
            hits = 0
            for sy in range(SS):
                y = (py * SS + sy + 0.5) * step
                for sx in range(SS):
                    if is_fg((px * SS + sx + 0.5) * step, y):
                        hits += 1
            a = hits / (SS * SS)
            row += bytes(round(BG[i] * (1 - a) + FG[i] * a) for i in range(3))
        rows.append(bytes(row))
    return b"".join(rows)


def png(size):
    def chunk(kind, data):
        c = kind + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)  # 8-bit RGB
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(render(size), 9)) + chunk(b"IEND", b"")


def svg():
    period = (X1 - X0) / TEETH
    zig = " ".join(
        f"L{X1 - period * i - period / 2:g} {BOTTOM - DEPTH} L{X1 - period * (i + 1):g} {BOTTOM}" for i in range(TEETH)
    )
    receipt = (
        f'<path fill="#fff" d="M{X0} {TOP + R} Q{X0} {TOP} {X0 + R} {TOP} L{X1 - R} {TOP} Q{X1} {TOP} {X1} {TOP + R} '
        f'L{X1} {BOTTOM} {zig} Z"/>'
    )
    lines = "".join(f'<rect x="{a}" y="{b}" width="{c - a}" height="{d - b}" fill="#2456d6"/>' for a, b, c, d in LINES)
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
        f'<rect width="100" height="100" rx="22" fill="#2456d6"/>{receipt}{lines}</svg>\n'
    )


if __name__ == "__main__":
    out = Path("icons")
    out.mkdir(exist_ok=True)
    for name, size in [("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)]:
        (out / name).write_bytes(png(size))
        print("wrote", out / name)
    (out / "icon.svg").write_text(svg())
    print("wrote", out / "icon.svg")
