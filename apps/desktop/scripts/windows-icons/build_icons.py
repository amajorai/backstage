"""Builds the Windows icons of the desktop app from the brand kit SVGs.

    python apps/desktop/scripts/windows-icons/build_icons.py
    python apps/desktop/scripts/windows-icons/build_icons.py --check
    python apps/desktop/scripts/windows-icons/build_icons.py --sheet out.png

Needs Python 3.10 or later and Pillow (pip install pillow).

Writes into apps/desktop/src-tauri/icons:
  icon.ico               every size Windows asks for at 100 to 200 percent
                         scaling (taskbar, Start, Alt-Tab, title bar,
                         Explorer), each drawn on its own
  Square*Logo.png        the Windows tile logos
  StoreLogo.png
Sizes of 32 px and under use the small cut of the mark, as the brand kit
says. --check only reads icon.ico back and lists what it holds. --sheet also
writes a contact sheet of every size, at 1x and magnified 8 times.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

# No __pycache__ folder next to the scripts in the repo.
sys.dont_write_bytecode = True

from ico_file import read_ico, write_ico  # noqa: E402
from raster import render  # noqa: E402
from svg_mark import IconOutline, load_icon  # noqa: E402

REPO = Path(__file__).resolve().parents[4]
BRAND = REPO / "apps/web/public/brand/logo"
ICONS = REPO / "apps/desktop/src-tauri/icons"

SMALL_CUT_MAX = 32
# 32 first: Tauri builds the window icon it sets at start from the first
# entry. The app swaps in exact sizes from the exe right after
# (src-tauri/src/window_icon.rs), so this only matters for a moment.
ICO_SIZES = [32, 16, 20, 24, 30, 36, 40, 48, 60, 64, 72, 80, 96, 128, 256]
TILE_LOGOS = {
    "Square30x30Logo.png": 30,
    "Square44x44Logo.png": 44,
    "Square71x71Logo.png": 71,
    "Square89x89Logo.png": 89,
    "Square107x107Logo.png": 107,
    "Square142x142Logo.png": 142,
    "Square150x150Logo.png": 150,
    "Square284x284Logo.png": 284,
    "Square310x310Logo.png": 310,
    "StoreLogo.png": 50,
}
SHEET_ZOOM = 8


class Renderer:
    """Renders each size from the cut the brand kit picks for it."""

    def __init__(self) -> None:
        self.full: IconOutline = load_icon(BRAND / "backstage-icon.svg")
        self.small: IconOutline = load_icon(BRAND / "backstage-icon-small.svg")

    def __call__(self, size: int) -> Image.Image:
        return render(self.small if size <= SMALL_CUT_MAX else self.full, size)


def check() -> int:
    entries = read_ico((ICONS / "icon.ico").read_bytes())
    for entry in entries:
        print(f"{entry.width}x{entry.height} {entry.bit_count} bit {entry.format} {entry.byte_size} bytes")
    sizes = sorted(entry.width for entry in entries)
    missing = sorted(set(ICO_SIZES) - set(sizes))
    print("sizes:", ", ".join(str(size) for size in sizes))
    if missing:
        print("missing:", ", ".join(str(size) for size in missing))
        return 1
    return 0


def contact_sheet(images: list[Image.Image], path: Path) -> None:
    gap = 16
    width = sum(im.size[0] * SHEET_ZOOM for im in images) + gap * (len(images) + 1)
    height = max(im.size[1] for im in images) * (SHEET_ZOOM + 1) + gap * 3
    sheet = Image.new("RGBA", (width, height), (253, 252, 250, 255))
    x = gap
    for image in images:
        size = image.size[0]
        sheet.alpha_composite(image, (x, gap))
        zoomed = image.resize((size * SHEET_ZOOM, size * SHEET_ZOOM), Image.Resampling.NEAREST)
        sheet.alpha_composite(zoomed, (x, gap * 2 + size))
        x += size * SHEET_ZOOM + gap
    sheet.save(path)


def build(sheet: Path | None) -> int:
    renderer = Renderer()
    images = [renderer(size) for size in ICO_SIZES]
    (ICONS / "icon.ico").write_bytes(write_ico(images))
    for name, size in TILE_LOGOS.items():
        renderer(size).save(ICONS / name, optimize=True)
    if sheet:
        small = sorted((im for im in images if im.size[0] <= 96), key=lambda im: im.size[0])
        contact_sheet(small, sheet)
    return check()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="only list the sizes inside icon.ico")
    parser.add_argument("--sheet", type=Path, help="also write a contact sheet PNG here")
    args = parser.parse_args()
    return check() if args.check else build(args.sheet)


if __name__ == "__main__":
    sys.exit(main())
