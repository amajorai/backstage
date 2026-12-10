import { afterEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

// The web view's side of the sign-in may hold nothing but a short-lived
// access token: it never reads secure storage, never sees the refresh token
// or the client secret, and turns every failure into a short code.
const fake = await installFakeTauri();
const {
  getAccessToken,
  getSignInStatus,
  saveOAuthClient,
  SignInError,
  signOut,
  withAccessToken,
} = await import("./youtube-oauth");
const { YoutubeApiError } = await import("./youtube-api-error");

afterEach(() => {
  fake.reset();
});

const failureOf = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => null,
    (error: unknown) => error
  );

const touchedSecureStorage = () =>
  fake.calls.some((call) => call.command.startsWith("secure_storage"));

describe("sign out", () => {
  test("is one Rust command, which revokes before it deletes", async () => {
    fake.commands.set("youtube_oauth_sign_out", () => undefined);
    await signOut();
    expect(fake.calls.map((call) => call.command)).toEqual([
      "youtube_oauth_sign_out",
    ]);
    expect(fake.calls[0]?.args).toEqual({});
  });

  test("a revoke Google did not confirm rejects with its code only", async () => {
    fake.commands.set("youtube_oauth_sign_out", () => {
      // biome-ignore lint/style/useThrowOnlyError: Tauri rejects a failed command with its error string.
      throw "revoke_failed";
    });
    const error = await failureOf(signOut());
    expect(error).toBeInstanceOf(SignInError);
    expect((error as InstanceType<typeof SignInError>).code).toBe(
      "revoke_failed"
    );
  });
});

describe("status", () => {
  test("carries the public client id but never a secret or a token", async () => {
    fake.commands.set("youtube_oauth_status", () => ({
      signed_in: true,
      channel_id: "UC1",
      channel_name: "Studio",
      channel_thumbnail: "javascript:alert(1)",
      client_saved: true,
      client_id: "id-1",
      // A field Rust must never send; the status ignores it anyway.
      refresh_token: "must-not-pass",
    }));
    const status = await getSignInStatus();
    expect(status).toEqual({
      channel: { id: "UC1", name: "Studio", thumbnail: "" },
      clientSaved: true,
      clientId: "id-1",
    });
    expect(JSON.stringify(status)).not.toContain("must-not-pass");
  });
});

describe("the OAuth client", () => {
  test("goes to Rust under the argument names the command takes", async () => {
    fake.commands.set("youtube_oauth_save_client", () => undefined);
    await saveOAuthClient("id-1", "secret-1");
    expect(fake.calls[0]).toEqual({
      command: "youtube_oauth_save_client",
      args: { clientId: "id-1", clientSecret: "secret-1" },
    });
    expect(touchedSecureStorage()).toBe(false);
  });

  test("raw error text becomes the internal code", async () => {
    fake.commands.set("youtube_oauth_save_client", () => {
      throw new Error("secret-1 was rejected");
    });
    const error = await failureOf(saveOAuthClient("id-1", "secret-1"));
    expect((error as InstanceType<typeof SignInError>).code).toBe("internal");
    expect((error as Error).message).not.toContain("secret-1");
  });
});

describe("access tokens", () => {
  test("come from Rust, which refreshes them; storage is never read here", async () => {
    fake.commands.set("youtube_access_token", () => ({
      access_token: "token",
      expires_at: 1,
    }));
    expect(await getAccessToken()).toBe("token");
    expect(fake.calls[0]?.args).toEqual({ fresh: false });
    await getAccessToken(true);
    expect(fake.calls[1]?.args).toEqual({ fresh: true });
    expect(touchedSecureStorage()).toBe(false);
  });

  test("an ended sign-in is the signin problem", async () => {
    fake.commands.set("youtube_access_token", () => {
      // biome-ignore lint/style/useThrowOnlyError: Tauri rejects a failed command with its error string.
      throw "reauth";
    });
    const error = await failureOf(getAccessToken());
    expect(error).toBeInstanceOf(YoutubeApiError);
    expect((error as InstanceType<typeof YoutubeApiError>).problem).toBe(
      "signin"
    );
  });

  test("a token YouTube refuses is retried once with a fresh one, then given up", async () => {
    fake.commands.set("youtube_access_token", (args) => ({
      access_token: args.fresh ? "fresh" : "stale",
      expires_at: 1,
    }));
    const used: string[] = [];
    const error = await failureOf(
      withAccessToken((token) => {
        used.push(token);
        return Promise.reject(new YoutubeApiError("signin", { status: 401 }));
      })
    );
    expect(used).toEqual(["stale", "fresh"]);
    expect((error as InstanceType<typeof YoutubeApiError>).problem).toBe(
      "signin"
    );
  });

  test("other problems are not retried", async () => {
    fake.commands.set("youtube_access_token", () => ({
      access_token: "t",
      expires_at: 1,
    }));
    let runs = 0;
    await failureOf(
      withAccessToken(() => {
        runs++;
        return Promise.reject(new YoutubeApiError("quota", { status: 403 }));
      })
    );
    expect(runs).toBe(1);
  });
});
