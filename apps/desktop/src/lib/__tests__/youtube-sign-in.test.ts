import { describe, expect, test } from "bun:test";
import {
  describeSignInFailure,
  GOOGLE_CLOUD_LINKS,
  SIGN_IN_CODES,
  signInCode,
  signOutConfirmation,
} from "@/lib/youtube-sign-in";

// Every code `Failure::code` in src-tauri/src/youtube_oauth/mod.rs can send,
// except `internal`, which falls back to the general words on purpose.
const RUST_CODES = [
  "cancelled",
  "timeout",
  "offline",
  "client_missing",
  "client_malformed",
  "client_invalid",
  "exchange_failed",
  "scope_missing",
  "data_api_off",
  "no_channel",
  "store_failed",
  "not_signed_in",
  "reauth",
  "revoke_failed",
];

const EM_DASH = String.fromCharCode(0x20_14);

describe("signInCode", () => {
  test("keeps every code the Rust side sends", () => {
    for (const code of RUST_CODES) {
      expect(signInCode(code)).toBe(code);
    }
  });

  test("anything else is internal, so raw text never reaches the screen", () => {
    expect(signInCode("internal")).toBe("internal");
    expect(signInCode("Request failed: token=abc")).toBe("internal");
    expect(signInCode(new Error("reauth"))).toBe("internal");
    expect(signInCode(undefined)).toBe("internal");
    expect(signInCode({ code: "reauth" })).toBe("internal");
  });
});

describe("describeSignInFailure", () => {
  test("every known code has its own title and an action", () => {
    const titles = new Set<string>();
    for (const code of SIGN_IN_CODES) {
      const failure = describeSignInFailure(code);
      expect(failure.code).toBe(code);
      expect(failure.title.length).toBeGreaterThan(0);
      expect(failure.detail.length).toBeGreaterThan(0);
      titles.add(failure.title);
    }
    expect(titles.size).toBe(SIGN_IN_CODES.size);
  });

  test("an unknown or missing code shows the general words", () => {
    expect(describeSignInFailure("internal")).toMatchObject({
      code: "internal",
      title: "The sign-in did not finish",
    });
    expect(describeSignInFailure(undefined).code).toBe("internal");
    expect(describeSignInFailure("").code).toBe("internal");
  });

  test("the browser failure is this side's own code", () => {
    expect(describeSignInFailure("browser_failed").title).toBe(
      "Could not open your browser"
    );
  });

  test("no words use an em dash", () => {
    for (const code of [...SIGN_IN_CODES, "internal"]) {
      const { title, detail } = describeSignInFailure(code);
      expect(`${title} ${detail}`).not.toContain(EM_DASH);
    }
  });
});

test("Google Cloud links are https Console pages", () => {
  for (const link of Object.values(GOOGLE_CLOUD_LINKS)) {
    const url = new URL(link);
    expect(url.protocol).toBe("https:");
    expect(url.hostname).toBe("console.cloud.google.com");
  }
});

test("the sign-out confirmation names the channel", () => {
  expect(signOutConfirmation("Studio").description).toContain("Studio");
  expect(signOutConfirmation(null).description).toContain("this channel");
});
