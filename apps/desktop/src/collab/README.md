# collab: shared video edit

Peer-to-peer multiplayer for the video editor (spec: `docs/collab/SPEC.md`).
Behind the switch `VITE_BACKSTAGE_COLLAB=1` (`feature.ts`): without it nothing
in the app starts a session or shows a way to one, and the solo editor never
loads Loro. Tests: `bun test src/collab` in `apps/desktop`, and `cargo test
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

Not there yet: a relay for people who cannot reach the host directly, media
sent by the host (everyone needs a copy of the recording folder), joining by
a click on the link, comments, and the license check.

`loro-crdt` ships WebAssembly. Vite uses the package's `browser` build
(`vite.config.ts`), which loads its `.wasm` file next to its own script.

## In the browser
`VITE_BACKSTAGE_COLLAB=1 bun x vite --config harness/vite.config.ts`, then the
video editor in two tabs: `harness/collab-mocks.ts` joins them. In a guest's
tab `__harness.collab.cut()` and `.reconnect()` play a break.
