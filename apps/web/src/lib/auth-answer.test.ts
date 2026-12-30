import { expect, test } from "bun:test";
import { createAuthClient } from "better-auth/client";
import { authErrorWords, runAuthCall } from "./auth-answer";

/** Signs in against `answer` and returns what the form is told, in order. */
async function signIn(answer: () => Promise<Response>): Promise<string[]> {
  const client = createAuthClient({
    baseURL: "https://site.test",
    fetchOptions: { customFetchImpl: answer },
  });
  const told: string[] = [];
  await runAuthCall(
    (callbacks) =>
      client.signIn.email(
        { email: "sam@example.com", password: "a-password" },
        callbacks
      ),
    {
      headers: {},
      onError: ({ error }) => told.push(authErrorWords(error)),
      onSuccess: () => told.push("signed in"),
    }
  );
  return told;
}

test("a call that gets no answer at all still tells the person", async () => {
  const told = await signIn(() =>
    Promise.reject(new TypeError("Failed to fetch"))
  );
  expect(told).toEqual([
    "We could not reach Backstage. Check your connection and try again.",
  ]);
});

test("an error page without words is never an empty message", async () => {
  const told = await signIn(() =>
    Promise.resolve(new Response("<h1>502</h1>", { status: 502 }))
  );
  expect(told).toEqual([
    "That did not work just now. Try again in a few minutes.",
  ]);
});

test("the account server's own words and a success are passed on once", async () => {
  expect(
    await signIn(() =>
      Promise.resolve(
        Response.json({ message: "Invalid email or password" }, { status: 401 })
      )
    )
  ).toEqual(["Invalid email or password"]);
  expect(await signIn(() => Promise.resolve(Response.json({})))).toEqual([
    "signed in",
  ]);
});
