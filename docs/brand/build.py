#!/usr/bin/env python3
"""Draws Crit's logo files, the desktop app's icons and header logo, and the site's favicons and header logo.

Run from the repository root: python3 docs/brand/build.py
The SVGs need nothing; the PNG and ICO files need rsvg-convert and ImageMagick.
"""
import math
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BRAND = ROOT / "docs/brand"
ICONS = ROOT / "apps/desktop/src-tauri/icons"
SITE = ROOT / "site"
APP = ROOT / "apps/desktop/public"

RED, INK, PAPER = "#ff2d55", "#0c0d12", "#f4f4f6"
LEAN = math.tan(math.radians(15))  # the exclamation, the C's cut and the block's edge share it


def path(points):
    return "M" + " L".join(f"{x:.2f} {y:.2f}" for x, y in points) + "Z"


def block(width):
    return path([(0, 0), (width, 0), (width - 256 * LEAN, 256), (0, 256)])


def mark(left, stroke, bang, gap, top, bottom, right, stem, dot):
    """The C and its exclamation. `right` is the exclamation's right edge at `top`."""
    off = right - bang - (128 - top) * LEAN
    cut = lambda y: off - gap + (128 - y) * LEAN
    edge = lambda y: off + (128 - y) * LEAN
    c = [
        (left, top), (cut(top), top), (cut(top + stroke), top + stroke),
        (left + stroke, top + stroke), (left + stroke, bottom - stroke),
        (cut(bottom - stroke), bottom - stroke), (cut(bottom), bottom), (left, bottom),
    ]
    s = [(edge(top), top), (edge(top) + bang, top),
         (edge(top + stem) + bang, top + stem), (edge(top + stem), top + stem)]
    d = [(edge(bottom - dot), bottom - dot), (edge(bottom - dot) + bang, bottom - dot),
         (edge(bottom) + bang, bottom), (edge(bottom), bottom)]
    return " ".join(path(p) for p in (c, s, d))


# The logo's symbol: 28 units of red on every side of the mark.
WIDE = 228 + 48 * LEAN + 28
SYMBOL = mark(28, 40, 40, 22, 48, 208, 228, 100, 42)
# The icon: the same block in a square, for slots that are square.
ICON = mark(26, 40, 40, 22, 48, 208, 256 - 48 * LEAN - 26, 100, 42)
# The small cut, for 48px and under: heavier strokes, a wider gap, less margin.
SMALL = mark(22, 46, 46, 30, 40, 216, 256 - 40 * LEAN - 20, 108, 48)


def word(x, y=0.0, k=1.0):
    """CRIT, 376 wide and 160 tall at k=1, its top left at (x, y + 48k)."""
    c = [(14, 48), (84, 48), (98, 62), (98, 104), (60, 104), (60, 84), (38, 84), (38, 172),
         (60, 172), (60, 152), (98, 152), (98, 194), (84, 208), (14, 208), (0, 194), (0, 62)]
    leg = 62 * LEAN  # the R's leg leans as the exclamation does
    r = [(0, 48), (88, 48), (102, 62), (102, 132), (88, 146), (102 - leg, 146), (102, 208),
         (62, 208), (62 - leg, 146), (38, 146), (38, 208), (0, 208)]
    bowl = [(38, 84), (66, 84), (66, 110), (38, 110)]
    i = [(0, 48), (38, 48), (38, 208), (0, 208)]
    t = [(0, 48), (96, 48), (96, 84), (67, 84), (67, 208), (29, 208), (29, 84), (0, 84)]
    letters = [(0, c), (112, r), (112, bowl), (228, i), (280, t)]
    return " ".join(path([(x + (dx + px) * k, y + py * k) for px, py in pts]) for dx, pts in letters)


def svg(width, height, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.2f} {height:.2f}">'
            f"<title>Crit</title>{body}</svg>\n")


def fill(colour, d, rule=""):
    return f'<path fill="{colour}"{rule} d="{d}"/>'


