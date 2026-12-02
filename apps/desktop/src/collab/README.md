# collab: shared video edit (P0)

Peer-to-peer multiplayer for the video editor (spec: `docs/collab/SPEC.md`).
TypeScript only, not wired into the UI yet. Tests: `bun test src/collab` in
`apps/desktop`.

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
| `transport.ts` | `Transport` interface (P1: iroh via Tauri) |
| `memory-transport.ts`, `clock.ts` | In-memory network and manual clock for tests |

## Model
Figma-style: `clips` and `zooms` are maps of id to a map of properties, with a
fractional `_order` key; settings are nested maps. Different properties merge
independently; the same property is last-writer-wins. After every merge each
peer runs the same validator, so all peers reach the same valid edit (see the
comments at the top of `schema.ts` and `normalize.ts`).

## How the store will use it

**P1 (transport) / P2 (UI).** `video-editor-store.ts` keeps its API. When a
session starts it swaps its `UndoHistory` for a `CollabDocument`:

```ts
// Host: from the open project.
const shared = CollabDocument.create(project.edit, sources.display.durationMs);
// Guest: empty until the host's snapshot arrives (or a saved snapshot).
const shared = CollabDocument.load(savedBytesOrNull);

// applyEdit / begin / end / undo / redo delegate 1:1:
applyEdit: (recipe, label) => shared.applyEdit(recipe, label),
begin: () => shared.begin(),
end: (label) => shared.end(label),
undo: () => shared.undo(),

// Every change (local, remote, undo) lands in the store:
shared.subscribe((edit) => set({ edit, ...flagsFrom(shared.history) }));
```

The session runs next to it:

```ts
const session = new CollabSession({
  document: shared,
  transport, // P1: iroh transport over Tauri commands/events
  role: "host", // or "guest" with hostPeerId from the invite ticket
  user: { name, color },
});
session.start();
session.subscribe((event) => /* status, peers + presence, errors */);
session.setPresence({ playheadMs, selection, cursor }); // throttled to ~15/s
```

Notes for P1:
- Guests must start from the host's document, never from `editToDoc` on
  their own copy of `project.json`.
- Save `shared.snapshot()` next to `project.json` so a peer can reopen,
  edit offline and merge on reconnect (`CollabDocument.load(bytes)`).
- `project.json` stays the source for solo editing; write `shared.edit`
  into it as today.
- `loro-crdt` ships WebAssembly. Before the webview imports it, check the
  Vite setup (the package's `browser` build, or `vite-plugin-wasm`).
- Peers must use the same `COLLAB_PROTOCOL_VERSION` and
  `COLLAB_DOC_SCHEMA_VERSION`; otherwise both sides get a `CollabVersionError`
  with a message for the user.
