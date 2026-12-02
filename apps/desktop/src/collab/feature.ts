// The switch for collaborative editing. Off by default: until it is turned
// on, nothing in the app can start a session and the video editor runs on
// its solo history only.

/** The environment variables the switch reads (Vite's `import.meta.env`). */
export interface CollabEnv {
  readonly VITE_BACKSTAGE_COLLAB?: string;
}

const appEnv = (): CollabEnv => (import.meta as { env?: CollabEnv }).env ?? {};

/** The feature switch: on only when the build sets `VITE_BACKSTAGE_COLLAB=1`. */
export const isCollabFeatureEnabled = (env: CollabEnv = appEnv()): boolean =>
  env.VITE_BACKSTAGE_COLLAB === "1";

/**
 * Whether this user's license allows hosting or editing in a session (a
 * Team, Business or Enterprise seat). Phase P4 puts the real check here,
 * through `use-license-store.ts`; until then every user may.
 */
export const hasCollabLicense = (): boolean => true;

/** True when a session may start: the switch is on and the license allows it. */
export const canStartCollab = (env: CollabEnv = appEnv()): boolean =>
  isCollabFeatureEnabled(env) && hasCollabLicense();

export class CollabUnavailableError extends Error {
  constructor() {
    super("Collaborative editing is not available in this version");
    this.name = "CollabUnavailableError";
  }
}
