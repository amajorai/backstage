import { expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { RESET_TOKEN_COOKIE } from "@/lib/reset-token";
import { GET } from "./route";

const open = (query: string) =>
  GET(new NextRequest(`https://site.test/reset-password/open${query}`));

test("a good link keeps its token out of the page's address", () => {
  const response = open("?token=abc123");
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/reset-password");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.cookies.get(RESET_TOKEN_COOKIE)).toMatchObject({
    httpOnly: true,
    maxAge: 1800,
    path: "/reset-password",
    sameSite: "lax",
    secure: true,
    value: "abc123",
  });
});

test("a refused link drops the token of an earlier one", () => {
  const response = open("?error=INVALID_TOKEN");
  expect(response.headers.get("location")).toBe("/reset-password");
  expect(response.cookies.get(RESET_TOKEN_COOKIE)).toMatchObject({
    maxAge: 0,
    value: "",
  });
});
