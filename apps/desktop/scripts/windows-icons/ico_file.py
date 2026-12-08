"""Writes and reads Windows .ico files.

Sizes under 256 px are stored as 32 bit BGRA bitmaps with an AND mask, the
form every Windows icon loader and resource compiler takes. The 256 px image
is stored as PNG, as Windows Vista and later expect.
"""

from __future__ import annotations

import io
import struct
from dataclasses import dataclass

from PIL import Image

PNG_FROM = 256
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


@dataclass(frozen=True)
class IcoEntry:
    width: int
    height: int
    bit_count: int
    byte_size: int
    format: str


def _bitmap(image: Image.Image) -> bytes:
    width, height = image.size
    rgba = image.tobytes()
    header = struct.pack("<IiiHHIIiiII", 40, width, height * 2, 1, 32, 0, 0, 0, 0, 0, 0)
    rows: list[bytes] = []
    mask_rows: list[bytes] = []
    mask_stride = ((width + 31) // 32) * 4
    for y in range(height - 1, -1, -1):
        row = bytearray()
        mask = bytearray(mask_stride)
        for x in range(width):
            r, g, b, a = rgba[(y * width + x) * 4 : (y * width + x) * 4 + 4]
            row += bytes((b, g, r, a))
            if a == 0:
                mask[x // 8] |= 0x80 >> (x % 8)
        rows.append(bytes(row))
        mask_rows.append(bytes(mask))
    return header + b"".join(rows) + b"".join(mask_rows)


def _png(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def write_ico(images: list[Image.Image]) -> bytes:
    """An .ico holding the images in the order given."""
    blobs = [_png(im) if im.size[0] >= PNG_FROM else _bitmap(im) for im in images]
    offset = 6 + 16 * len(images)
    directory = struct.pack("<HHH", 0, 1, len(images))
    for image, blob in zip(images, blobs, strict=True):
        width, height = image.size
        if width != height or width > 256:
            raise ValueError(f"icon images must be square and at most 256 px, got {image.size}")
        directory += struct.pack(
            "<BBBBHHII", width % 256, height % 256, 0, 0, 1, 32, len(blob), offset
        )
        offset += len(blob)
    return directory + b"".join(blobs)


def read_ico(data: bytes) -> list[IcoEntry]:
    """The entries of an .ico, read back from the file bytes."""
    reserved, kind, count = struct.unpack_from("<HHH", data, 0)
    if reserved != 0 or kind != 1:
        raise ValueError("not an .ico file")
    entries: list[IcoEntry] = []
    for index in range(count):
        width, height, _, _, _, bits, size, offset = struct.unpack_from(
            "<BBBBHHII", data, 6 + 16 * index
        )
        blob = data[offset : offset + size]
        is_png = blob.startswith(_PNG_SIGNATURE)
        if is_png:
            real_width, real_height = struct.unpack(">II", blob[16:24])
        else:
            real_width, double_height = struct.unpack_from("<ii", blob, 4)
            real_height = double_height // 2
        if (width or 256) != real_width or (height or 256) != real_height:
            raise ValueError(f"entry {index} says {width}x{height}, holds {real_width}x{real_height}")
        entries.append(IcoEntry(real_width, real_height, bits, size, "PNG" if is_png else "BMP"))
    return entries
