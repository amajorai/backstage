import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { emailRule, lengthRule } from "./auth-rules";

const ADDRESSES = [
  "",
  " ",
  "a",
  "a@b",
  "a@b.c",
  "a@b.co",
  "A.B+c@Example.COM",
  "o'neil@example.org",
  "first.last@mail.example.co.uk",
  "dash-@example.com",
  ".a@example.com",
  "a.@example.com",
  "a..b@example.com",
  "a b@example.com",
  "a@-example.com",
  "a@example-.com",
  "a@exa_mple.com",
  "a@example.c0m",
  "a@@example.com",
  "a@example.com ",
  "a@example.com\n",
  "jos\u00e9@example.com",
  "a@b\u00fccher.de",
  "\u017f@example.com",
  "\u212a@example.com",
];

describe("the rules of the account forms", () => {
  test("the email rule takes the addresses zod takes", () => {
    const zod = z.email();
    for (const address of ADDRESSES) {
      expect([address, emailRule(address) === undefined]).toEqual([
        address,
        zod.safeParse(address).success,
      ]);
    }
  });

  test("a wrong address says what to do", () => {
    expect(emailRule("a@b")).toBe("Enter a valid email address");
  });

  test("a length rule names the limit that was missed", () => {
    const rule = lengthRule(8, 128);
    expect(rule("1234567")).toBe("Use at least 8 characters");
    expect(rule("12345678")).toBeUndefined();
    expect(rule("x".repeat(128))).toBeUndefined();
    expect(rule("x".repeat(129))).toBe("Use at most 128 characters");
  });

  test("a length rule without an upper limit has none", () => {
    expect(lengthRule(2)("x".repeat(5000))).toBeUndefined();
    expect(lengthRule(2)("x")).toBe("Use at least 2 characters");
  });
});
