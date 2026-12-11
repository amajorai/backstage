import { expect, spyOn, test } from "bun:test";
import { sendAccountVerification } from "./email-verification";

test("verification delivery uses a server-generated link and fails clearly when mail is unavailable", async () => {
  const originalKey = process.env.USESEND_API_KEY;
  const originalFrom = process.env.EMAIL_FROM;
  const originalUrl = process.env.USESEND_URL;
  let body: Record<string, unknown> | undefined;
  let requested: string | undefined;
  let status = 200;
  const spy = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        requested = String(input);
        body = JSON.parse(String(init?.body));
        return Promise.resolve(new Response(null, { status }));
      },
      { preconnect: globalThis.fetch.preconnect }
    )
  );
  try {
    Reflect.deleteProperty(process.env, "USESEND_API_KEY");
    Reflect.deleteProperty(process.env, "EMAIL_FROM");
    Reflect.deleteProperty(process.env, "USESEND_URL");
    await expect(
      sendAccountVerification(
        { email: "owner@example.com" },
        "https://api.example/verify?token=test"
      )
    ).rejects.toThrow();
    expect(body).toBeUndefined();
    process.env.USESEND_API_KEY = "test-key";
    process.env.EMAIL_FROM = "Backstage <verify@example.com>";
    await sendAccountVerification(
      { email: "owner@example.com" },
      "https://api.example/verify?token=test"
    );
    expect(requested).toBe("https://send.amajor.ai/api/v1/emails");
    expect(body?.to).toEqual(["owner@example.com"]);
    expect(body?.subject).toBe("Verify your email for Backstage");
    expect(body?.text).toContain("https://api.example/verify?token=test");
    expect(body?.html).toContain("https://api.example/verify?token=test");
    status = 503;
    await expect(
      sendAccountVerification(
        { email: "owner@example.com" },
        "https://api.example/verify?token=test"
      )
    ).rejects.toThrow();
  } finally {
    spy.mockRestore();
    if (originalUrl !== undefined) {
      process.env.USESEND_URL = originalUrl;
    }
    if (originalKey === undefined) {
      Reflect.deleteProperty(process.env, "USESEND_API_KEY");
    } else {
      process.env.USESEND_API_KEY = originalKey;
    }
    if (originalFrom === undefined) {
      Reflect.deleteProperty(process.env, "EMAIL_FROM");
    } else {
      process.env.EMAIL_FROM = originalFrom;
    }
  }
});
