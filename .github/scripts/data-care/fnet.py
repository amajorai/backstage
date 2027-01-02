"""The network for the f parts of data-care. Nothing here ever reaches an AI service.

  clouds <folder>                  leads the addresses of the AI services to this machine, writes down which one
                                   the app asks for (the name in the first message of TLS) and ends the connection
  provider <folder> <port>         an AI provider on this machine: a model list and chat answers. The list waits
                                   while <folder>/hold is there
  slow <folder> <bytes a second>   passes the download of the upscaler on from the real address, never faster than that
  still <folder> <bytes>           the same at full speed, but after that many bytes nothing comes and the line stays open
  bria <folder> <port>             through the debugging port of the web view: the question "does this build have BRIA"
                                   is answered with yes, the page loads again, and this stays so while the program runs
  text <picture> <l> <t> <r> <b>   the text in one part of a picture

Each one writes ready.txt when it runs, and log.txt with one line for each thing that happens.
"""
import http.server
import json
import pathlib
import socket
import subprocess
import sys
import threading
import time
import urllib.request

HOSTS = pathlib.Path("C:/Windows/System32/drivers/etc/hosts")
GITHUB = ["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"]
CLOUDS = [
    "bedrock-runtime.us-east-1.amazonaws.com",
    # Where the old fault sent Bedrock: the resource name of Azure as its region.
    "bedrock-runtime.dc-studio-1.amazonaws.com",
    "dc-studio-1.openai.azure.com",
    "generativelanguage.googleapis.com",
    "api.openai.com",
    "api.anthropic.com",
    "api.groq.com",
    "api.mistral.ai",
    "openrouter.ai",
]
LOCK = threading.Lock()


def note(folder, name, text):
    with LOCK, open(folder / name, "a", encoding="utf-8") as file:
        file.write(f"{time.strftime('%H:%M:%S')} {text}\n")


def redirect(names):
    with open(HOSTS, "a", encoding="ascii") as file:
        file.write("".join(f"\n127.0.0.1 {name}" for name in names) + "\n")
    subprocess.run(["ipconfig", "/flushdns"], capture_output=True)


def first_message(client):
    hello = b""
    while len(hello) < 5 or len(hello) < 5 + int.from_bytes(hello[3:5], "big"):
        part = client.recv(8192)
        if not part:
            break
        hello += part
    return hello


def host_of(hello):
    """The server name in the first message of TLS."""
    at = 43
    at += 1 + hello[at]
    at += 2 + int.from_bytes(hello[at:at + 2], "big")
    at += 1 + hello[at]
    at += 2
    while at + 4 <= len(hello):
        kind, size = int.from_bytes(hello[at:at + 2], "big"), int.from_bytes(hello[at + 2:at + 4], "big")
        if kind == 0:
            return hello[at + 9:at + 4 + size].decode()
        at += 4 + size
    return ""


def listen(folder, names, serve):
    listener = socket.create_server(("127.0.0.1", 443))
    redirect(names)
    note(folder, "ready.txt", "ready")
    while True:
        client, _ = listener.accept()
        threading.Thread(target=serve, args=(client,), daemon=True).start()


def clouds(folder):
    def serve(client):
        with client:
            client.settimeout(10)
            try:
                note(folder, "log.txt", f"asked {host_of(first_message(client))}")
            except (OSError, IndexError) as error:
                note(folder, "log.txt", f"unreadable {error!r}")

    listen(folder, CLOUDS, serve)


