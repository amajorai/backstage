"""Throwaway image projects for savea.ps1, saveb.ps1 and savec.ps1, and what is on disk of them.

  seed <data folder> <images>           the projects; sv-big gets this many pictures of noise (8 MB each)
  setting <data folder> <key> <json>    one key of settings.json
  layers <data folder> <project>        the layers.json of a project: whole or not, and its layer names
  state <data folder> <project>         every file of a project: SHA-256, size, whole or not
"""
import base64
import hashlib
import io
import json
import os
import pathlib
import sqlite3
import sys
import time

BIG = (1920, 1080)


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content if isinstance(content, bytes) else json.dumps(content, separators=(",", ":")).encode())


def picture(path, color, size):
    from PIL import Image

    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, color).save(path, "WEBP", quality=90)


def layer(key, name, kind, x, y, **more):
    return {
        "id": key, "name": name, "type": kind, "visible": True, "locked": False, "x": x, "y": y, "rotation": 0, "scaleX": 1, "scaleY": 1, "opacity": 1,
        "stroke": "", "strokeWidth": 0, **more,
    }


def base(size, box):
    return [
        layer("bg", "Background", "shape", 0, 0, shapeType="rect", width=size[0], height=size[1], fill="#ff00ff", cornerRadius=0, locked=True),
        layer("box", box, "shape", 200, 200, shapeType="rect", width=300, height=140, fill="#0000ff", cornerRadius=0),
    ]


def noise(n):
    from PIL import Image

    data = io.BytesIO()
    Image.frombytes("RGB", BIG, os.urandom(BIG[0] * BIG[1] * 3)).save(data, "PNG", compress_level=0)
    url = "data:image/png;base64," + base64.b64encode(data.getvalue()).decode()
    return layer(f"noise{n}", f"SV Noise {n}", "image", 40 * n, 30 * n, width=BIG[0], height=BIG[1], cornerRadius=0, dataUrl=url)


def seed(data, images):
    now = int(time.time() * 1000)
    small = (1280, 720)
    projects = {
        "sv-lost": ("SV Lost", small, None),
        "sv-lock": ("SV Lock", small, base(small, "SV Lock Box")),
        "sv-orig": ("SV Orig", small, base(small, "SV Orig Box")),
        "sv-hist": ("SV Hist", small, base(small, "SV Hist Box")),
        "sv-big": ("SV Big", BIG, base(BIG, "SV Big Box") + [noise(n) for n in range(1, images + 1)]),
    }
    database = sqlite3.connect(data / "gallery.db")
    for n, (key, (name, size, layers)) in enumerate(projects.items()):
        folder = data / "thumbnails" / key
        picture(folder / "full.webp", "#ff00ff", size)
        picture(folder / "preview.webp", "#ff00ff", size)
        whole = {"schemaVersion": 1, "layers": layers}
        write(folder / "layers.json", whole if layers else b'{"schemaVersion":1,"layers":[{"id":"cut o')
        at = now - 60000 - n
        row = (key, name, at, at, *size)
        database.execute("INSERT OR REPLACE INTO thumbnails (id, name, createdAt, updatedAt, canvasWidth, canvasHeight) VALUES (?, ?, ?, ?, ?, ?)", row)
    database.commit()
    database.close()
    # What the app keeps every 60 seconds while there is unsaved work.
    write(data / "recovery/sv-lost.json", {"schemaVersion": 1, "savedAt": now, "pages": [{"id": "page", "layers": base(small, "SV Kept Box")}]})
    policy = {"schemaVersion": 1, "external": {"destructive": "allow"}}
    for key, value in {"mcp_bridge_enabled": True, "agent_tool_policy": policy, "analytics_enabled": False, "auto_check_for_updates": False}.items():
        setting(data, key, value)


def setting(data, key, value):
    path = data / "settings.json"
    write(path, {**json.loads(path.read_text("utf-8")), key: value})


def read_layers(content):
    """The names of all layers, and one hash of all pictures in them. Throws when the file is not whole."""
    saved = json.loads(content)["layers"]
    flat = [one for item in saved for one in (item["layers"] if "layers" in item else [item])]
    pictures = hashlib.sha256("".join(one.get("dataUrl", "") for one in flat).encode()).hexdigest()
    return {"names": [one["name"] for one in flat], "pictures": pictures}


def layers(data, project):
    try:
        return {"whole": True, **read_layers((data / "thumbnails" / project / "layers.json").read_bytes())}
    except (ValueError, KeyError, TypeError) as error:
        return {"whole": False, "names": [], "why": str(error)[:120]}


def whole_picture(content):
    from PIL import Image

    # A WebP file says at its start how long it is.
    if content[:4] != b"RIFF" or int.from_bytes(content[4:8], "little") + 8 != len(content):
        return False
    try:
        Image.open(io.BytesIO(content)).load()
        return True
    except Exception:
        return False


def state(data, project):
    found = {}
    for path in sorted((data / "thumbnails" / project).iterdir()):
        content = path.read_bytes()
        one = {"sha": hashlib.sha256(content).hexdigest(), "bytes": len(content)}
        if ".json" in path.name:
            try:
                one.update({"whole": True, **read_layers(content)})
            except (ValueError, KeyError, TypeError):
                one["whole"] = False
        else:
            one["whole"] = whole_picture(content)
        found[path.name] = one
    return found


def main():
    command, folder, *rest = sys.argv[1:]
    data = pathlib.Path(folder)
    if command == "seed":
        seed(data, int(rest[0]))
    elif command == "setting":
        setting(data, rest[0], json.loads(rest[1]))
    elif command == "layers":
        database = sqlite3.connect(data / "gallery.db")
        size = database.execute("SELECT canvasWidth, canvasHeight FROM thumbnails WHERE id = ?", (rest[0],)).fetchone()
        database.close()
        print(json.dumps({**layers(data, rest[0]), "size": "x".join(map(str, size or ()))}))
    elif command == "state":
        print(json.dumps(state(data, rest[0])))


if __name__ == "__main__":
    main()
