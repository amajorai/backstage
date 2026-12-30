import { afterAll, beforeEach, expect, test } from "bun:test";
import { leaveAccount } from "./sign-out";

const done: string[] = [];
const fakes = {
  sessionStorage: { removeItem: (key: string) => done.push(`forgot ${key}`) },
  window: { location: { assign: (url: string) => done.push(`opened ${url}`) } },
};
const before = Object.keys(fakes).map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const
);

beforeEach(() => {
  done.length = 0;
  for (const [name, value] of Object.entries(fakes)) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
});
afterAll(() => {
  for (const [name, was] of before) {
    if (was) {
      Object.defineProperty(globalThis, name, was);
    } else {
      Reflect.deleteProperty(globalThis, name);
    }
  }
});

test("signing out drops the unfinished post and loads the site anew", async () => {
  await leaveAccount(
    (callbacks) => Promise.resolve(callbacks.onSuccess()),
    () => done.push("told")
  );
  expect(done).toEqual(["forgot backstage-social-draft", "opened /"]);
});

test("a sign-out that did not work says so and stays on the page", async () => {
  await leaveAccount(
    (callbacks) => Promise.resolve(callbacks.onError({ error: {} })),
    () => done.push("told")
  );
  await leaveAccount(
    () => Promise.reject(new TypeError("Failed to fetch")),
    () => done.push("told")
  );
  expect(done).toEqual(["told", "told"]);
});
