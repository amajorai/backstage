import { expect, test } from "bun:test";
import { successPath } from "./checkout-redirect";

test("the checkout number Polar sends reaches the success page", () => {
  expect(
    successPath(
      "https://backstage.amajor.ai/success?checkout_id=af04e8c1-0b1a-4fd8-b557-a5f76ebbb8c5&customer_session_token=x"
    )
  ).toBe("/success?checkout_id=af04e8c1-0b1a-4fd8-b557-a5f76ebbb8c5");
});

test("no message leads anywhere but the success page", () => {
  for (const address of [
    "https://evil.example/phish",
    "//evil.example/x",
    "blob:https://polar.sh/1",
    "javascript:alert(1)",
    "http://[bad",
    "",
    undefined,
    null,
    7,
  ]) {
    expect(successPath(address)).toBe("/success");
  }
  expect(
    successPath(
      "https://evil.example/?checkout_id=1%26next%3D//evil.example%23"
    )
  ).toBe("/success?checkout_id=1%26next%3D%2F%2Fevil.example%23");
});
