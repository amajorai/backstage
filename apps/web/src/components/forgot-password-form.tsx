"use client";

import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { AuthForm, emailField } from "./auth-form";
import { AuthStage, BackToSignIn } from "./auth-stage";

const FIELDS = [emailField];

/**
 * Asks for the mail with a link to set a new password. The account server
 * answers the same with and without an account, and so does this page.
 */
export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");
  const again = useRef(false);

  useEffect(() => {
    // "Send it again" is gone with its page, so focus goes to the form.
    if (again.current && !sent) {
      document.getElementById(emailField.name)?.focus();
    }
  }, [sent]);

  if (sent) {
    return (
      <AuthStage
        blurb={
          <>
            If <strong>{email}</strong> has an account, our mail is on its way.
            The link in it sets a new password, once, and stops working soon
            after.
          </>
        }
        focusTitle
        title={
          <>
            Check your <em>inbox.</em>
          </>
        }
      >
        <div className="ac-after">
          <p>
            Nothing after a few minutes? Look in your spam folder, and check
            that this is the address you signed up with.
          </p>
          <button
            className="bh-btn"
            data-look="quiet"
            onClick={() => {
              again.current = true;
              setSent(false);
            }}
            type="button"
          >
            Send it again
          </button>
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
      blurb="It happens to the best of us. Tell us your email, and we'll send you a link to set a new one."
      fields={FIELDS}
      footer={<BackToSignIn />}
      initial={{ email }}
      onError={(error) =>
        setProblem(
          error.message ||
            "We could not ask for the mail. Please try again in a few minutes."
        )
      }
      onSuccess={() => setSent(true)}
      submit={(value, callbacks) => {
        setProblem("");
        setEmail(value.email);
        return authClient.requestPasswordReset(
          { email: value.email },
          callbacks
        );
      }}
      submitLabel="Send me the link"
      title={
        <>
          Forgot your <em>password?</em>
        </>
      }
    />
  );
}
