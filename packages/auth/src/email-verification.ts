import { renderVerifyEmail } from "@backstage/email";
import { sendMail } from "./mail-delivery";

/** How long a verification link works. better-auth uses it, the email says it. */
export const VERIFICATION_LINK_SECONDS = 3600;

export async function sendAccountVerification(
  user: { email: string; name?: string | null },
  url: string
): Promise<void> {
  await sendMail(
    user.email,
    await renderVerifyEmail({
      expiresInSeconds: VERIFICATION_LINK_SECONDS,
      name: user.name,
      url,
    })
  );
}
