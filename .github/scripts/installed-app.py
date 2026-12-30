"""Files for the installed app test, and what the app made of them. Used by
installed-app-windows.ps1 and installed-app-macos.sh.

  samples <folder>                          ffmpeg and ffprobe, a photo, a video with sound, two files that are no ffmpeg
  prepare <data> <shots folder> [ffmpeg]    first run done, where screenshots go, and an ffmpeg that was chosen
  forget <data>                             no ffmpeg chosen
  refused <data>                            no ffmpeg is saved in the settings
  chosen <data> <ffmpeg>                    this ffmpeg is saved, with its fingerprint
  tool <file or pattern>                    this ffmpeg starts
  shot <folder> <count> <picture> [x y w h] the newest screenshot shows this part of the picture (default: all of it)
  photo <file or pattern> <PNG|JPEG|WEBP>   this is the photo of samples, in that format
  video <file or pattern> <w> <h> <fps> <seconds> [sound]
  ids <data>                                ids of the recordings in the library, on one line
  taken <data> <w> <h> <min s> <max s> [known id...]   a new recording is in the library, with a playable video
  imported-photo <data>                     the photo is in the library
  imported-video <data>                     the video is in the library, whole and with its sound

Every check prints what it found and exits with 1 when that is wrong. With
"wait=<seconds>" before the command it tries again until it is right.
"""
import glob
import gzip
import hashlib
import importlib.util
import json
import os
import pathlib
import platform
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.request

spec = importlib.util.spec_from_file_location("data_care", pathlib.Path(__file__).with_name("data-care.py"))
care = importlib.util.module_from_spec(spec)
spec.loader.exec_module(care)

# The same files as in apps/desktop/src-tauri/src/studio/ffmpeg/pins.rs.
TOOLS_URL = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/"
TOOLS = {
    "Windows": {
        "ffmpeg-win32-x64": "8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77",
        "ffprobe-win32-x64": "f309e6223ad89d2fe54bccd420a7709b66fd27540674e92309578ed491a43c8d",
    },
    "Darwin": {
        "ffmpeg-darwin-arm64": "8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa",
        "ffprobe-darwin-arm64": "d986a8ec7b030899fe66a8a288ed809a3543338705a3ce178cfb85869c5d80be",
    },
}
EXE = ".exe" if os.name == "nt" else ""
FOLDER = pathlib.Path("C:/installed-app") if os.name == "nt" else pathlib.Path.home() / "installed-app"
PHOTO, PHOTO_SIZE = "installed-photo.png", (1000, 600)
CORNERS = {(250, 100): (208, 32, 32), (750, 100): (32, 160, 64), (250, 500): (32, 64, 208), (750, 500): (224, 176, 16)}
VIDEO, VIDEO_SIZE, VIDEO_FPS, VIDEO_SECONDS = "installed-video", (640, 360), 25, 6
SETTING = ("studio_ffmpeg_path", "studio_ffmpeg_sha256")


class Wrong(Exception):
    pass


def need(ok, text):
    if not ok:
        raise Wrong(text)


def newest(pattern):
    found = glob.glob(str(pattern)) if "*" in str(pattern) else [str(pattern)] if os.path.exists(pattern) else []
    need(found, f"no file {pattern}")
    return pathlib.Path(max(found, key=os.path.getmtime))


def tool(name):
    return FOLDER / f"{name}{EXE}"


def run(*command):
    done = subprocess.run([str(part) for part in command], capture_output=True, text=True, errors="replace")
    return done.returncode, done.stdout, done.stderr.strip()


def samples(folder):
    from PIL import Image, ImageDraw, ImageFont

    folder.mkdir(parents=True, exist_ok=True)
    for name, sha256 in TOOLS[platform.system()].items():
        packed = urllib.request.urlopen(f"{TOOLS_URL}{name}.gz", timeout=120).read()
        if hashlib.sha256(packed).hexdigest() != sha256:
            raise SystemExit(f"{name} is not the pinned file")
        path = folder / f"{name.split('-')[0]}{EXE}"
        path.write_bytes(gzip.decompress(packed))
        path.chmod(0o755)
    image = Image.new("RGB", PHOTO_SIZE, "white")
    draw = ImageDraw.Draw(image)
    for (x, y), color in CORNERS.items():
        draw.rectangle([x - 250, y - 100, x + 249, y + 99], fill=color)
    # A word that can be read on the screen, to find the picture there.
    draw.text((500, 300), "SAMPLE", fill="black", font=ImageFont.load_default(size=150), anchor="mm")
    image.save(folder / PHOTO)
    size = "x".join(str(side) for side in VIDEO_SIZE)
    subprocess.run([
        str(folder / f"ffmpeg{EXE}"), "-v", "error", "-y",
        "-f", "lavfi", "-i", f"testsrc=size={size}:rate={VIDEO_FPS}:duration={VIDEO_SECONDS}",
        "-f", "lavfi", "-i", f"sine=frequency=440:duration={VIDEO_SECONDS}",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(folder / f"{VIDEO}.mp4"),
    ], check=True)
    (folder / "notes.txt").write_text("This is no program.\n")
    other = folder / f"other-tool{EXE}"
    if os.name == "nt":
        shutil.copy("C:/Windows/System32/where.exe", other)
    else:
        other.write_text("#!/bin/sh\necho other tool 1.0\n")
        other.chmod(0o755)
    print(", ".join(sorted(p.name for p in folder.iterdir())))


