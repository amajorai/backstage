import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";
import { until } from "@/test-support/until";

const { sileo } = await import("sileo");
const showError = sileo.error;
const toasts: { title?: string; description?: string }[] = [];
sileo.error = ((options: { title?: string; description?: string }) => {
  toasts.push(options);
}) as typeof sileo.error;
afterAll(() => {
  sileo.error = showError;
});

// A channel connected in an earlier session: the store reads it while it
// loads and subscribes to the OAuth result event once.
const fake = await installFakeTauri();
fake.serveSecureStorage();
const SAVED: [string, string][] = [
  ["yt_oauth_access_token", "access-1"],
  ["yt_oauth_refresh_token", "refresh-1"],
  ["yt_oauth_expires_at", "2000000000"],
  ["yt_oauth_channel_id", "UC1"],
  ["yt_oauth_channel_name", "My channel"],
  ["yt_oauth_channel_thumbnail", "https://img/1.jpg"],
];
for (const [key, value] of SAVED) {
  fake.secureStorage.set(key, value);
}
const { useYtOAuthStore } = await import("@/stores/use-yt-oauth-store");
await until(
  () => (fake.listeners.get("yt_oauth_complete")?.size ?? 0) > 0,
  "OAuth listener"
);
const atStartup = { ...useYtOAuthStore.getState() };

const blank = {
  ...useYtOAuthStore.getState(),
  isConnected: false,
  isConnecting: false,
  channelId: null,
  channelName: null,
  channelThumbnail: null,
};
const oauth = () => useYtOAuthStore.getState();

afterEach(() => {
  useYtOAuthStore.setState(blank, true);
  fake.reset();
  fake.serveSecureStorage();
  toasts.length = 0;
});

test("a channel saved in an earlier session is connected at start up", () => {
  expect(atStartup).toMatchObject({
    isConnected: true,
    channelId: "UC1",
    channelName: "My channel",
    channelThumbnail: "https://img/1.jpg",
  });
});

describe("connect", () => {
  test("saves the client and opens the consent page", async () => {
    fake.commands.set("youtube_oauth_initiate", (args) => {
      expect(args).toEqual({ clientId: "client", clientSecret: "secret" });
      return "https://accounts.google.com/o/oauth2/auth?x=1";
    });

    await oauth().connect("client", "secret");

    expect(oauth().isConnecting).toBe(true);
    expect(fake.secureStorage.get("yt_oauth_client_id")).toBe("client");
    expect(fake.secureStorage.get("yt_oauth_client_secret")).toBe("secret");
    expect(fake.opened).toEqual([
      "https://accounts.google.com/o/oauth2/auth?x=1",
    ]);
  });

  test("a failed start stops connecting and says why", async () => {
    fake.commands.set("youtube_oauth_initiate", () => {
      throw new Error("port 8085 in use");
    });

    await oauth().connect("client", "secret");

    expect(oauth().isConnecting).toBe(false);
    expect(fake.opened).toEqual([]);
    expect(toasts).toEqual([
      { title: "Connection failed", description: "port 8085 in use" },
    ]);
  });

  test("cancel stops waiting for the browser", () => {
    useYtOAuthStore.setState({ isConnecting: true });
    oauth().cancel();
    expect(oauth().isConnecting).toBe(false);
  });
});

describe("the OAuth result event", () => {
  test("success stores the tokens and connects the channel", async () => {
    useYtOAuthStore.setState({ isConnecting: true });

    await fake.emit("yt_oauth_complete", {
      success: true,
      access_token: "access-2",
      refresh_token: "refresh-2",
      expires_at: 1_900_000_000,
      channel_id: "UC2",
      channel_name: "Second",
      channel_thumbnail: "https://img/2.jpg",
    });

    expect(oauth()).toMatchObject({
      isConnected: true,
      isConnecting: false,
      channelId: "UC2",
      channelName: "Second",
    });
    expect(Object.fromEntries(fake.secureStorage)).toEqual({
      yt_oauth_access_token: "access-2",
      yt_oauth_refresh_token: "refresh-2",
      yt_oauth_expires_at: "1900000000",
      yt_oauth_channel_id: "UC2",
      yt_oauth_channel_name: "Second",
      yt_oauth_channel_thumbnail: "https://img/2.jpg",
    });
  });

  test("a refused consent stops connecting and shows the error", async () => {
    useYtOAuthStore.setState({ isConnecting: true });

    await fake.emit("yt_oauth_complete", {
      success: false,
      error: "access_denied",
    });

    expect(oauth().isConnecting).toBe(false);
    expect(oauth().isConnected).toBe(false);
    expect(toasts).toEqual([
      { title: "OAuth failed", description: "access_denied" },
    ]);
  });

  test("tokens that cannot be saved leave the channel disconnected", async () => {
    useYtOAuthStore.setState({ isConnecting: true });
    fake.commands.set("secure_storage_store", () => {
      throw new Error("keychain locked");
    });

    await fake.emit("yt_oauth_complete", {
      success: true,
      access_token: "a",
      channel_id: "UC3",
    });

    expect(oauth()).toMatchObject({ isConnected: false, isConnecting: false });
    expect(toasts).toEqual([
      {
        title: "OAuth failed",
        description: "Failed to save authentication tokens",
      },
    ]);
  });
});

describe("disconnect", () => {
  const connected = () => {
    for (const [key, value] of SAVED) {
      fake.secureStorage.set(key, value);
    }
    fake.secureStorage.set("yt_oauth_client_id", "client");
    fake.secureStorage.set("yt_oauth_client_secret", "secret");
    useYtOAuthStore.setState({
      isConnected: true,
      channelId: "UC1",
      channelName: "My channel",
    });
  };

  test("revokes the refresh token and forgets tokens and client", async () => {
    connected();
    const revoked: unknown[] = [];
    fake.commands.set("youtube_oauth_revoke", (args) => {
      revoked.push(args);
    });

    await oauth().disconnect();

    expect(revoked).toEqual([{ accessToken: "refresh-1" }]);
    expect(fake.secureStorage.size).toBe(0);
    expect(oauth()).toMatchObject({
      isConnected: false,
      channelId: null,
      channelName: null,
    });
  });

  test("a failed revoke keeps everything so the user can retry", async () => {
    connected();
    fake.commands.set("youtube_oauth_revoke", () => {
      throw new Error("offline");
    });

    await oauth().disconnect();

    expect(fake.secureStorage.get("yt_oauth_refresh_token")).toBe(
      "refresh-1"
    );
    expect(fake.secureStorage.get("yt_oauth_client_id")).toBe("client");
    expect(oauth().isConnected).toBe(true);
    expect(toasts[0]?.title).toBe("Disconnect failed");
  });
});
