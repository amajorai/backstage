"""Gallery projects for exporta.ps1 and exportb.ps1, and what the app exported of them.

  names <data folder>        three images called "AI Generated" in three colors, one of them never opened, nothing else
  many <data folder>         60 large images, nothing else
  moving <data folder>       "DC Moving": a design of 641 x 361 with two animations, 0.5 s (red, green) and 2 s (blue,
                             yellow); "DC Long": an animation of 20 s; nothing else
  color <folder>             the color of each picture in a folder
  plays <file>               size, length and speed of a GIF or MP4 of "DC Moving", and the moments with a wrong picture
"""
import base64
import importlib.util
import io
import json
import pathlib
import re
import shutil
import sqlite3
import subprocess
import sys
import time

from PIL import Image

spec = importlib.util.spec_from_file_location("care", pathlib.Path(__file__).parent.parent / "data-care.py")
care = importlib.util.module_from_spec(spec)
spec.loader.exec_module(care)
FFMPEG = pathlib.Path("C:/data-care/ffmpeg.exe")
COLORS = {"red": (255, 0, 0), "green": (0, 255, 0), "blue": (0, 0, 255), "yellow": (255, 255, 0)}


def layer(key, kind, x, y, width, height, **more):
    return {
        "id": key, "name": key, "type": kind, "visible": True, "locked": False, "x": x, "y": y, "rotation": 0, "scaleX": 1, "scaleY": 1, "opacity": 1,
        "stroke": "", "strokeWidth": 0, "width": width, "height": height, "cornerRadius": 0, **more,
    }


def filled(color, size=(200, 200)):
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, "PNG")
    return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()


def only(data, projects):
    """Makes these the only projects in the gallery: (id, name, size, layers or None, picture)."""
    database = sqlite3.connect(data / "gallery.db")
    database.execute("DELETE FROM thumbnails")
    shutil.rmtree(data / "thumbnails", ignore_errors=True)
    now = int(time.time() * 1000)
    for i, (key, name, size, layers, picture) in enumerate(projects):
        folder = data / "thumbnails" / key
        folder.mkdir(parents=True)
        for file, content in picture.items():
            (folder / file).write_bytes(content)
        if layers:
            care.write(folder / "layers.json", {"schemaVersion": 1, "layers": layers})
        care.insert(database, "thumbnails", {"id": key, "name": name, "createdAt": now - i, "updatedAt": now - i, "canvasWidth": size[0], "canvasHeight": size[1]})
    database.commit()
    database.close()


def pictures(image):
    found = {}
    for name, size in {"full.webp": image.size, "preview.webp": (640, 640 * image.size[1] // image.size[0])}.items():
        out = io.BytesIO()
        image.resize(size).save(out, "WEBP", quality=90)
        found[name] = out.getvalue()
    return found


def names(data):
    size = (1280, 720)
    rows = []
    for name, color in {"AI Generated": "red", "ai generated": "green"}.items():
        rows.append((f"dc-{color}", name, size, [layer("box", "shape", 0, 0, *size, shapeType="rect", fill="#%02x%02x%02x" % COLORS[color])], pictures(Image.new("RGB", size, COLORS[color]))))
    rows.append(("dc-blue", "AI Generated", size, None, pictures(Image.new("RGB", size, COLORS["blue"]))))
    only(data, rows)


def many(data):
    # Noise in large dots: slow to write as PNG, quick to make here.
    size = (3840, 2160)
    picture = pictures(Image.effect_noise((960, 540), 90).convert("RGB").resize(size, Image.Resampling.BICUBIC))
    only(data, [(f"dc-many-{n}", f"DC Many {n}", size, None, picture) for n in range(1, 61)])


def moving(data):
    def design(key, name, size, animations):
        first = Image.new("RGB", size, "white")
        layers = [layer("bg", "shape", 0, 0, *size, shapeType="rect", fill="#ffffff")]
        for n, (frames, delay) in enumerate(animations):
            layers.append(layer(f"move{n}", "animated-image", 40 + n * 260, 40, 200, 200, frames=[filled(COLORS[f]) for f in frames], delays=[delay] * len(frames), currentFrame=0))
            first.paste(COLORS[frames[0]], (40 + n * 260, 40, 240 + n * 260, 240))
        return key, name, size, layers, pictures(first)

    only(data, [
        design("dc-moving", "DC Moving", (641, 361), [(("red", "green"), 250), (("blue", "yellow"), 1000)]),
        design("dc-long", "DC Long", (1920, 1080), [(("red", "green"), 10000)]),
    ])


def nearest(pixel):
    return min({**COLORS, "white": (255, 255, 255)}.items(), key=lambda c: sum((a - b) ** 2 for a, b in zip(pixel, c[1])))[0]


def color(folder):
    found = {}
    for path in sorted(pathlib.Path(folder).glob("*")):
        with Image.open(path) as image:
            found[path.name] = {"color": nearest(image.convert("RGB").getpixel((image.width // 4, image.height // 4))), "size": f"{image.width}x{image.height}"}
    return found


def shown(path):
    """The pictures of the file: (start in s, image), and its length in s."""
    if path.suffix == ".gif":
        image, at, found = Image.open(path), 0, []
        for n in range(image.n_frames):
            image.seek(n)
            found.append((at / 1000, image.convert("RGB")))
            at += image.info["duration"]
        return found, at / 1000
    seen = subprocess.run([FFMPEG, "-hide_banner", "-i", path], capture_output=True, text=True, errors="replace").stderr
    width, height = map(int, re.search(r"Video:.*? (\d{2,5})x(\d{2,5})", seen).groups())
    seconds = float(re.search(r"Duration: 00:00:([\d.]+)", seen)[1])
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-vf", "fps=100", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    length = width * height * 3
    return [(n / 100, Image.frombytes("RGB", (width, height), raw[n * length:(n + 1) * length])) for n in range(len(raw) // length)], seconds


def plays(path):
    found, seconds = shown(path)
    width, height = found[0][1].size
    wrong, checked = [], 0
    for step in range(20):
        # A picture may come one picture later than its moment, at 15 a second 0.07 s.
        at = step / 10 + 0.05
        if not 0.08 < at % 0.25 < 0.24:
            continue
        image = [image for start, image in found if start <= at + 0.001][-1]
        got = nearest(image.getpixel((140, 140))), nearest(image.getpixel((400, 140)))
        want = "red" if at % 0.5 < 0.25 else "green", "blue" if at < 1 else "yellow"
        checked += 1
        if got != want:
            wrong.append(f"{at:.2f} s: {'+'.join(got)}, not {'+'.join(want)}")
    return {"width": width, "height": height, "seconds": round(seconds, 3), "pictures": len(found) if path.suffix == ".gif" else None, "checked": checked, "wrong": wrong}


if __name__ == "__main__":
    what, where = sys.argv[1], pathlib.Path(sys.argv[2])
    if what in ("names", "many", "moving"):
        if what == "moving":
            care.video(where)
        {"names": names, "many": many, "moving": moving}[what](where)
    else:
        print(json.dumps({"color": color, "plays": plays}[what](where)))
