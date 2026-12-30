"""Pictures, folders and failing writes for librarya.ps1 and libraryb.ps1, and what the gallery holds.

  pictures <folder> <name>          five files: three good pictures, an empty and a damaged one between them; prints their paths
  folders <data folder>             projects in the folders "DC Keep", "DC Team" and "DC Gone"
  rows <data folder>                projects, folders and archive folders in the database, and the project folders on disk, as JSON
  layers <data folder> <id>         how many layers of a project are pictures
  lock <data folder> <sign>         nobody else can write in the database until the file <sign>.stop is there
  fail <data folder> <what>         the database refuses one kind of write: archive, second, insert or delete
  heal <data folder>                takes that away again
  block <data folder> <n> <sign>    the picture of the n-th new project cannot be written, until <sign>.stop is there
"""
import json
import os
import pathlib
import random
import sqlite3
import sys
import time

from PIL import Image

LIMIT = 150
FAULTS = {
    "archive": "BEFORE UPDATE OF archivedAt ON thumbnails WHEN NEW.archivedAt IS NOT NULL",
    # The first project of the folder can be archived, the next one cannot.
    "second": "BEFORE UPDATE OF archivedAt ON thumbnails WHEN NEW.archivedAt IS NOT NULL AND EXISTS "
              "(SELECT 1 FROM thumbnails WHERE folderId = OLD.folderId AND archivedAt IS NOT NULL)",
    "insert": "BEFORE INSERT ON thumbnails",
    "delete": "BEFORE DELETE ON folders",
}


def pictures(folder, name):
    folder.mkdir(parents=True, exist_ok=True)
    paths = [folder / f"{name}-{part}.png" for part in ("good1", "empty", "good2", "damaged", "good3")]
    for path, color in zip(paths, ("#b03030", None, "#30a050", "#808080", "#3050b0")):
        if color:
            Image.new("RGB", (640, 360), color).save(path)
        else:
            path.write_bytes(b"")
    # The name and the first bytes of a PNG, and nothing after them that is one.
    paths[3].write_bytes(paths[3].read_bytes()[:8] + random.Random(1).randbytes(4000))
    return [str(path) for path in paths]


def folders(data):
    database, now = sqlite3.connect(data / "gallery.db"), int(time.time() * 1000)
    made = {"dc-keep": ("DC Keep", ["DC K1", "DC K2"]), "dc-team": ("DC Team", ["DC T1", "DC T2", "DC T3"]), "dc-gone": ("DC Gone", ["DC G1", "DC G2"])}
    for n, (key, (name, projects)) in enumerate(made.items()):
        database.execute("INSERT INTO folders (id, name, createdAt, sortOrder) VALUES (?, ?, ?, ?)", (key, name, now + n, n))
        for i, project in enumerate(projects):
            own = project.lower().replace(" ", "-")
            for file, size in {"full.webp": (1280, 720), "preview.webp": (640, 360)}.items():
                (data / "thumbnails" / own).mkdir(parents=True, exist_ok=True)
                Image.new("RGB", size, ("#907020", "#209070", "#702090")[n]).save(data / "thumbnails" / own / file, "WEBP")
            at = now + 10 * n + i
            database.execute("INSERT INTO thumbnails (id, name, createdAt, updatedAt, canvasWidth, canvasHeight, folderId) VALUES (?, ?, ?, ?, 1280, 720, ?)", (own, project, at, at, key))
    database.commit()
    database.close()


def rows(data):
    database = sqlite3.connect(f"{(data / 'gallery.db').as_uri()}?mode=ro", uri=True, timeout=10)
    database.row_factory = sqlite3.Row

    def every(query):
        return [dict(row) for row in database.execute(query)]

    found = {
        "projects": every("SELECT id, name, folderId, archivedAt, archiveFolderId FROM thumbnails ORDER BY name"),
        "folders": every("SELECT id, name FROM folders ORDER BY name"),
        "archiveFolders": every("SELECT id, name FROM archive_folders ORDER BY name"),
    }
    database.close()
    disk = [folder for folder in (data / "thumbnails").iterdir() if folder.is_dir()]
    found["disk"] = [folder.name for folder in disk]
    found["unfinished"] = [f"{folder.name}: {sorted(os.listdir(folder))}" for folder in disk if not ((folder / "full.webp").is_file() and (folder / "preview.webp").is_file())]
    return found


def layers(data, key):
    path = data / "thumbnails" / key / "layers.json"
    if not path.exists():
        return -1
    saved = json.loads(path.read_text("utf-8"))["layers"]
    # The list holds the layers, or pages with layers.
    flat = [layer for item in saved for layer in (item["layers"] if "layers" in item else [item])]
    return sum(layer["type"] == "image" for layer in flat)


def until_stop(sign):
    end = time.time() + LIMIT
    while time.time() < end and not os.path.exists(f"{sign}.stop"):
        time.sleep(0.1)


def lock(data, sign):
    database = sqlite3.connect(data / "gallery.db", timeout=20, isolation_level=None)
    database.execute("BEGIN IMMEDIATE")
    pathlib.Path(f"{sign}.ready").touch()
    until_stop(sign)
    database.execute("ROLLBACK")
    database.close()


def heal(data):
    database = sqlite3.connect(data / "gallery.db", timeout=20)
    for name in FAULTS:
        database.execute(f"DROP TRIGGER IF EXISTS dc_{name}")
    database.commit()
    database.close()


def fail(data, what):
    database = sqlite3.connect(data / "gallery.db", timeout=20)
    database.execute(f"CREATE TRIGGER dc_{what} {FAULTS[what]} BEGIN SELECT RAISE(ABORT, 'data care: not now'); END")
    database.commit()
    database.close()


def block(data, count, sign):
    home = str(data / "thumbnails")
    old, new, end = set(os.listdir(home)), [], time.time() + LIMIT
    pathlib.Path(f"{sign}.ready").touch()
    while len(new) < count and time.time() < end and not os.path.exists(f"{sign}.stop"):
        new += [name for name in os.listdir(home) if name not in old and name not in new]
    if len(new) < count:
        print("nothing to block")
        return
    wall = os.path.join(home, new[count - 1], "full.webp")
    try:
        os.mkdir(wall)
    except FileExistsError:
        print("too late to block")
        return
    print(f"blocked {new[count - 1]}", flush=True)
    until_stop(sign)
    try:
        os.rmdir(wall)
    except FileNotFoundError:
        pass  # the app has removed the whole folder


def main():
    command, where, *rest = sys.argv[1:]
    where = pathlib.Path(where)
    if command == "pictures":
        print("\n".join(pictures(where, rest[0])))
    elif command == "folders":
        folders(where)
    elif command == "rows":
        print(json.dumps(rows(where)))
    elif command == "layers":
        print(layers(where, rest[0]))
    elif command == "lock":
        lock(where, rest[0])
    elif command == "fail":
        fail(where, rest[0])
    elif command == "heal":
        heal(where)
    elif command == "block":
        block(where, int(rest[0]), rest[1])
    else:
        raise SystemExit(__doc__)


main()
