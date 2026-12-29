import { expect, test } from "bun:test";
import { hideLinkToken } from "./hide-link-token";

test("the secret of a mailed link stays out of the logs", () => {
  expect(
    hideLinkToken(
      "--> GET /api/auth/reset-password/aB3dE6?callbackURL=https%3A%2F%2Fsite.test 302 4ms"
    )
  ).toBe(
    "--> GET /api/auth/reset-password/[redacted]?callbackURL=https%3A%2F%2Fsite.test 302 4ms"
  );
  expect(
    hideLinkToken("https://site.test/api/auth/verify-email?token=abc.def&x=1")
  ).toBe("https://site.test/api/auth/verify-email?token=[redacted]&x=1");
});

test("the code a social network sends back stays out of the logs", () => {
  expect(
    hideLinkToken("<-- GET /api/social/callback/x?state=s3cret&code=abc 302")
  ).toBe("<-- GET /api/social/callback/x?[redacted] 302");
});

test("other addresses stay as they are", () => {
  for (const address of [
    "/api/auth/reset-password",
    "/api/auth/request-password-reset",
    "/api/polar/status?key=1",
    "/api/social/callback/x",
  ]) {
    expect(hideLinkToken(address)).toBe(address);
  }
});
