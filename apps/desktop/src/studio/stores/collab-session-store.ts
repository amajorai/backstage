// The live session of this app: at most one, on one open recording. It
// starts or joins it, keeps the list of invites, and ends it when the person
// leaves, closes the recording, or the host is gone for good.
//
// The session itself (Loro, the transport) is loaded when one starts, so
// solo editing never loads it.

import { toast } from "@yusufceng1z/ding-react";
import { createStore, type StoreApi } from "zustand";
import type { CollabEnv } from "@/collab/feature";
import type {
  CollabCalls,
  InviteAccess,
  IrohTransport,
  SessionEnd,
} from "@/collab/iroh-transport";
import { PEER_COLORS } from "@/collab/peer-display";
import type { SessionRole } from "@/collab/protocol";
import type {
  startVideoEditorCollab,
  VideoEditorCollab,
} from "@/collab/video-editor-collab";
import { messageOf } from "@/lib/error-message";
import { logger } from "@/lib/logger";
import { deepEqual } from "@/studio/lib/history";
import { keepOwnVersion } from "@/studio/lib/own-version";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import type { RecordingProject, VideoEdit } from "@/studio/types";

export interface SessionInvite {
  id: string;
  link: string;
  access: InviteAccess;
  /** The guest who used it, or null: it still works for one person. */
  peerId: string | null;
  connected: boolean;
}

export interface CollabSessionState {
  phase: "solo" | "connecting" | "live";
  role: SessionRole | null;
  /** The recording the session is on. */
  editor: VideoEditorStore | null;
  /** What this person may do. */
  access: InviteAccess;
  /** Host: the invites that count. */
  invites: SessionInvite[];
  /** Why starting or joining failed. */
  error: string | null;
  start: (editor: VideoEditorStore, name: string) => Promise<void>;
  join: (editor: VideoEditorStore, name: string, link: string) => Promise<void>;
  /** Leaves; ends the session as its host; cancels a start or a join. */
  leave: () => Promise<void>;
  /** The same, when the session is on this recording. */
  leaveEditor: (editor: VideoEditorStore) => Promise<void>;
  /** Host: a new invite, or null when the session ended meanwhile. */
  createInvite: (access: InviteAccess) => Promise<SessionInvite | null>;
  removeInvite: (inviteId: string) => Promise<void>;
  clearError: () => void;
}

export type CollabSessionStore = StoreApi<CollabSessionState>;

/** The parts of a session that load with the first one. */
export interface CollabRuntime {
  calls: CollabCalls;
  IrohTransport: typeof IrohTransport;
  startVideoEditorCollab: typeof startVideoEditorCollab;
}

export interface CollabSessionDeps {
  load: () => Promise<CollabRuntime>;
  keepOwnVersion: (
    projectDir: string,
    project: RecordingProject
  ) => Promise<void>;
  onEnded: (reason: SessionEnd) => void;
  /** Environment of the feature switch; the app's own by default. */
  env?: CollabEnv;
}

interface OpenSession {
  transport: IrohTransport;
  collab: VideoEditorCollab | null;
}

const SOLO: Pick<
  CollabSessionState,
  "phase" | "role" | "editor" | "access" | "invites" | "error"
> = {
  phase: "solo",
  role: null,
  editor: null,
  access: "viewer",
  invites: [],
  error: null,
};

/** The host has the first colour, guests one that follows from their key. */
const colorOf = (role: SessionRole, peerId: string): string => {
  if (role === "host") {
    return PEER_COLORS[0];
  }
  const value = Number.parseInt(peerId.slice(0, 6), 16) || 0;
  return PEER_COLORS[1 + (value % (PEER_COLORS.length - 1))];
};

const projectOf = (editor: VideoEditorStore): RecordingProject => {
  const { project, edit } = editor.getState();
  return { ...project, edit };
};

