import { describe, expect, test } from "bun:test";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { makeStore } from "@/collab/__tests__/stores";
import type { RemotePeer } from "@/collab/presence";
import { CollabPeers, collabStatusText } from "@/studio/components/CollabPeers";
import { isCollabDemoAvailable } from "@/studio/components/collab-demo-entry";
import { collabPeople } from "@/studio/components/collab-peers";
import { RemotePlayheads } from "@/studio/components/RemotePlayheads";
import { TIMELINE_START_PX } from "@/studio/components/timeline-geometry";
import {
  type EditorCollabView,
  VideoEditorProvider,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";

const remote = (
  peerId: string,
  name: string,
  color: string,
  playheadMs: unknown
): RemotePeer => ({
  peerId,
  user: { name, color },
  presence: {
    playheadMs: playheadMs as number | null,
    selection: null,
    cursor: null,
  },
});

const view = (patch: Partial<EditorCollabView> = {}): EditorCollabView => ({
  role: "guest",
  status: "connected",
  self: { peerId: "me", user: { name: "Ada Lovelace", color: "#3e63dd" } },
  peers: [
    remote("p-grace", "Grace Hopper", "#30a46c", 2500),
    remote("p-alan", "Alan", "#3e63dd", null),
  ],
  error: null,
  ...patch,
});

/**
 * Server rendering reads a zustand store's initial state; this hands it the
 * current one, so a view set by the test is what gets rendered.
 */
const render = (store: VideoEditorStore, children: ReactNode): string =>
  renderToStaticMarkup(
    <VideoEditorProvider
      store={{ ...store, getInitialState: () => store.getState() }}
    >
      {children}
    </VideoEditorProvider>
  );

describe("collaboration UI of the video editor", () => {
  test("solo editing renders no playheads and no peer list", () => {
    const store = makeStore();
    expect(store.getState().collab).toBeNull();
    expect(render(store, <RemotePlayheads pxPerSecond={100} />)).toBe("");
    expect(render(store, <CollabPeers />)).toBe("");
  });

  test("the session demo is not offered outside a dev build with the switch on", () => {
    expect(isCollabDemoAvailable()).toBe(false);
  });

  test("a remote playhead is drawn at its time in the peer's colour, with the name", () => {
    const store = makeStore();
    store.getState().setCollabView(view());
    const html = render(store, <RemotePlayheads pxPerSecond={100} />);

    // Grace at 2.5 s; Alan has no playhead yet; this user's own is not here.
    expect(html).toContain("Grace Hopper");
    expect(html).not.toContain("Alan");
    expect(html).not.toContain("Ada");
    expect(html).toContain(`translate3d(${TIMELINE_START_PX + 250}px, 0, 0)`);
    expect(html).toContain("background-color:#30a46c");
  });

  test("the peer list shows everyone's initials, this user first", () => {
    const store = makeStore();
    store.getState().setCollabView(view());
    const html = render(store, <CollabPeers />);

    expect(html).toContain(
      'aria-label="In this session: Ada Lovelace (you), Grace Hopper, Alan"'
    );
    const order = ["AL", "GH", ">A<"].map((text) => html.indexOf(text));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test("two people who chose the same colour still get one each", () => {
    const people = collabPeople(view(), 60_000);
    const colors = people.map((person) => person.color);
    expect(new Set(colors).size).toBe(people.length);
    expect(people[0]).toMatchObject({ isSelf: true, initials: "AL" });
  });

  test("a playhead that is not a time is not drawn", () => {
    const store = makeStore();
    store
      .getState()
      .setCollabView(
        view({ peers: [remote("p-x", "Mallory", "#e5484d", "1e9")] })
      );
    expect(render(store, <RemotePlayheads pxPerSecond={100} />)).toBe("");
  });

  test("the session state is told in plain words when it is not live", () => {
    expect(collabStatusText(view())).toBeNull();
    expect(collabStatusText(view({ status: "connecting", role: "host" }))).toBe(
      "Waiting for others"
    );
    expect(collabStatusText(view({ status: "connecting" }))).toBe("Joining");
    expect(collabStatusText(view({ status: "offline" }))).toBe(
      "Offline, changes merge when the host is back"
    );
    expect(
      collabStatusText(view({ status: "rejected", error: "Update Backstage" }))
    ).toBe("Update Backstage");
  });
});