EVENODD = ' fill-rule="evenodd"'


def symbol(width, m, one=None):
    if one:  # one colour: the mark is a hole in the block
        return fill(one, f"{block(width)} {m}", EVENODD)
    return fill(RED, block(width)) + fill(PAPER, m)


def horizontal(word_colour, one=None):
    return svg(WIDE + 44 + 376, 256, symbol(WIDE, SYMBOL, one) + fill(one or word_colour, word(WIDE + 44), EVENODD))


def stacked(word_colour):
    k = WIDE / 376
    return svg(WIDE, 256 + 32 + 160 * k,
               symbol(WIDE, SYMBOL) + fill(word_colour, word(0, 256 + 32 - 48 * k, k), EVENODD))


def write_svgs():
    files = {
        "crit-symbol.svg": svg(WIDE, 256, symbol(WIDE, SYMBOL)),
        "crit-symbol-black.svg": svg(WIDE, 256, symbol(WIDE, SYMBOL, "#000000")),
        "crit-symbol-white.svg": svg(WIDE, 256, symbol(WIDE, SYMBOL, "#ffffff")),
        "crit-icon.svg": svg(256, 256, symbol(256, ICON)),
        "crit-icon-small.svg": svg(256, 256, symbol(256, SMALL)),
        "crit-wordmark.svg": svg(376, 160, fill(INK, word(0, -48), EVENODD)),
        "crit-wordmark-on-dark.svg": svg(376, 160, fill(PAPER, word(0, -48), EVENODD)),
        "crit-horizontal.svg": horizontal(INK),
        "crit-horizontal-on-dark.svg": horizontal(PAPER),
        "crit-horizontal-black.svg": horizontal(None, "#000000"),
        "crit-horizontal-white.svg": horizontal(None, "#ffffff"),
        "crit-stacked.svg": stacked(INK),
        "crit-stacked-on-dark.svg": stacked(PAPER),
    }
    for name, text in files.items():
        (BRAND / name).write_text(text)
    (ICONS / "source.svg").write_text(files["crit-icon.svg"])
    (SITE / "favicon.svg").write_text(files["crit-icon-small.svg"])
    # The header of the app and of the site: both are dark.
    APP.mkdir(exist_ok=True)
    (APP / "logo.svg").write_text(files["crit-horizontal-on-dark.svg"])
    (SITE / "logo.svg").write_text(files["crit-horizontal-on-dark.svg"])


def png(source, size, out):
    subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), str(source), "-o", str(out)], check=True)


def ico(sizes, out):
    """An ICO whose sizes up to 48px use the small cut."""
    with tempfile.TemporaryDirectory() as tmp:
        frames = []
        for size in sizes:
            frame = Path(tmp) / f"{size}.png"
            png(BRAND / ("crit-icon-small.svg" if size <= 48 else "crit-icon.svg"), size, frame)
            frames.append(str(frame))
        subprocess.run(["magick", *frames, str(out)], check=True)


def write_rasters():
    png(BRAND / "crit-icon-small.svg", 32, ICONS / "32x32.png")
    png(BRAND / "crit-icon.svg", 128, ICONS / "128x128.png")
    png(BRAND / "crit-icon.svg", 256, ICONS / "128x128@2x.png")
    png(BRAND / "crit-icon.svg", 512, ICONS / "icon.png")
    ico([16, 24, 32, 48, 64, 256], ICONS / "icon.ico")
    ico([16, 32, 48], SITE / "favicon.ico")
    # Phones round the corners themselves, so the touch icon is a full red square.
    with tempfile.TemporaryDirectory() as tmp:
        touch = Path(tmp) / "touch.svg"
        touch.write_text(svg(256, 256, f'<rect width="256" height="256" fill="{RED}"/>' + fill(PAPER, ICON)))
        png(touch, 180, SITE / "apple-touch-icon.png")


if __name__ == "__main__":
    write_svgs()
    write_rasters()
