# Backstage Together: peer-to-peer multiplayer editing

Status: 2026-12-30. P0 is done; the first part of P1 and P2 is in the app behind `VITE_BACKSTAGE_COLLAB=1`, off in every release (see "State").

## State
- **There:** start a session, invite links (one person each, edit or watch), join, live edits with each person's own undo, playheads and names, reconnecting, leaving, the host's end, removing a guest. The guest's own version of the recording is kept and can come back.
- **Network:** iroh 1.7.0 with no relay, no lookup service and nothing of n0. It works on the same network or VPN, or when the host's computer can be reached directly (the router is asked to open a port). When nobody can reach the host directly, joining fails with a message.
- **Invite link:** our own short format (host key, addresses, secret) in place of iroh's `EndpointTicket`. When the host's addresses change or a guest's app restarts, a new invite is needed.
- **Not there:** relays, media from the host (P3: everyone needs a copy of the recording folder), opening the link with a click, comments, the license check (P4), P5 to P7.

## Decisions (owner, 2026-11-29)
- Multiplayer goes ahead.
- Peer to peer: one teammate's app hosts the session. We run no sync server and store no media.
- We still charge: multiplayer is a paid Team feature, enforced by license.

## How it works
1. A teammate opens a project and clicks **Host session**. Their app becomes the session host.
2. The app shows an invite link (`backstage://join/<ticket>`). The ticket holds the host's network address and a session secret.
3. Teammates open the link. Their app connects straight to the host over the internet or LAN.
4. Everyone gets a full copy of the project document. Edits sync live. Cursors, selections and playheads show as presence.
5. Media (recordings, images) is streamed from the host's disk on demand: a small proxy first, the original only when needed (export).
6. If the host quits, every peer keeps its copy and can keep editing offline. When the host comes back, edits merge. Later: any peer can take over as host.

## Building blocks
| Part | Choice | Why |
|---|---|---|
| Shared document | Loro (`loro-crdt` in the webview) | Merges offline edits, movable lists and trees, per-user undo. Same binary format in Rust if needed later. |
| Data layout | Figma-style: map of object id to properties; order by fractional index or movable list | Each property merges on its own. |
| Post-merge rules | Deterministic validator run on every peer | Fixes overlapping clips, out-of-range trims, orphan zooms. |
| Network | iroh (Rust, QUIC) in the Tauri process | Direct connections with hole punching, encrypted, falls back to a relay when direct fails. |
| Media | iroh-blobs (BLAKE3 content hash) | Verified, resumable, range-fetch streaming from the host. |
| Presence | Ephemeral messages on the same connection, max ~15/s | Never saved. |
| Webview to Rust | Tauri commands and events carrying byte arrays | Rust only moves bytes; the document logic stays in TypeScript. |