def settings(data):
    path = data / "private/settings.json"
    return json.loads(path.read_text("utf-8")) if path.exists() else {}


def forget(data):
    care.write(data / "private/settings.json", {k: v for k, v in settings(data).items() if k not in SETTING})


def prepare(data, shots, ffmpeg=None):
    care.merge(data / "settings.json", {"onboarding_completed": True, "app_theme": "light"})
    care.merge(data / "private/settings.json", {})
    care.capture(data, shots)
    if ffmpeg:
        care.merge(data / "private/settings.json", dict(zip(SETTING, (ffmpeg, care.digest(ffmpeg)))))


def refused(data):
    saved = {k: v for k, v in settings(data).items() if k in SETTING}
    need(not saved, f"saved: {saved}")
    return "no ffmpeg is saved"


def chosen(data, ffmpeg):
    path, sha256 = (settings(data).get(key) for key in SETTING)
    need(path and os.path.exists(path) and os.path.samefile(path, ffmpeg), f"saved path: {path}")
    need(sha256 == care.digest(ffmpeg), f"saved fingerprint: {sha256}")
    return f"saved {path} with its fingerprint"


def starts(pattern):
    path = newest(pattern)
    _, out, err = run(path, "-version")
    need(out.startswith("ffmpeg version"), f"{path} says {out[:80] or err[:200]}")
    return f"{path}: {out.splitlines()[0]}"


def lively(image, what):
    from PIL import ImageStat

    spread = max(ImageStat.Stat(image.convert("RGB")).stddev)
    need(spread > 3, f"{what} is one flat color")


def shot(folder, count, picture, box):
    from PIL import Image, ImageChops, ImageStat

    files = sorted(pathlib.Path(folder).glob("*.png"), key=os.path.getmtime)
    need(len(files) == int(count), f"{len(files)} screenshots, not {count}: {[f.name for f in files]}")
    path = files[-1]
    need(path.name.startswith("Backstage Screenshot "), f"name: {path.name}")
    screen = Image.open(picture).convert("RGB")
    x, y, width, height = (int(n) for n in box) if box else (0, 0, *screen.size)
    image = Image.open(path)
    image.load()
    # The edges of an area can move by a pixel.
    slack = 2 if box else 0
    need(abs(image.width - width) <= slack and abs(image.height - height) <= slack, f"{path.name} is {image.size}, not {width} x {height}")
    if not box:
        lively(image, path.name)
    same = screen.crop((x, y, x + image.width, y + image.height))
    off = sum(ImageStat.Stat(ImageChops.difference(image.convert("RGB"), same)).mean) / 3
    need(off < 15, f"{path.name} does not show that part of the screen (off by {off:.1f} of 255)")
    return f"{path.name}, {image.width} x {image.height}, off by {off:.1f} of 255"


def photo(pattern, kind):
    from PIL import Image

    path = newest(pattern)
    image = Image.open(path)
    image.load()
    need(not kind or image.format == kind, f"{path.name} is {image.format}, not {kind}")
    need(image.size == PHOTO_SIZE, f"{path.name} is {image.size}, not {PHOTO_SIZE}")
    image = image.convert("RGB")
    for place, color in CORNERS.items():
        seen = image.getpixel(place)
        need(max(abs(a - b) for a, b in zip(seen, color)) < 40, f"{path.name} has {seen} at {place}, not {color}")
    return f"{path.name}, {kind or 'any format'}, {image.width} x {image.height}, the colors are right"


def probe(path):
    """Decodes the whole video, not only its header."""
    code, out, err = run(tool("ffprobe"), "-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", path)
    need(code == 0 and out, f"{path.name} cannot be read: {err[:300]}")
    found = json.loads(out)
    pictures = [s for s in found.get("streams", []) if s["codec_type"] == "video"]
    need(pictures, f"{path.name} has no video in it")
    code, _, err = run(tool("ffmpeg"), "-v", "error", "-i", path, "-f", "null", "-")
    need(code == 0, f"{path.name} does not play to its end: {err[:300]}")
    top, bottom = (int(n) for n in pictures[0]["avg_frame_rate"].split("/"))
    return {
        "width": pictures[0]["width"], "height": pictures[0]["height"], "codec": pictures[0]["codec_name"],
        "fps": round(top / bottom, 2) if bottom else 0, "frames": int(pictures[0].get("nb_read_frames") or 0),
        "seconds": round(float(found["format"].get("duration") or 0), 2),
        "sound": any(s["codec_type"] == "audio" for s in found["streams"]),
    }


def frame(path, second):
    from PIL import Image

    picture = FOLDER / "frame.png"
    picture.unlink(missing_ok=True)
    run(tool("ffmpeg"), "-v", "error", "-y", "-ss", second, "-i", path, "-frames:v", "1", picture)
    need(picture.exists(), f"{path.name} has no picture at {second} s")
    with Image.open(picture) as image:
        lively(image, f"{path.name} at {second} s")


