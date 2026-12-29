"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import z from "zod";
import { authClient } from "@/lib/auth-client";
import { type AuthFieldSpec, AuthForm } from "./auth-form";
import { AuthStage, BackToSignIn } from "./auth-stage";

const newPasswordField: AuthFieldSpec<"newPassword"> = {
  name: "newPassword",
  label: "New password",
  type: "password",
  // Password managers offer to make one, and to save it.
  autoComplete: "new-password",
  rule: z
    .string()
    .min(8, "Use at least 8 characters")
    .max(128, "Use at most 128 characters"),
};
const FIELDS = [newPasswordField];

/**
 * Sets the new password with the token of the mailed link. Without a token, or
 * once the account server refuses it, it says why and how to get a new link.
 */
export function ResetPasswordForm({ token }: { token?: string }) {
  const router = useRouter();
  const [refused, setRefused] = useState(false);
  const [problem, setProblem] = useState("");

  if (refused || !token) {
    return (
      <AuthStage
        blurb="A link from our mail sets a new password once, and only for a short while. This one was used already or is too old."
        focusTitle={refused}
        title={
          <>
            This link has taken <em>its bow.</em>
          </>
        }
      >
        <div className="ac-after">
          <p>
            Ask for a new link and use the one in the newest mail. If you set a
            new password already, sign in with it.
          </p>
          <Link className="bh-btn" data-look="velvet" href="/forgot-password">
            Get a new link
          </Link>
          <BackToSignIn />
        </div>
      </AuthStage>
    );
  }

  return (
    <AuthForm
      aside={
        problem ? (
          <p className="ac-captcha-note" role="alert">
            {problem}
          </p>
        ) : null
      }
      blurb="Pick a new password of at least 8 characters. Every device that is signed in now gets signed out."
      fields={FIELDS}
      footer={<BackToSignIn />}
      humanCheck={false}
      onError={(error) => {
        if (error.code === "INVALID_TOKEN") {
          setRefused(true);
          return;
        }
        setProblem(
          error.message ||
            "Your password was not changed. Please try again in a few minutes."
        );
      }}
      onSuccess={() => router.replace("/login?reset=done")}
      submit={(value, callbacks) => {
        setProblem("");
        return authClient.resetPassword(
          { newPassword: value.newPassword, token },
          callbacks
        );
      }}
      submitLabel="Set new password"
      successTitle="Your new password is set"
      title={
        <>
          Set a new <em>password.</em>
        </>
      }
    />
  );
}
