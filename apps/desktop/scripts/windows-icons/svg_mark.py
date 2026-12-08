"""Reads the Backstage app icon from the brand kit SVGs as polygons.

The icon is a black rounded tile with the white mark on it. The brand kit
keeps two cuts: backstage-icon.svg (the full mark) and backstage-icon-small.svg
(a wider gap for 32 px and under). Both use a 512 by 512 view box, a tile path
filled #000000 and a mark path filled #ffffff inside a group that scales the
mark about the centre.

Coordinates stay in the 512 unit source space here; raster.py maps them to
pixels.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from pathlib import Path

Point = tuple[float, float]
Polygon = list[Point]

VIEW_BOX = 512.0
# Arc flattening: one segment per this many source units of arc length.
ARC_STEP = 0.5

_NUMBER = r"-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?"
_TOKEN = re.compile(rf"[MmLlHhVvAaZz]|{_NUMBER}")
_TILE = re.compile(r'<path fill="#000000" d="([^"]+)"')
_MARK = re.compile(r'<path fill="#ffffff" d="([^"]+)"')
_SCALE = re.compile(r"translate\(256 256\) scale\(([\d.]+)\) translate\(-256 -256\)")


@dataclass(frozen=True)
class IconOutline:
    """The tile and the mark subpaths of one icon cut, in source units."""

    tile: list[Polygon]
    mark: list[Polygon]


def load_icon(svg_path: Path) -> IconOutline:
    """Parse one brand kit icon SVG into the tile and the scaled mark."""
    text = svg_path.read_text(encoding="utf-8")
    tile = _TILE.search(text)
    mark = _MARK.search(text)
    scale = _SCALE.search(text)
    if not (tile and mark and scale):
        raise ValueError(f"{svg_path} is not a Backstage icon SVG")
    factor = float(scale.group(1))
    centre = VIEW_BOX / 2

    def scaled(poly: Polygon) -> Polygon:
        return [(centre + (x - centre) * factor, centre + (y - centre) * factor) for x, y in poly]

    return IconOutline(
        tile=parse_path(tile.group(1)),
        mark=[scaled(poly) for poly in parse_path(mark.group(1))],
    )


def parse_path(data: str) -> list[Polygon]:
    """Flatten SVG path data (M, L, H, V, A and Z, either case) to polygons."""
    tokens = _TOKEN.findall(data)
    polygons: list[Polygon] = []
    current: Polygon = []
    x = y = 0.0
    start = (0.0, 0.0)
    command = ""
    index = 0

    def number() -> float:
        nonlocal index
        value = float(tokens[index])
        index += 1
        return value

    while index < len(tokens):
        token = tokens[index]
        if token.isalpha():
            command = token
            index += 1
            if command in "Zz":
                if current:
                    polygons.append(current)
                current = []
                x, y = start
                continue
        elif not command:
            raise ValueError("path data starts with a number")
        relative = command.islower()
        op = command.upper()
        if op == "M":
            nx, ny = number(), number()
            x, y = (x + nx, y + ny) if relative else (nx, ny)
            if current:
                polygons.append(current)
            current = [(x, y)]
            start = (x, y)
            command = "l" if relative else "L"
        elif op == "L":
            nx, ny = number(), number()
            x, y = (x + nx, y + ny) if relative else (nx, ny)
            current.append((x, y))
        elif op == "H":
            nx = number()
            x = x + nx if relative else nx
            current.append((x, y))
        elif op == "V":
            ny = number()
            y = y + ny if relative else ny
            current.append((x, y))
        elif op == "A":
            rx, ry, rotation = number(), number(), number()
            large, sweep = number() != 0, number() != 0
            nx, ny = number(), number()
            end = (x + nx, y + ny) if relative else (nx, ny)
            current.extend(arc_points((x, y), end, rx, ry, rotation, large, sweep))
            x, y = end
        else:
            raise ValueError(f"unsupported path command {command}")
    if current:
        polygons.append(current)
    return polygons


def arc_points(
    start: Point, end: Point, rx: float, ry: float, rotation: float, large: bool, sweep: bool
) -> Polygon:
    """Points along an SVG elliptical arc, after the start point, ending at end.

    Endpoint to centre conversion from the SVG 1.1 spec, appendix F.6.5.
    """
    if start == end:
        return []
    if rx == 0 or ry == 0:
        return [end]
    rx, ry = abs(rx), abs(ry)
    phi = math.radians(rotation)
    cos_phi, sin_phi = math.cos(phi), math.sin(phi)
    dx, dy = (start[0] - end[0]) / 2, (start[1] - end[1]) / 2
    x1 = cos_phi * dx + sin_phi * dy
    y1 = -sin_phi * dx + cos_phi * dy
    radii = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
    if radii > 1:
        rx, ry = rx * math.sqrt(radii), ry * math.sqrt(radii)
    numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
    denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1
    factor = math.sqrt(max(0.0, numerator / denominator))
    if large == sweep:
        factor = -factor
    cx1 = factor * rx * y1 / ry
    cy1 = -factor * ry * x1 / rx
    cx = cos_phi * cx1 - sin_phi * cy1 + (start[0] + end[0]) / 2
    cy = sin_phi * cx1 + cos_phi * cy1 + (start[1] + end[1]) / 2
    theta = math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx)
    delta = math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - theta
    if sweep and delta < 0:
        delta += 2 * math.pi
    elif not sweep and delta > 0:
        delta -= 2 * math.pi
    steps = max(4, math.ceil(abs(delta) * max(rx, ry) / ARC_STEP))
    points: Polygon = []
    for step in range(1, steps):
        angle = theta + delta * step / steps
        ex, ey = rx * math.cos(angle), ry * math.sin(angle)
        points.append((cx + cos_phi * ex - sin_phi * ey, cy + sin_phi * ex + cos_phi * ey))
    points.append(end)
    return points


def bounds(polygon: Polygon) -> tuple[float, float, float, float]:
    """Left, top, right and bottom of a polygon."""
    xs = [x for x, _ in polygon]
    ys = [y for _, y in polygon]
    return min(xs), min(ys), max(xs), max(ys)
