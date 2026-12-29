import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { redactPrivate } from "@/lib/redact";

test("the app and the site take out the same things", () => {
  const app = readFileSync(join(import.meta.dir, "../redact.ts"), "utf8");
  const site = readFileSync(
    join(import.meta.dir, "../../../../web/src/lib/redact.ts"),
    "utf8"
  );
  expect(app).toBe(site);
});

describe("redactPrivate", () => {
  test("takes out the home folder and the file name", () => {
    expect(redactPrivate("Cannot open C:\\Users\\sam\\Videos\\demo.mp4")).toBe(
      "Cannot open [path].mp4"
    );
    expect(redactPrivate("Cannot open /Users/sam/Movies/demo.mov")).toBe(
      "Cannot open [path].mov"
    );
  });

  test("takes out keys and email addresses", () => {
    const clean = redactPrivate(
      "apiKey=not-a-real-key-0123 sent by sam@example.com"
    );
    expect(clean).not.toContain("not-a-real-key-0123");
    expect(clean).not.toContain("sam@example.com");
  });
});