def provider(folder, port):
    models = {"object": "list", "data": [{"id": f"dc-model-{n}", "object": "model"} for n in (1, 2, 3)]}

    class Answer(http.server.BaseHTTPRequestHandler):
        def say(self, body, kind="application/json"):
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            note(folder, "log.txt", f"asked GET {self.path}")
            while (folder / "hold").exists():
                time.sleep(0.1)
            try:
                self.say(json.dumps(models).encode())
                note(folder, "log.txt", f"answered GET {self.path}")
            except OSError as error:
                note(folder, "log.txt", f"hung up GET {self.path} {error!r}")

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            note(folder, "log.txt", f"asked POST {self.path} model={body.get('model')}")
            words = "DC Renamed Desk"
            base = {"id": "dc-1", "created": int(time.time()), "model": body.get("model")}
            if body.get("stream"):
                piece = {**base, "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": {"role": "assistant", "content": words}, "finish_reason": "stop"}]}
                self.say(f"data: {json.dumps(piece)}\n\ndata: [DONE]\n\n".encode(), "text/event-stream")
            else:
                self.say(json.dumps({**base, "object": "chat.completion", "choices": [{"index": 0, "message": {"role": "assistant", "content": words}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}}).encode())

        def log_message(self, *_):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", int(port)), Answer)
    note(folder, "ready.txt", "ready")
    server.serve_forever()


def download(folder, rate, limit):
    real = {name: socket.gethostbyname(name) for name in GITHUB}

    def up(source, target):
        try:
            while data := source.recv(16384):
                target.sendall(data)
        except OSError:
            pass

    def serve(client):
        with client:
            try:
                hello = first_message(client)
                host = host_of(hello)
                note(folder, "log.txt", f"open {host}")
                with socket.create_connection((real[host], 443)) as server:
                    server.sendall(hello)
                    threading.Thread(target=up, args=(client, server), daemon=True).start()
                    count, begin, said = 0, time.time(), 0
                    while data := server.recv(8192):
                        client.sendall(data)
                        count += len(data)
                        if count - said >= 5_000_000:
                            said = count
                            note(folder, "log.txt", f"passing {host} {count} bytes in {time.time() - begin:.0f} s")
                        if rate:
                            time.sleep(max(0, count / rate - (time.time() - begin)))
                        if limit and count >= limit:
                            note(folder, "log.txt", f"still {host} after {count} bytes")
                            # The line stays open until the app hangs up, or for ten minutes.
                            time.sleep(600)
                            return
                    note(folder, "log.txt", f"closed {host} {count} bytes in {time.time() - begin:.0f} s")
            except (OSError, KeyError, IndexError) as error:
                note(folder, "log.txt", f"failed {error!r}")

    listen(folder, GITHUB, serve)


BRIA = """(() => { const real = window.fetch; window.fetch = function (input, init) {
  const url = typeof input === 'string' ? input : (input && input.url) || String(input);
  if (url.includes('is_bria_available')) {
    window.dcBria = (window.dcBria || 0) + 1;
    return Promise.resolve(new Response('true', { status: 200, headers: { 'Tauri-Response': 'ok', 'Content-Type': 'application/json' } }));
  }
  return real.apply(this, arguments); }; })()"""


def bria(folder, port):
    import websocket

    pages = [p for p in json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=10)) if p["type"] == "page"]
    links = []
    for page in pages:
        link, number = websocket.create_connection(page["webSocketDebuggerUrl"], timeout=20, suppress_origin=True), 0
        links.append(link)

        def ask(method, **params):
            nonlocal number
            number += 1
            link.send(json.dumps({"id": number, "method": method, "params": params}))
            while True:
                answer = json.loads(link.recv())
                if answer.get("id") == number:
                    return answer

        ask("Page.enable")
        ask("Page.addScriptToEvaluateOnNewDocument", source=BRIA)
        ask("Page.reload")
        time.sleep(8)
        seen = ask("Runtime.evaluate", expression="window.dcBria || 0", returnByValue=True)
        note(folder, "log.txt", f"{page['url'][:80]} asked {seen.get('result', {}).get('result', {}).get('value')} times")
    note(folder, "ready.txt", f"ready, {len(links)} pages")
    # The script is gone as soon as the connection is.
    time.sleep(1200)


def text(picture, *box):
    import numpy
    from PIL import Image
    from rapidocr_onnxruntime import RapidOCR

    part = Image.open(picture).convert("RGB").crop([int(float(n)) for n in box])
    reader = RapidOCR()
    # A short word in a small picture is often missed: more room around it, and another size.
    for times in (2, 3, 4, 1):
        big = part.resize((part.width * times, part.height * times))
        page = Image.new("RGB", (big.width + 120, big.height + 120), part.getpixel((part.width // 2, 4)))
        page.paste(big, (60, 60))
        lines, _ = reader(numpy.array(page)[:, :, ::-1])
        if lines:
            print(" ".join(line[1] for line in lines))
            return
    print("")


if __name__ == "__main__":
    what, place, *more = sys.argv[1:]
    if what == "text":
        text(place, *more)
    else:
        place = pathlib.Path(place)
        place.mkdir(parents=True, exist_ok=True)
        if what in ("slow", "still"):
            download(place, *((int(more[0]), 0) if what == "slow" else (0, int(more[0]))))
        else:
            {"clouds": clouds, "provider": provider, "bria": bria}[what](place, *more)
