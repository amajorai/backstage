import { describe, expect, test } from "bun:test";
import { COLLAB_ON, makeStore } from "@/collab/__tests__/stores";
import { createFakeNetwork, FakeIroh } from "@/collab/fake-iroh";
import { IrohTransport, type SessionEnd } from "@/collab/iroh-transport";
import { startVideoEditorCollab } from "@/collab/video-editor-collab";
import { createCollabSessionStore } from "@/studio/stores/collab-session-store";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import type { RecordingProject } from "@/studio/types";

/** Lets packets, promises and the session's own work run. */
const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 5);
  });

/** Apps on one fake network, each with one open recording. */
const createApps = (
  keep: (project: RecordingProject) => Promise<void> = () => Promise.resolve()
) => {
  const connect = createFakeNetwork();
  return () => {
    const iroh = new FakeIroh(connect());
    const editor = makeStore();
    const kept: RecordingProject[] = [];
    const ended: SessionEnd[] = [];
    const session = createCollabSessionStore({
      load: () =>
        Promise.resolve({
          calls: iroh,
          IrohTransport,
          startVideoEditorCollab,
        }),
      keepOwnVersion: async (_dir, project) => {
        await keep(project);
        kept.push(project);
      },
      onEnded: (reason) => ended.push(reason),
      env: COLLAB_ON,
    });
    return { iroh, editor, session, kept, ended };
  };
};

const padding = (editor: VideoEditorStore): number =>
  editor.getState().edit.frame.padding;

type App = ReturnType<ReturnType<typeof createApps>>;

const hostWithGuest = async (access: "editor" | "viewer" = "editor") => {
  const app = createApps();
  const host = app();
  const guest = app();
  await host.session.getState().start(host.editor, "Ada");
  const invite = await host.session.getState().createInvite(access);
  if (!invite) {
    throw new Error("No invite");
  }
  await guest.session.getState().join(guest.editor, "Grace", invite.link);
  await settle();
  return { app, host, guest, invite };
};

const isSolo = ({ session, editor }: App): boolean =>
  session.getState().phase === "solo" &&
  session.getState().editor === null &&
  editor.getState().collab === null;