### The one thing we still host: a relay
When two peers can't connect directly, traffic goes through a relay. n0 says about 9 in 10 connections end up direct (their own figure). Checked 2026-11-29:
- n0's free public relays are for "development and hobby use only": unpublished rate limits, no SLA. **Not allowed for a shipped product.** Use them only in development.
- **Teams:** we run one `n0computer/iroh-relay` container per region (small VM, built-in Let's Encrypt, up to 60k connections each). It only forwards encrypted packets and stores nothing. Cost: a few small VMs plus egress for the roughly 10% of sessions that stay relayed. Alternative: n0 Dedicated relays at $199/month per region. n0's shared Pro plan ($19/month) caps traffic at 5 MB/s, too slow for relayed video.
- Our relay checks the Teams license before relaying, so non-paying apps can't use it.
- **Enterprise:** they run the same relay container on-prem; the app points at it with a custom relay URL.
- LAN sessions never need a relay (mDNS discovery).

### Transport facts (checked 2026-11-29)
- iroh 1.0 shipped 2026-06-15; latest 1.5.0. Wire and API stable within 1.x. Windows, macOS, Linux supported. MIT or Apache-2.0. Used in Tauri apps (AltSendme, a Tauri chat example in the iroh docs).
- Invite link = iroh `EndpointTicket` (endpoint id, relay URL, direct addresses) plus a session secret checked by our own handshake. No discovery server needed. n0's DNS lookup is off (`presets::Minimal`). Note: tickets reveal the host's IP addresses to invitees.
- iroh-blobs 0.105 (BLAKE3 verified range streaming) is still pre-1.0 and "not yet production quality". Prototype with it; keep a thin custom range protocol on iroh QUIC streams as the fallback. The host must hash each multi-GB file once before serving it.
- Rejected: Pears / Hyperswarm (Holepunch, used by Keet). Discovery uses public bootstrap nodes with no stated terms for commercial use; when both peers are behind strict NATs it fails (`HOLEPUNCH_DOUBLE_RANDOMIZED_NATS`) unless you run your own blind relay, so it still needs a server. It is JavaScript (Bare/Node sidecar) inside our Rust app; Rust ports are immature. Worth copying: Hyperblobs' range-request media streaming design.
- Rejected: WebRTC in the webview (needs signaling plus TURN servers, and WebKitGTK ships with WebRTC disabled, which breaks Linux), libp2p (we would build relays and bootstrap nodes ourselves), Tailscale embedding (Go runtime; the Rust version is an experimental preview).

## Money: plans (owner, 2026-11-29)
| Plan | Who hosts | What they get | Our cost |
|---|---|---|---|
| Solo | - | The app, $29 once | None |
| **Teams** (peer to peer) | One teammate's app hosts each session | Live co-editing, invite links, presence, our relay as fallback | Relay only: a few small VMs plus relayed egress |
| **Business** | We host | Everything in Team, plus: priority relay capacity, an always-on cloud peer that keeps every project in sync when the host's PC is off, cloud copies of proxies, backups and version history, admin console for seats | Relay + R2 storage (about $0.60/seat/month at the earlier estimate) |
| **Enterprise** (on-prem license) | The customer, on their own servers | Everything in Business as one container they run in their office or cloud: relay + always-on peer + storage on their own disks or S3. Plus SSO/SAML, audit log, data stays in their network, priority support, invoice billing | None (support time) |

- Same ladder as Ryu (app, Teams, Business, Enterprise): the solo app is the funnel, Teams costs us nothing, Business is our hosted margin, Enterprise is the big annual contract.
- Same app for every plan. The plan only changes which relay and always-on peer the app uses, and which features the license unlocks.
- **Licenses**: Polar license keys with an activation limit equal to the seat count. Hosting a session and editing in one need an active Team, Business or Enterprise seat. Enterprise keys also unlock the server container.
- **Free guests**: anyone can join with view and comment rights, no license. This spreads the app.
- Checks reuse the current license flow (`use-license-store.ts`): online validation, 30-day offline cache. Enterprise servers can validate offline against a signed license file for air-gapped offices.
- Enforcement runs in the client, so it can be bypassed by someone determined. Same trade-off as the current solo license.
- Pricing to be set by the owner. Reference points: Cap $12/seat/month, Penpot $7 (Enterprise $25, $950/month minimum), Figma $16 / $55 / $90, Descript and Kapwing Business $50+.

## Phases
| Phase | Work | Needs |
|---|---|---|
| P0 | `packages/collab`: Loro document model for the video edit, conversion to and from `VideoEdit`, validator, per-user undo, sync protocol, presence, in-memory transport, tests with several simulated peers | TypeScript only. Running now. |
| P1 | Rust transport: iroh endpoint, tickets, Tauri commands; LAN and internet demo between two PCs | Rust build slot, after 1.6.0 |
| P2 | UI: Host and Join, invite link, avatars, live cursors and playheads, "Alice is trimming" hints | Designer |
| P3 | Media: proxy generation after recording, blob streaming, local cache, placeholders while media loads | P1 |
| P4 | Team license in Polar, seat checks, guest mode, pricing page | Owner approves prices |
| P5 | Image editor: restructure the store (single document, no direct overwrites), then the same Loro model | Large refactor |
| P6 | Business: our relay, always-on cloud peer (headless Loro peer + blob store on R2), backups, seat admin | Cloudflare, after P1-P4 |
| P7 | Enterprise: the same server as one Docker container, SSO/SAML, audit log, signed offline license | After P6 |

## Open questions for the owner
1. Team price: per seat per month, or one-time per seat?
2. Guests: view and comment only (proposed), or also edit with a limit?
3. Name: "Backstage Together" is a placeholder.
