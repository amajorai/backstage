import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { create } from "zustand";
import { logger } from "@/lib/logger";
import {
  cancelSignIn,
  channelFromOutcome,
  forgetOAuthClient,
  getSignInStatus,
  SIGN_IN_COMPLETE_EVENT,
  SignInError,
  type SignInOutcome,
  saveOAuthClient,
  signOut,
  startSignIn,
} from "@/lib/youtube-oauth";
import {
  describeSignInFailure,
  type SignInFailure,
  signInCode,
} from "@/lib/youtube-sign-in";
import { useYtMyChannelStore } from "@/stores/use-yt-my-channel-store";

// The YouTube sign-in as the web view sees it: which channel is signed in,
// whether an OAuth client is saved, and how the last sign-in command went.
// Tokens and the client secret are never here (see lib/youtube-oauth.ts).

interface YtOAuthState {
  /** False until the first status read finished. */
  isLoaded: boolean;
  isConnected: boolean;
  /** Waiting for Google's redirect after the consent page opened. */
  isConnecting: boolean;
  isSigningOut: boolean;
  channelId: string | null;
  channelName: string | null;
  channelThumbnail: string | null;
  clientSaved: boolean;
  /** The saved client id (public). The secret never comes back. */
  clientId: string | null;
  /** The consent page of the waiting sign-in, to open it again. */
  authUrl: string | null;
  /** Why the last sign-in, sign out or client change failed. */
  failure: SignInFailure | null;
  load: () => Promise<void>;
  connect: () => Promise<void>;
  reopenConsentPage: () => Promise<void>;
  cancel: () => Promise<void>;
  disconnect: () => Promise<boolean>;
  saveClient: (clientId: string, clientSecret: string) => Promise<boolean>;
  forgetClient: () => Promise<boolean>;
  clearFailure: () => void;
}

const SIGNED_OUT = {
  isConnected: false,
  channelId: null,
  channelName: null,
  channelThumbnail: null,
} as const;

const failureOf = (error: unknown): SignInFailure =>
  describeSignInFailure(error instanceof SignInError ? error.code : "internal");

let listening: Promise<unknown> | null = null;
/** Counts sign-ins and cancels, so a sign-in knows it was cancelled. */
let latestAttempt = 0;

export const useYtOAuthStore = create<YtOAuthState>()((set, get) => {
  const onOutcome = (outcome: SignInOutcome) => {
    if (!get().isConnecting) {
      // Cancelled here already: a late answer changes nothing.
      return;
    }
    const channel = outcome.success ? channelFromOutcome(outcome) : null;
    if (!channel) {
      set({
        isConnecting: false,
        authUrl: null,
        // Only a code this build knows is kept, never other text.
        failure: describeSignInFailure(signInCode(outcome.error)),
      });
      return;
    }
    useYtMyChannelStore.getState().reset();
    set({
      isConnecting: false,
      authUrl: null,
      failure: null,
      isConnected: true,
      channelId: channel.id,
      channelName: channel.name,
      channelThumbnail: channel.thumbnail,
    });
  };

  return {
    isLoaded: false,
    ...SIGNED_OUT,
    isConnecting: false,
    isSigningOut: false,
    clientSaved: false,
    clientId: null,
    authUrl: null,
    failure: null,

    load: async () => {
      listening ??= listen<SignInOutcome>(SIGN_IN_COMPLETE_EVENT, (event) =>
        onOutcome(event.payload)
      ).catch((error) => {
        listening = null;
        logger.error({ err: error }, "[YtOAuthStore] No sign-in listener");
      });
      try {
        const status = await getSignInStatus();
        set({
          isLoaded: true,
          clientSaved: status.clientSaved,
          clientId: status.clientId,
          ...(status.channel
            ? {
                isConnected: true,
                channelId: status.channel.id,
                channelName: status.channel.name,
                channelThumbnail: status.channel.thumbnail,
              }
            : SIGNED_OUT),
        });
      } catch (error) {
        logger.error({ err: error }, "[YtOAuthStore] Status read failed");
        set({ isLoaded: true, failure: failureOf(error) });
      }
    },

    connect: async () => {
      if (get().isConnecting) {
        return;
      }
      latestAttempt += 1;
      const attempt = latestAttempt;
      set({ isConnecting: true, failure: null, authUrl: null });
      await listening;
      let authUrl: string;
      try {
        authUrl = await startSignIn();
      } catch (error) {
        if (attempt === latestAttempt) {
          set({ isConnecting: false, failure: failureOf(error) });
        }
        return;
      }
      if (attempt !== latestAttempt) {
        // Cancelled while it was starting: that cancel found nothing to end
        // in Rust. A newer sign-in has already replaced this one there.
        if (!get().isConnecting) {
          await cancelSignIn().catch(() => undefined);
        }
        return;
      }
      set({ authUrl });
      try {
        await openUrl(authUrl);
      } catch (error) {
        logger.error({ err: error }, "[YtOAuthStore] Browser did not open");
        await cancelSignIn().catch(() => undefined);
        set({
          isConnecting: false,
          authUrl: null,
          failure: describeSignInFailure("browser_failed"),
        });
      }
    },

    reopenConsentPage: async () => {
      const { authUrl } = get();
      if (!authUrl) {
        return;
      }
      try {
        await openUrl(authUrl);
      } catch {
        set({ failure: describeSignInFailure("browser_failed") });
      }
    },

    cancel: async () => {
      latestAttempt += 1;
      set({ isConnecting: false, authUrl: null });
      try {
        if (await cancelSignIn()) {
          // Rust stored the sign-in before the cancel landed, and its
          // success event is dropped above: a new channel is signed in.
          useYtMyChannelStore.getState().reset();
        }
      } catch (error) {
        logger.error({ err: error }, "[YtOAuthStore] Cancel failed");
      }
      // Read the sign-in back either way, so the screen shows what Rust
      // holds.
      await get().load();
    },

    disconnect: async () => {
      set({ isSigningOut: true, failure: null });
      try {
        await signOut();
      } catch (error) {
        // The sign-in stays: Google still has the grant, so it can be
        // revoked on a later try.
        set({ isSigningOut: false, failure: failureOf(error) });
        return false;
      }
      useYtMyChannelStore.getState().reset();
      set({ ...SIGNED_OUT, isSigningOut: false });
      return true;
    },

    saveClient: async (clientId, clientSecret) => {
      set({ failure: null });
      try {
        await saveOAuthClient(clientId, clientSecret);
      } catch (error) {
        set({ failure: failureOf(error) });
        return false;
      }
      set({ clientSaved: true, clientId: clientId.trim() });
      return true;
    },

    forgetClient: async () => {
      set({ failure: null });
      try {
        await forgetOAuthClient();
      } catch (error) {
        set({ failure: failureOf(error) });
        return false;
      }
      set({ clientSaved: false, clientId: null });
      return true;
    },

    clearFailure: () => set({ failure: null }),
  };
});

useYtOAuthStore.getState().load();
