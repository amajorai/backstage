"""The measure of gsync.ps1 (#282).
  clock                          a strip of 24 squares at the top left: the time in ms, as a Gray code
  measure <take> <ffmpeg> <out>  how far camera and microphone move against that clock from one
                                 stretch between two pauses to the next, as JSON on the last line
"""
import json, math, pathlib, re, statistics, subprocess, sys, time

BITS, SIDE = 24, 40


def clock():
    import tkinter
    root = tkinter.Tk(); root.overrideredirect(True); root.attributes("-topmost", True); root.geometry(f"{BITS * SIDE}x{SIDE}+0+0")
    canvas = tkinter.Canvas(root, width=BITS * SIDE, height=SIDE, highlightthickness=0, bg="black"); canvas.pack()
    squares = [canvas.create_rectangle(i * SIDE, 0, (i + 1) * SIDE, SIDE, width=0, fill="black") for i in range(BITS)]

    def tick():
        now = int(time.time() * 1000) % (1 << BITS); code = now ^ (now >> 1)
        for i, square in enumerate(squares):
            canvas.itemconfig(square, fill="white" if code >> (BITS - 1 - i) & 1 else "black")
        root.after(8, tick)
    tick(); root.mainloop()


def raw(ffmpeg, path, *args):
    return subprocess.run([ffmpeg, "-v", "error", "-i", str(path), *args, "-"], capture_output=True, check=True).stdout


def screen(ffmpeg, path):
    """The clock in each picture of the screen, 30 a second: a list of ms or None."""
    data = raw(ffmpeg, path, "-vf", f"fps=30,crop={BITS * SIDE}:{SIDE}:0:0,scale={BITS * 5}:5:flags=area,format=gray", "-f", "rawvideo")
    size = BITS * 25; times = []
    for at in range(0, len(data) - size + 1, size):
        value = 0; sure = True
        for i in range(BITS):
            light = data[at + BITS * 5 * 2 + i * 5 + 2]
            sure = sure and not 90 < light < 165; value = value << 1 | (light > 127)
        shift = value >> 1
        while shift:
            value ^= shift; shift >>= 1
        times.append(value if sure else None)
    return times


def stretches(times):
    """Parts of the file without a jump of the clock: (first, last) picture."""
    parts = []; start = None; last = None; last_at = 0
    for i, value in enumerate(times):
        if value is None:
            continue
        if start is None:
            start = i
        elif abs((value - last) - (i - last_at) * 1000 / 30) > 700:
            parts.append((start, last_at)); start = i
        last, last_at = value, i
    if start is not None:
        parts.append((start, last_at))
    return [p for p in parts if p[1] - p[0] > 45]


def when(times, ms):
    """The clock on the screen at a time in the file."""
    i = round(ms * 30 / 1000)
    for near in (i, i + 1, i - 1, i + 2, i - 2):
        if 0 <= near < len(times) and times[near] is not None:
            return times[near] + ms - near * 1000 / 30
    return None


def part_of(parts, ms):
    i = ms * 30 / 1000
    return next((n for n, (a, b) in enumerate(parts) if a + 9 <= i <= b - 9), None)


def camera(ffmpeg, path, offset, times, parts, out):
    from PIL import Image
    from rapidocr_onnxruntime import RapidOCR
    read = RapidOCR(); found = {}
    folder = pathlib.Path(out) / "camera"; folder.mkdir(exist_ok=True)
    subprocess.run([ffmpeg, "-v", "error", "-y", "-i", str(path), "-vf", "fps=30,select=not(mod(n\\,20))", "-fps_mode", "passthrough", str(folder / "%04d.png")], check=True)
    for n, file in enumerate(sorted(folder.glob("*.png"))):
        at = n * 20 * 1000 / 30 + offset; part = part_of(parts, at)
        if part is None:
            continue
        image = Image.open(file).convert("L"); image = image.crop((0, 0, image.width, image.height // 4))
        if image.width > 1000:
            image = image.resize((image.width // 2, image.height // 2))
        text = " ".join(line[1] for line in (read(image)[0] or []))
        match = re.search(r"(\d\d)\D{1,2}(\d\d)\D{1,2}(\d{3})", text); clock = when(times, at)
        if n < 4 or not match:
            print(f"  camera at {at:.0f} ms reads: {text[:60]}")
        if match and clock is not None:
            # Minutes, seconds and ms: the pie of the test picture hides the hour, and
            # the number of the picture follows the ms, often without a space.
            m, s, ms = map(int, match.groups()); found.setdefault(part, []).append(clock - (m * 60 + s) * 1000 - ms)
    return {part: statistics.median(values) for part, values in found.items() if len(values) >= 2}


def microphone(ffmpeg, path, offset, times, parts):
    """The test microphone beeps twice a second: the place of the beeps within that half second."""
    data = memoryview(raw(ffmpeg, path, "-ac", "1", "-ar", "8000", "-f", "s16le")).cast("h"); step = 40  # 5 ms
    level = [max(map(abs, data[i:i + step]), default=0) for i in range(0, len(data) - step, step)]
    top = sorted(level)[int(len(level) * 0.995)]; starts = [i * 5 for i in range(20, len(level)) if level[i] > top * 0.35 and max(level[i - 20:i]) <= top * 0.35]
    print(f"  microphone: {len(starts)} beeps, loudest {top}, first at {starts[:6]}"); found = {}
    for at in starts:
        part = part_of(parts, at + offset); clock = when(times, at + offset)
        if part is not None and clock is not None:
            found.setdefault(part, []).append(clock % 500 / 500 * 2 * math.pi)
    return {part: math.atan2(sum(map(math.sin, v)), sum(map(math.cos, v))) / 2 / math.pi * 500 for part, v in found.items() if len(v) >= 3}


def measure(take, ffmpeg, out):
    take = pathlib.Path(take); sources = json.loads((take / "project.json").read_text("utf-8"))["sources"]
    times = screen(ffmpeg, take / sources["display"]["path"]); parts = stretches(times)
    print(f"  clock read in {sum(t is not None for t in times)} of {len(times)} pictures, stretches in s: {[(round(a / 30, 1), round(b / 30, 1)) for a, b in parts]}")
    cam = camera(ffmpeg, take / sources["camera"]["path"], sources["camera"].get("offsetMs") or 0, times, parts, out)
    mic = microphone(ffmpeg, take / sources["microphone"]["path"], sources["microphone"].get("offsetMs") or 0, times, parts)
    first = lambda d: d[min(d)] if d else 0
    cam = {k: round(v - first(cam)) for k, v in cam.items()}; base = first(mic); mic = {k: round((v - base + 250) % 500 - 250) for k, v in mic.items()}
    print(f"  camera against the screen, ms from the first stretch: {cam}"); print(f"  microphone against the screen: {mic}")
    print(json.dumps({"stretches": len(parts), "camera": max(map(abs, cam.values()), default=9999), "cameraParts": len(cam), "microphone": max(map(abs, mic.values()), default=9999), "microphoneParts": len(mic)}))


if sys.argv[1] == "clock":
    clock()
else:
    measure(*sys.argv[2:5])
