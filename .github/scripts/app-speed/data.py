"""Example data for the app speed measurement (app-speed.yml).

  python data.py <app data folder>

The app must have started once, so its database is there. Adds:
  sp-0001 ... sp-2000  pictures in the library, as large as real ones
  sp-heavy             a design with 100 layers, eight of them large photos
  sp-light             a small design, to switch to
  sp-video             a 10 minute 1440p recording with two zooms and two titles
Everything is drawn here: no file comes from anywhere but ffmpeg.
"""
import base64
import importlib.util
import io
import os
import pathlib
import sqlite3
import subprocess
import sys
import time

import numpy
from PIL import Image

LIBRARY = 2000
# Different pictures in the library. The other items link to the same files.
DRAWN = 40
VIDEO_MINUTES = 10
LOOP_SECONDS = 20

# ffmpeg with its pinned hash, and the small file helpers.
spec = importlib.util.spec_from_file_location("data_care", pathlib.Path(__file__).parent.parent / "data-care.py")
care = importlib.util.module_from_spec(spec)
spec.loader.exec_module(care)


def photo(width, height, seed):
    """Soft colors with grain, which takes as long to decode as a photo."""
    dice = numpy.random.default_rng(seed)
    soft = Image.fromarray(dice.integers(0, 255, (6, 10, 3), dtype=numpy.uint8)).resize((width, height), Image.BICUBIC)
    grain = dice.integers(-14, 14, (height, width, 1))
    return Image.fromarray(numpy.clip(numpy.asarray(soft).astype(int) + grain, 0, 255).astype(numpy.uint8))


def data_url(image):
    file = io.BytesIO()
    image.save(file, "JPEG", quality=85)
    return "data:image/jpeg;base64," + base64.b64encode(file.getvalue()).decode()


def base(key, kind, x, y, **more):
    return {
        "id": key, "name": key, "type": kind, "visible": True, "locked": False, "x": x, "y": y, "rotation": 0,
        "scaleX": 1, "scaleY": 1, "opacity": 1, **more,
    }


def background():
    return base("sp-background", "shape", 0, 0, name="Background", shapeType="rect", width=1920, height=1080, fill="#204060",
                stroke="", strokeWidth=0, cornerRadius=0, locked=True)


def text(key, words, x, y, size=30, width=240):
    return base(key, "text", x, y, text=words, width=width, fontSize=size, fontFamily="Arial", fontStyle="bold", fill="#ffffff",
                stroke="", strokeWidth=0, shadowColor="#000000", shadowBlur=6, shadowOffsetX=2, shadowOffsetY=2)


