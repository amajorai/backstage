import type { RenderedEmail } from "@backstage/email";
import { APIError } from "better-auth/api";

/** useSend (the self-hosted mail service) is the default sender. */
const DEFAULT_USESEND_URL = "https://send.amajor.ai";
const TRAILING_SLASHES = /\/+$/;
/** What useSend answers, with status 403, for a key it does not know. */
const KEY_REFUSED = "Invalid API token";

export const MAIL_DOWN =
  "We can't send email right now. Please try again in a few minutes.";

const mailIsDown = () =>
  new APIError("SERVICE_UNAVAILABLE", { message: MAIL_DOWN });

/** The mail service from the settings, or an error when it is not set up. */
function mailService() {
  const key = process.env.USESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!(key && from)) {
    throw mailIsDown();
  }
  const host = (process.env.USESEND_URL || DEFAULT_USESEND_URL).replace(
    TRAILING_SLASHES,
    ""
  );
  return { from, host, key, replyTo: process.env.EMAIL_REPLY_TO };
}

/** Sends one rendered email to `to`. Throws when it does not go out. */
export async function sendMail(
  to: string,
  { html, subject, text }: RenderedEmail
): Promise<void> {
  const { from, host, key, replyTo } = mailService();
  const response = await fetch(`${host}/api/v1/emails`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      ...(replyTo ? { replyTo } : {}),
      subject,
      html,
      text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw mailIsDown();
  }
}

/**
 * Throws when the mail service is not set up, does not answer or refuses our
 * key. It sends nothing and knows no address, so the answer says nothing about
 * who has an account. A key that may only send gets a 403 here, which is fine.
 */
export async function requireMailService(): Promise<void> {
  const { host, key } = mailService();
  const works = await fetch(`${host}/api/v1/domains`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(5000),
  }).then(
    async (response) =>
      response.status < 500 &&
      response.status !== 401 &&
      !(await response.text()).includes(KEY_REFUSED),
    () => false
  );
  if (!works) {
    throw mailIsDown();
  }
}
