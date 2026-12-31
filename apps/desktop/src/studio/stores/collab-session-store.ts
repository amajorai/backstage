// The live session of this app: at most one, on one open recording. It
// starts or joins it, keeps the list of invites, and ends it when the person
// leaves, closes the recording, or the host is gone for good.
//
// It also asks for a seat in a Team plan where one is needed: before hosting,
// and when an invite allows editing. A guest without one watches. Whether a
// guest's seat is good is decided by the host's Rust side, not here.
//
// The session itself (Loro, the transport) is loaded when one starts, so
// solo editing never loads it.

import { toast } from "@yusufceng1z/ding-react";
import { createStore, type StoreApi } from "zustand";
import { type Clock, systemClock } from "@/collab/clock";
import {
  type CollabEnv,
  CollabUnavailableError,
  isCollabFeatureEnabled,
} from "@/collab/feature";
import {
  createTeamMemory,
  type License,
  SeatKeeper,
  type SeatKeeperOptions,
  type TeamMemory,
} from "@/collab/gateway";
import type {
  CollabCalls,
  InviteAccess,
  IrohTransport,
  OwnAccess,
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
import { useLicenseStore } from "@/stores/use-license-store";
import {
  HOST_NOTE_TEXT,
  type HostNote,
  NO_HOSTING_TEXT,
  SESSION_END_TEXT,
  WATCH_REASON_TEXT,
  type WatchReason,
} from "@/studio/lib/collab-session-text";
import { deepEqual } from "@/studio/lib/history";
import { keepOwnVersion } from "@/studio/lib/own-version";
import { GuestSeat } from "@/studio/stores/collab-guest-seat";
import type { VideoEditorStore } from "@/studio/stores/video-editor-store";
import type { RecordingProject, VideoEdit } from "@/studio/types";

export interface SessionInvite {
  id: string;
  link: string;
  access: InviteAccess;
  /** The guest who used it, or null: it still works for one person. */
  peerId: string | null;
  connected: boolean;
  /** The guest only watches, for want of a seat. */
  seatNeeded: boolean;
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
  /** Host: what a missing seat changes in the running session. */
  hostNote: HostNote | null;
  /** Guest with an invite to edit: why they watch, or that it is checked. */
  watching: WatchReason | "checking" | null;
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
  /** Asks for the seat again, for example after activating a license. */
  checkSeat: () => Promise<void>;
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
  /** Guest: lost the right to edit, or has it (null) after all. */
  onAccess: (lost: WatchReason | null) => void;
  license: () => License | null;
  teamMemory: TeamMemory;
  clock?: Clock;
  /** Environment of the feature switch; the app's own by default. */
  env?: CollabEnv;
}

interface OpenSession {
  transport: IrohTransport;
  collab: VideoEditorCollab | null;
  seat: { check: () => Promise<unknown>; stop: () => void };
}

const SOLO: Pick<
  CollabSessionState,
  | "phase"
  | "role"
  | "editor"
  | "access"
  | "invites"
  | "hostNote"
  | "watching"
  | "error"
> = {
  phase: "solo",
  role: null,
  editor: null,
  access: "viewer",
  invites: [],
  hostNote: null,
  watching: null,
  error: null,
};

/** Without an answer of the gateway people may still come in directly. */
export const mayInvite = (note: HostNote | null): boolean =>
  note === null || note === "directOnly" || note === "unreachable";

/** The host has the first colour, guests one that follows from their key. */
const colorOf = (role: SessionRole, peerId: string): string => {
  if (role === "host") {
    return PEER_COLORS[0];
  }
  const value = Number.parseInt(peerId.slice(0, 6), 16) || 0;
  return PEER_COLORS[1 + (value % (PEER_COLORS.length - 1))];
};

const accessIn = (transport: IrohTransport): InviteAccess =>
  transport.accessOf(transport.localPeerId) === "editor" ? "editor" : "viewer";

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
      closing?.seat.stop();
      closing?.collab?.stop();
      if (closing?.collab && editor && role === "guest") {
        sharedEdits.set(editor, editor.getState().edit);
      }
      set({ ...SOLO, invites: [], error });
      await closing?.transport.leave();
    };

    const seatOptions = (
      calls: CollabCalls
    ): Omit<SeatKeeperOptions, "hosting" | "onAnswer"> => ({
      calls,
      license: deps.license,
      memory: deps.teamMemory,
      clock: deps.clock,
    });

    /** Host: gets the seat, or throws the reason why nobody can host here. */
    const takeSeat = async (
      mine: number,
      calls: CollabCalls
    ): Promise<{ seat: SeatKeeper; note: HostNote | null }> => {
      const seat = new SeatKeeper({
        ...seatOptions(calls),
        hosting: true,
        onAnswer: (problem) => {
          if (mine === turn && get().phase === "live") {
            set({ hostNote: problem });
          }
        },
      });
      const problem = await seat.ask();
      if (!problem) {
        return { seat, note: null };
      }
      seat.stop();
      const license = deps.license();
      const now = (deps.clock ?? systemClock).now();
      if (
        problem === "unreachable" &&
        license &&
        deps.teamMemory.isRecent(license.activationId, now)
      ) {
        return { seat, note: "directOnly" };
      }
      throw new Error(NO_HOSTING_TEXT[problem]);
    };

    const createGuestSeat = (mine: number, calls: CollabCalls): GuestSeat =>
      new GuestSeat({
        seat: seatOptions(calls),
        show: (watching) => {
          if (mine === turn) {
            set({ watching });
          }
        },
        tell: deps.onAccess,
      });

    /**
     * Guest who may only watch from now on: the host's version takes the
     * place of theirs. Changes that did not reach the host are kept.
     */
    const keepUnsent = (mine: number, editor: VideoEditorStore): void => {
      const own = projectOf(editor);
      const unsubscribe = editor.subscribe(({ edit, projectDir }) => {
        if (mine === turn && edit === own.edit) {
          return;
        }
        unsubscribe();
        if (mine === turn && !deepEqual(edit, own.edit)) {
          deps.keepOwnVersion(projectDir, own).catch((error: unknown) => {
            logger.warn({ err: error }, "[Collab] Changes were not kept");
          });
        }
      });
    };

    /** The network side of a session, which tells this store the news. */
    const createTransport = (
      mine: number,
      runtime: CollabRuntime,
      onAccess: (own: OwnAccess) => void
    ): IrohTransport =>
      new runtime.IrohTransport({
        calls: runtime.calls,
        onEnded: (reason) => {
          if (mine === turn) {
            finish().catch(() => undefined);
            deps.onEnded(reason);
          }
        },
        onGuest: ({ inviteId, ...news }) => {
          if (mine === turn) {
            set({
              invites: get().invites.map((invite) =>
                invite.id === inviteId ? { ...invite, ...news } : invite
              ),
            });
          }
        },
        onAccess: (own) => {
          if (mine === turn) {
            onAccess(own);
          }
        },
      });

    /** Opens the session, or joins one and keeps this person's version. */
    const enter = async (
      mine: number,
      transport: IrohTransport,
      editor: VideoEditorStore,
      link: string | null
    ): Promise<void> => {
      const { id } = editor.getState().project;
      if (link === null) {
        await transport.host(id);
        return;
      }
      await transport.join(link, id);
      const own = projectOf(editor);
      if (mine === turn && !deepEqual(own.edit, sharedEdits.get(editor))) {
        await deps.keepOwnVersion(editor.getState().projectDir, own);
      }
    };

    const connect = async (
      mine: number,
      runtime: CollabRuntime,
      editor: VideoEditorStore,
      name: string,
      link: string | null
    ): Promise<void> => {
      const { calls } = runtime;
      const role: SessionRole = link === null ? "host" : "guest";
      const host = role === "host" ? await takeSeat(mine, calls) : null;
      if (mine !== turn) {
        host?.seat.stop();
        return;
      }
      const guest = createGuestSeat(mine, calls);
      const transport = createTransport(mine, runtime, (own) => {
        if (!session.collab) {
          return;
        }
        session.collab.stop();
        if (own.access === "viewer") {
          keepUnsent(mine, editor);
        }
        session.collab = startCollab();
        set({ access: own.access });
        guest.changed(own.seatNeeded);
      });
      const startCollab = (): VideoEditorCollab =>
        runtime.startVideoEditorCollab(editor, {
          transport,
          role,
          user: { name, color: colorOf(role, transport.localPeerId) },
          hostPeerId: transport.hostPeerId ?? undefined,
          env: deps.env,
        });
      const session: OpenSession = {
        transport,
        collab: null,
        seat: host
          ? { check: () => host.seat.ask(), stop: () => host.seat.stop() }
          : guest,
      };
      open = session;
      await enter(mine, transport, editor, link);
      if (mine !== turn) {
        // Left while it was connecting: the leave may have come too early.
        await transport.leave();
        return;
      }
      session.collab = startCollab();
      set({
        phase: "live",
        access: accessIn(transport),
        hostNote: host?.note ?? null,
      });
      if (!host) {
        guest.joined(transport.seatNeeded);
      }
    };

    const begin = async (
      editor: VideoEditorStore,
      name: string,
      link: string | null
    ): Promise<void> => {
      if (!isCollabFeatureEnabled(deps.env)) {
        set({ error: new CollabUnavailableError().message });
        return;
      }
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
        const { role, hostNote } = get();
        if (!session || role !== "host") {
          return null;
        }
        if (hostNote && !mayInvite(hostNote)) {
          throw new Error(HOST_NOTE_TEXT[hostNote]);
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
          seatNeeded: false,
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
      checkSeat: async () => {
        if (get().hostNote !== "directOnly") {
          await open?.seat.check();
        }
      },
      clearError: () => set({ error: null }),
    };
  });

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
  onAccess: (lost) => {
    if (lost) {
      toast.info("You can only watch now", {
        description: WATCH_REASON_TEXT[lost],
      });
    } else {
      toast.success("You can edit now");
    }
  },
  license: () => {
    const { licenseKey, validatedData } = useLicenseStore.getState();
    return licenseKey && validatedData
      ? { licenseKey, activationId: validatedData.activationId }
      : null;
  },
  teamMemory: createTeamMemory(() => localStorage),
});