export const createCollabSessionStore = (
  deps: CollabSessionDeps
): CollabSessionStore =>
  createStore<CollabSessionState>()((set, get) => {
    let open: OpenSession | null = null;
    /** Counts starts and ends: a start that was overtaken gives up. */
    let turn = 0;
    /** The running start or join. The next one waits until it is over. */
    let attempt: Promise<void> = Promise.resolve();
    /** What a guest left with: not a version of their own to keep. */
    const sharedEdits = new WeakMap<VideoEditorStore, VideoEdit>();

    const finish = async (error: string | null = null): Promise<void> => {
      const closing = open;
      const { role, editor } = get();
      open = null;
      turn += 1;
      closing?.collab?.stop();
      if (closing?.collab && editor && role === "guest") {
        sharedEdits.set(editor, editor.getState().edit);
      }
      set({ ...SOLO, invites: [], error });
      await closing?.transport.leave();
    };

    const connect = async (
      mine: number,
      runtime: CollabRuntime,
      editor: VideoEditorStore,
      name: string,
      link: string | null
    ): Promise<void> => {
      const { calls } = runtime;
      const transport = new runtime.IrohTransport({
        calls,
        onEnded: (reason) => {
          if (mine === turn) {
            finish().catch(() => undefined);
            deps.onEnded(reason);
          }
        },
        onGuest: (inviteId, peerId, connected) => {
          if (mine === turn) {
            set({
              invites: get().invites.map((invite) =>
                invite.id === inviteId
                  ? { ...invite, peerId, connected }
                  : invite
              ),
            });
          }
        },
      });
      open = { transport, collab: null };
      const project = projectOf(editor);
      if (link === null) {
        await transport.host(project.id);
      } else {
        await transport.join(link, project.id);
        const own = projectOf(editor);
        if (mine === turn && !deepEqual(own.edit, sharedEdits.get(editor))) {
          await deps.keepOwnVersion(editor.getState().projectDir, own);
        }
      }
      if (mine !== turn) {
        // Left while it was connecting: the leave may have come too early.
        await transport.leave();
        return;
      }
      const role: SessionRole = link === null ? "host" : "guest";
      const collab = runtime.startVideoEditorCollab(editor, {
        transport,
        role,
        user: { name, color: colorOf(role, transport.localPeerId) },
        hostPeerId: transport.hostPeerId ?? undefined,
        env: deps.env,
      });
      open = { transport, collab };
      set({
        phase: "live",
        access:
          transport.accessOf(transport.localPeerId) === "editor"
            ? "editor"
            : "viewer",
      });
    };

    const begin = async (
      editor: VideoEditorStore,
      name: string,
      link: string | null
    ): Promise<void> => {
      const ending = finish();
      const mine = turn;
      const before = attempt;
      set({
        phase: "connecting",
        role: link === null ? "host" : "guest",
        editor,
      });
      const run = async (): Promise<void> => {
        await Promise.all([ending, before]);
        try {
          const runtime = await deps.load();
          if (mine === turn) {
            await connect(mine, runtime, editor, name, link);
          }
        } catch (error) {
          if (mine === turn) {
            logger.warn({ err: error }, "[Collab] The session did not start");
            await finish(messageOf(error));
          }
        }
      };
      attempt = run();
      await attempt;
    };

    return {
      ...SOLO,
      start: (editor, name) => begin(editor, name, null),
      join: (editor, name, link) => begin(editor, name, link),
      leave: () => finish(),
      leaveEditor: async (editor) => {
        if (get().editor === editor) {
          await finish();
        }
      },
      createInvite: async (access) => {
        const session = open;
        if (!session || get().role !== "host") {
          return null;
        }
        const { id, link } = await session.transport.invite(access);
        if (open !== session) {
          return null;
        }
        const invite: SessionInvite = {
          id,
          link,
          access,
          peerId: null,
          connected: false,
        };
        set({ invites: [...get().invites, invite] });
        return invite;
      },
      removeInvite: async (inviteId) => {
        await open?.transport.revoke(inviteId);
        set({
          invites: get().invites.filter((invite) => invite.id !== inviteId),
        });
      },
      clearError: () => set({ error: null }),
    };
  });

/** What a guest reads when the session ends without them leaving it. */
export const SESSION_END_TEXT: Record<
  SessionEnd,
  { title: string; description: string }
> = {
  hostClosed: {
    title: "The host ended the session",
    description: "You keep the recording as it was at the end.",
  },
  removed: {
    title: "The host took your invite back",
    description: "You keep the recording as it was until now.",
  },
  notInvited: {
    title: "Your invite no longer works",
    description: "Ask the host for a new one to join again.",
  },
  inviteUsed: {
    title: "Your invite no longer works",
    description: "Someone else used it. Ask the host for a new one.",
  },
  wrongVersion: {
    title: "The session runs another version of Backstage",
    description: "Update Backstage on both computers, then join again.",
  },
};

/** The app's session. */
export const collabSession = createCollabSessionStore({
  load: async () => {
    const [transport, { tauriCalls }, videoEditorCollab] = await Promise.all([
      import("@/collab/iroh-transport"),
      import("@/collab/tauri-calls"),
      import("@/collab/video-editor-collab"),
    ]);
    return {
      calls: tauriCalls,
      IrohTransport: transport.IrohTransport,
      startVideoEditorCollab: videoEditorCollab.startVideoEditorCollab,
    };
  },
  keepOwnVersion: (projectDir, project) => keepOwnVersion(projectDir, project),
  onEnded: (reason) => {
    const { title, description } = SESSION_END_TEXT[reason];
    toast.info(title, { description });
  },
});
