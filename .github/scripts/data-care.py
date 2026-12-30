"""Throwaway data for data-care-windows.ps1: makes it, hashes it, compares it.

  seed <data folder> <big|small>         projects, trash, versions, a recording
  hash <data folder> <out.json>          every user file with its SHA-256
  compare <a.json> <b.json> [prefix...]  prints what differs, exit code 1 if so
  zip <backup.zip>                       what a backup holds, as JSON
  db <data folder>                       ids per table, as JSON
  read <regex> <picture...>              the message at the bottom of the screen
"""
import hashlib
import json
import os
import pathlib
import re
import sqlite3
import sys
import time
import zipfile

DIRS = ["thumbnails", "trash", "revisions", "recovery", "ai-projects", "preset-images", "recordings"]
MARK = "data-care-throwaway"
# Past every limit the restore had up to 2.0.23: 256 MB for one file, 10,000
# files, a 512 MB archive and 2 GB in total. Random bytes do not compress.
BIG_FILES, BIG_MB, SMALL_FILES = 5, 440, 10500


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content if isinstance(content, bytes) else json.dumps(content, separators=(",", ":")).encode())


def picture(path, color, size):
    from PIL import Image, ImageDraw

    image = Image.new("RGB", size, color)
    ImageDraw.Draw(image).rectangle([size[0] // 4, size[1] // 4, size[0] // 2, size[1] // 2], fill="white")
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "WEBP", quality=90)


def layers(text):
    return [{"id": f"layer-{text}", "type": "text", "name": text, "text": text, "x": 10, "y": 10, "visible": True}]


def insert(database, table, row):
    names = ", ".join(row)
    database.execute(f"INSERT INTO {table} ({names}) VALUES ({', '.join('?' * len(row))})", list(row.values()))


def merge(path, extra):
    old = json.loads(path.read_text("utf-8")) if path.exists() else {}
    write(path, {**old, **extra})


def seed(data, big):
    big_files, big_mb, small_files = (BIG_FILES, BIG_MB, SMALL_FILES) if big else (1, 8, 20)
    now = int(time.time() * 1000)
    database = sqlite3.connect(data / "gallery.db")
    projects = [("dc-alpha", "DC Alpha", "#b03030"), ("dc-beta", "DC Beta", "#3050b0"), ("dc-damaged", "DC Damaged", "#30a050")]
    for i, (key, name, color) in enumerate(projects):
        folder = data / "thumbnails" / key
        picture(folder / "full.webp", color, (1280, 720))
        picture(folder / "preview.webp", color, (640, 360))
        write(folder / "layers.json", {"schemaVersion": 1, "layers": layers(name)})
        row = {"id": key, "name": name, "createdAt": now - i, "updatedAt": now - i, "canvasWidth": 1280, "canvasHeight": 720}
        insert(database, "thumbnails", row)
    write(data / "thumbnails/dc-damaged/layers.json", b'{"schemaVersion":1,"layers":[{"id":"cut o')
    for key in ("dc-alpha", "dc-beta"):
        for n in (1, 2):
            write(data / f"revisions/{key}/{key}-rev{n}.json", {"schemaVersion": 1, "pages": []})
            insert(database, "project_revisions", {"id": f"{key}-rev{n}", "projectId": key, "createdAt": now - n, "name": f"Version {n}"})
        write(data / f"recovery/{key}.json", {"schemaVersion": 1, "savedAt": now, "pages": []})
    trashed = data / "trash/dc-trashed"
    picture(trashed / "full.webp", "#806020", (1280, 720))
    picture(trashed / "preview.webp", "#806020", (640, 360))
    write(trashed / "layers.json", {"schemaVersion": 1, "layers": layers("DC Trashed")})
    insert(database, "trash", {"id": "dc-trashed", "name": "DC Trashed", "deletedAt": now, "originalCreatedAt": now, "originalUpdatedAt": now, "canvasWidth": 1280, "canvasHeight": 720})
    picture(data / "preset-images/dc-preset.webp", "#202020", (64, 64))
    recording = data / "recordings/dc-recording"
    for n in range(big_files):
        recording.mkdir(parents=True, exist_ok=True)
        with open(recording / f"screen-{n}.mp4", "wb") as file:
            for _ in range(big_mb // 8):
                file.write(os.urandom(8 * 1024 * 1024))
    for n in range(small_files):
        write(recording / f"parts/{n // 1000}/{n}.json", {"n": n})
    insert(database, "recordings", {"id": "dc-recording", "name": "DC Recording", "projectDir": str(recording), "kind": "video", "createdAt": now, "updatedAt": now, "durationMs": 1000, "width": 1920, "height": 1080})
    database.commit()
    database.close()
    merge(data / "settings.json", {"onboarding_completed": True, "app_theme": "light", "dc_mark": MARK})
    merge(data / "license.json", {"dc_mark": MARK})
    merge(data / "presets.json", {"dc_mark": MARK})


def digest(path):
    total = hashlib.sha256()
    with open(path, "rb") as file:
        while piece := file.read(4 * 1024 * 1024):
            total.update(piece)
    return total.hexdigest()


def hashes(data):
    files = (p for d in DIRS for p in sorted((data / d).rglob("*")) if p.is_file())
    return {p.relative_to(data).as_posix(): digest(p) for p in files}


def compare(a, b, prefixes):
    def load(name):
        rows = json.loads(pathlib.Path(name).read_text())
        return {k: v for k, v in rows.items() if not prefixes or k.startswith(tuple(prefixes))}

    old, new = load(a), load(b)
    lost = [k for k in old if k not in new]
    changed = [k for k in old if k in new and old[k] != new[k]]
    added = [k for k in new if k not in old]
    print(f"{len(old)} files before, {len(new)} after, lost {len(lost)} {lost[:5]}, changed {len(changed)} {changed[:5]}, added {len(added)} {added[:5]}")
    return 1 if lost or changed or added or not old else 0


def ids(data):
    path = data / "gallery.db"
    if not path.exists():
        return {}
    database = sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True, timeout=10)
    known = {row[0] for row in database.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    tables = [t for t in ("thumbnails", "trash", "project_revisions", "recordings") if t in known]
    found = {t: sorted(row[0] for row in database.execute(f"SELECT id FROM {t}")) for t in tables}
    database.close()
    return found


def held(path):
    entries = [e for e in zipfile.ZipFile(path).infolist() if not e.is_dir()]
    recordings = [e for e in entries if e.filename.startswith("recordings/")]
    return {
        "archiveBytes": os.path.getsize(path),
        "files": len(entries),
        "totalBytes": sum(e.file_size for e in entries),
        "largestFile": max(e.file_size for e in entries),
        "recordingFiles": len(recordings),
        "recordingBytes": sum(e.file_size for e in recordings),
        "topLevel": sorted({e.filename.split("/")[0] for e in entries}),
    }


def read(pattern, pictures):
    """The first picture whose message matches. Text is compared without spaces,
    which the reader sometimes drops. x and y are the middle of the line."""
    import numpy
    from PIL import Image
    from rapidocr_onnxruntime import RapidOCR

    reader, wanted, seen = RapidOCR(), re.compile(pattern.replace(" ", ""), re.I), ""
    for picture in pictures:
        image = Image.open(picture).convert("RGB")
        left, top = image.width // 4, int(image.height * 0.76)
        part = image.crop((left, top, image.width - left, int(image.height * 0.95)))
        lines, _ = reader(numpy.array(part)[:, :, ::-1])
        text = " ".join(line[1] for line in lines or [])
        seen = text or seen
        if not wanted.search(text.replace(" ", "")):
            continue
        box = next((line[0] for line in lines if wanted.search(line[1].replace(" ", ""))), lines[0][0])
        x, y = (sum(corner[i] for corner in box) / 4 for i in (0, 1))
        return {"found": True, "text": text, "picture": picture, "x": int(left + x), "y": int(top + y)}
    return {"found": False, "text": seen}


def main():
    command, *rest = sys.argv[1:]
    if command == "seed":
        seed(pathlib.Path(rest[0]), rest[1] == "big")
    elif command == "hash":
        pathlib.Path(rest[1]).write_text(json.dumps(hashes(pathlib.Path(rest[0])), indent=0))
    elif command == "compare":
        return compare(rest[0], rest[1], rest[2:])
    elif command == "zip":
        print(json.dumps(held(rest[0])))
    elif command == "read":
        print(json.dumps(read(rest[0], rest[1:])))
    elif command == "db":
        print(json.dumps(ids(pathlib.Path(rest[0]))))
    return 0


if __name__ == "__main__":
    sys.exit(main())
