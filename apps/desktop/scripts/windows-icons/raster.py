"""Renders one icon cut at one pixel size, with grid fitting at small sizes.

Every size is drawn from the outlines on its own; no size is scaled from
another. From 16 to 48 px the outer edges of each mark piece (the curtain's
stem and top and foot, the dot's four extremes) are moved to whole pixels,
and the rest of the outline is stretched between them, so the straight edges
land on pixel boundaries instead of being smeared over two pixels.
"""

from __future__ import annotations

import math
from bisect import bisect_right

from PIL import Image, ImageDraw

from svg_mark import VIEW_BOX, IconOutline, Polygon, bounds

GRID_FIT_MAX = 48
# Edges closer than this many pixels are fitted as one edge.
MERGE_DISTANCE = 1.0
# The supersampled canvas is at least this many pixels wide.
CANVAS_MIN = 4096


def _merge_close(keys: list[float]) -> list[float]:
    """Keys under a pixel apart become one key at their mean.

    Two edges a fraction of a pixel apart (the curtain's foot and the dot's
    bottom) would otherwise be pulled to different pixels, stretching the
    sliver between them into a visible point.
    """
    groups: list[list[float]] = []
    for key in sorted(keys):
        if groups and key - groups[-1][-1] < MERGE_DISTANCE:
            groups[-1].append(key)
        else:
            groups.append([key])
    return [sum(group) / len(group) for group in groups]


class AxisFit:
    """A piecewise linear map that moves chosen coordinates to whole pixels."""

    def __init__(self, keys: list[float], size: int) -> None:
        fitted = {(k, float(round(k))) for k in _merge_close(keys)}
        pairs = sorted({(0.0, 0.0), (float(size), float(size))} | fitted)
        sources: list[float] = []
        targets: list[float] = []
        for source, target in pairs:
            if sources and source == sources[-1]:
                continue
            targets.append(max(target, targets[-1]) if targets else target)
            sources.append(source)
        self.sources = sources
        self.targets = targets

    def __call__(self, value: float) -> float:
        index = bisect_right(self.sources, value) - 1
        index = min(max(index, 0), len(self.sources) - 2)
        s0, s1 = self.sources[index], self.sources[index + 1]
        t0, t1 = self.targets[index], self.targets[index + 1]
        return t0 + (value - s0) * (t1 - t0) / (s1 - s0)


def _to_pixels(polygons: list[Polygon], size: int) -> list[Polygon]:
    factor = size / VIEW_BOX
    return [[(x * factor, y * factor) for x, y in poly] for poly in polygons]


def _fit(mark: list[Polygon], size: int) -> list[Polygon]:
    xs: list[float] = []
    ys: list[float] = []
    for poly in mark:
        left, top, right, bottom = bounds(poly)
        xs += [left, right]
        ys += [top, bottom]
    fit_x, fit_y = AxisFit(xs, size), AxisFit(ys, size)
    return [[(fit_x(x), fit_y(y)) for x, y in poly] for poly in mark]


def _coverage(polygons: list[Polygon], size: int) -> Image.Image:
    """Antialiased coverage (0 to 255) of the union of the polygons."""
    factor = max(4, math.ceil(CANVAS_MIN / size))
    canvas = Image.new("L", (size * factor, size * factor), 0)
    draw = ImageDraw.Draw(canvas)
    for poly in polygons:
        # Pixel centres sit at half pixels: shift so the canvas samples them.
        draw.polygon([(x * factor - 0.5, y * factor - 0.5) for x, y in poly], fill=255)
    return canvas.reduce(factor)


def render(outline: IconOutline, size: int) -> Image.Image:
    """The icon at size by size pixels: white mark, black tile, alpha outside."""
    tile = _to_pixels(outline.tile, size)
    mark = _to_pixels(outline.mark, size)
    if size <= GRID_FIT_MAX:
        mark = _fit(mark, size)
    tile_alpha = _coverage(tile, size)
    mark_alpha = _coverage(mark, size)
    pixels = bytearray()
    for alpha, white in zip(tile_alpha.tobytes(), mark_alpha.tobytes(), strict=True):
        if alpha == 0:
            pixels += b"\x00\x00\x00\x00"
            continue
        # White mark over the black tile, unpremultiplied by the tile alpha.
        grey = min(255, round(255 * min(white, alpha) / alpha))
        pixels += bytes((grey, grey, grey, alpha))
    return Image.frombytes("RGBA", (size, size), bytes(pixels))
