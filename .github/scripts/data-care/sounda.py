"""Video projects for sounda.ps1 and soundb.ps1, and what the app exported of them.

  make <data folder>      "DC Short": 3 s without sound; "DC Files": 20 sound files, one tone each second; "DC Pieces": 300
                          clips with two sounds each (600 pieces), the tone tells the second of the recording;
                          "DC Wide": a recording 8 times as wide as it is high
  measure <file>          size and length, and whether it plays to its end
  files <file>            the sound files of "DC Files" that are missing at their second
  pieces <file>           the seconds of "DC Pieces" whose sound is missing or at another time
"""
import array
import importlib.util
import json
import pathlib
import re
import sqlite3
import subprocess
import sys
import time

spec = importlib.util.spec_from_file_location("care", pathlib.Path(__file__).parent.parent / "data-care.py")
care = importlib.util.module_from_spec(spec)
spec.loader.exec_module(care)
FFMPEG = "C:/data-care/ffmpeg.exe"
FILES, CLIPS, RATE = 20, 300, 16000


def ffmpeg(*parts):
    subprocess.run([FFMPEG, "-v", "error", "-y", *map(str, parts)], check=True)


def tone_of(second):
    # Steps of 25 Hz: the 40 ms cut out between two clips are whole waves.
    return 300 + 25 * second


def tones(path, seconds, own):
    """A tone for each second that `own` picks, silence in the others."""
    parts = "+".join(f"0.3*sin(2*PI*{tone_of(s)}*t)*gte(t,{s})*lt(t,{s + 1})" for s in range(seconds) if own(s))
    ffmpeg("-f", "lavfi", "-i", f"aevalsrc='{parts}':s=48000:d={seconds}", path)


def project(data, database, key, name, size, seconds, edit, **sources):
    folder = data / "recordings" / key
    folder.mkdir(parents=True, exist_ok=True)
    width, height = size
    sound = sources.pop("sound", None)
    picture = ["-f", "lavfi", "-i", f"testsrc=size={width}x{height}:rate=30:duration={seconds}"]
    ffmpeg(*picture, *(["-i", sound] if sound else []), "-c:v", "libx264", "-pix_fmt", "yuv420p", *(["-c:a", "aac"] if sound else []), folder / "display.mp4")
    display = {"path": "display.mp4", "width": width, "height": height, "fps": 30, "durationMs": seconds * 1000, "offsetMs": 0, "hasAudio": bool(sound)}
    care.write(folder / "project.json", {
        "schemaVersion": 3, "id": key, "name": name, "kind": "recording", "transcripts": [],
        "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-01T00:00:00Z", "sources": {"display": display, **sources},
        "edit": {"clips": [{"id": "c1", "sourceStart": 0, "sourceEnd": seconds * 1000, "speed": 1}], "zooms": [], **edit},
    })
    now = int(time.time() * 1000)
    care.insert(database, "recordings", {"id": key, "name": name, "projectDir": str(folder), "kind": "video", "createdAt": now, "updatedAt": now, "durationMs": seconds * 1000, "width": width, "height": height})


def make(data):
    care.video(data)
    database = sqlite3.connect(data / "gallery.db")
    project(data, database, "dc-short", "DC Short", (1280, 720), 3, {})
    project(data, database, "dc-wide", "DC Wide", (3840, 480), 2, {})

    media = data / "recordings/dc-files/media"
    media.mkdir(parents=True, exist_ok=True)
    assets, items = [], []
    for n in range(FILES):
        ffmpeg("-f", "lavfi", "-i", f"sine=frequency={tone_of(n)}:sample_rate=48000:duration=0.8", "-af", "volume=6dB", media / f"s{n}.wav")
        assets.append({"id": f"s{n}", "kind": "audio", "name": f"tone {n}.wav", "path": f"media/s{n}.wav", "durationMs": 800, "hasAudio": True, "importedAt": "2026-12-01T00:00:00Z"})
        items.append({"id": f"i{n}", "type": "media", "mediaId": f"s{n}", "start": n * 1000 + 100, "sourceStart": 0, "sourceEnd": 800, "speed": 1})
    project(data, database, "dc-files", "DC Files", (1280, 720), FILES, {"media": assets, "tracks": [{"id": "a1", "kind": "audio", "items": items}]})

    folder = data / "recordings/dc-pieces"
    folder.mkdir(parents=True, exist_ok=True)
    tones(folder / "computer.wav", 60, lambda s: s % 2 == 0)
    tones(folder / "microphone.wav", 60, lambda s: s % 2 == 1)
    clips = [{"id": f"c{n}", "sourceStart": n * 200, "sourceEnd": n * 200 + 160, "speed": 1} for n in range(CLIPS)]
    project(data, database, "dc-pieces", "DC Pieces", (640, 360), 60, {"clips": clips}, sound=folder / "computer.wav", microphone={"path": "microphone.wav", "durationMs": 60000, "offsetMs": 0})
    (folder / "computer.wav").unlink()
    database.commit()
    database.close()


def measure(path):
    done = subprocess.run([FFMPEG, "-hide_banner", "-i", path, "-f", "null", "-"], capture_output=True, text=True, errors="replace")
    size = re.search(r"Video:.*? (\d{2,5})x(\d{2,5})", done.stderr)
    clock = re.search(r"Duration: (\d+):(\d+):([\d.]+)", done.stderr)
    return {
        "plays": done.returncode == 0, "width": int(size[1]) if size else 0, "height": int(size[2]) if size else 0,
        "seconds": int(clock[1]) * 3600 + int(clock[2]) * 60 + float(clock[3]) if clock else 0, "sound": "Audio:" in done.stderr,
    }


def heard(path, start, end):
    """The tone between two moments, by its zero crossings; 0 when it is quiet."""
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(RATE), "-f", "s16le", "-"], capture_output=True).stdout if path not in SOUND else SOUND[path]
    SOUND[path] = raw
    part = array.array("h", raw[int(start * RATE) * 2:int(end * RATE) * 2])
    if len(part) < (end - start) * RATE * 0.95 or max(map(abs, part)) < 500:
        return 0
    return round(sum((a < 0) != (b < 0) for a, b in zip(part, part[1:])) / 2 / (end - start))


SOUND = {}


def wrong(path, moments):
    found = [(second, tone_of(second), heard(path, start, end)) for second, start, end in moments]
    return {"checked": len(found), "wrong": [f"second {s}: {want} Hz, heard {got}" for s, want, got in found if abs(want - got) > 12]}


if __name__ == "__main__":
    what, path = sys.argv[1], sys.argv[2]
    if what == "make":
        make(pathlib.Path(path))
    elif what == "measure":
        print(json.dumps(measure(path)))
    elif what == "files":
        print(json.dumps(wrong(path, [(n, n + 0.25, n + 0.75) for n in range(FILES)])))
    else:
        # Of every second of the recording 0.8 s are left.
        print(json.dumps(wrong(path, [(s, s * 0.8 + 0.1, s * 0.8 + 0.7) for s in range(60)])))
