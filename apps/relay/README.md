# The relay of Backstage Together

Two computers in a session talk to each other directly. When their networks do
not allow that, the traffic goes through a relay. This folder makes ours: the
official [iroh-relay](https://github.com/n0-computer/iroh) v1.7.0 with our
settings.

- It passes on encrypted packets. It cannot read them and it stores nothing.
- It asks the account server for each computer that connects
  (`/api/together/relay-access`). It lets nobody in when the answer is not
  `true`, or when there is no answer.
- It gets its certificate from Let's Encrypt and renews it by itself.
- One computer can send at most 100 megabits a second.

## What you need

- A small server with Docker 27 or newer and a public address. One in each
  region where you want a relay.
- A name for it, such as `relay-eu.example.com`, with DNS records to that
  address. Leave the AAAA record out if the server has no IPv6. The name must
  point at the server itself, not at a proxy such as Cloudflare's.
- Open ports: 80 and 443 (TCP) and 7842 (UDP).
- `TOGETHER_RELAY_TOKEN` in the settings of the account server
  (`apps/server/.env.example`).

## Start

1. Run the workflow **Relay image** on GitHub with the commit to ship. It builds
   the image, tests it and keeps it as an artifact for 14 days.
2. Copy `backstage-relay.tar.zst` from the artifact, `compose.yml` and
   `.env.example` to a folder on the server.
3. There:

   ```sh
   zstd -d < backstage-relay.tar.zst | docker load   # says backstage-relay:<tag>
   cp .env.example .env && chmod 600 .env            # then fill it in
   docker compose up -d
   ```

4. Look if it works. `healthy` can take a minute the first time, because of the
   certificate:

   ```sh
   docker compose ps
   curl https://relay-eu.example.com/healthz
   ```

5. Add it to `TOGETHER_RELAYS` of the account server and restart that:
   `eu=https://relay-eu.example.com`. The apps get the new list with their next
   seat token, at most 24 hours later.

If it does not start, `docker compose logs` says which setting is wrong. If it
does not become healthy, look at the DNS name and at port 443. Do not start it
again and again: Let's Encrypt limits how often a name can ask. If it is healthy
but lets nobody in, the token is not the same as on the account server.

## Update

A new version of our settings: build the image, load it, change `RELAY_TAG` in
`.env` and run `docker compose up -d`. Sessions that use the relay stop for a few
seconds and connect again. To go back, put the old tag in `RELAY_TAG`.

A new version of iroh-relay: change the version and the digest in `Dockerfile`.
The digest is what this prints:

```sh
docker buildx imagetools inspect n0computer/iroh-relay:<version>
```

Read the release notes for changed settings, then run the workflow. The relay
must understand the version of iroh in the app.

To change the token, change it on the account server and on every relay. Until
both have it, nobody new gets in.

## Cost

The server and its traffic. As an example, the smallest DigitalOcean server costs
$4 a month with 500 GiB of outgoing traffic (their price list on 31 December
2026). Look at what your host asks for more traffic: one computer that sends at
the limit all the time uses about 45 GB an hour. Most sessions are direct and use
none of it.

## Removal

1. Take the relay out of `TOGETHER_RELAYS` and restart the account server. Wait 24
   hours, so no app has it in its list any more.
2. On the server: `docker compose down --volumes --rmi all`. This also deletes the
   certificate.
3. Delete the DNS records and the server.

Without a relay, sessions still work between computers that reach each other
directly.

## What it does not do

- It asks about a computer only when that connects. When a seat is freed, a
  connection that is open stays open until it ends. Restart the relay to end all
  of them.
- iroh-relay 1.7.0 cannot limit the number of connections. Use the firewall of
  your host if someone floods it.
- It writes no addresses of computers in its log, only errors and warnings, 3 MB
  at most. For a problem that needs more, add `RUST_LOG: info` under
  `environment` in `compose.yml`, and take it out again: that does write them.

## Test

`bash apps/relay/test/run.sh backstage-relay:<tag>` tests an image on a computer
with Docker. The workflow does the same. It uses a certificate authority of its
own, so Let's Encrypt itself is not part of the test.
