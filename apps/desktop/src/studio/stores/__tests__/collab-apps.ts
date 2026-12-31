// Test support: several apps on one fake network, each with one open
// recording, a session store of its own, a license and a gateway to ask.

import { COLLAB_ON, makeStore } from "@/collab/__tests__/stores";
import type { Clock } from "@/collab/clock";
import { createFakeNetwork, FakeIroh } from "@/collab/fake-iroh";
import type { CollabEnv } from "@/collab/feature";
import {
  createTeamMemory,
  type License,
  type TeamMemory,
} from "@/collab/gateway";
import { IrohTransport, type SessionEnd } from "@/collab/iroh-transport";
import { startVideoEditorCollab } from "@/collab/video-editor-collab";
import type { WatchReason } from "@/studio/lib/collab-session-text";
import { createCollabSessionStore } from "@/studio/stores/collab-session-store";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import type { RecordingProject } from "@/studio/types";

export const LICENSE: License = {
  licenseKey: "TEAM-KEY",
  activationId: "activation-1",
};

/** Lets packets, promises and the session's own work run. */
export const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 5);
  });

/** A memory of its own for every app. */
export const createMemory = (): TeamMemory => {
  const items = new Map<string, string>();
  return createTeamMemory(() => ({
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  }));
};

export interface AppsOptions {
  keep?: (project: RecordingProject) => Promise<void>;
  clock?: Clock;
  env?: CollabEnv;
}

export const createApps = ({
  keep = () => Promise.resolve(),
  clock,
  env = COLLAB_ON,
}: AppsOptions = {}) => {
  const connect = createFakeNetwork();
  return () => {
    const iroh = new FakeIroh(connect());
    const editor = makeStore();
    const memory = createMemory();
    const own: { license: License | null } = { license: LICENSE };
    const kept: RecordingProject[] = [];
    const ended: SessionEnd[] = [];
    /** What the guest was told about editing during the session. */
    const told: (WatchReason | null)[] = [];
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
      onAccess: (lost) => told.push(lost),
      license: () => own.license,
      teamMemory: memory,
      clock,
      env,
    });
    return { iroh, editor, session, memory, own, kept, ended, told };
  };
};

export type App = ReturnType<ReturnType<typeof createApps>>;

export const padding = (editor: VideoEditorStore): number =>
  editor.getState().edit.frame.padding;

/** Joins with a new invite of the host. */
export const invited = async (
  host: App,
  guest: App,
  access: "editor" | "viewer" = "editor"
) => {
  const invite = await host.session.getState().createInvite(access);
  if (!invite) {
    throw new Error("No invite");
  }
  await guest.session.getState().join(guest.editor, "Grace", invite.link);
  await settle();
  return invite;
};

export const isSolo = ({ session, editor }: App): boolean =>
  session.getState().phase === "solo" &&
  session.getState().editor === null &&
  editor.getState().collab === null;
