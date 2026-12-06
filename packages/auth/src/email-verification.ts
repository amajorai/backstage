import { APIError } from "better-auth/api";

/** useSend (the self-hosted mail service) is the default sender. */
const DEFAULT_USESEND_URL = "https://send.amajor.ai";
const TRAILING_SLASHES = /\/+$/;

export async function sendAccountVerification(
  user: { email: string },
  url: string
): Promise<void> {
  const key = process.env.USESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!(key && from)) {
    throw new APIError("SERVICE_UNAVAILABLE", {
      message: "Email verification is unavailable",
    });
  }
  const host = (process.env.USESEND_URL || DEFAULT_USESEND_URL).replace(
    TRAILING_SLASHES,
    ""
  );
  const replyTo = process.env.EMAIL_REPLY_TO;
  const response = await fetch(`${host}/api/v1/emails`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [user.email],
      ...(replyTo ? { replyTo } : {}),
      subject: "Verify your Backstage email",
      text: `Verify your email to access your Backstage licenses and billing:\n\n${url}\n\nIf you did not request this, ignore this email.`,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new APIError("SERVICE_UNAVAILABLE", {
      message: "Unable to send verification email",
    });
  }
}
