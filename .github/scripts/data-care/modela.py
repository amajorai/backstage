"""A web proxy for modela.ps1 that counts what the search model costs and can be slowed down.

  <port> <folder>   <folder>/rate.txt: bytes a second for the model hosts, 0 = no limit
                    <folder>/seen.json: per host connections and bytes, and per second the open model transfers
Only passes encrypted connections on (CONNECT); it cannot read them.
"""
import asyncio
import json
import pathlib
import re
import sys
import time

PORT, FOLDER = int(sys.argv[1]), pathlib.Path(sys.argv[2])
MODEL = re.compile(r"(^|\.)(huggingface\.co|hf\.co)$")
hosts, seconds, budget = {}, {}, {"at": 0.0}


def rate():
    try:
        return int((FOLDER / "rate.txt").read_text().strip() or 0)
    except (OSError, ValueError):
        return 0


async def wait_turn(size):
    limit = rate()
    if limit:
        now = time.monotonic()
        budget["at"] = max(budget["at"], now) + size / limit
        # In short naps: a new rate counts at once.
        while budget["at"] > time.monotonic():
            if rate() != limit:
                budget["at"] = 0.0
                break
            await asyncio.sleep(min(0.25, max(0.01, budget["at"] - time.monotonic())))


async def down(source, target, host, key):
    model = bool(MODEL.search(host))
    while data := await source.read(1 << 16 if model and rate() else 1 << 20):
        hosts[host]["bytes"] += len(data)
        if model:
            second = seconds.setdefault(int(time.time()), {})
            second[key] = second.get(key, 0) + len(data)
            await wait_turn(len(data))
        target.write(data)
        await target.drain()


async def up(source, target):
    while data := await source.read(1 << 16):
        target.write(data)
        await target.drain()


async def serve(reader, writer):
    remote = None
    try:
        first = (await reader.readuntil(b"\r\n\r\n")).split(b"\r\n")[0].decode("latin-1").split()
        if len(first) < 2 or first[0] != "CONNECT":
            writer.write(b"HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\n\r\n")
            return
        host, _, port = first[1].rpartition(":")
        entry = hosts.setdefault(host, {"connections": 0, "bytes": 0})
        entry["connections"] += 1
        source, remote = await asyncio.open_connection(host, int(port), limit=1 << 20)
        writer.write(b"HTTP/1.1 200 Connection established\r\n\r\n")
        await writer.drain()
        tasks = [asyncio.create_task(down(source, writer, host, f"{host}#{entry['connections']}")), asyncio.create_task(up(reader, remote))]
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
    except (OSError, ValueError, asyncio.IncompleteReadError, asyncio.LimitOverrunError):
        pass
    finally:
        for end in (writer, remote):
            if end:
                end.close()


async def report():
    while True:
        model = {name: seen for name, seen in hosts.items() if MODEL.search(name)}
        # Side by side: more than 100 KB on two connections in the same second.
        busy = [sum(size > 100_000 for size in second.values()) for second in list(seconds.values())]
        text = json.dumps({"hosts": hosts, "model_bytes": sum(seen["bytes"] for seen in model.values()), "seconds": len(busy), "seconds_side_by_side": sum(n > 1 for n in busy)})
        try:
            (FOLDER / "new.json").write_text(text)
            (FOLDER / "new.json").replace(FOLDER / "seen.json")
        except OSError:
            pass
        await asyncio.sleep(0.5)


async def main():
    server = await asyncio.start_server(serve, "127.0.0.1", PORT, limit=1 << 20)
    async with server:
        await asyncio.gather(server.serve_forever(), report())


asyncio.run(main())