def video(pattern, width, height, fps, seconds, sound):
    path = newest(pattern)
    found = probe(path)
    need((found["width"], found["height"]) == (width, height), f"not {width} x {height}: {found}")
    # A GIF counts the time of a picture in hundredths of a second.
    need(abs(found["fps"] - fps) <= (4 if path.suffix == ".gif" else 1), f"not {fps} fps: {found}")
    need(abs(found["seconds"] - seconds) <= 0.3, f"not {seconds} s: {found}")
    need(abs(found["frames"] - fps * seconds) <= fps * 0.2, f"not about {fps * seconds} frames: {found}")
    need(found["sound"] or not sound, f"no sound: {found}")
    frame(path, seconds / 2)
    return f"{path.name}: {found}"


def rows(data, table):
    database = sqlite3.connect(f"{(data / 'gallery.db').as_uri()}?mode=ro", uri=True, timeout=10)
    database.row_factory = sqlite3.Row
    found = [dict(row) for row in database.execute(f"SELECT * FROM {table}")]
    database.close()
    return found


def project(data, row):
    path = data / row["projectDir"]
    need((path / "project.json").exists(), f"no project.json in {path}")
    saved = json.loads((path / "project.json").read_text("utf-8"))
    return saved, saved["sources"]["display"], path / saved["sources"]["display"]["path"]


def taken(data, width, height, least, most, known):
    new = [row for row in rows(data, "recordings") if row["id"] not in known]
    need(len(new) == 1, f"{len(new)} new recordings in the library")
    saved, display, path = project(data, new[0])
    need(saved["kind"] == "recording", f"kind: {saved['kind']}")
    # Video needs even sides.
    size = (width // 2 * 2, height // 2 * 2)
    need((display["width"], display["height"]) == size, f"the project says {display}, not {size}")
    found = probe(newest(path))
    need((found["width"], found["height"]) == size, f"not {size}: {found}")
    need(abs(found["seconds"] - display["durationMs"] / 1000) <= 1, f"the project says {display['durationMs']} ms: {found}")
    clip = sum(c["sourceEnd"] - c["sourceStart"] for c in saved["edit"]["clips"]) / 1000
    need(least <= clip <= most, f"the clip is {clip} s, not {least} to {most} s")
    need(found["frames"] >= clip * 5, f"too few pictures for {clip} s: {found}")
    frame(path, saved["edit"]["clips"][0]["sourceStart"] / 1000 + clip / 2)
    return f"\"{saved['name']}\", clip of {clip:.1f} s, {found}"


def imported_photo(data):
    found = [row for row in rows(data, "thumbnails") if row["name"] == PHOTO]
    need(len(found) == 1, f"{len(found)} projects named {PHOTO}")
    return photo(data / "thumbnails" / found[0]["id"] / "full.webp", None)


def imported_video(data):
    found = [row for row in rows(data, "recordings") if row["name"] == VIDEO]
    need(len(found) == 1, f"{len(found)} recordings named {VIDEO}")
    saved, _, path = project(data, found[0])
    need(saved["kind"] == "imported", f"kind: {saved['kind']}")
    return video(path, *VIDEO_SIZE, VIDEO_FPS, VIDEO_SECONDS, True)


def answer(command, rest):
    data = pathlib.Path(rest[0])
    if command == "refused":
        return refused(data)
    if command == "chosen":
        return chosen(data, rest[1])
    if command == "tool":
        return starts(rest[0])
    if command == "shot":
        return shot(rest[0], rest[1], rest[2], rest[3:])
    if command == "photo":
        return photo(rest[0], rest[1])
    if command == "video":
        return video(rest[0], *(int(n) for n in rest[1:5]), "sound" in rest[5:])
    if command == "taken":
        return taken(data, *(int(n) for n in rest[1:5]), rest[5:])
    if command == "imported-photo":
        return imported_photo(data)
    if command == "imported-video":
        return imported_video(data)
    raise SystemExit(__doc__)


def main():
    words, wait = sys.argv[1:], 0
    if words and words[0].startswith("wait="):
        wait = int(words.pop(0)[5:])
    if len(words) < 2:
        raise SystemExit(__doc__)
    command, *rest = words
    if command == "samples":
        samples(pathlib.Path(rest[0]))
    elif command == "prepare":
        prepare(pathlib.Path(rest[0]), *rest[1:])
    elif command == "forget":
        forget(pathlib.Path(rest[0]))
    elif command == "ids":
        print(" ".join(row["id"] for row in rows(pathlib.Path(rest[0]), "recordings")))
    else:
        end = time.monotonic() + wait
        while True:
            try:
                print(answer(command, rest))
                return 0
            # A file or the database can be half written while the app works on it.
            except (Wrong, OSError, ValueError, LookupError, sqlite3.Error) as error:
                if time.monotonic() >= end:
                    print(f"{type(error).__name__}: {error}")
                    return 1
            time.sleep(1)
    return 0


if __name__ == "__main__":
    sys.exit(main())
