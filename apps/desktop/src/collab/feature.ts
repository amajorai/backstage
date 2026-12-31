// The switch for collaborative editing. Off by default: until it is turned
// on, nothing in the app can start a session or ask for a seat, and the video
// editor runs on its solo history only.

/** The environment variables the switch reads (Vite's `import.meta.env`). */
export interface CollabEnv {
  readonly VITE_BACKSTAGE_COLLAB?: string;
}

const appEnv = (): CollabEnv => (import.meta as { env?: CollabEnv }).env ?? {};

/**
 * The feature switch: on only when the build sets `VITE_BACKSTAGE_COLLAB=1`.
 * Who may host or edit is decided by seats (`gateway.ts`), not here.
 */
export const isCollabFeatureEnabled = (env: CollabEnv = appEnv()): boolean =>
  env.VITE_BACKSTAGE_COLLAB === "1";

export class CollabUnavailableError extends Error {
  constructor() {
    super("Collaborative editing is not available in this version");
    this.name = "CollabUnavailableError";
  }
}
