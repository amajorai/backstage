"""What is in a screenshot or a recording, against a picture of the screen
without anything of Backstage on it (Refs #165). Used by the capture parts of
the installed app test, on macOS and on Windows.

  same <file> <screen.png> <x,y,w,h | all> <report.png> [skip=x,y,w,h]...
      nothing but that part of the screen is on it, in every frame. A toolbar,
      a countdown or an outline shows as pixels that the screen did not have.
  most <file> <screen.png> <x,y,w,h | all> <report.png>
      it shows that part of the screen; a toolbar on it is no fault here
  other <file> <screen.png> <x,y,w,h | all> <report.png>
      it does not show that part of the screen
  extra <file> <screen.png> <x,y,w,h | all> <report.png> [skip=...]
      something that the screen did not have is on it (proves that "same" sees it)

<file> is a picture, a video, or "take:<data folder>" for the newest recording
of the library. A place counts from the corner of the screen picture, in its
pixels. A pixel counts as different when no pixel of the screen within two
pixels of it has a color like it, so the blur of a video is none. The worst
frame goes to <report.png>, with the differences in white below it.
"""
import importlib.util
import os
import pathlib
import subprocess
import sys

import numpy
from PIL import Image, ImageFilter

spec = importlib.util.spec_from_file_location("installed_app", pathlib.Path(__file__).parent.with_name("installed-app.py"))
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)

NEAR = 45  # colors of a video are a little off
FEW = 25  # pixels; an outline of one short side is more
RATE = 4  # frames looked at in each second


def recording(data):
    row = max(base.rows(data, "recordings"), key=lambda row: row["createdAt"])
    saved, _, path = base.project(data, row)
    clip = saved["edit"]["clips"]
    print(f"recording {row['id']} \"{saved['name']}\", clip {[(c['sourceStart'], c['sourceEnd']) for c in clip]}")
    return path


def frames(path):
    if path.suffix.lower() in (".png", ".jpg", ".jpeg"):
        yield 0.0, numpy.array(Image.open(path).convert("RGB")).astype(int)
        return
    found = base.probe(path)
    print(f"{path.name}: {found}")
    width, height = found["width"], found["height"]
    command = [str(base.tool("ffmpeg")), "-v", "error", "-i", str(path), "-vf", f"fps={RATE}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    done = subprocess.Popen(command, stdout=subprocess.PIPE)
    count = 0
    while len(piece := done.stdout.read(width * height * 3)) == width * height * 3:
        yield count / RATE, numpy.frombuffer(piece, numpy.uint8).reshape(height, width, 3).astype(int)
        count += 1
    done.wait()


def main():
    kind, name, screen, place, report, *rest = sys.argv[1:]
    path = recording(pathlib.Path(name[5:])) if name.startswith("take:") else base.newest(name)
    image = Image.open(screen).convert("RGB")
    x, y, width, height = (0, 0, *image.size) if place == "all" else (int(n) for n in place.split(","))
    part = image.crop((x, y, x + width, y + height))
    low = numpy.array(part.filter(ImageFilter.MinFilter(5))).astype(int) - NEAR
    high = numpy.array(part.filter(ImageFilter.MaxFilter(5))).astype(int) + NEAR
    look = numpy.ones((height, width), bool)
    for skip in rest:
        a, b, w, h = (int(n) for n in skip.removeprefix("skip=").split(","))
        look[max(b - y, 0):max(b - y + h, 0), max(a - x, 0):max(a - x + w, 0)] = False
    worst, count, wrong = (-1, 0.0, None, None), 0, []
    for second, frame in frames(path):
        # Video needs even sides, and the edges of an area can move by a pixel.
        h, w = frame.shape[:2]
        if abs(h - height) > 2 or abs(w - width) > 2:
            print(f"{path.name} is {w} x {h}, not {width} x {height}")
            return 1
        h, w = min(h, height), min(w, width)
        frame = frame[:h, :w]
        off = ((frame < low[:h, :w]) | (frame > high[:h, :w])).any(axis=2) & look[:h, :w]
        total = int(off.sum())
        count += 1
        if total > FEW:
            wrong.append(second)
        if total > worst[0]:
            worst = (total, second, frame, off)
    if not count:
        print(f"{path.name} has no frames")
        return 1
    total, second, frame, off = worst
    share = total / off.size
    pictures = numpy.vstack([frame.astype(numpy.uint8), numpy.repeat(off[:, :, None], 3, axis=2).astype(numpy.uint8) * 255])
    Image.fromarray(pictures).save(report)
    where = ""
    if total:
        rows, columns = numpy.where(off)
        where = f", within x {x + columns.min()} to {x + columns.max()} and y {y + rows.min()} to {y + rows.max()} of the screen"
    print(f"{path.name}: {count} frames of {width} x {height}, {len(wrong)} with something else on it {wrong[:3]} to {wrong[-1:]}")
    print(f"the worst at {second} s: {total} pixels ({share:.1%}) are not the screen's{where}; see {os.path.basename(report)}")
    good = {"same": not wrong, "extra": bool(wrong) and share < 0.5, "most": share < 0.25, "other": share > 0.6}[kind]
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(main())
