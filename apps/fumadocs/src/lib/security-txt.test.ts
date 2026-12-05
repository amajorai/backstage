import { expect, test } from "bun:test";

import { GET as wellKnownGet } from "../app/.well-known/security.txt/route";
import { GET as redirectGet } from "../app/security.txt/route";
import { SECURITY_TXT_PATH, securityTxt } from "./security-txt";

const EXPIRES_LINE = /^Expires: (.+)$/m;

test("with a public origin, the file names A Major's contact and its own canonical URL", () => {
  expect(securityTxt("https://docs.example.com")).toBe(
    [
      "Contact: mailto:security@amajor.ai",
      "Expires: 2027-09-01T00:00:00Z",
      "Preferred-Languages: en",
      "Canonical: https://docs.example.com/.well-known/security.txt",
      "",
    ].join("\n")
  );
});

test("without a public origin, Canonical is left out instead of guessed", () => {
  const body = securityTxt("");
  expect(body).toContain("Contact: mailto:security@amajor.ai\n");
  expect(body).not.toContain("Canonical:");
});

test("the policy has not expired", () => {
  const expires = securityTxt("").match(EXPIRES_LINE)?.[1];
  expect(Date.parse(expires ?? "")).toBeGreaterThan(Date.now());
});

test("GET /.well-known/security.txt serves the file as plain text", async () => {
  const response = wellKnownGet();
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toBe(
    "text/plain; charset=utf-8"
  );
  expect(await response.text()).toBe(securityTxt());
});

test("GET /security.txt redirects to the RFC 9116 location", () => {
  const response = redirectGet();
  expect(response.status).toBe(308);
  expect(response.headers.get("Location")).toBe(SECURITY_TXT_PATH);
});
