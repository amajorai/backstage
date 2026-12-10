// The secrets the app keeps in the OS key store. The Gemini key and the
// YouTube Data API key go through the secure_storage_* commands with the same
// contract, so one table runs the same tests against both. The Hugging Face
// token goes through its own hf_token_* commands: the window can save, remove
// and ask about it, but never read it back.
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

describe("Hugging Face token", () => {
  const serveTokenCommands = () => {
    let saved: string | null = null;
    fake.commands.set("hf_token_save", (args) => {
      saved = String(args.token);
    });
    fake.commands.set("hf_token_remove", () => {
      saved = null;
    });
    fake.commands.set("hf_token_status", () => saved !== null);
    return () => saved;
  };

  test("is saved trimmed, reported as saved, and never read back", async () => {
    const saved = serveTokenCommands();
    expect(await hf.hasHfToken()).toBe(false);
    await hf.setHfToken("  hf_abc123  ");
    expect(saved()).toBe("hf_abc123");
    expect(await hf.hasHfToken()).toBe(true);
    expect("getHfToken" in hf).toBe(false);
    expect(fake.calls.map((c) => c.command)).not.toContain(
      "secure_storage_retrieve"
    );
  });

  test("saving an empty value removes the token", async () => {
    const saved = serveTokenCommands();
    await hf.setHfToken("hf_abc123");
    await hf.setHfToken("   ");
    expect(saved()).toBeNull();
    expect(fake.calls.map((c) => c.command)).toEqual([
      "hf_token_save",
      "hf_token_remove",
    ]);
  });

  test("a token Rust refuses fails with a plain message", async () => {
    // Tauri rejects with the command's error string.
    fake.commands.set("hf_token_save", () =>
      Promise.reject("hf:invalid_token")
    );
    await expect(hf.setHfToken("not a token")).rejects.toThrow(
      "does not look like a Hugging Face token"
    );
  });

  test("a failing key store reads as no token but a write throws", async () => {
    for (const command of [
      "hf_token_save",
      "hf_token_remove",
      "hf_token_status",
    ]) {
      fake.commands.set(command, () => {
        throw new Error("keychain locked");
      });
    }
    expect(await hf.hasHfToken()).toBe(false);
    await expect(hf.setHfToken("hf_x")).rejects.toThrow("keychain locked");
    await expect(hf.removeHfToken()).rejects.toThrow("keychain locked");
  });
});
