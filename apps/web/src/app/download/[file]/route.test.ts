import { afterEach, expect, test } from "bun:test";
import { GET } from "./route";

const realFetch = globalThis.fetch;
const URL_OF_FILE = "https://github.com/amajorai/backstage/setup.exe";

const open = (file: string) =>
  GET(new Request(`https://backstage.amajor.ai/download/${file}`), {
    params: Promise.resolve({ file }),
  });

const github = (answer: () => Promise<Response>) => {
  globalThis.fetch = Object.assign(answer, realFetch);
};

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("a short address leads to the newest file", async () => {
  github(() =>
    Promise.resolve(
      Response.json({
        assets: [
          {
            browser_download_url: URL_OF_FILE,
            name: "Backstage_2.0.22_x64-setup.exe",
            size: 1,
          },
        ],
        tag_name: "v2.0.22",
      })
    )
  );
  const answer = await open("windows");
  expect(answer.status).toBe(302);
  expect(answer.headers.get("location")).toBe(URL_OF_FILE);
  // This release has no file for a Mac.
  const missing = await open("mac");
  expect(missing.headers.get("location")).toBe("/download#files");
});

test("the update list answers when GitHub refuses the question", async () => {
  const answers = [
    new Response("rate limit exceeded", { status: 403 }),
    Response.json({ pub_date: "2026-12-31T22:33:39Z", version: "2.0.26" }),
  ];
  github(() => Promise.resolve(answers.shift() as Response));
  const answer = await open("mac");
  expect(answer.status).toBe(302);
  expect(answer.headers.get("location")).toBe(
    "https://github.com/amajorai/backstage/releases/download/v2.0.26/Backstage_2.0.26_aarch64.dmg"
  );
});

test("the download page takes over when GitHub cannot be reached", async () => {
  github(() => Promise.reject(new Error("no connection")));
  const answer = await open("linux-deb");
  expect(answer.status).toBe(302);
  expect(answer.headers.get("location")).toBe("/download#files");
});

test("an unknown address is not found", async () => {
  expect((await open("toaster")).status).toBe(404);
});
