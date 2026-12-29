import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ResetPasswordForm } from "@/components/reset-password-form";
import { RESET_TOKEN_COOKIE } from "@/lib/reset-token";

export const metadata: Metadata = { title: "Set a new password" };

/** The mailed link lands on ./open, which leaves its token in a cookie. */
export default async function ResetPasswordPage() {
  const token = (await cookies()).get(RESET_TOKEN_COOKIE)?.value;
  return <ResetPasswordForm token={token} />;
}
