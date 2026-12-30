"""Projects with layers and groups for layersa.ps1 and layersb.ps1, and what the app saved of them.

  groups <data folder>               projects for the Layers panel (#190, #191)
  pictures <data folder> <png>       projects for paste, AI edits and rename (#194, #193, #217), and a picture to copy
  stack <data folder> <id> [page]    the saved layers of a page from bottom to top, as JSON
  line <png> <left> <right> <top> <bottom>   the height of the drop line in that part of the screen, or 0
"""
import base64
import importlib.util
import io
import json
import pathlib
import sqlite3
import sys
import time

spec = importlib.util.spec_from_file_location("care", pathlib.Path(__file__).parent.parent / "data-care.py")
care = importlib.util.module_from_spec(spec)
spec.loader.exec_module(care)
WIDTH, HEIGHT = 1280, 720


def layer(key, name, kind, x=0, y=0, group=None, **more):
    made = {
        "id": key, "name": name, "type": kind, "visible": True, "locked": False, "x": x, "y": y, "rotation": 0, "scaleX": 1, "scaleY": 1, "opacity": 1,
        "stroke": "", "strokeWidth": 0, **more,
    }
    return {**made, "groupId": group} if group else made


def box(name, n, parent=None, fill="#3060c0"):
    return layer(name.lower().replace(" ", "-"), name, "shape", 100 + 150 * n, 100 + 90 * n, parent, shapeType="rect", width=140, height=80, fill=fill, cornerRadius=0)


def head(key, name, parent=None):
    return layer(key, name, "group", group=parent, collapsed=False)


def ground(key="bg"):
    return layer(key, "Background", "shape", shapeType="rect", width=WIDTH, height=HEIGHT, fill="#ffffff", cornerRadius=0, locked=True)


def words(key, name, text, y):
    return layer(key, name, "text", 200, y, text=text, width=800, fontSize=60, fontFamily="Arial", fontStyle="bold", fill="#00a000", shadowColor="", shadowBlur=0,
                 shadowOffsetX=0, shadowOffsetY=0, backgroundColor="", backgroundPadding=0, backgroundCornerRadius=0)


def projects(data, made):
    database = sqlite3.connect(data / "gallery.db")
    for n, (key, (name, layers)) in enumerate(made.items()):
        folder, now = data / "thumbnails" / key, int(time.time() * 1000) + n
        care.picture(folder / "full.webp", "#d0d0d0", (WIDTH, HEIGHT))
        care.picture(folder / "preview.webp", "#d0d0d0", (640, 360))
        care.write(folder / "layers.json", {"schemaVersion": 1, "layers": layers})
        care.insert(database, "thumbnails", {"id": key, "name": name, "createdAt": now, "updatedAt": now, "canvasWidth": WIDTH, "canvasHeight": HEIGHT})
    database.commit()
    database.close()


def groups(data):
    projects(data, {
        "dc-nest": ("DC Nest", [ground(), head("outer", "DC Outer"), box("DC Ant", 0, "outer"), box("DC Bee", 1, "outer")]),
        "dc-pair": ("DC Pair", [ground(), head("outer", "DC Outer"), box("DC Ant", 0, "outer"), box("DC Cow", 2)]),
        # What 2.0.23 saves after New Group from Layer on DC Bee: DC Cow is cut off from its group.
        "dc-hurta": ("DC Hurta", [ground(), head("outer", "DC Outer"), box("DC Ant", 0, "outer"), head("inner", "Group"), box("DC Bee", 1, "inner"), box("DC Cow", 2, "outer")]),
        # What 2.0.23 saves after Group Selection of DC Outer and DC Cow: DC Ant lies under its group.
        "dc-hurtb": ("DC Hurtb", [ground(), box("DC Ant", 0, "outer"), head("inner", "Group"), head("outer", "DC Outer", "inner"), box("DC Cow", 2, "inner")]),
        "dc-order": ("DC Order", [ground(), box("DC Ant", 0), box("DC Bee", 1), box("DC Cow", 2), box("DC Dog", 3)]),
        "dc-mixed": ("DC Mixed", [ground(), head("outer", "DC Outer"), box("DC Ant", 0, "outer"), box("DC Bee", 1, "outer"), box("DC Cow", 2)]),
    })


