# collab: shared video edit

Peer-to-peer multiplayer for the video editor (spec: `docs/collab/SPEC.md`).
Behind the switch `VITE_BACKSTAGE_COLLAB=1` (`feature.ts`): without it nothing
in the app starts a session, shows a way to one or asks our server anything,
and the solo editor never loads Loro. Tests: `bun test src/collab` in `apps/desktop`, and `cargo test
collab` in `src-tauri` for the network side.

| File | What |
|---|---|
| `schema.ts` | Loro layout, `editToDoc`, `docToEdit`, `applyEditDiff` |
| `normalize.ts` | `normalizeEdit` (pure validator), `normalizeDoc` (writes fixes) |
| `history.ts` | `CollabHistory`: per-user undo, `begin()` / `end(label)` |
| `document.ts` | `CollabDocument`: the above behind the store's `applyEdit` API |
| `protocol.ts` | Messages, framing, version check |
| `session.ts` | `CollabSession`: host / guest sync and presence |
| `peer-gate.ts` | Which peers the session talks to; messages held until hello |
| `presence.ts` | Roster of the other peers and this user's throttled presence |
| `session-types.ts`, `session-outbox.ts` | Events and options of the session; what still has to be sent |
| `change-owners.ts`, `shared-paths.ts`, `limits.ts` | What the host accepts from a guest: their own changes, known fields, sizes and rates |
| `shared-edit-engine.ts`, `video-editor-collab.ts` | The session behind the video editor's store |
| `transport.ts` | `Transport` interface |
| `iroh-transport.ts`, `tauri-calls.ts` | The network between computers: the `collab_` commands of `src-tauri/src/collab` |
| `fake-iroh.ts` | Those commands without a network, for tests and the browser harness |
| `gateway.ts` | `SeatKeeper`: asks for the seat in a Team plan and renews it, through the command `collab_seat` |
| `memory-transport.ts`, `clock.ts` | In-memory network and manual clock for tests |

## Model
Figma-style: `clips` and `zooms` are maps of id to a map of properties, with a
fractional `_order` key; settings are nested maps. Different properties merge
independently; the same property is last-writer-wins. After every merge each
peer runs the same validator, so all peers reach the same valid edit (see the
comments at the top of `schema.ts` and `normalize.ts`).

## Host, invites, guests
One person's app is the host and every guest is connected to it only. The
app's one session lives in `studio/stores/collab-session-store.ts`; the way in
is `studio/components/collab-session-button.tsx`.

- An invite link holds the host's key and addresses and a secret. It lets in
  one app, as editor or viewer. Rust (`src-tauri/src/collab`) checks it before
  the session hears of the guest, and says who may do what.
- A lost connection is made again by the guest's side; edits from meanwhile
  merge. The host's end, a removed invite or another version ends it for good.
- Guests start from the host's document, never from their own `project.json`.
  Their own edit is kept in `before-session.json` in the project folder first
  (`studio/lib/own-version.ts`), and the dialog brings it back.
- `project.json` stays the source for solo editing: everyone's app saves the
  shared edit into its own copy as it always does.
- Peers must use the same `COLLAB_PROTOCOL_VERSION` and
  `COLLAB_DOC_SCHEMA_VERSION`; otherwise both sides get a `CollabVersionError`
  with a message for the user.

## Seats and the relay
Hosting and editing need a seat in a Team plan, watching is free (spec, part
"State"; the gateway is `/api/together` in `apps/server`).

- All requests to the gateway are made in Rust (`gateway.rs` in
  `src-tauri/src/collab`), so the page needs no right to reach it. The page
  says when to ask and keeps nothing but the date of the last seat.
- The host asks for its seat before the session starts. A guest joins to
  watch, and asks only when the host answers that editing needs a seat.
- The host's Rust side decides: it checks the seat (`seat.rs`), gives a guest
  without one the access of a viewer, and drops changes of viewers
  (`changes.rs`). When that changes, the guest's page gets the event `access`
  and starts its shared edit again (`studio/stores/collab-guest-seat.ts`).
- The relay is only a way around: iroh uses it while there is no direct path.
  With the host's seat comes the address of the relay; the invite carries it
  with a pass, and the guest shows that pass to the gateway.
- `BACKSTAGE_TOGETHER_PUBLIC_KEY` is read when the Rust side is built. A build
  without it accepts no seat: every guest watches.

Not there yet: media sent by the host (everyone needs a copy of the recording
folder), joining by a click on the link, and comments.

`loro-crdt` ships WebAssembly. Vite uses the package's `browser` build
(`vite.config.ts`), which loads its `.wasm` file next to its own script.

## In the browser
`VITE_BACKSTAGE_COLLAB=1 bun x vite --config harness/vite.config.ts`, then the
video editor in two tabs: `harness/collab-mocks.ts` joins them. In a guest's
tab `__harness.collab.cut()` and `.reconnect()` play a break, `.endSeat()` the
end of the seat. In every tab `.gateway("planEnded")` (or another answer, see
the file) and `.license(false)` play what the gateway and the license say.
