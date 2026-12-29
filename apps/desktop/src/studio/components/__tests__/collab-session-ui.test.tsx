import { describe, expect, test } from "bun:test";
import { Credenza } from "@repo/ui/credenza";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { makeStore } from "@/collab/__tests__/stores";
import { CollabSessionButton } from "@/studio/components/collab-session-button";
import {
  GuestSession,
  HostSession,
} from "@/studio/components/collab-session-live";
import {
  type CollabSessionState,
  collabSession,
  type SessionInvite,
} from "@/studio/stores/collab-session-store";
import {
  type EditorCollabView,
  VideoEditorProvider,
  type VideoEditorStore,
} from "@/studio/stores/video-editor-store";

const VIEW: EditorCollabView = {
  role: "host",
  status: "connected",
  self: { peerId: "me", user: { name: "Ada", color: "#3e63dd" } },
  peers: [
    {
      peerId: "p-grace",
      user: { name: "Grace", color: "#30a46c" },
      presence: null,
    },
  ],
  error: null,
};

const invite = (patch: Partial<SessionInvite>): SessionInvite => ({
  id: "1",
  link: "backstage://join/secret-link",
  access: "editor",
  peerId: null,
  connected: false,
  ...patch,
});

const live = (patch: Partial<CollabSessionState>): CollabSessionState => ({
  ...collabSession.getState(),
  phase: "live",
  ...patch,
});

/** As in `collab-ui.test.tsx`: renders the store's current state. */
const render = (store: VideoEditorStore, children: ReactNode): string =>
  renderToStaticMarkup(
    <VideoEditorProvider
      store={{ ...store, getInitialState: () => store.getState() }}
    >
      {children}
    </VideoEditorProvider>
  );

/** The dialog's parts need their Credenza around them. */
const renderInDialog = (store: VideoEditorStore, children: ReactNode): string =>
  render(store, <Credenza open>{children}</Credenza>);

const noop = () => undefined;

describe("session dialog of the video editor", () => {
  test("the button is not shown in a session that is not the app's own", () => {
    const store = makeStore();
    expect(render(store, <CollabSessionButton />)).toContain("Edit together");
    store.getState().setCollabView(VIEW);
    expect(render(store, <CollabSessionButton />)).toBe("");
  });

  test("the host sees who is here with which invite", () => {
    const store = makeStore();
    store.getState().setCollabView(VIEW);
    const html = renderInDialog(
      store,
      <HostSession
        onClose={noop}
        session={live({
          role: "host",
          invites: [
            invite({ id: "1", peerId: "p-grace", connected: true }),
            invite({ id: "2", peerId: "p-gone", access: "viewer" }),
            invite({ id: "3" }),
          ],
        })}
      />
    );
    expect(html).toContain("Remove Grace");
    expect(html).toContain("Not connected");
    expect(html).toContain("Not used yet");
    // One copy button: a used invite opens for its guest only.
    expect(html.match(/aria-label="Copy this invite"/g)).toHaveLength(1);
    // The link itself is a secret, it is copied and never shown.
    expect(html).not.toContain("secret-link");
    expect(html).toContain("End session");
  });

  test("a guest reads what they may do and how the connection is", () => {
    const store = makeStore();
    store
      .getState()
      .setCollabView({ ...VIEW, role: "guest", status: "offline" });
    const html = renderInDialog(
      store,
      <GuestSession
        onClose={noop}
        session={live({ role: "guest", access: "viewer" })}
      />
    );
    expect(html).toContain("You can watch");
    expect(html).toContain("Offline");
    expect(html).toContain("Leave session");
  });
});
