import { describe, expect, test } from "bun:test";

import { redactPaths, redactPrivate, redactSecrets } from "./redact";

// Made up values in each service's shape.
const fill = (length: number) =>
  "Ab3dEf6hIj9kLm2nOp5qRs8tUv1wXy4z".repeat(4).slice(0, length);

describe("redactSecrets", () => {
  test.each([
    ["OpenAI", `sk-proj-${fill(40)}`],
    ["Anthropic", `sk-ant-api03-${fill(60)}`],
    ["OpenRouter", `sk-or-v1-${fill(40)}`],
    ["Google", `AIza${fill(35)}`],
    ["Google access token", `ya29.${fill(40)}`],
    ["Google refresh token", `1//0${fill(40)}`],
    ["Groq", `gsk_${fill(40)}`],
    ["Hugging Face", `hf_${fill(34)}`],
    ["xAI", `xai-${fill(40)}`],
    ["Replicate", `r8_${fill(37)}`],
    ["Perplexity", `pplx-${fill(40)}`],
    ["AWS", "AKIAABCDEFGHIJKLMNOP"],
    ["GitHub", `ghp_${fill(36)}`],
    [
      "fal",
      "12345678-abcd-abcd-abcd-1234567890ab:0123456789abcdef0123456789abcdef",
    ],
    ["a JWT", `eyJ${fill(20)}.eyJ${fill(20)}.${fill(20)}`],
  ])("takes out a key of %s", (_name, key) => {
    for (const text of [
      `401 for key ${key} today`,
      `{"message":"bad key ${key}"}`,
      `https://api.example.com/v1?x=1&k=${key}`,
    ]) {
      const out = redactSecrets(text);
      expect(out).not.toContain(key);
      expect(out).not.toContain(key.slice(-16));
      expect(out).toContain("[redacted]");
    }
  });

  test("takes out named secrets in every usual form", () => {
    for (const text of [
      "password=hunter2",
      "password: hunter2",
      'password: "correct hunter2 horse"',
      '{"password":"hunter2"}',
      '{\\"accessToken\\":\\"hunter2\\"}',
      "refresh_token=hunter2&x=1",
      "x-goog-api-key: hunter2",
      "client_secret = 'hunter2'",
      "Authorization: Basic hunter2",
      "Cookie: a=1; session=hunter2",
      "https://jia:hunter2@example.com/x",
      "https://example.com/cb?code=hunter2&state=hunter2",
    ]) {
      expect(redactSecrets(text)).not.toContain("hunter2");
    }
  });

  test("takes out email addresses, also inside an address", () => {
    expect(redactSecrets("for me.too+x@mail.example.com.")).toBe(
      "for [email]."
    );
    expect(redactSecrets("/u?mail=me%40example.com")).toBe("/u?mail=[email]");
  });

  test("takes out long random words and keeps long plain ones", () => {
    expect(redactSecrets(`got ${fill(48)}`)).toBe("got [redacted]");
    expect(redactSecrets(`got ${"0f".repeat(24)}`)).toBe("got [redacted]");
    const slug = "how-to-make-a-thumbnail-that-people-click-in-2026";
    expect(redactSecrets(slug)).toBe(slug);
  });
});

describe("redactPaths", () => {
  test.each([
    "C:\\Users\\Jia Wei\\My Videos\\launch day.mp4",
    "C:\\\\Users\\\\Jia Wei\\\\launch.png",
    "d:/Work/Client Name/a.psd",
    "C:\\Users\\Jia Wei",
    "C:\\Users\\J.R Wei",
    "C:\\Users\\jia\\launch v1.2 Client",
    "\\\\studio-nas\\Jia\\raw\\a.mov",
    "/Users/jia wei/Movies/a.mov",
    "/home/jia/.config/backstage",
    "/Volumes/Jia SSD/a.mov",
    "/var/folders/ab/cdef/T/x.tmp",
    "file:///C:/Users/Jia%20Wei/a.png",
    "http://asset.localhost/C%3A%5CUsers%5CJia%5Ca.png",
    "asset://localhost/%2FUsers%2Fjia%2Fa.png",
  ])("%s", (path) => {
    for (const text of [
      path,
      `could not open ${path}`,
      `could not open "${path}": denied`,
      `at save (${path}:12:5)`,
      `{"path":"${path}","size":1}`,
    ]) {
      const out = redactPaths(text);
      expect(out).toContain("[path]");
      for (const name of ["Jia", "jia", "Wei", "wei", "Client", "launch"]) {
        expect(out).not.toContain(name);
      }
    }
  });

  test("keeps the kind of file, the line and the text around it", () => {
    expect(redactPaths('could not open "C:\\Users\\Jia\\a.mp4": denied')).toBe(
      'could not open "[path].mp4": denied'
    );
    expect(redactPaths("at save (/Users/jia/app/save.ts:12:5)")).toBe(
      "at save ([path].ts:12:5)"
    );
  });

  test("leaves web addresses and the app's own files alone", () => {
    for (const text of [
      "at a (https://backstage.amajor.ai/_next/static/chunks/0a1b2c.js:1:2345)",
      "at b (http://tauri.localhost/assets/index-DhX1abc.js:2:17)",
      "at c (tauri://localhost/assets/index-DhX1abc.js:2:17)",
      "https://example.com/home/page and https://example.com/Users/list",
      "src\\studio\\export.rs:40:9",
      "and/or 12:30 a: b",
    ]) {
      expect(redactPrivate(text)).toBe(text);
    }
  });
});

describe("places in the app's own scripts", () => {
  // Read as a key when it stands alone: long, mixed letters and digits.
  const script =
    "assets/background-removal-worker-with-a-long-name-Dh1Xab2C.js:12:34567";

  test("stay whole in every form a stack has", () => {
    for (const line of [
      `    at run (http://tauri.localhost/${script})`,
      `    at async https://tauri.localhost/${script}`,
      `    at tauri://localhost/${script}`,
      `run@tauri://localhost/${script}`,
      `@tauri://localhost/${script}`,
      `async*run@http://tauri.localhost/${script}`,
      `module code@tauri://localhost/${script}`,
      "s@tauri://localhost/assets/sk-ant-picker-Dh1Xab2CDh1Xab2C.js:1:2",
    ]) {
      expect(redactPrivate(`Error: a\n${line}\nb`)).toBe(
        `Error: a\n${line}\nb`
      );
    }
  });

  test("do not keep what stands around them", () => {
    const place = `tauri://localhost/${script}`;
    const out = redactPrivate(
      `/Users/jia/a.mp4 ${fill(48)} ${place} token=hunter2 for me@example.com`
    );
    expect(out).toBe(
      `[path].mp4 [redacted] ${place} token=[redacted] for [email]`
    );
    expect(redactPrivate(`tauri://localhost/${fill(48)}`)).not.toContain(
      fill(48)
    );
  });
});

test("stays quick on large and awkward text", () => {
  const started = performance.now();
  for (const piece of ["a", "a-", "C:\\a ", "token", "/home/", "a@", "x="]) {
    redactPrivate(piece.repeat(60_000 / piece.length));
  }
  expect(performance.now() - started).toBeLessThan(3000);
});