def portrait():
    """A person of simple shapes, for the model that finds what is in front."""
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (600, 480), "#8fb8d8")
    draw = ImageDraw.Draw(image)
    draw.ellipse([130, 290, 470, 700], fill="#a02020")
    draw.rectangle([265, 230, 335, 320], fill="#e0a880")
    draw.ellipse([210, 70, 390, 290], fill="#f0b890")
    draw.pieslice([200, 50, 400, 260], 180, 360, fill="#402010")
    draw.ellipse([255, 165, 275, 180], fill="#202020")
    draw.ellipse([325, 165, 345, 180], fill="#202020")
    draw.arc([265, 190, 335, 245], 20, 160, fill="#802020", width=5)
    return image


def pictures(data, png):
    from PIL import Image

    Image.new("RGB", (300, 200), "#ff8000").save(png)
    file = io.BytesIO()
    portrait().resize((100, 80)).save(file, "PNG")  # small: the software Vulkan of a test machine is slow
    url = "data:image/png;base64," + base64.b64encode(file.getvalue()).decode()
    photo = layer("photo", "DC Photo", "image", 100, 100, dataUrl=url, width=600, height=480, cornerRadius=0)
    projects(data, {
        "dc-paste": ("DC Paste", [ground(), box("DC Box", 1)]),
        "dc-pages": ("DC Pages", [{"id": "one", "layers": [ground("bg1"), box("DC Other", 4)]}, {"id": "two", "layers": [ground("bg2"), photo]}]),
        "dc-names": ("DC Names", [ground(), box("DC Box", 1), words("caption", "DC Caption", "Hello there", 400)]),
    })


def stack(data, key, page):
    saved = json.loads((data / "thumbnails" / key / "layers.json").read_text("utf-8"))["layers"]
    pages = [p["layers"] for p in saved] if saved and "layers" in saved[0] else [saved]
    layers = pages[page]
    names, parent = {l["id"]: l["name"] for l in layers}, {l["id"]: l.get("groupId") for l in layers}

    def inside(key, group):
        seen = set()
        while key and key not in seen:
            seen.add(key)
            key = parent.get(key)
            if key == group:
                return True
        return False

    # A group is whole when all that is in it follows its header without a gap.
    apart = []
    for n, head_ in enumerate(layers):
        held = [i for i, l in enumerate(layers) if head_["type"] == "group" and inside(l["id"], head_["id"])]
        if held != list(range(n + 1, n + 1 + len(held))):
            apart.append(head_["name"])
    return {
        "layers": [l["name"] + (f" in {names.get(l['groupId'], '?')}" if l.get("groupId") else "") for l in layers],
        "types": [l["type"] for l in layers],
        "boxes": [{k: l.get(k) for k in ("x", "y", "width", "height")} for l in layers],
        "apart": apart,
        "pages": len(pages),
    }


def line(png, left, right, top, bottom):
    """The line is as wide as the rows and up to 4 pixels high."""
    import numpy
    from PIL import Image

    part = numpy.array(Image.open(png).convert("RGB")).astype(int)[top:bottom, left:right]
    plain = (part.max(axis=1) - part.min(axis=1)).max(axis=1) < 12
    color = part.mean(axis=1)
    strips, start = [], 0
    for y in range(1, len(part) + 1):
        if y == len(part) or not plain[y] or not plain[start] or abs(color[y] - color[start]).max() > 12:
            strips.append((start, y))
            start = y
    found = []
    for a, b in strips:
        if 0 < a and b < len(part) and b - a <= 4 and plain[a]:
            strong = min(abs(color[a] - color[a - 1]).max(), abs(color[a] - color[b]).max())
            found.append((strong, top + (a + b) / 2))
    best = max(found, default=(0, 0))
    print(f"strips {[(int(s), y) for s, y in found]}", file=sys.stderr)
    return best[1] if best[0] > 60 else 0


if __name__ == "__main__":
    what, *rest = sys.argv[1:]
    if what == "groups":
        groups(pathlib.Path(rest[0]))
    elif what == "pictures":
        pictures(pathlib.Path(rest[0]), rest[1])
    elif what == "stack":
        print(json.dumps(stack(pathlib.Path(rest[0]), rest[1], int(rest[2]) if len(rest) > 2 else 0)))
    elif what == "line":
        print(line(rest[0], *map(int, rest[1:])))
