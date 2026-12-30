import { beforeEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { until } from "@/test-support/until";

// The sign-in as the web view sees it. Rust owns the tokens and the client
// secret; this store only learns the channel's public details, whether a
// client is saved, and why a command stopped (a short code).
const fake = await installFakeTauri();

// What `youtube_oauth_status` returns: Rust sends null for a missing value.
interface StatusReply {
  signed_in: boolean;
  channel_id: string | null;
  channel_name: string | null;
  channel_thumbnail: string | null;
  client_saved: boolean;
  client_id: string | null;
}

const STATUS: StatusReply = {
  signed_in: true,
  channel_id: "UC1",
  channel_name: "My channel",
  channel_thumbnail: "https://img/1.jpg",
  client_saved: true,
  client_id: "123-abc.apps.googleusercontent.com",
};
const SIGNED_OUT_STATUS: Partial<StatusReply> = {
  signed_in: false,
  channel_id: null,
  channel_name: null,
  channel_thumbnail: null,
};
const serveStatus = (status: Partial<StatusReply> = {}) => {
  fake.commands.set("youtube_oauth_status", () => ({ ...STATUS, ...status }));
};

/** A video of the channel signed in before, in the my-channel list. */
const OLD_VIDEO = {
  id: "old",
  title: "Old",
  description: "",
  thumbnailUrl: "",
  publishedAt: "",
  viewCount: 0,
  likeCount: 0,
  commentCount: 0,
  durationSeconds: 0,
};

// A channel signed in during an earlier session: the store reads it while it
// loads and subscribes to the sign-in event once.
serveStatus();
const { useYtOAuthStore } = await import("@/stores/use-yt-oauth-store");
const { useYtMyChannelStore } = await import(
  "@/stores/use-yt-my-channel-store"
);
const oauth = () => useYtOAuthStore.getState();
await until(() => oauth().isLoaded, "first status read");
await until(
  () => (fake.listeners.get("yt_oauth_complete")?.size ?? 0) > 0,
  "sign-in listener"
);
const atStartup = { ...oauth() };

const CONSENT_URL = "https://accounts.google.com/o/oauth2/v2/auth?state=s";

const blank = {
  ...oauth(),
  isConnected: false,
  isConnecting: false,
  isSigningOut: false,
  channelId: null,
  channelName: null,
  channelThumbnail: null,
  clientSaved: true,
  clientId: "123-abc.apps.googleusercontent.com",
  authUrl: null,
  failure: null,
};

/** Each command answers `undefined`, or fails with its code from `codes`. */
function serveCommands(codes: Record<string, string> = {}) {
  const answers: Record<string, unknown> = {
    youtube_oauth_initiate: CONSENT_URL,
    // Nothing was stored before the cancel landed.
    youtube_oauth_cancel: false,
  };
  for (const command of [
    "youtube_oauth_initiate",
    "youtube_oauth_cancel",
    "youtube_oauth_sign_out",
    "youtube_oauth_save_client",
    "youtube_oauth_forget_client",
  ]) {
    fake.commands.set(command, () => {
      const code = codes[command];
      if (code) {
        throw code;
      }
      return answers[command];
    });
  }
}

const sent = (command: string) =>
  fake.calls.filter((call) => call.command === command);

const outcome = (fields: Record<string, unknown>) =>
  fake.emit("yt_oauth_complete", {
    success: false,
    error: null,
    channel_id: null,
    channel_name: null,
    channel_thumbnail: null,
    ...fields,
  });

// Before each test, not after it: the store starts signed in and has asked Rust
// for its status once (above), and any test can be the first one.
beforeEach(() => {
  fake.reset();
  useYtOAuthStore.setState(blank, true);
  useYtMyChannelStore.getState().reset();
});

describe("load", () => {
  test("a channel signed in during an earlier session is connected at start up", () => {
    expect(atStartup).toMatchObject({
      isLoaded: true,
      isConnected: true,
      channelId: "UC1",
      channelName: "My channel",
      channelThumbnail: "https://img/1.jpg",
      clientSaved: true,
      clientId: "123-abc.apps.googleusercontent.com",
      failure: null,
    });
  });

  test("subscribes to the sign-in event only once", async () => {
    serveStatus();
    await oauth().load();
    await oauth().load();
    expect(fake.listeners.get("yt_oauth_complete")?.size).toBe(1);
  });

  test("signed out with no client saved", async () => {
    serveStatus({
      signed_in: false,
      channel_id: null,
      channel_name: null,
      channel_thumbnail: null,
      client_saved: false,
      client_id: null,
    });
    await oauth().load();
    expect(oauth()).toMatchObject({
      isConnected: false,
      channelId: null,
      clientSaved: false,
      clientId: null,
    });
  });

  test("an avatar that is not https is dropped", async () => {
    serveStatus({ channel_thumbnail: "http://img/1.jpg" });
    await oauth().load();
    expect(oauth().channelThumbnail).toBe("");
  });

  test("a status read that fails says why in plain words", async () => {
    fake.commands.set("youtube_oauth_status", () => {
      // biome-ignore lint/style/useThrowOnlyError: Tauri rejects a failed command with its error string.
      throw "store_failed";
    });
    await oauth().load();
    expect(oauth().isLoaded).toBe(true);
    expect(oauth().failure?.code).toBe("store_failed");
    expect(oauth().failure?.title).toBe("Could not use the secure storage");
  });
});

describe("connect", () => {
  test("opens Google's consent page and waits for the answer", async () => {
    serveCommands();
    await oauth().connect();

    expect(sent("youtube_oauth_initiate")).toHaveLength(1);
    expect(fake.opened).toEqual([CONSENT_URL]);
    expect(oauth()).toMatchObject({
      isConnecting: true,
      authUrl: CONSENT_URL,
      failure: null,
    });
  });

  test("a second click while waiting starts nothing new", async () => {
    serveCommands();
    await oauth().connect();
    await oauth().connect();
    expect(sent("youtube_oauth_initiate")).toHaveLength(1);
  });

  test("a successful answer connects the channel and empties the old list", async () => {
    serveCommands();
    useYtMyChannelStore.setState({ videos: [OLD_VIDEO] });
    await oauth().connect();

    await outcome({
      success: true,
      channel_id: "UC2",
      channel_name: "Second",
      channel_thumbnail: "https://img/2.jpg",
    });

    expect(oauth()).toMatchObject({
      isConnecting: false,
      isConnected: true,
      channelId: "UC2",
      channelName: "Second",
      channelThumbnail: "https://img/2.jpg",
      authUrl: null,
      failure: null,
    });
    expect(useYtMyChannelStore.getState().videos).toEqual([]);
  });

  test("a failed answer says why and leaves the channel signed out", async () => {
    serveCommands();
    await oauth().connect();

    await outcome({ error: "scope_missing" });

    expect(oauth()).toMatchObject({ isConnecting: false, isConnected: false });
    expect(oauth().failure).toMatchObject({
      code: "scope_missing",
      title: "YouTube access was not granted",
    });
  });

  test("a code this build does not know shows the general words", async () => {
    serveCommands();
    await oauth().connect();

    await outcome({ error: "Some raw text from somewhere" });

    expect(oauth().failure?.code).toBe("internal");
    expect(oauth().failure?.title).toBe("The sign-in did not finish");
    expect(JSON.stringify(oauth().failure)).not.toContain("raw text");
  });

  test("a sign-in that cannot start says why and opens nothing", async () => {
    serveCommands({ youtube_oauth_initiate: "client_missing" });
    await oauth().connect();

    expect(fake.opened).toEqual([]);
    expect(oauth().isConnecting).toBe(false);
    expect(oauth().failure?.code).toBe("client_missing");
  });

  test("raw error text from a command never reaches the screen", async () => {
    fake.commands.set("youtube_oauth_initiate", () => {
      throw new Error("token=secret-value");
    });
    await oauth().connect();

    expect(oauth().failure?.code).toBe("internal");
    expect(JSON.stringify(oauth().failure)).not.toContain("secret-value");
  });

  test("the answer to a cancelled sign-in changes nothing", async () => {
    serveCommands();
    serveStatus(SIGNED_OUT_STATUS);
    await oauth().connect();
    await oauth().cancel();

    await outcome({ success: true, channel_id: "UC9", channel_name: "Late" });

    expect(sent("youtube_oauth_cancel")).toHaveLength(1);
    expect(sent("youtube_oauth_status")).toHaveLength(1);
    expect(oauth()).toMatchObject({
      isConnecting: false,
      isConnected: false,
      channelId: null,
      authUrl: null,
      failure: null,
    });
  });

  test("a cancel while the sign-in is still starting opens no browser", async () => {
    serveCommands();
    serveStatus(SIGNED_OUT_STATUS);
    let started: (url: string) => void = () => undefined;
    fake.commands.set(
      "youtube_oauth_initiate",
      () =>
        new Promise<string>((resolve) => {
          started = resolve;
        })
    );
    const connecting = oauth().connect();
    await until(
      () => sent("youtube_oauth_initiate").length > 0,
      "the start of the sign-in"
    );
    await oauth().cancel();
    started(CONSENT_URL);
    await connecting;

    expect(fake.opened).toEqual([]);
    // Once for the click, once more when there was a sign-in to end.
    expect(sent("youtube_oauth_cancel")).toHaveLength(2);
    expect(oauth()).toMatchObject({
      isConnecting: false,
      isConnected: false,
      authUrl: null,
      failure: null,
    });
  });

  test("a cancel that lands after Rust stored the sign-in shows the channel", async () => {
    serveCommands();
    fake.commands.set("youtube_oauth_cancel", () => true);
    serveStatus({
      channel_id: "UC2",
      channel_name: "Second",
      channel_thumbnail: "https://img/2.jpg",
    });
    useYtMyChannelStore.setState({ videos: [OLD_VIDEO] });
    await oauth().connect();
    await oauth().cancel();

    // Its success event arrives late and is dropped; the status read
    // already shows the stored sign-in.
    await outcome({ success: true, channel_id: "UC2", channel_name: "Second" });

    expect(oauth()).toMatchObject({
      isConnecting: false,
      isConnected: true,
      channelId: "UC2",
      channelName: "Second",
      channelThumbnail: "https://img/2.jpg",
      authUrl: null,
      failure: null,
    });
    expect(useYtMyChannelStore.getState().videos).toEqual([]);
  });

  test("a cancel that fails still shows what Rust holds", async () => {
    serveCommands({ youtube_oauth_cancel: "internal" });
    serveStatus(SIGNED_OUT_STATUS);
    useYtOAuthStore.setState({ isConnected: true, channelId: "UC1" });
    await oauth().connect();
    await oauth().cancel();

    expect(sent("youtube_oauth_status")).toHaveLength(1);
    expect(oauth()).toMatchObject({
      isConnecting: false,
      isConnected: false,
      channelId: null,
      authUrl: null,
    });
  });

  test("the consent page opens again on request", async () => {
    serveCommands();
    await oauth().connect();
    await oauth().reopenConsentPage();
    expect(fake.opened).toEqual([CONSENT_URL, CONSENT_URL]);
  });
});

describe("disconnect", () => {
  test("signs out through Rust and forgets the channel", async () => {
    serveCommands();
    useYtOAuthStore.setState({ isConnected: true, channelId: "UC1" });

    expect(await oauth().disconnect()).toBe(true);

    expect(sent("youtube_oauth_sign_out")).toHaveLength(1);
    expect(oauth()).toMatchObject({
      isConnected: false,
      isSigningOut: false,
      channelId: null,
      failure: null,
    });
  });

  test("a revoke Google did not confirm keeps the sign-in so it can be retried", async () => {
    serveCommands({ youtube_oauth_sign_out: "revoke_failed" });
    useYtOAuthStore.setState({ isConnected: true, channelId: "UC1" });

    expect(await oauth().disconnect()).toBe(false);

    expect(oauth()).toMatchObject({
      isConnected: true,
      isSigningOut: false,
      channelId: "UC1",
    });
    expect(oauth().failure?.code).toBe("revoke_failed");
  });
});

describe("the OAuth client", () => {
  test("is saved through Rust and only its id is kept here", async () => {
    serveCommands();
    useYtOAuthStore.setState({ clientSaved: false, clientId: null });

    expect(await oauth().saveClient("  id-1.apps  ", "the-secret")).toBe(true);

    expect(sent("youtube_oauth_save_client")[0]?.args).toEqual({
      clientId: "  id-1.apps  ",
      clientSecret: "the-secret",
    });
    expect(oauth()).toMatchObject({ clientSaved: true, clientId: "id-1.apps" });
    expect(JSON.stringify(oauth())).not.toContain("the-secret");
  });

  test("a client Rust refuses is not marked saved", async () => {
    serveCommands({ youtube_oauth_save_client: "client_malformed" });
    useYtOAuthStore.setState({ clientSaved: false, clientId: null });

    expect(await oauth().saveClient("bad id", "s")).toBe(false);

    expect(oauth().clientSaved).toBe(false);
    expect(oauth().failure?.code).toBe("client_malformed");
  });

  test("is forgotten through Rust", async () => {
    serveCommands();

    expect(await oauth().forgetClient()).toBe(true);

    expect(sent("youtube_oauth_forget_client")).toHaveLength(1);
    expect(oauth()).toMatchObject({ clientSaved: false, clientId: null });
  });
});

test("the store never reads secure storage itself", () => {
  expect(
    fake.calls.some((call) => call.command.startsWith("secure_storage"))
  ).toBe(false);
});
