"""Plays github.com for the updater on a test machine (see feed.sh).

  feed.py <work folder>

latest.json is the published one of an old release with only the version number
raised to 2.0.25, so its signatures are the published ones. The app takes them
because releases up to v2.0.19 were signed without a version. The installer is
held back until the file "go" is in the work folder. asked.txt tells what the
app asked for, and when.
"""
import json
import pathlib
import ssl
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ANNOUNCED = "2.0.25"
work = pathlib.Path(sys.argv[1])


def note(text):
    with open(work / "asked.txt", "a", encoding="utf-8") as file:
        file.write(time.strftime("%H:%M:%S", time.gmtime()) + " " + text + "\n")


class Answer(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def give(self, status, content):
        self.send_response(status)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        name = self.path.split("?")[0].split("/")[-1]
        if name == "ready":
            return self.give(200, b"update test feed")
        if name == "latest.json":
            feed = json.loads((work / "files" / "latest.json").read_text("utf-8"))
            note(f"list asked: {self.path}, {feed['version']} announced as {ANNOUNCED}")
            feed["version"] = ANNOUNCED
            return self.give(200, json.dumps(feed).encode())
        file = work / "files" / name
        if "/releases/download/" not in self.path or not file.is_file():
            note(f"not here: {self.path}")
            return self.give(404, b"")
        note(f"installer asked: {name}")
        while not (work / "go").exists():
            time.sleep(0.2)
        self.give(200, file.read_bytes())
        note(f"installer sent: {name}")


class Server(ThreadingHTTPServer):
    daemon_threads = True

    # In the thread of the request: a slow handshake must not stop the others.
    def finish_request(self, request, client_address):
        with context.wrap_socket(request, server_side=True) as secure:
            super().finish_request(secure, client_address)

    def handle_error(self, request, client_address):
        note(f"request ended early: {sys.exc_info()[1]}")


context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(work / "site.crt", work / "site.key")
note("ready")
Server(("127.0.0.1", 443), Answer).serve_forever()