def heavy_layers():
    """Photos above and below, shapes and texts in the middle: 100 layers.
    The middle of every photo is magenta, so that run.mjs can tell when all
    of them are on the canvas."""
    layers = [background()]
    for i in range(8):
        image = photo(4000, 2250, 100 + i)
        image.paste((255, 0, 255), (1850, 975, 2150, 1275))
        layers.append(base(f"sp-photo-{i}", "image", 30 + (i % 4) * 470, 30 if i < 4 else 790, dataUrl=data_url(image),
                           width=440, height=248, cornerRadius=0))
    shapes = ["rect", "ellipse", "polygon", "star"]
    for i in range(46):
        layers.append(base(f"sp-shape-{i}", "shape", 60 + (i % 23) * 80, 320 + (i // 23) * 90, shapeType=shapes[i % 4], width=60, height=60,
                           fill=f"hsl({i * 8}, 70%, 55%)", stroke="#ffffff", strokeWidth=2, cornerRadius=8))
    for i in range(44):
        layers.append(text(f"sp-text-{i}", f"Words {i}", 40 + (i % 11) * 170, 510 + (i // 11) * 50, 24, 160))
    layers.append(text("sp-typed", "Type here", 40, 720, 30, 900))
    return layers


def project(data, database, key, name, age, layers, preview):
    folder = data / "thumbnails" / key
    folder.mkdir(parents=True, exist_ok=True)
    preview.save(folder / "full.webp", "WEBP", quality=92)
    preview.save(folder / "preview.webp", "WEBP", quality=80)
    care.write(folder / "layers.json", {"schemaVersion": 1, "layers": layers})
    row(database, key, name, age)


def row(database, key, name, age):
    stamp = int(time.time() * 1000) - age * 60_000
    care.insert(database, "thumbnails", {"id": key, "name": name, "createdAt": stamp, "updatedAt": stamp, "canvasWidth": 1920, "canvasHeight": 1080})


def library(data, database):
    drawn = []
    for n in range(DRAWN):
        folder = data / "thumbnails" / f"sp-{n + 1:04d}"
        folder.mkdir(parents=True, exist_ok=True)
        image = photo(1920, 1080, n)
        image.save(folder / "full.webp", "WEBP", quality=92)
        image.save(folder / "preview.webp", "WEBP", quality=80)
        drawn.append(folder)
    for n in range(LIBRARY):
        folder = data / "thumbnails" / f"sp-{n + 1:04d}"
        if n >= DRAWN:
            folder.mkdir(parents=True, exist_ok=True)
            for name in ("full.webp", "preview.webp"):
                os.link(drawn[n % DRAWN] / name, folder / name)
        row(database, folder.name, f"Library item {n + 1:04d}", n + 10)


def video(data, database):
    care.video(data)
    ffmpeg = pathlib.Path("C:/data-care/ffmpeg.exe")
    folder = data / "recordings/sp-video"
    folder.mkdir(parents=True, exist_ok=True)
    loop = pathlib.Path("C:/data-care/loop.mp4")
    length = VIDEO_MINUTES * 60_000
    # The codec settings of a recording made by the app (capture/encoder.rs).
    subprocess.run([ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=size=2560x1440:rate=30:duration={LOOP_SECONDS}", "-f", "lavfi",
                    "-i", f"sine=frequency=330:duration={LOOP_SECONDS}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-g", "30", "-bf", "0",
                    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", loop], check=True)
    subprocess.run([ffmpeg, "-v", "error", "-y", "-stream_loop", str(length // 1000 // LOOP_SECONDS - 1), "-i", loop, "-c", "copy",
                    "-movflags", "+faststart", folder / "display.mp4"], check=True)

    def title(key, start):
        look = {
            "content": key, "fontFamily": "Inter, sans-serif", "fontSize": 0.08, "fontWeight": 700, "italic": False, "color": "#ffffff",
            "align": "center", "lineHeight": 1.2, "letterSpacing": 0, "strokeColor": "#000000", "strokeWidth": 0, "background": None, "shadow": True,
        }
        return {"id": key, "type": "text", "start": start, "durationMs": 6000, "text": look}

    def zoom(key, start):
        return {"id": key, "start": start, "end": start + 6000, "scale": 2, "focus": {"mode": "fixed", "x": 0.4, "y": 0.4}, "origin": "manual"}

    care.write(folder / "project.json", {
        "schemaVersion": 3, "id": "sp-video", "name": "SP Video", "kind": "recording", "transcripts": [],
        "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-01T00:00:00Z",
        "sources": {"display": {"path": "display.mp4", "width": 2560, "height": 1440, "fps": 30, "durationMs": length, "offsetMs": 0, "hasAudio": True}},
        "edit": {
            "clips": [{"id": "c1", "sourceStart": 0, "sourceEnd": length, "speed": 1}],
            "zooms": [zoom("z1", 3000), zoom("z2", 12000)],
            "tracks": [{"id": "t1", "kind": "overlay", "items": [title("First title", 1000), title("Second title", 10000)]}],
        },
    })
    now = int(time.time() * 1000)
    care.insert(database, "recordings", {"id": "sp-video", "name": "SP Video", "projectDir": str(folder), "kind": "video", "createdAt": now, "updatedAt": now,
                                         "durationMs": length, "width": 2560, "height": 1440})


def main():
    data = pathlib.Path(sys.argv[1])
    path = data / "gallery.db"
    database = sqlite3.connect(path)
    layers = heavy_layers()
    if len(layers) != 100:
        raise SystemExit(f"the heavy design has {len(layers)} layers")
    project(data, database, "sp-heavy", "SP Heavy", 0, layers, photo(1920, 1080, 900))
    project(data, database, "sp-light", "SP Light", 1, [background(), text("sp-hello", "Hello", 400, 400, 120, 900)], photo(1920, 1080, 901))
    library(data, database)
    database.commit()
    video(data, database)
    database.commit()
    database.close()
    size = sum(file.stat().st_size for file in (data / "thumbnails/sp-heavy").iterdir())
    print(f"{LIBRARY} library items, a design of {size / 1e6:.0f} MB, a recording of {(data / 'recordings/sp-video/display.mp4').stat().st_size / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
