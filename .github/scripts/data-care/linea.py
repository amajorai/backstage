"""A video project for linea.ps1 and lineb.ps1, and what the app saved of it.

  make <data folder> <wav>   "DC Line": two clips, the second with a transition and sound fades, two titles, one title
                             on a locked lane, the spoken sentence of the wav at known times, and a transcript
  state <data folder>        the saved clips, and for each title its time and the source time of the picture under it
"""
import importlib.util
import json
import pathlib
import sqlite3
import subprocess
import sys
import time
import wave

spec = importlib.util.spec_from_file_location("care", pathlib.Path(__file__).parent.parent / "data-care.py")
care = importlib.util.module_from_spec(spec)
spec.loader.exec_module(care)
LENGTH = 30000
SPOKEN = [1, 5, 12, 16, 22, 26]
WORDS = [("alpha", 12000, 13000), ("bravo", 13000, 14000), ("charlie", 14000, 14500), ("delta", 16000, 17000), ("echo", 17000, 18000)]


def title(key, start, end):
    text = {
        "content": key, "fontFamily": "Inter, sans-serif", "fontSize": 0.08, "fontWeight": 700, "italic": False, "color": "#ffffff",
        "align": "center", "lineHeight": 1.2, "letterSpacing": 0, "strokeColor": "#000000", "strokeWidth": 0, "background": None, "shadow": True,
    }
    return {"id": key, "type": "text", "start": start, "durationMs": end - start, "text": text}


def make(data, wav):
    care.video(data)
    ffmpeg = "C:/data-care/ffmpeg.exe"
    folder = data / "recordings/dc-line"
    folder.mkdir(parents=True, exist_ok=True)
    with wave.open(wav) as said:
        rate, width = said.getframerate(), said.getsampwidth() * said.getnchannels()
        spoken = said.readframes(said.getnframes())
        shape = said.getparams()
    print(f"the sentence takes {len(spoken) / width / rate:.1f} s")
    sound = bytearray(rate * width * LENGTH // 1000)
    for second in SPOKEN:
        at = second * rate * width
        sound[at:at + len(spoken)] = spoken
    with wave.open(str(folder / "say.wav"), "wb") as out:
        out.setparams(shape)
        out.writeframes(bytes(sound))
    subprocess.run([
        ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size=1280x720:rate=30:duration={LENGTH // 1000}", "-i", folder / "say.wav",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-t", str(LENGTH // 1000), folder / "display.mp4",
    ], check=True)
    (folder / "say.wav").unlink()
    care.write(folder / "project.json", {
        "schemaVersion": 3, "id": "dc-line", "name": "DC Line", "kind": "recording",
        "createdAt": "2026-12-01T00:00:00Z", "updatedAt": "2026-12-01T00:00:00Z",
        "sources": {"display": {"path": "display.mp4", "width": 1280, "height": 720, "fps": 30, "durationMs": LENGTH, "offsetMs": 0, "hasAudio": True}},
        "transcripts": [{
            "source": "display", "model": {"engine": "test", "name": "a test", "version": "1"}, "createdAt": "2026-12-01T00:00:00Z",
            "words": [{"text": text, "start": start, "end": end} for text, start, end in WORDS],
        }],
        "edit": {
            "clips": [
                {"id": "c1", "sourceStart": 0, "sourceEnd": 10000, "speed": 1},
                {"id": "c2", "sourceStart": 10000, "sourceEnd": LENGTH, "speed": 1, "fadeInMs": 400, "fadeOutMs": 600, "transitionIn": {"type": "crossfade", "durationMs": 500}},
            ],
            "zooms": [],
            "tracks": [
                {"id": "t1", "kind": "overlay", "items": [title("DC One", 2000, 3000), title("DC Two", 16500, 17500)]},
                {"id": "t2", "kind": "overlay", "locked": True, "items": [title("DC Fixed", 24000, 25000)]},
            ],
        },
    })
    now = int(time.time() * 1000)
    database = sqlite3.connect(data / "gallery.db")
    care.insert(database, "recordings", {"id": "dc-line", "name": "DC Line", "projectDir": str(folder), "kind": "video", "createdAt": now, "updatedAt": now, "durationMs": LENGTH, "width": 1280, "height": 720})
    database.commit()
    database.close()


def state(data):
    edit = json.loads((data / "recordings/dc-line/project.json").read_text("utf-8"))["edit"]

    def picture(at):
        before = 0
        for clip in edit["clips"]:
            length = (clip["sourceEnd"] - clip["sourceStart"]) / clip["speed"]
            if at < before + length:
                return round(clip["sourceStart"] + (at - before) * clip["speed"])
            before += length
        return None

    return {
        "clips": [{
            "from": round(c["sourceStart"]), "to": round(c["sourceEnd"]), "speed": c["speed"], "transition": bool(c.get("transitionIn")),
            "fadeIn": c.get("fadeInMs") or 0, "fadeOut": c.get("fadeOutMs") or 0,
        } for c in edit["clips"]],
        "titles": {i["id"].split()[1]: {"start": round(i["start"]), "picture": picture(i["start"])} for t in edit["tracks"] for i in t["items"]},
    }


if __name__ == "__main__":
    folder = pathlib.Path(sys.argv[2])
    if sys.argv[1] == "make":
        make(folder, sys.argv[3])
    else:
        print(json.dumps(state(folder)))