describe("collaboration session of the app", () => {
  test("two apps edit one recording through an invite", async () => {
    const { host, guest, invite } = await hostWithGuest();
    expect(host.session.getState().phase).toBe("live");
    expect(guest.session.getState()).toMatchObject({
      phase: "live",
      role: "guest",
      access: "editor",
    });
    expect(host.session.getState().invites).toMatchObject([
      { id: invite.id, connected: true },
    ]);
    expect(host.editor.getState().collab?.peers[0]?.user.name).toBe("Grace");
    expect(guest.editor.getState().collab?.peers[0]?.user.name).toBe("Ada");

    host.editor.getState().updateFrame({ padding: 0.21 });
    await settle();
    expect(padding(guest.editor)).toBe(0.21);
    guest.editor.getState().updateFrame({ padding: 0.33 });
    await settle();
    expect(padding(host.editor)).toBe(0.33);

    await guest.session.getState().leave();
    await host.session.getState().leave();
  });

  test("the guest's own version is kept once, before the host's arrives", async () => {
    const { host, guest, invite } = await hostWithGuest();
    host.editor.getState().updateFrame({ padding: 0.21 });
    await settle();
    expect(guest.kept).toHaveLength(1);
    expect(guest.kept[0]?.edit.frame.padding).not.toBe(0.21);

    // Nothing changed since the session: there is no own version to keep.
    await guest.session.getState().leave();
    expect(isSolo(guest)).toBe(true);
    expect(padding(guest.editor)).toBe(0.21);
    await settle();
    await guest.session.getState().join(guest.editor, "Grace", invite.link);
    expect(guest.session.getState().phase).toBe("live");
    expect(guest.kept).toHaveLength(1);

    await guest.session.getState().leave();
    guest.editor.getState().updateFrame({ padding: 0.05 });
    await guest.session.getState().join(guest.editor, "Grace", invite.link);
    expect(guest.kept.at(-1)?.edit.frame.padding).toBe(0.05);
    await guest.session.getState().leave();
    await host.session.getState().leave();
  });

  test("without a kept version nobody joins", async () => {
    const app = createApps(() => Promise.reject(new Error("The disk is full")));
    const host = app();
    const guest = app();
    await host.session.getState().start(host.editor, "Ada");
    const invite = await host.session.getState().createInvite("editor");
    host.editor.getState().updateFrame({ padding: 0.21 });
    await guest.session
      .getState()
      .join(guest.editor, "Grace", invite?.link ?? "");
    await settle();
    expect(isSolo(guest)).toBe(true);
    expect(guest.session.getState().error).toBe("The disk is full");
    expect(padding(guest.editor)).not.toBe(0.21);
    expect(host.session.getState().invites[0]?.connected).toBe(false);
    await host.session.getState().leave();
  });

  test("a guest who may watch changes nothing", async () => {
    const { host, guest } = await hostWithGuest("viewer");
    expect(guest.session.getState().access).toBe("viewer");
    const before = padding(host.editor);
    guest.editor.getState().updateFrame({ padding: 0.33 });
    await settle();
    expect(padding(host.editor)).toBe(before);
    expect(padding(guest.editor)).toBe(before);
    await guest.session.getState().leave();
    await host.session.getState().leave();
  });

  test("changes made during a break merge when the guest is back", async () => {
    const { host, guest } = await hostWithGuest();
    guest.iroh.cut();
    await settle();
    expect(guest.editor.getState().collab?.status).toBe("offline");
    expect(host.session.getState().invites[0]?.connected).toBe(false);
    guest.editor.getState().updateFrame({ padding: 0.33 });
    host.editor.getState().updateFrame({ radius: 0.11 });
    await settle();
    expect(padding(host.editor)).not.toBe(0.33);

    guest.iroh.reconnect();
    await settle();
    expect(guest.editor.getState().collab?.status).toBe("connected");
    expect(padding(host.editor)).toBe(0.33);
    expect(guest.editor.getState().edit.frame.radius).toBe(0.11);
    await guest.session.getState().leave();
    await host.session.getState().leave();
  });

  test("the guest hears that the host ended the session and keeps the edit", async () => {
    const { host, guest } = await hostWithGuest();
    host.editor.getState().updateFrame({ padding: 0.21 });
    await settle();
    await host.session.getState().leaveEditor(host.editor);
    await settle();
    expect(isSolo(host)).toBe(true);
    expect(isSolo(guest)).toBe(true);
    expect(guest.ended).toEqual(["hostClosed"]);
    expect(padding(guest.editor)).toBe(0.21);
  });

  test("removing an invite removes its guest, who cannot come back", async () => {
    const { host, guest, invite } = await hostWithGuest();
    await host.session.getState().removeInvite(invite.id);
    await settle();
    expect(guest.ended).toEqual(["removed"]);
    expect(host.session.getState().invites).toEqual([]);
    expect(host.editor.getState().collab?.peers).toEqual([]);
    await guest.session.getState().join(guest.editor, "Grace", invite.link);
    expect(isSolo(guest)).toBe(true);
    expect(guest.session.getState().error).not.toBeNull();
    await host.session.getState().leave();
  });

  test("an invite lets in one person", async () => {
    const { app, host, guest, invite } = await hostWithGuest();
    const stranger = app();
    await stranger.session.getState().join(stranger.editor, "Eve", invite.link);
    expect(isSolo(stranger)).toBe(true);
    expect(stranger.session.getState().error).not.toBeNull();
    expect(stranger.kept).toEqual([]);
    expect(guest.session.getState().phase).toBe("live");
    await guest.session.getState().leave();
    await host.session.getState().leave();
  });

  test("leaving while it starts leaves no session behind", async () => {
    const host = createApps()();
    const starting = host.session.getState().start(host.editor, "Ada");
    expect(host.session.getState().phase).toBe("connecting");
    await host.session.getState().leave();
    await starting;
    expect(isSolo(host)).toBe(true);
    expect(host.session.getState().error).toBeNull();
    expect(await host.session.getState().createInvite("editor")).toBeNull();
  });

  test("closing another recording does not end the session", async () => {
    const { host, guest } = await hostWithGuest();
    await host.session.getState().leaveEditor(makeStore());
    expect(host.session.getState().phase).toBe("live");
    await guest.session.getState().leave();
    await host.session.getState().leave();
  });

  test("with the switch off nothing starts", async () => {
    const iroh = new FakeIroh(createFakeNetwork()());
    const editor = makeStore();
    const session = createCollabSessionStore({
      load: () =>
        Promise.resolve({
          calls: iroh,
          IrohTransport,
          startVideoEditorCollab,
        }),
      keepOwnVersion: () => Promise.resolve(),
      onEnded: () => undefined,
      env: {},
    });
    await session.getState().start(editor, "Ada");
    expect(session.getState().phase).toBe("solo");
    expect(session.getState().error).toContain("not available");
    expect(editor.getState().collab).toBeNull();
  });
});
