// The three secrets the app keeps in the OS key store through the
// secure_storage_* commands: the Gemini key, the Hugging Face token and the
// YouTube Data API key. Each module has the same contract, so one table runs
// the same tests against all three.
import { afterEach, describe, expect, test } from "bun:test";
import { installFakeTauri } from "@/test-support/fake-tauri";

const fake = await installFakeTauri();
const gemini = await import("@/lib/gemini-store");
const hf = await import("@/lib/hf-store");
const youtube = await import("@/lib/youtube-store");

/** The OS key store, as the Rust commands keep it. */
const vault = fake.secureStorage;
const serveVault = () => fake.serveSecureStorage();

const failAll = () => {
  for (const command of [
    "secure_storage_retrieve",
    "secure_storage_store",
    "secure_storage_remove_encrypted",
    "secure_storage_exists",
  ]) {
    fake.commands.set(command, () => {
      throw new Error("keychain locked");
    });
  }
};

afterEach(() => {
  fake.reset();
});

interface SecretModule {
  key: string;
  get: () => Promise<string | null>;
  set: (value: string) => Promise<void>;
  remove: () => Promise<void>;
  has?: () => Promise<boolean>;
}

const modules: [string, SecretModule][] = [
  [
    "Gemini API key",
    {
      key: "gemini_api_key",
      get: gemini.getGeminiApiKey,
      set: gemini.setGeminiApiKey,
      remove: gemini.removeGeminiApiKey,
      has: gemini.hasGeminiApiKey,
    },
  ],
  [
    "Hugging Face token",
    {
      key: "huggingface_token",
      get: hf.getHfToken,
      set: hf.setHfToken,
      remove: hf.removeHfToken,
      has: hf.hasHfToken,
    },
  ],
  [
    "YouTube API key",
    {
      key: "youtube_api_key",
      get: youtube.getYoutubeApiKey,
      set: youtube.setYoutubeApiKey,
      remove: youtube.removeYoutubeApiKey,
    },
  ],
];

describe.each(modules)("%s", (_name, secret) => {
  test("saves under its own key and reads it back", async () => {
    serveVault();
    expect(await secret.get()).toBeNull();
    await secret.set("s3cret");
    expect(vault).toEqual(new Map([[secret.key, "s3cret"]]));
    expect(await secret.get()).toBe("s3cret");
    if (secret.has) {
      expect(await secret.has()).toBe(true);
    }
  });

  test("saving an empty value removes the secret", async () => {
    serveVault();
    vault.set(secret.key, "old");
    await secret.set("");
    expect(vault.has(secret.key)).toBe(false);
    expect(fake.calls.map((c) => c.command)).toEqual([
      "secure_storage_remove_encrypted",
    ]);
    if (secret.has) {
      expect(await secret.has()).toBe(false);
    }
  });

  test("a failing key store reads as no secret but a write throws", async () => {
    failAll();
    expect(await secret.get()).toBeNull();
    if (secret.has) {
      expect(await secret.has()).toBe(false);
    }
    await expect(secret.set("x")).rejects.toThrow("keychain locked");
    await expect(secret.set("")).rejects.toThrow("keychain locked");
    await expect(secret.remove()).rejects.toThrow("keychain locked");
  });
});
