import Link from "next/link";
import type { ReactNode } from "react";
import { authClient } from "@/lib/auth-client";
import { AuthForm, emailField, passwordField, SwitchForm } from "./auth-form";

const FIELDS = [emailField, passwordField];

/**
 * Why the visitor is here: to sign in, from the link in the verification mail
 * while signed out, from such a link that no longer works, or right after
 * setting a new password.
 */
export type SignInReason =
  | "visit"
  | "confirm-email"
  | "spent-link"
  | "new-password";

const INTROS: Record<SignInReason, { blurb: string; title: ReactNode }> = {
  visit: {
    blurb: "Sign in to see what you own, your receipts and your license key.",
    title: (
      <>
        Welcome <em>back.</em>
      </>
    ),
  },
  "confirm-email": {
    blurb:
      "Sign in on this device first. Then open the link in our email again, and your address is confirmed.",
    title: (
      <>
        One more <em>step.</em>
      </>
    ),
  },
  "spent-link": {
    blurb:
      "This confirmation link does not work any more. Sign in, and we can send you a new one.",
    title: (
      <>
        That link is <em>spent.</em>
      </>
    ),
  },
  "new-password": {
    blurb:
      "Your new password is set, and every device was signed out. Sign in with the new one.",
    title: (
      <>
        Take it from <em>the top.</em>
      </>
    ),
  },
};

export default function SignInForm({
  onSwitchToSignUp,
  reason = "visit",
}: {
  onSwitchToSignUp: () => void;
  reason?: SignInReason;
}) {
  const { blurb, title } = INTROS[reason];
  return (
    <AuthForm
      aside={
        <Link className="ac-forgot" href="/forgot-password">
          Forgot password?
        </Link>
      }
      blurb={blurb}
      fields={FIELDS}
      footer={
        <SwitchForm
          label="New here? Create an account"
          onSwitch={onSwitchToSignUp}
        />
      }
      submit={(value, callbacks) =>
        authClient.signIn.email(
          { email: value.email, password: value.password },
          callbacks
        )
      }
      submitLabel="Sign in"
      successTitle="Welcome back"
      title={title}
    />
  );
}
