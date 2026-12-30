"""The license server of licensea.ps1 and licenseb.ps1, played on the test machine, and what the app keeps.

  serve <work folder> <address> <version>       answers for api.polar.sh and for the release list of
                                                api.github.com, as <work folder>/answers.json says at that
                                                moment, and writes each request to asked.jsonl
  store <data folder> <key> <age> <end>         a license checked <age> days ago, updates until <end> days from now
  empty <data folder>                           no license
  stored <data folder> <key>                    what license.json holds, as JSON, without the key itself
  badge <picture>                               how many points in its bottom right corner are not the background
"""
import datetime
import json
import pathlib
import socket
import ssl
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

FIELDS = ("license_key", "activation_id", "validated_data_cache")
FIRST, SECOND = "dc-activation-1", "dc-activation-2"
DAY = 24 * 60 * 60
# Polar answers 404 for a key it does not know, one that is not active any more
# and one past its end date: only the text tells them apart.
REFUSED = {"ended": "License key has expired.", "revoked": "License key is no longer active.", "unknown": "Not found"}


def iso(days):
    moment = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=days)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.000Z")


def write(path, content):
    path.write_text(json.dumps(content), "utf-8")


def store(data, key, age, end):
    path = data / "license.json"
    kept = json.loads(path.read_text("utf-8")) if path.exists() else {}
    known = {
        "id": "dc-license", "key": key, "displayKey": "****-test", "status": "granted", "customerId": "dc-customer", "expiresAt": iso(end),
        "usage": 1, "limitUsage": 1, "activationId": FIRST, "validatedAt": int((time.time() - age * DAY) * 1000),
    }
    write(path, {**kept, "license_key": key, "activation_id": FIRST, "validated_data_cache": known})


def empty(data):
    path = data / "license.json"
    if path.exists():
        write(path, {k: v for k, v in json.loads(path.read_text("utf-8")).items() if k not in FIELDS})


def stored(data, key):
    kept = json.loads((data / "license.json").read_text("utf-8"))
    known = kept.get("validated_data_cache") or {}
    found = {"key": "none" if not kept.get("license_key") else "own" if kept["license_key"] == key else "other", "activation": kept.get("activation_id"), "details": bool(known)}
    if known.get("expiresAt"):
        end = datetime.datetime.fromisoformat(known["expiresAt"].replace("Z", "+00:00"))
        found["endDays"] = round(end.timestamp() / DAY - time.time() / DAY, 2)
    if known.get("validatedAt"):
        found["checkedMinutesAgo"] = round((time.time() - known["validatedAt"] / 1000) / 60, 1)
    return found


def badge(path):
    import numpy
    from PIL import Image

    image = numpy.array(Image.open(path).convert("RGB")).astype(int)
    height, width = image.shape[:2]
    corner = image[height - 60:, width * 2 // 3:]
    return {"size": f"{width}x{height}", "other": int((abs(corner - image[height - 2, width - 2]) > 40).any(axis=2).sum())}


def serve(work, address, version):
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(work / "server.pem", work / "server.key")
    # The version before this one is 40 days old, this one 5 days.
    releases = [
        {"tag_name": tag, "published_at": iso(days), "prerelease": False, "draft": False, "html_url": "https://github.com/amajorai/backstage/releases", "body": ""}
        for tag, days in ((f"v{version}", -5), ("v2.0.23", -40), ("v2.0.22", -80))
    ]

    class Answer(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, status, body=None, polar=True):
            page = isinstance(body, str)
            content = b"" if body is None else body.encode() if page else json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "content-type, polar-version, accept")
            self.send_header("Access-Control-Expose-Headers", "Polar-Version")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Data-Care", "1")
            if polar:
                self.send_header("Polar-Version", "2026-10")
            if status != 204:
                self.send_header("Content-Type", "text/html" if page else "application/json")
                self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def do_OPTIONS(self):
            self.reply(204)

        def do_GET(self):
            self.reply(200, releases if self.path.startswith("/repos/amajorai/backstage/releases") else {"data-care": True})

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            answers = json.loads((work / "answers.json").read_text("utf-8-sig"))
            action = self.path.split("/")[-1]
            answer = answers.get(action, "unknown")
            row = {"action": action, "answer": answer, "activation": body.get("activation_id"), "version": self.headers.get("Polar-Version"), "at": time.time()}
            with open(work / "asked.jsonl", "a", encoding="utf-8") as file:
                file.write(json.dumps(row) + "\n")
            key = {
                "id": "dc-license", "key": body.get("key"), "display_key": "****-test", "status": "granted", "customer_id": "dc-customer",
                "expires_at": iso(answers.get("end", 300)), "usage": 1, "limit_usage": 1,
            }
            if answer == "silent":
                time.sleep(600)
            elif answer in REFUSED:
                self.reply(404, {"error": "ResourceNotFound", "detail": REFUSED[answer]})
            elif answer in ("proxy403", "proxy404"):
                self.reply(int(answer[5:]), "<h1>Refused by the network</h1>", polar=False)
            elif answer == "busy":
                self.reply(503, {"detail": "Try again later"})
            elif answer == "full":
                self.reply(403, {"error": "NotPermitted", "detail": "License key activation limit already reached"})
            elif action == "deactivate":
                self.reply(204)
            elif action == "activate":
                self.reply(200, {"id": SECOND, "license_key": key})
            else:
                self.reply(200, {**key, "status": "disabled" if answer == "disabled" else "granted"})

    class Server(ThreadingHTTPServer):
        daemon_threads = True

        # In the thread of the request: a slow handshake must not stop the others.
        def finish_request(self, request, client_address):
            with context.wrap_socket(request, server_side=True) as secure:
                super().finish_request(secure, client_address)

        def handle_error(self, request, client_address):
            print(f"request ended early: {sys.exc_info()[1]}", flush=True)

    for _ in range(20):
        try:
            server = Server((address, 443), Answer)
            break
        except OSError as error:
            print(f"not yet: {error}", flush=True)
            time.sleep(1)
    else:
        raise SystemExit("no server")
    print(f"ready on {socket.gethostname()}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    what, where, *rest = sys.argv[1:]
    where = pathlib.Path(where)
    if what == "serve":
        serve(where, *rest)
    elif what == "store":
        store(where, rest[0], float(rest[1]), float(rest[2]))
    elif what == "empty":
        empty(where)
    else:
        print(json.dumps(stored(where, rest[0]) if what == "stored" else badge(where)))
