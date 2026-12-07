import { authClient } from "@/lib/auth-client";
import { AuthForm, emailField, passwordField } from "./auth-form";

const FIELDS = [emailField, passwordField];

export default function SignInForm({
  confirmingEmail = false,
  onSwitchToSignUp,
}: {
  /** The visitor opened the link in the verification mail while signed out. */
  confirmingEmail?: boolean;
  onSwitchToSignUp: () => void;
}) {
  return (
    <AuthForm
      blurb={
        confirmingEmail
          ? "Sign in on this device first. Then open the link in our email again, and your address is confirmed."
          : "Sign in to see what you own, your receipts and your license key."
      }
      fields={FIELDS}
      onSwitch={onSwitchToSignUp}
      submit={(value, callbacks) =>
        authClient.signIn.email(
          { email: value.email, password: value.password },
          callbacks
        )
      }
      submitLabel="Sign in"
      successTitle="Welcome back"
      switchLabel="New here? Create an account"
      title={
        confirmingEmail ? (
          <>
            One more <em>step.</em>
          </>
        ) : (
          <>
            Welcome <em>back.</em>
          </>
        )
      }
    />
  );
}
