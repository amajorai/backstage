import { describe, expect, it } from "bun:test";
import { greeting } from "../greeting";
import {
  renderDownloadLinkEmail,
  renderResetPasswordEmail,
  renderVerifyEmail,
} from "../render";
import { LOGO_URL } from "../theme";
import { describeDuration } from "./verify-email";

const DOWNLOAD_URL = "https://backstage.amajor.ai/download";
const RELEASES_URL = "https://github.com/amajorai/backstage/releases/latest";
const VERIFY_URL =
  "https://backstage.amajor.ai/api/auth/verify-email?token=abc.def&callbackURL=%2Fdashboard";
const RESET_URL =
  "https://backstage.amajor.ai/api/auth/reset-password/abcDEF123?callbackURL=https%3A%2F%2Fbackstage.amajor.ai%2Freset-password%2Fopen";
const EM_DASH = String.fromCharCode(0x20_14);

/** What every Backstage email must hold, whatever it says. */
function sharedProblems(email: {
  html: string;
  subject: string;
  text: string;
}): string[] {
  const needs = [
    LOGO_URL,
    'name="color-scheme"',
    'name="supported-color-schemes"',
    "prefers-color-scheme: dark",
    "[data-ogsc]",
  ];
  return [
    ...needs.filter((part) => !email.html.includes(part)),
    ...(email.subject.trim() ? [] : ["empty subject"]),
    ...(email.text.trim() ? [] : ["empty plain text"]),
    ...[email.subject, email.html, email.text]
      .filter((part) => part.includes(EM_DASH))
      .map(() => "em dash"),
  ];
}

describe("download link email", () => {
  it("renders the name, the button and the GitHub fallback", async () => {
    const email = await renderDownloadLinkEmail({
      downloadUrl: DOWNLOAD_URL,
      name: "Sam",
      releasesUrl: RELEASES_URL,
    });
    expect(sharedProblems(email)).toEqual([]);
    expect(email.subject).toBe("Here's your Backstage download");
    expect(email.html).toContain("Hey Sam,");
    expect(email.html).toContain(`href="${DOWNLOAD_URL}"`);
    expect(email.html).toContain(RELEASES_URL);
    expect(email.html).toContain("Mac, Windows or Linux");
    expect(email.text).toContain("Hey Sam,");
    expect(email.text).toContain(DOWNLOAD_URL);
    expect(email.text).toContain(RELEASES_URL);
  });

  it("never echoes a name that could carry a link", async () => {
    const email = await renderDownloadLinkEmail({
      downloadUrl: DOWNLOAD_URL,
      name: "Claim your prize at scam.example",
      releasesUrl: RELEASES_URL,
    });
    expect(email.html).toContain("Hey there,");
    expect(email.html).not.toContain("scam.example");
    expect(email.text).not.toContain("scam.example");
  });
});

describe("verification email", () => {
  it("renders the link three ways and says how long it lasts", async () => {
    const email = await renderVerifyEmail({
      expiresInSeconds: 3600,
      name: "Jia Wei",
      url: VERIFY_URL,
    });
    expect(sharedProblems(email)).toEqual([]);
    expect(email.subject).toBe("Verify your email for Backstage");
    expect(email.html).toContain("Hey Jia Wei,");
    // The button and the copy-paste box both carry the link.
    const escaped = VERIFY_URL.replaceAll("&", "&amp;");
    expect(email.html.split(`href="${escaped}"`).length - 1).toBe(2);
    expect(email.html).toContain("one hour");
    expect(email.text).toContain(VERIFY_URL);
    expect(email.text).toContain("one hour");
    expect(email.text).toContain("Ignore this and nothing happens");
  });
});

describe("password reset email", () => {
  it("renders the link three ways, how long it lasts and what to do if you did not ask", async () => {
    const email = await renderResetPasswordEmail({
      expiresInSeconds: 1800,
      name: "Sam",
      url: RESET_URL,
    });
    expect(sharedProblems(email)).toEqual([]);
    expect(email.subject).toBe("Set a new password for Backstage");
    expect(email.html).toContain("Hey Sam,");
    expect(email.html.split(`href="${RESET_URL}"`).length - 1).toBe(2);
    expect(email.text).toContain(RESET_URL);
    expect(email.text).toContain("works once, for 30 minutes");
    expect(email.text).toContain("your password stays as it is");
  });
});

describe("greeting", () => {
  it("keeps plain names and drops anything else", () => {
    expect(greeting("  Sam  ")).toBe("Hey Sam,");
    expect(greeting("José María")).toBe("Hey José María,");
    expect(greeting("Ng Jia Wei")).toBe("Hey Ng Jia Wei,");
    expect(greeting(undefined)).toBe("Hey there,");
    expect(greeting("owner@example.com")).toBe("Hey there,");
    expect(greeting("https://example.com")).toBe("Hey there,");
    expect(greeting("Win 1000 dollars")).toBe("Hey there,");
    expect(greeting("x".repeat(41))).toBe("Hey there,");
  });
});

describe("describeDuration", () => {
  it("reads like a person wrote it", () => {
    expect(describeDuration(3600)).toBe("one hour");
    expect(describeDuration(7200)).toBe("2 hours");
    expect(describeDuration(900)).toBe("15 minutes");
    expect(describeDuration(60)).toBe("one minute");
  });
});
