import { afterAll, expect, spyOn, test } from "bun:test";
import { memberName, seatsWords, type Team } from "./team";

process.env.NEXT_PUBLIC_SERVER_URL ??= "http://localhost:3001";
const { releaseSeat } = await import("./api");
const { lookUpTeams } = await import("./server");

const TEAM: Team = {
  displayKey: "****-ABC123",
  expiresAt: null,
  id: "team",
  members: [{ id: "seat", label: "Studio", since: "2026-12-20T14:05:00Z" }],
  seats: 5,
  used: 1,
};

let answer: () => Promise<Response>;
const fetchSpy = spyOn(globalThis, "fetch").mockImplementation(
  Object.assign(() => answer(), { preconnect: globalThis.fetch.preconnect })
);
afterAll(() => {
  fetchSpy.mockRestore();
});

test("a computer without a name of its own is a computer", () => {
  const name = (label: string) => memberName({ id: "", label, since: "" });
  expect(name("Studio Mac")).toBe("Studio Mac");
  expect(name("Desktop-1767000000000")).toBe("A computer");
  expect(name("  ")).toBe("A computer");
});

test("the words count the seats", () => {
  expect(seatsWords(TEAM)).toBe("1 of 5 seats in use.");
  expect(seatsWords({ ...TEAM, seats: 1 })).toBe("1 of 1 seat in use.");
});

test("no Team plan is known unless the server names one", async () => {
  answer = () => Promise.resolve(Response.json({ teams: [TEAM] }));
  expect(await lookUpTeams("cookie")).toEqual([TEAM]);
  answer = () => Promise.resolve(Response.json({ error: "" }, { status: 503 }));
  expect(await lookUpTeams("cookie")).toEqual([]);
  answer = () => Promise.reject(new TypeError("Failed to fetch"));
  expect(await lookUpTeams(null)).toEqual([]);
});

test("freeing a seat says what went wrong", async () => {
  answer = () => Promise.resolve(Response.json({ ok: true }));
  expect(await releaseSeat("team", "seat")).toBe(null);
  answer = () =>
    Promise.resolve(
      Response.json({ error: "Wait a moment." }, { status: 429 })
    );
  expect(await releaseSeat("team", "seat")).toBe("Wait a moment.");
  answer = () => Promise.resolve(new Response("<html>", { status: 502 }));
  expect(await releaseSeat("team", "seat")).toContain("could not free");
  answer = () => Promise.reject(new TypeError("Failed to fetch"));
  expect(await releaseSeat("team", "seat")).toContain("could not reach");
});
